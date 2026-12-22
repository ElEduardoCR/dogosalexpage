import "server-only";
import { notifyLater } from "./notify";
import { checkDeliveryZone } from "@/lib/zone";
import type { PoolClient } from "pg";
import { db, withTx } from "./db";
import { currentStoreStatus, fetchPosMenu, isSoldOut, missingStock, storeStatus, type PosMenuRow } from "./menu";
import { addressFingerprint, publicCode, randomToken } from "./security";
import { computeTotals, normalizePhone, savedServiceFee, SERVICE_FEE_PERCENT, type CollectionMethod } from "@/lib/pricing";
import { orderHours } from "./order-hours";
import { POS_CATEGORY_MAP, PRESENTATION } from "@/lib/menu";
import type {
  CreateOrderInput,
  OrderSnapshotLine,
  TrackingView,
  WebOrderStatus,
} from "@/lib/types";
import { expirePreference, mpConfigured } from "./payments/mercadopago";
import { stripe, stripeConfigured } from "./payments/stripe";

export class OrderError extends Error {
  constructor(
    message: string,
    public code: string = "BAD_REQUEST",
    public status = 400,
  ) {
    super(message);
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINES = 30;
const MAX_QTY = 30;

/** Minutos que tiene el cliente para pagar en línea; después el pedido se cancela solo. */
export const PAYMENT_WINDOW_MIN = 30;
/** Margen para pagos que se iniciaron a tiempo y se confirman un poco después. */
const LATE_GRACE_MIN = 15;
/** Un pago que llega más tarde que esto ya no se manda solo a cocina. */
const AUTO_PUSH_MAX_HOURS = 3;

export function paymentDeadline(createdAt: Date | string): Date {
  const created = new Date(createdAt).getTime();
  return new Date(Math.min(created + PAYMENT_WINDOW_MIN * 60_000, orderHours(created).closesAt));
}

function clean(s: unknown, max: number): string {
  return typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "";
}



// =====================================================================
// Crear pedido web
// =====================================================================
export async function createWebOrder(
  input: CreateOrderInput,
  verifiedPhone: string | null,
): Promise<{
  token: string;
  code: string;
  requiresPayment: boolean;
  id: string;
  duplicate?: boolean;
  /** Huella de la dirección que este pedido guardó como "última dirección" del cliente. */
  savedAddress?: string;
}> {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new OrderError("Escribe un celular válido de 10 dígitos.");
  if (!verifiedPhone || verifiedPhone !== phone) {
    throw new OrderError("Confirma tu celular por SMS para hacer el pedido.", "PHONE_NOT_VERIFIED", 401);
  }

  // Reintento del mismo envío (se cayó la conexión): regresamos el pedido ya creado
  const requestId = typeof input.requestId === "string" && UUID_RE.test(input.requestId) ? input.requestId : null;
  if (requestId) {
    const prev = await findByRequestId(requestId, phone);
    if (prev) return prev;
  }

  const mode = input.mode === "delivery" ? "delivery" : input.mode === "pickup" ? "pickup" : null;
  if (!mode) throw new OrderError("Elige si es para recoger o a domicilio.");

  const name = clean(input.name, 60);
  if (name.length < 2) throw new OrderError("Escribe tu nombre.");

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new OrderError("Tu pedido está vacío.");
  }
  if (input.lines.length > MAX_LINES) throw new OrderError("Demasiados productos en un pedido.");

  const { rows, extras, stock, openedAt } = await fetchPosMenu();
  if (!storeStatus(openedAt).acceptingOrders) {
    throw new OrderError("Por ahora estamos cerrados. ¡Te esperamos en nuestro horario!", "CLOSED", 409);
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  const extrasById = new Map(extras.filter((e) => e.available).map((e) => [e.id, e]));

  const lines: OrderSnapshotLine[] = [];
  const stockLines: { row: PosMenuRow; qty: number }[] = [];
  let subtotal = 0;
  for (const l of input.lines) {
    const row = byId.get(String(l.itemId));
    const qty = Math.floor(Number(l.qty));
    if (!row || !row.available || !POS_CATEGORY_MAP[row.category] || PRESENTATION[row.id]?.hidden) {
      throw new OrderError("Uno de los productos ya no está disponible. Actualiza la página.", "ITEM_UNAVAILABLE", 409);
    }
    if (isSoldOut(row, stock)) {
      throw new OrderError(`Se nos acabó: ${PRESENTATION[row.id]?.name ?? row.name}.`, "SOLD_OUT", 409);
    }
    if (!Number.isFinite(qty) || qty < 1 || qty > MAX_QTY) throw new OrderError("Cantidad inválida.");
    stockLines.push({ row, qty });
    const allowsExtras = POS_CATEGORY_MAP[row.category] !== "bebidas";
    const lineExtras = (allowsExtras ? [...new Set(l.extraIds ?? [])] : [])
      .map((id) => extrasById.get(String(id)))
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .map((e) => ({ id: e.id, name: e.name, price: Number(e.price) }));
    const unitPrice = Number(row.price) + lineExtras.reduce((s, e) => s + e.price, 0);
    subtotal += unitPrice * qty;
    lines.push({
      itemId: row.id,
      name: PRESENTATION[row.id]?.name ?? row.name,
      qty,
      unitPrice,
      extras: lineExtras,
      notes: clean(l.notes, 140) || undefined,
    });
  }

  const short = missingStock(stockLines, stock);
  if (short) {
    throw new OrderError(
      `No nos alcanza para tantos: ${PRESENTATION[short.id]?.name ?? short.name}. Baja la cantidad.`,
      "SOLD_OUT",
      409,
    );
  }

  if (input.paymentMethod !== "online" && input.paymentMethod !== "cash") {
    throw new OrderError("Selecciona cómo vas a pagar.", "INVALID_PAYMENT_METHOD");
  }
  const requested = input.requestedCollectionMethod;
  if (requested !== undefined && (input.paymentMethod === "online" || (requested !== "cash" && requested !== "card"))) {
    throw new OrderError("Elige efectivo o terminal solo para pagar al recibir.", "INVALID_COLLECTION_METHOD");
  }
  const totals = computeTotals(subtotal, mode, input.paymentMethod);
  // Un carrito antiguo o con precios distintos no debe generar un cobro no mostrado.
  if (input.expectedTotal !== totals.total) {
    throw new OrderError("El total cambió. Actualiza la página y revisa el importe antes de confirmar.", "PRICE_CHANGED", 409);
  }
  const online = input.paymentMethod === "online";

  let address: string | null = null;
  let addressRefs: string | null = null;
  let lat: number | null = null;
  let lng: number | null = null;
  if (mode === "delivery") {
    address = clean(input.address, 200);
    addressRefs = clean(input.addressRefs, 200) || null;
    if (address.length < 6) throw new OrderError("Escribe tu dirección (calle, número y colonia).");
    const la = Number(input.lat);
    const ln = Number(input.lng);
    const hasPin = input.lat != null && input.lng != null && Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180;
    // Siempre se pide la ubicación: así el repartidor tiene el mapa y validamos la zona
    if (!hasPin) throw new OrderError("Marca tu ubicación en el mapa.", "PIN_REQUIRED");
    lat = la;
    lng = ln;
    const zone = checkDeliveryZone({ lat, lng });
    if (!zone.ok) throw new OrderError(zone.message, "OUT_OF_ZONE", 422);
  }

  const notes = clean(input.notes, 300) || null;
  const token = randomToken(24);
  const code = publicCode(6);

  try {
    return await withTx(async (c) => {
    const cust = await c.query(
      `insert into web_customers (phone, name, last_address, last_address_refs, last_lat, last_lng)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (phone) do update set
         name = excluded.name,
         last_address = coalesce(excluded.last_address, web_customers.last_address),
         last_address_refs = case when excluded.last_address is not null then excluded.last_address_refs
                                  else web_customers.last_address_refs end,
         last_lat = coalesce(excluded.last_lat, web_customers.last_lat),
         last_lng = coalesce(excluded.last_lng, web_customers.last_lng),
         updated_at = now()
       returning id`,
      [phone, name, address, addressRefs, lat, lng],
    );

    // Volver a validar al guardar por si la confirmación cruzó el corte de horario.
    const status = storeStatus(openedAt);
    if (!status.acceptingOrders) {
      throw new OrderError("Cerramos los pedidos en línea a medianoche.", "CLOSED", 409);
    }
    if (status.onlineRequired && !online) {
      throw new OrderError("Desde las 10:30 p. m. solo aceptamos pago en línea. Revisa tu pedido y continúa al pago.", "ONLINE_REQUIRED", 409);
    }

    const ins = await c.query(
      `insert into web_orders (
         public_code, tracking_token, customer_id, customer_name, customer_phone, phone_verified,
         fulfillment, items, subtotal, delivery_fee, total,
         payment_method, payment_status, address_text, address_refs, lat, lng, notes, status, client_request_id, requested_collection_method)
       values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,'pending',$13,$14,$15,$16,$17,$18,$19,$20)
       returning id`,
      [
        code, token, cust.rows[0].id, name, phone, true,
        mode, JSON.stringify(lines), totals.subtotal, totals.deliveryFee, totals.total,
        online ? "online" : "cash",
        address, addressRefs, lat, lng, notes,
        online ? "awaiting_payment" : "received",
        requestId, requested ?? null,
      ],
    );

    if (!online) {
      await pushToPos(c, ins.rows[0].id);
    }
    return {
      token,
      code,
      requiresPayment: online,
      id: ins.rows[0].id as string,
      savedAddress: address ? addressFingerprint(address, addressRefs) : undefined,
    };
    });
  } catch (e) {
    // Dos envíos simultáneos del mismo pedido: el segundo regresa el primero
    if (requestId && (e as { code?: string }).code === "23505") {
      const prev = await findByRequestId(requestId, phone);
      if (prev) return prev;
      throw new OrderError("No se pudo guardar el pedido. Intenta de nuevo.", "ORDER_CONFLICT", 409);
    }
    throw e;
  }
}

async function findByRequestId(requestId: string, phone: string) {
  const { rows } = await db().query(
    `select id, tracking_token, public_code, payment_method from web_orders
     where client_request_id = $1 and customer_phone = $2 and phone_verified`,
    [requestId, phone],
  );
  const w = rows[0];
  if (!w) return null;
  return {
    token: w.tracking_token as string,
    code: w.public_code as string,
    requiresPayment: w.payment_method === "online",
    id: w.id as string,
    duplicate: true,
  };
}

// =====================================================================
// Enviar al sistema Dogos El Alex (orders + order_items vía create_order)
// Idempotente: create_order deduplica por external_id.
// =====================================================================
function toPosSnapshot(row: PosMenuRow) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    price: Number(row.price),
    available: row.available,
    ingredients: row.ingredients ?? [],
    preparationTime: row.preparation_time ?? 5,
    displayOrder: row.display_order ?? undefined,
    recipe: Array.isArray(row.recipe) ? row.recipe : [],
  };
}

