import "server-only";
import type { PoolClient } from "pg";
import { db, withTx } from "./db";
import { fetchPosMenu, isSoldOut, storeStatus, type PosMenuRow } from "./menu";
import { publicCode, randomToken } from "./security";
import { computeTotals, normalizePhone } from "@/lib/pricing";
import { POS_CATEGORY_MAP, PRESENTATION } from "@/lib/menu";
import type {
  CreateOrderInput,
  OrderSnapshotLine,
  TrackingView,
  WebOrderStatus,
} from "@/lib/types";
import { mpConfigured } from "./payments/mercadopago";
import { stripeConfigured } from "./payments/stripe";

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

function clean(s: unknown, max: number): string {
  return typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function mapsRequired(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY);
}

// =====================================================================
// Crear pedido web
// =====================================================================
export async function createWebOrder(
  input: CreateOrderInput,
  verifiedPhone: string | null,
): Promise<{ token: string; code: string; requiresPayment: boolean }> {
  const mode = input.mode === "delivery" ? "delivery" : input.mode === "pickup" ? "pickup" : null;
  if (!mode) throw new OrderError("Elige si es para recoger o a domicilio.");

  const phone = normalizePhone(input.phone);
  if (!phone) throw new OrderError("Escribe un celular válido de 10 dígitos.");
  const name = clean(input.name, 60);
  if (name.length < 2) throw new OrderError("Escribe tu nombre.");

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new OrderError("Tu pedido está vacío.");
  }
  if (input.lines.length > MAX_LINES) throw new OrderError("Demasiados productos en un pedido.");

  const { rows, extras, stock, dayOpen } = await fetchPosMenu();
  if (!storeStatus(dayOpen).acceptingOrders) {
    throw new OrderError("Por ahora estamos cerrados. ¡Te esperamos en nuestro horario!", "CLOSED", 409);
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  const extrasById = new Map(extras.filter((e) => e.available).map((e) => [e.id, e]));

  const lines: OrderSnapshotLine[] = [];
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

  const totals = computeTotals(subtotal, mode);

  // Pedidos sin pago en línea → el celular debe estar confirmado por SMS
  if (!totals.online && verifiedPhone !== phone) {
    throw new OrderError("Confirma tu celular con el código que te enviamos.", "PHONE_NOT_VERIFIED", 401);
  }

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
    if (hasPin) {
      lat = la;
      lng = ln;
    } else if (mapsRequired()) {
      throw new OrderError("Marca tu ubicación en el mapa.");
    }
    const rLat = Number(process.env.RESTAURANT_LAT);
    const rLng = Number(process.env.RESTAURANT_LNG);
    const maxKm = Number(process.env.DELIVERY_MAX_KM);
    if (lat != null && lng != null && rLat && rLng && maxKm > 0) {
      const km = haversineKm(rLat, rLng, lat, lng);
      if (km > maxKm) {
        throw new OrderError(`Lo sentimos, tu ubicación está fuera de nuestra zona de entrega (${maxKm} km).`, "OUT_OF_ZONE", 422);
      }
    }
  }

  const notes = clean(input.notes, 300) || null;
  const token = randomToken(24);
  const code = publicCode(6);

  return withTx(async (c) => {
    const cust = await c.query(
      `insert into web_customers (phone, name, last_address, last_address_refs, last_lat, last_lng)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (phone) do update set
         name = excluded.name,
         last_address = coalesce(excluded.last_address, web_customers.last_address),
         last_address_refs = case when excluded.last_address is not null then excluded.last_address_refs else web_customers.last_address_refs end,
         last_lat = coalesce(excluded.last_lat, web_customers.last_lat),
         last_lng = coalesce(excluded.last_lng, web_customers.last_lng),
         updated_at = now()
       returning id`,
      [phone, name, address, addressRefs, lat, lng],
    );

    const ins = await c.query(
      `insert into web_orders (
         public_code, tracking_token, customer_id, customer_name, customer_phone, phone_verified,
         fulfillment, items, subtotal, delivery_fee, total,
         payment_method, payment_status, address_text, address_refs, lat, lng, notes, status)
       values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,'pending',$13,$14,$15,$16,$17,$18)
       returning id`,
      [
        code, token, cust.rows[0].id, name, phone, verifiedPhone === phone,
        mode, JSON.stringify(lines), totals.subtotal, totals.deliveryFee, totals.total,
        totals.online ? "online" : "cash",
        address, addressRefs, lat, lng, notes,
        totals.online ? "awaiting_payment" : "received",
      ],
    );

    if (!totals.online) {
      await pushToPos(c, ins.rows[0].id);
    }
    return { token, code, requiresPayment: totals.online };
  });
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

