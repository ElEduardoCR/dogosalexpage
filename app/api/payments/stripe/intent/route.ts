import type { NextRequest } from "next/server";
import { getOrderForPayment, setPaymentRef } from "@/lib/server/orders";
import { getOrCreateIntent, stripeConfigured } from "@/lib/server/payments/stripe";
import { fail, handleError, ok, readJson } from "@/lib/server/http";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    if (!stripeConfigured()) return fail("Apple Pay / Google Pay no están disponibles.", 503, "NOT_CONFIGURED");
    const body = await readJson<{ token?: string }>(req);
    const w = await getOrderForPayment(body?.token ?? "");
    if (!w) return fail("Pedido no encontrado.", 404, "NOT_FOUND");
    if (w.payment_method !== "online" || w.payment_status === "paid" || w.status !== "awaiting_payment") {
      return fail("Este pedido ya no necesita pago.", 409, "INVALID_STATE");
    }
    const pi = await getOrCreateIntent({
      webOrderId: w.id,
      code: w.public_code,
      total: Number(w.total),
      existingRef: w.payment_provider === "stripe" ? w.payment_provider_ref : null,
    });
    await setPaymentRef(w.id, "stripe", pi.id);
    return ok({ clientSecret: pi.client_secret });
  } catch (e) {
    return handleError(e);
  }
}