/** Regresa true si lo mandó ahora (false si ya estaba en el sistema). */
export async function pushToPos(c: PoolClient, webOrderId: string): Promise<boolean> {
  const { rows } = await c.query(`select * from web_orders where id = $1 for update`, [webOrderId]);
  const w = rows[0];
  if (!w) throw new OrderError("Pedido no encontrado", "NOT_FOUND", 404);
  // sent_to_pos_at sobrevive aunque el sistema borre el pedido al cerrar el día
  if (w.pos_order_id || w.sent_to_pos_at) return false;

  const lines = w.items as OrderSnapshotLine[];
  const menuRes = await c.query(
    `select id, name, category, price::float8 as price, available,
            coalesce(ingredients,'{}') as ingredients, coalesce(preparation_time,5) as preparation_time,
            display_order, coalesce(recipe,'[]'::jsonb) as recipe
       from menu_items where id = any($1::text[])`,
    [lines.map((l) => l.itemId)],
  );
  const menuById = new Map((menuRes.rows as PosMenuRow[]).map((r) => [r.id, r]));
  const externalId = `web-${w.id}`;

  const items: Record<string, unknown>[] = lines.map((l, i) => {
    const row = menuById.get(l.itemId);
    const snapshot = row
      ? { ...toPosSnapshot(row), price: l.unitPrice - l.extras.reduce((s, e) => s + e.price, 0) }
      : { id: l.itemId, name: l.name, category: "food", price: l.unitPrice, available: true, ingredients: [], preparationTime: 5, recipe: [] };
    let notes = l.notes ?? "";
    if (i === 0 && w.notes) notes = notes ? `${notes} · 📝 ${w.notes}` : `📝 ${w.notes}`;
    return {
      position: i,
      menu_item_id: row ? row.id : null,
      menu_item_snapshot: snapshot,
      quantity: l.qty,
      notes: notes || null,
      extras: l.extras.map((e) => ({ ...e, available: true })),
      is_additional: false,
      item_uid: `${externalId}-${i}`,
    };
  });

  // El envío ($35) NO entra al sistema/caja: es del repartidor. Se guarda en
  // web_orders.delivery_fee y se cuenta en las estadísticas del back office.
  const prep = lines.reduce((t, l) => t + (menuById.get(l.itemId)?.preparation_time ?? 5) * l.qty, 0) + 1;
  const serviceFee = savedServiceFee(Number(w.total), Number(w.subtotal), Number(w.delivery_fee));
  // Caja cobra por unidad. El cargo tiene una línea propia y no lleva receta ni preparación.
  if (serviceFee > 0) {
    items.push({
      position: items.length,
      menu_item_id: null,
      menu_item_snapshot: {
        id: "web-service-fee",
        name: `Cargos por servicio (${SERVICE_FEE_PERCENT}%)`,
        category: "servicio",
        price: serviceFee,
        available: true,
        ingredients: [],
        preparationTime: 0,
        recipe: [],
      },
      quantity: 1,
      notes: null,
      extras: [],
      is_additional: false,
      item_uid: `${externalId}-service`,
    });
  }
  const total = Math.round((Number(w.total) - Number(w.delivery_fee)) * 100) / 100;
  const paidOnline = w.payment_method === "online" && w.payment_status === "paid";
  const nowIso = new Date().toISOString();

  const channel = w.fulfillment === "delivery" ? "🌐 Web · Domicilio" : "🌐 Web · Recoger";
  const requested = w.requested_collection_method;
  const collectionHint = requested === "card" ? " · Terminal" : requested === "cash" ? " · Efectivo" : "";
  const order: Record<string, unknown> = {
    customer_name: `${w.customer_name} · ${w.public_code}`,
    waiter_name: channel + collectionHint,
    total,
    status: "pending",
    total_preparation_time: prep,
    timestamp: nowIso,
    is_for_takeaway: true,
    is_for_didi: false,
    is_modified: false,
    completed_items: [],
    payments: [],
    paid_units: {},
    paid_item_indices: [],
  };
  if (paidOnline) {
    const all = items.map((it, idx) => ({ itemIndex: idx, quantity: it.quantity as number }));
    order.payment_method = "online";
    order.payments = [{
      id: `web-${w.id}`,
      units: all,
      itemIndices: all.map((u) => u.itemIndex),
      amount: total,
      method: "online",
      provider: w.payment_provider,
      providerRef: w.payment_provider_ref,
      timestamp: nowIso,
    }];
    order.paid_units = Object.fromEntries(all.map((u) => [u.itemIndex, u.quantity]));
    order.paid_item_indices = all.map((u) => u.itemIndex);
  }

  const res = await c.query(`select create_order($1, $2::jsonb, $3::jsonb) as r`, [
    externalId,
    JSON.stringify(order),
    JSON.stringify(items),
  ]);
  const r = res.rows[0].r as { id: string; order_number: number | null };

  await c.query(
    `update web_orders set
        pos_order_id = $2, pos_external_id = $3, pos_order_number = $4, sent_to_pos_at = now(),
        status = case when status in ('awaiting_payment', 'cancelled') then 'received' else status end,
        cancelled_at = null,
        -- la alerta de "cobro doble" se queda hasta que alguien la atienda
        needs_attention = case when needs_attention like 'Se cobró dos veces%' then needs_attention else null end,
        updated_at = now()
      where id = $1`,
    [w.id, r.id, externalId, r.order_number],
  );
  await c.query(
    `update web_customers set orders_count = orders_count + 1, total_spent = total_spent + $2,
            last_order_at = now(), updated_at = now()
      where id = $1`,
    [w.customer_id, Number(w.total)],
  );
  return true;
}

