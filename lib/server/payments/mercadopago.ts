import "server-only";
import { createHmac } from "node:crypto";
import { safeEqual } from "../security";

/**
 * Mercado Pago Checkout Pro (API REST, sin SDK).
 *   MP_ACCESS_TOKEN      → Credenciales de producción (APP_USR-...) o prueba (TEST-...)
 *   MP_WEBHOOK_SECRET    → (opcional) "Clave secreta" de Webhooks para validar firma
 */
const API = "https://api.mercadopago.com";

export function mpConfigured(): boolean {
  return Boolean(process.env.MP_ACCESS_TOKEN);
}

function headers(extra?: Record<string, string>) {
  return {
    Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

export async function createPreference(opts: {
  webOrderId: string;
  code: string;
  total: number;
  phone: string;
  returnUrl: string;
  notificationUrl: string | null;
  /** Hasta cuándo se puede pagar (el mismo límite que el pedido). */
  expiresAt: Date;
}): Promise<{ id: string; initPoint: string }> {
  const expires = opts.expiresAt.toISOString();
  const body: Record<string, unknown> = {
    items: [
      {
        id: opts.code,
        title: `Pedido Dogos El Alex ${opts.code}`,
        quantity: 1,
        unit_price: opts.total,
        currency_id: "MXN",
      },
    ],
    external_reference: opts.webOrderId,
    back_urls: { success: opts.returnUrl, failure: opts.returnUrl, pending: opts.returnUrl },
    auto_return: "approved",
    binary_mode: true, // sólo aprobado / rechazado (sin "pendiente")
    payment_methods: {
      excluded_payment_types: [{ id: "ticket" }, { id: "atm" }, { id: "bank_transfer" }],
      installments: 1,
    },
    statement_descriptor: "DOGOS EL ALEX",
    expires: true,
    expiration_date_to: expires,
    metadata: { web_order_id: opts.webOrderId, code: opts.code },
  };
  if (opts.notificationUrl) body.notification_url = opts.notificationUrl;

  const res = await fetch(`${API}/checkout/preferences`, {
    method: "POST",
    headers: headers({ "X-Idempotency-Key": `pref-${opts.webOrderId}-${Math.floor(Date.now() / 60000)}` }),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    console.error("MP preference error", res.status, await res.text());
    throw new Error("No se pudo iniciar el pago con Mercado Pago.");
  }
  const data = await res.json();
  const sandbox = (process.env.MP_ACCESS_TOKEN || "").startsWith("TEST-");
  return { id: data.id, initPoint: sandbox ? data.sandbox_init_point ?? data.init_point : data.init_point };
}

export interface MpPayment {
  id: number;
  status: string;
  transaction_amount: number;
  currency_id: string;
  external_reference: string | null;
}

export async function getPayment(id: string): Promise<MpPayment | null> {
  const res = await fetch(`${API}/v1/payments/${encodeURIComponent(id)}`, { headers: headers(), cache: "no-store" });
  // Error temporal de MP → lanzamos para responder 500 y que MP reintente la notificación
  if (res.status === 429 || res.status >= 500) throw new Error(`Mercado Pago respondió ${res.status}`);
  if (!res.ok) return null;
  return res.json();
}

/** Deja de aceptar pagos en una preferencia (al cancelar o vencer el pedido). */
export async function expirePreference(id: string): Promise<void> {
  const res = await fetch(`${API}/checkout/preferences/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify({ expires: true, expiration_date_to: new Date().toISOString() }),
  });
  if (!res.ok) console.error("MP expire preference", res.status, await res.text().catch(() => ""));
}

export async function findApprovedPayment(externalReference: string): Promise<MpPayment | null> {
  const url = `${API}/v1/payments/search?external_reference=${encodeURIComponent(externalReference)}&sort=date_created&criteria=desc`;
  const res = await fetch(url, { headers: headers(), cache: "no-store" });
  if (!res.ok) return null;
  const data = await res.json();
  return (data.results as MpPayment[] | undefined)?.find((p) => p.status === "approved") ?? null;
}

/**
 * Valida la firma x-signature de Mercado Pago (si hay MP_WEBHOOK_SECRET).
 * Aunque no se configure, el pago SIEMPRE se re-consulta a la API antes
 * de marcarlo pagado, así que un webhook falso no puede marcar pagos.
 */
export function verifyMpSignature(xSignature: string | null, xRequestId: string | null, dataId: string): boolean {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret) return true;
  if (!xSignature) return false;
  const parts = Object.fromEntries(
    xSignature.split(",").map((p) => p.split("=").map((s) => s.trim()) as [string, string]),
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;
  let manifest = `id:${dataId.toLowerCase()};`;
  if (xRequestId) manifest += `request-id:${xRequestId};`;
  manifest += `ts:${ts};`;
  const expected = createHmac("sha256", secret).update(manifest).digest("hex");
  return safeEqual(expected, v1);
}