export async function pushToPos(c: PoolClient, webOrderId: string): Promise<void> {
  const { rows } = await c.query(`select * from web_orders where id = $1 for update`, [webOrderId]);
  const w = rows[0];
  if (!w) throw new OrderError("Pedido no encontrado", "NOT_FOUND", 404);
  if (w.pos_order_id) return;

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

  const deliveryFee = Number(w.delivery_fee);
  if (deliveryFee > 0) {
    items.push({
      position: items.length,
      menu_item_id: null,
      menu_item_snapshot: {
        id: "web-envio", name: "Envío a domicilio", category: "envio", price: deliveryFee,
        available: true, ingredients: [], preparationTime: 0, recipe: [],
      },
      quantity: 1,
      notes: null,
      extras: [],
      is_additional: false,
      item_uid: `${externalId}-envio`,
    });
  }

  const prep = lines.reduce((t, l) => t + (menuById.get(l.itemId)?.preparation_time ?? 5) * l.qty, 0) + 1;
  const total = Number(w.total);
  const paidOnline = w.payment_method === "online" && w.payment_status === "paid";
  const nowIso = new Date().toISOString();

  const order: Record<string, unknown> = {
    customer_name: `${w.customer_name} · ${w.public_code}`,
    waiter_name: w.fulfillment === "delivery" ? "🌐 Web · Domicilio" : "🌐 Web · Recoger",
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
        status = case when status = 'awaiting_payment' then 'received' else status end,
        updated_at = now()
      where id = $1`,
    [w.id, r.id, externalId, r.order_number],
  );
  await c.query(
    `update web_customers set orders_count = orders_count + 1, total_spent = total_spent + $2,
            last_order_at = now(), updated_at = now()
      where id = $1`,
    [w.customer_id, total],
  );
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
  return withTx(async (c) => {
    const { rows } = await c.query(`select * from web_orders where id = $1 for update`, [webOrderId]);
    const w = rows[0];
    if (!w) return { ok: false, reason: "not_found" };
    if (w.status === "cancelled") return { ok: false, reason: "cancelled" };
    if (Math.abs(Number(w.total) - amount) > 0.01) {
      await c.query(
        `insert into web_payment_events (web_order_id, provider, event_type, payload)
         values ($1, $2, 'amount_mismatch', $3::jsonb)`,
        [w.id, provider, JSON.stringify({ expected: Number(w.total), got: amount, ref })],
      );
      return { ok: false, reason: "amount_mismatch" };
    }
    if (w.payment_status !== "paid") {
      await c.query(
        `update web_orders set payment_status = 'paid', payment_provider = $2,
                payment_provider_ref = $3, paid_at = now(), updated_at = now()
          where id = $1`,
        [w.id, provider, ref],
      );
    }
    await pushToPos(c, w.id);
    return { ok: true };
  });
}

export async function getOrderForPayment(token: string) {
  const { rows } = await db().query(`select * from web_orders where tracking_token = $1`, [token]);
  return rows[0] ?? null;
}

export async function setPaymentRef(id: string, provider: string, ref: string) {
  await db().query(
    `update web_orders set payment_provider = $2, payment_provider_ref = $3, updated_at = now() where id = $1`,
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

export async function getTracking(token: string): Promise<TrackingView | null> {
  if (!token || token.length > 64) return null;
  const { rows } = await db().query(
    `select w.*, o.status as pos_status, o.order_number as live_number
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
    deliveryFee: Number(w.delivery_fee),
    total: Number(w.total),
    paymentMethod: w.payment_method,
    paymentStatus: w.payment_status,
    posOrderNumber: w.live_number ?? w.pos_order_number ?? null,
    addressText: w.address_text,
    createdAt: new Date(w.created_at).toISOString(),
    routeStartedAt: w.route_started_at ? new Date(w.route_started_at).toISOString() : null,
    deliveredAt: w.delivered_at ? new Date(w.delivered_at).toISOString() : null,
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
  posOrderNumber: number | null;
  fulfillment: "pickup" | "delivery";
  customerName: string;
  customerPhone: string;
  items: OrderSnapshotLine[];
  subtotal: number;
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
}

export async function listBackofficeOrders(): Promise<BackofficeOrder[]> {
  const { rows } = await db().query(
    `select w.*, o.status as pos_status, o.order_number as live_number
       from web_orders w left join orders o on o.id = w.pos_order_id
      where w.created_at > now() - interval '36 hours'
        and not (w.status = 'awaiting_payment' and w.created_at < now() - interval '3 hours')
      order by w.created_at desc
      limit 200`,
  );
  return rows.map((w) => ({
    id: w.id,
    code: w.public_code,
    status: effectiveStatus(w.status, w.pos_status, w.fulfillment),
    posStatus: w.pos_status,
    posOrderNumber: w.live_number ?? w.pos_order_number ?? null,
    fulfillment: w.fulfillment,
    customerName: w.customer_name,
    customerPhone: w.customer_phone,
    items: w.items,
    subtotal: Number(w.subtotal),
    deliveryFee: Number(w.delivery_fee),
    total: Number(w.total),
    paymentMethod: w.payment_method,
    paymentStatus: w.payment_status,
    paymentProvider: w.payment_provider,
    addressText: w.address_text,
    addressRefs: w.address_refs,
    lat: w.lat,
    lng: w.lng,
    notes: w.notes,
    createdAt: new Date(w.created_at).toISOString(),
    routeStartedAt: w.route_started_at ? new Date(w.route_started_at).toISOString() : null,
    deliveredAt: w.delivered_at ? new Date(w.delivered_at).toISOString() : null,
  }));
}

export async function startRoute(id: string): Promise<void> {
  const res = await db().query(
    `update web_orders set status = 'on_the_way', route_started_at = coalesce(route_started_at, now()), updated_at = now()
      where id = $1 and fulfillment = 'delivery' and pos_order_id is not null
        and status in ('received','preparing','ready')
      returning id`,
    [id],
  );
  if (res.rowCount === 0) throw new OrderError("Este pedido no se puede poner en camino.", "INVALID_STATE", 409);
}

/** Marca entregado y cierra el pedido en el sistema (cobro en efectivo si aplica). */
export async function markDelivered(id: string): Promise<void> {
  await withTx(async (c) => {
    const { rows } = await c.query(
      `select w.*, o.status as pos_status, o.external_id as pos_ext
         from web_orders w left join orders o on o.id = w.pos_order_id
        where w.id = $1 for update of w`,
      [id],
    );
    const w = rows[0];
    if (!w) throw new OrderError("Pedido no encontrado", "NOT_FOUND", 404);
    if (w.status === "cancelled" || !w.pos_order_id) {
      throw new OrderError("Este pedido no se puede marcar como entregado.", "INVALID_STATE", 409);
    }
    if (w.pos_ext && w.pos_status && w.pos_status !== "completed") {
      if (w.pos_status === "pending") {
        await c.query(`select change_order_status($1, 'ready', now(), null::jsonb)`, [w.pos_ext]);
      }
      if (w.payment_status === "paid") {
        await c.query(`select change_order_status($1, 'completed', now(), null::jsonb)`, [w.pos_ext]);
      } else {
        // Cobro en efectivo al entregar → el pedido queda pagado y completado en el sistema
        const itemsRes = await c.query(
          `select position, quantity from order_items where order_id = $1 order by position`,
          [w.pos_order_id],
        );
        const units = itemsRes.rows.map((r, idx) => ({ itemIndex: idx, quantity: r.quantity }));
        const payment = {
          id: `web-cash-${w.id}`,
          units,
          itemIndices: units.map((u) => u.itemIndex),
          amount: Number(w.total),
          method: "cash",
          timestamp: new Date().toISOString(),
          paidUnits: Object.fromEntries(units.map((u) => [u.itemIndex, u.quantity])),
          paidItemIndices: units.map((u) => u.itemIndex),
        };
        await c.query(`select add_payment($1, $2::jsonb)`, [w.pos_ext, JSON.stringify(payment)]);
      }
    }
    await c.query(
      `update web_orders set status = 'delivered', delivered_at = coalesce(delivered_at, now()),
              payment_status = case when payment_status = 'pending' then 'paid' else payment_status end,
              paid_at = coalesce(paid_at, now()), updated_at = now()
        where id = $1`,
      [id],
    );
  });
}

export async function cancelUnpaid(id: string): Promise<void> {
  const res = await db().query(
    `update web_orders set status = 'cancelled', cancelled_at = now(), updated_at = now()
      where id = $1 and pos_order_id is null and status = 'awaiting_payment' returning id`,
    [id],
  );
  if (res.rowCount === 0) {
    throw new OrderError("Sólo se pueden cancelar aquí pedidos que aún no se pagan. Los demás, desde el sistema.", "INVALID_STATE", 409);
  }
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