// =====================================================================
// Pagos
// =====================================================================
export async function markPaid(
  webOrderId: string,
  provider: "mercadopago" | "stripe" | "mock",
  ref: string,
  amount: number,
): Promise<{ ok: boolean; reason?: string }> {
  if (!UUID_RE.test(webOrderId)) return { ok: false, reason: "not_found" };
  const accepting = (await currentStoreStatus()).acceptingOrders;

  // 1) Registrar el pago en su propia transacción: aunque falle el envío al
  //    sistema, el cobro queda guardado y el reintento del webhook lo manda.
  const step = await withTx<{ ok: boolean; reason?: string; push?: boolean }>(async (c) => {
    const { rows } = await c.query(`select * from web_orders where id = $1 for update`, [webOrderId]);
    const w = rows[0];
    if (!w) return { ok: false, reason: "not_found" };
    if (w.payment_method !== "online") return { ok: false, reason: "not_online" };
    if (!Number.isFinite(amount) || Number(w.total) !== amount) {
      await c.query(
        `insert into web_payment_events (web_order_id, provider, event_type, payload)
         values ($1, $2, 'amount_mismatch', $3::jsonb)`,
        [w.id, provider, JSON.stringify({ expected: Number(w.total), got: amount, ref })],
      );
      return { ok: false, reason: "amount_mismatch" };
    }

    if (w.payment_status === "paid") {
      if (w.payment_provider_ref && w.payment_provider_ref !== ref) {
        // Otro cobro distinto para el mismo pedido (pagó dos veces)
        const seen = await c.query(
          `select 1 from web_payment_events where web_order_id = $1 and event_type = 'duplicate_payment' and payload->>'ref' = $2`,
          [w.id, ref],
        );
        if (!seen.rowCount) {
          await c.query(
            `insert into web_payment_events (web_order_id, provider, event_type, payload)
             values ($1, $2, 'duplicate_payment', $3::jsonb)`,
            [w.id, provider, JSON.stringify({ ref, amount, first: w.payment_provider_ref })],
          );
          await c.query(
            `update web_orders set needs_attention = $2, updated_at = now() where id = $1`,
            [w.id, `Se cobró dos veces (${provider} ${ref}). Revisa en ${provider === "stripe" ? "Stripe" : "Mercado Pago"} y avisa al cliente.`],
          );
        }
      }
      // Reintento después de un fallo al mandarlo al sistema
      return { ok: true, push: !w.sent_to_pos_at && w.status !== "cancelled" && !w.needs_attention };
    }

    const ageHours = (Date.now() - new Date(w.created_at).getTime()) / 3_600_000;
    let attention: string | null = null;
    if (!accepting || Date.now() >= orderHours(new Date(w.created_at).getTime()).closesAt) {
      attention = "El pago se confirmó fuera del horario de pedidos. Contacta al cliente antes de enviarlo a cocina.";
    } else if (ageHours > AUTO_PUSH_MAX_HOURS) attention = `Pagó ${Math.round(ageHours)} h después de pedir. Confirma con el cliente y toca «Mandar a cocina».`;
    else if (w.status === "cancelled") {
      // Se canceló mientras pagaba: ya pagó y no hay devoluciones → se prepara.
      await c.query(
        `insert into web_payment_events (web_order_id, provider, event_type, payload)
         values ($1, $2, 'paid_after_cancel', $3::jsonb)`,
        [w.id, provider, JSON.stringify({ ref, amount })],
      );
    }

    await c.query(
      `update web_orders set payment_status = 'paid', payment_provider = $2, payment_provider_ref = $3,
              paid_at = now(), needs_attention = $4,
              status = case when status in ('awaiting_payment', 'cancelled') then 'received' else status end,
              cancelled_at = null, updated_at = now()
        where id = $1`,
      [w.id, provider, ref, attention],
    );
    return { ok: true, push: !attention };
  });
  if (!step.ok || !step.push) return { ok: step.ok, reason: step.reason };

  // 2) Mandarlo al sistema Dogos El Alex
  const pushed = await withTx((c) => pushToPos(c, webOrderId));
  if (pushed) notifyLater(webOrderId, "received");
  return { ok: true };
}

