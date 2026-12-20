import type { NextRequest } from "next/server";
import { assertPayable, getOrderForPayment, paymentDeadline, setPaymentRef } from "@/lib/server/orders";
import { createPreference, mpConfigured } from "@/lib/server/payments/mercadopago";
import { baseUrl, fail, handleError, ok, readJson } from "@/lib/server/http";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    if (!mpConfigured()) return fail("Mercado Pago no está disponible.", 503, "NOT_CONFIGURED");
    const body = await readJson<{ token?: string }>(req);
    const w = await getOrderForPayment(body?.token ?? "");
    if (!w) return fail("Pedido no encontrado.", 404, "NOT_FOUND");
    await assertPayable(w);
    const base = baseUrl(req);
    const pref = await createPreference({
      webOrderId: w.id,
      code: w.public_code,
      total: Number(w.total),
      phone: w.customer_phone,
      returnUrl: `${base}/pedido/${w.tracking_token}?pago=mp`,
      notificationUrl: base.startsWith("https://") ? `${base}/api/payments/mercadopago/webhook` : null,
      expiresAt: paymentDeadline(w.created_at),
    });
    await setPaymentRef(w.id, "mercadopago", pref.id);
    return ok({ url: pref.initPoint });
  } catch (e) {
    return handleError(e);
  }
}
