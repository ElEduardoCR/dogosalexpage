import type { NextRequest } from "next/server";
import { getOrderForPayment, setPaymentRef } from "@/lib/server/orders";
import { createPreference, mpConfigured } from "@/lib/server/payments/mercadopago";
import { baseUrl, fail, handleError, ok, readJson } from "@/lib/server/http";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    if (!mpConfigured()) return fail("Mercado Pago no está disponible.", 503, "NOT_CONFIGURED");
    const body = await readJson<{ token?: string }>(req);
    const w = await getOrderForPayment(body?.token ?? "");
    if (!w) return fail("Pedido no encontrado.", 404, "NOT_FOUND");
    if (w.payment_method !== "online" || w.payment_status === "paid" || w.status !== "awaiting_payment") {
      return fail("Este pedido ya no necesita pago.", 409, "INVALID_STATE");
    }
    const base = baseUrl(req);
    const pref = await createPreference({
      webOrderId: w.id,
      code: w.public_code,
      total: Number(w.total),
      phone: w.customer_phone,
      returnUrl: `${base}/pedido/${w.tracking_token}?pago=mp`,
      notificationUrl: base.startsWith("https://") ? `${base}/api/payments/mercadopago/webhook` : null,
    });
    await setPaymentRef(w.id, "mercadopago", pref.id);
    return ok({ url: pref.initPoint });
  } catch (e) {
    return handleError(e);
  }
}