/** El repartidor manda a cocina un pedido pagado que quedó en espera (pago tardío o con el día cerrado). */
export async function sendToKitchen(id: string): Promise<void> {
  if (!(await currentStoreStatus()).open) {
    throw new OrderError("Abre el día en el sistema antes de mandarlo a cocina.", "CLOSED", 409);
  }
  const pushed = await withTx(async (c) => {
    const { rows } = await c.query(`select * from web_orders where id = $1 for update`, [id]);
    const w = rows[0];
    if (!w || w.payment_status !== "paid" || w.sent_to_pos_at || w.status === "delivered") {
      throw new OrderError("Este pedido no está en espera.", "INVALID_STATE", 409);
    }
    return pushToPos(c, id);
  });
  if (pushed) notifyLater(id, "received");
}

/** Revisa que todavía se pueda pagar en línea este pedido. */
export async function assertPayable(w: Record<string, unknown> & { created_at: Date }): Promise<void> {
  if (w.payment_method !== "online" || w.payment_status === "paid" || w.status !== "awaiting_payment") {
    throw new OrderError("Este pedido ya no necesita pago.", "INVALID_STATE", 409);
  }
  if (Date.now() >= paymentDeadline(w.created_at).getTime()) {
    throw new OrderError("Se terminó el tiempo para pagar este pedido. Haz tu pedido de nuevo.", "PAYMENT_EXPIRED", 409);
  }
  if (!(await currentStoreStatus()).acceptingOrders) {
    throw new OrderError("Por ahora estamos cerrados. ¡Te esperamos en nuestro horario!", "CLOSED", 409);
  }
}

/** Deja de aceptar el pago en Stripe / Mercado Pago (al cancelar o vencer). Nunca lanza. */
async function stopProviderPayment(provider: string | null, ref: string | null): Promise<void> {
  try {
    if (provider === "stripe" && ref?.startsWith("pi_") && stripeConfigured()) {
      const pi = await stripe().paymentIntents.retrieve(ref);
      if (!["succeeded", "canceled", "processing"].includes(pi.status)) await stripe().paymentIntents.cancel(ref);
    } else if (provider === "mercadopago" && ref && mpConfigured()) {
      await expirePreference(ref);
    }
  } catch (e) {
    console.error("stopProviderPayment", provider, e);
  }
}

/** Cancela los pedidos en línea que no se pagaron a tiempo. */
export async function expireUnpaidOrders(): Promise<void> {
  const { rows } = await db().query(
    `update web_orders set status = 'cancelled', cancelled_at = now(), updated_at = now()
      where status = 'awaiting_payment' and payment_status <> 'paid'
        and (created_at < now() - make_interval(mins => $1)
             or (created_at at time zone 'America/Chihuahua')::date < (now() at time zone 'America/Chihuahua')::date)
      returning payment_provider, payment_provider_ref`,
    [PAYMENT_WINDOW_MIN + LATE_GRACE_MIN],
  );
  await Promise.all(rows.map((r) => stopProviderPayment(r.payment_provider, r.payment_provider_ref)));
}

export async function getOrderForPayment(token: string) {
  const { rows } = await db().query(`select * from web_orders where tracking_token = $1`, [token]);
  return rows[0] ?? null;
}

export async function setPaymentRef(id: string, provider: string, ref: string) {
  // Nunca pisar los datos de un pago ya confirmado
  await db().query(
    `update web_orders set payment_provider = $2, payment_provider_ref = $3, updated_at = now()
      where id = $1 and payment_status <> 'paid' and status = 'awaiting_payment'`,
    [id, provider, ref],
  );
}

export async function logPaymentEvent(webOrderId: string | null, provider: string, type: string, payload: unknown) {
  await db()
    .query(
      `insert into web_payment_events (web_order_id, provider, event_type, payload) values ($1,$2,$3,$4::jsonb)`,
      [webOrderId, provider, type, JSON.stringify(payload ?? null)],
    )
    .catch((e) => console.error("logPaymentEvent", e));
}

// =====================================================================
// Seguimiento para el cliente
// =====================================================================
const POS_TO_WEB: Record<string, WebOrderStatus> = {
  pending: "received",
  preparing: "preparing",
  ready: "ready",
  completed: "delivered",
};
const RANK: Record<WebOrderStatus, number> = {
  awaiting_payment: 0, received: 1, preparing: 2, ready: 3, on_the_way: 4, delivered: 5, cancelled: 9,
};

export function effectiveStatus(webStatus: WebOrderStatus, posStatus: string | null, fulfillment: string): WebOrderStatus {
  if (!posStatus || webStatus === "cancelled") return webStatus;
  let fromPos = POS_TO_WEB[posStatus];
  if (!fromPos) return webStatus;
  if (fromPos === "delivered" && fulfillment === "delivery") fromPos = "ready";
  return RANK[fromPos] > RANK[webStatus] ? fromPos : webStatus;
}

// Un cobro terminado por el mesero no debe repetirse al marcar la entrega en la web.
function effectivePaymentStatus(row: { payment_method: string; payment_status: TrackingView["paymentStatus"]; pos_status: string | null }) {
  return row.payment_method === "cash" && row.payment_status === "pending" && row.pos_status === "completed"
    ? "paid" : row.payment_status;
}

export async function getTracking(token: string): Promise<TrackingView | null> {
  if (!token || token.length > 64) return null;
  await expireUnpaidOrders();
  const { rows } = await db().query(
    `select w.*, o.status as pos_status, o.order_number as live_number, o.payment_method as pos_method
       from web_orders w left join orders o on o.id = w.pos_order_id
      where w.tracking_token = $1`,
    [token],
  );
  const w = rows[0];
  if (!w) return null;
  return {
    code: w.public_code,
    token: w.tracking_token,
    status: effectiveStatus(w.status, w.pos_status, w.fulfillment),
    fulfillment: w.fulfillment,
    customerName: w.customer_name,
    items: w.items,
    subtotal: Number(w.subtotal),
    serviceFee: savedServiceFee(Number(w.total), Number(w.subtotal), Number(w.delivery_fee)),
    deliveryFee: Number(w.delivery_fee),
    total: Number(w.total),
    paymentMethod: w.payment_method,
    requestedCollectionMethod: w.requested_collection_method,
    paymentStatus: effectivePaymentStatus(w),
    posMethod: w.pos_method ?? w.collected_method,
    posOrderNumber: w.live_number ?? w.pos_order_number ?? null,
    addressText: w.address_text,
    createdAt: new Date(w.created_at).toISOString(),
    routeStartedAt: w.route_started_at ? new Date(w.route_started_at).toISOString() : null,
    deliveredAt: w.delivered_at ? new Date(w.delivered_at).toISOString() : null,
    payBy: w.status === "awaiting_payment" ? paymentDeadline(w.created_at).toISOString() : null,
    paidWaiting: w.payment_status === "paid" && !w.sent_to_pos_at && w.status !== "delivered",
    payments: {
      mercadopago: mpConfigured(),
      stripe: stripeConfigured(),
      mock: mockPaymentsEnabled(),
    },
  };
}

export function mockPaymentsEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.PAYMENTS_MOCK === "true";
}

// =====================================================================
// Back office (repartidor)
// =====================================================================
export interface BackofficeOrder {
  id: string;
  code: string;
  status: WebOrderStatus;
  posStatus: string | null;
  posMethod: string | null;
  requestedCollectionMethod: CollectionMethod | null;
  partialPayment: boolean;
  posOrderNumber: number | null;
  fulfillment: "pickup" | "delivery";
  customerName: string;
  customerPhone: string;
  items: OrderSnapshotLine[];
  subtotal: number;
  serviceFee: number;
  deliveryFee: number;
  total: number;
  paymentMethod: "cash" | "online";
  paymentStatus: string;
  paymentProvider: string | null;
  addressText: string | null;
  addressRefs: string | null;
  lat: number | null;
  lng: number | null;
  notes: string | null;
  createdAt: string;
  routeStartedAt: string | null;
  deliveredAt: string | null;
  /** Ya está en el sistema Dogos El Alex (cocina). */
  sentToPos: boolean;
  needsAttention: string | null;
}

export async function listBackofficeOrders(): Promise<BackofficeOrder[]> {
  await expireUnpaidOrders();
  const { rows } = await db().query(
    `select w.*, o.status as pos_status, o.order_number as live_number,
            o.payment_method as pos_method, o.payments as pos_payments
       from web_orders w left join orders o on o.id = w.pos_order_id
      where (w.created_at > now() - interval '36 hours'
             -- pagados que no han llegado a cocina, o con alerta: siempre visibles
             or (w.payment_status = 'paid' and w.sent_to_pos_at is null and w.status <> 'delivered')
             or w.needs_attention is not null)
        and not (w.status = 'awaiting_payment' and w.created_at < now() - interval '3 hours')
      order by w.created_at desc
      limit 200`,
  );
  return rows.map((w) => ({
    id: w.id,
    code: w.public_code,
    status: effectiveStatus(w.status, w.pos_status, w.fulfillment),
    posStatus: w.pos_status,
    posMethod: w.pos_method ?? w.collected_method,
    partialPayment: w.payment_method === "cash" && w.pos_status !== "completed" && hasPayments(w.pos_payments),
    posOrderNumber: w.live_number ?? w.pos_order_number ?? null,
    fulfillment: w.fulfillment,
    customerName: w.customer_name,
    customerPhone: w.customer_phone,
    items: w.items,
    subtotal: Number(w.subtotal),
    serviceFee: savedServiceFee(Number(w.total), Number(w.subtotal), Number(w.delivery_fee)),
    deliveryFee: Number(w.delivery_fee),
    total: Number(w.total),
    paymentMethod: w.payment_method,
    requestedCollectionMethod: w.requested_collection_method,
    paymentStatus: effectivePaymentStatus(w),
    paymentProvider: w.payment_provider,
    addressText: w.address_text,
    addressRefs: w.address_refs,
    lat: w.lat,
    lng: w.lng,
    notes: w.notes,
    createdAt: new Date(w.created_at).toISOString(),
    routeStartedAt: w.route_started_at ? new Date(w.route_started_at).toISOString() : null,
    deliveredAt: w.delivered_at ? new Date(w.delivered_at).toISOString() : null,
    sentToPos: Boolean(w.sent_to_pos_at),
    needsAttention: w.needs_attention ?? null,
  }));
}

/** Pedidos por atender (para el aviso de "nuevo pedido"). */
export async function activeOrderIds(): Promise<string[]> {
  const { rows } = await db().query(
    `select id from web_orders
      where status in ('received','preparing','ready','on_the_way')
        and created_at > now() - interval '36 hours'`,
  );
  return rows.map((r) => r.id as string);
}

export async function startRoute(id: string): Promise<void> {
  const res = await db().query(
    `update web_orders set status = 'on_the_way', route_started_at = coalesce(route_started_at, now()), updated_at = now()
      where id = $1 and fulfillment = 'delivery' and sent_to_pos_at is not null
        and status in ('received','preparing','ready')
      returning id`,
    [id],
  );
  if (res.rowCount === 0) throw new OrderError("Este pedido no se puede poner en camino.", "INVALID_STATE", 409);
  notifyLater(id, "on_the_way");
}

function hasPayments(payments: unknown) {
  return Array.isArray(payments) && payments.some((p) => Number(p?.amount) > 0);
}

/** Registra un cobro ya realizado al recibir. Nunca inicia una operación en la terminal. */
export async function markDelivered(id: string, collectionMethod?: CollectionMethod): Promise<void> {
  await withTx(async (c) => {
    const { rows } = await c.query(`select * from web_orders where id = $1 for update`, [id]);
    const w = rows[0];
    if (!w) throw new OrderError("Pedido no encontrado", "NOT_FOUND", 404);
    if (w.status === "cancelled" || !w.sent_to_pos_at) {
      throw new OrderError("Este pedido no se puede marcar como entregado.", "INVALID_STATE", 409);
    }
    // Leer el pedido del sistema DESPUÉS del candado (estado actual, no uno viejo).
    // Si el sistema ya lo borró (cierre del día), sólo se marca entregado aquí.
    const posRes = w.pos_order_id
      ? await c.query(`select status, external_id, total::float8 as total, payment_method, payments from orders where id = $1 for update`, [w.pos_order_id])
      : { rows: [] };
    const pos = posRes.rows[0];
    let collected = w.collected_method;
    if (w.payment_method === "cash" && pos?.status === "completed" && ["cash", "card", "mixed"].includes(pos.payment_method)) {
      collected = pos.payment_method;
    }
    if (w.payment_method === "cash" && w.payment_status !== "paid" && w.requested_collection_method &&
        pos?.status !== "completed" && !collectionMethod) {
      throw new OrderError("Selecciona cómo se cobró el pedido.", "COLLECTION_REQUIRED", 409);
    }
    if (pos?.external_id && pos.status !== "completed") {
      if (pos.status === "pending") {
        await c.query(`select change_order_status($1, 'ready', now(), null::jsonb)`, [pos.external_id]);
      }
      if (w.payment_status === "paid") {
        await c.query(`select change_order_status($1, 'completed', now(), null::jsonb)`, [pos.external_id]);
      } else {
        if (hasPayments(pos.payments)) {
          throw new OrderError("Ya existe un abono. Completa el cobro en caja antes de marcar la entrega.", "PARTIAL_PAYMENT", 409);
        }
        // El importe de caja ya excluye el envío. La terminal física no genera el cargo web.
        const itemsRes = await c.query(
          `select position, quantity from order_items where order_id = $1 order by position`,
          [w.pos_order_id],
        );
        const units = itemsRes.rows.map((r, idx) => ({ itemIndex: idx, quantity: r.quantity }));
        // Clientes antiguos que solo tenían el botón de efectivo.
        collected = collectionMethod ?? "cash";
        const payment = {
          id: `web-${collected}-${w.id}`,
          units,
          itemIndices: units.map((u) => u.itemIndex),
          amount: Number(pos.total),
          method: collected,
          ...(collected === "card" ? { cardAmount: Number(pos.total) } : {}),
          timestamp: new Date().toISOString(),
          paidUnits: Object.fromEntries(units.map((u) => [u.itemIndex, u.quantity])),
          paidItemIndices: units.map((u) => u.itemIndex),
        };
        await c.query(`select add_payment($1, $2::jsonb)`, [pos.external_id, JSON.stringify(payment)]);
      }
    }
    await c.query(
      `update web_orders set status = 'delivered', delivered_at = coalesce(delivered_at, now()),
              collected_method = coalesce(collected_method, $2),
              payment_status = case when payment_status = 'pending' then 'paid' else payment_status end,
              paid_at = coalesce(paid_at, now()), updated_at = now()
        where id = $1`,
      [id, collected ?? null],
    );
  });
}

export async function cancelUnpaid(id: string): Promise<void> {
  const res = await db().query(
    `update web_orders set status = 'cancelled', cancelled_at = now(), updated_at = now()
      where id = $1 and sent_to_pos_at is null and status = 'awaiting_payment' and payment_status <> 'paid'
      returning payment_provider, payment_provider_ref`,
    [id],
  );
  if (res.rowCount === 0) {
    throw new OrderError("Sólo se pueden cancelar aquí pedidos que aún no se pagan. Los demás, desde el sistema.", "INVALID_STATE", 409);
  }
  // Que ya no se pueda pagar. Si de todos modos llega un pago, el pedido revive solo.
  await stopProviderPayment(res.rows[0].payment_provider, res.rows[0].payment_provider_ref);
}

export interface CustomerRow {
  id: string;
  phone: string;
  name: string | null;
  verified: boolean;
  ordersCount: number;
  totalSpent: number;
  lastOrderAt: string | null;
  lastAddress: string | null;
  createdAt: string;
}

export async function listCustomers(q: string): Promise<CustomerRow[]> {
  const term = q.trim();
  const { rows } = await db().query(
    `select * from web_customers
      where ($1 = '' or phone like '%' || $1 || '%' or name ilike '%' || $1 || '%')
      order by last_order_at desc nulls last, created_at desc
      limit 300`,
    [term.replace(/[%_]/g, "")],
  );
  return rows.map((r) => ({
    id: r.id,
    phone: r.phone,
    name: r.name,
    verified: Boolean(r.phone_verified_at),
    ordersCount: r.orders_count,
    totalSpent: Number(r.total_spent),
    lastOrderAt: r.last_order_at ? new Date(r.last_order_at).toISOString() : null,
    lastAddress: r.last_address,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}
