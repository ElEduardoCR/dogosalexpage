import type { NextRequest } from "next/server";
import { getOrderForPayment, getTracking, markPaid } from "@/lib/server/orders";
import { findApprovedPayment, getPayment, mpConfigured } from "@/lib/server/payments/mercadopago";
import { stripe, stripeConfigured } from "@/lib/server/payments/stripe";
import { fail, handleError, ok, readJson } from "@/lib/server/http";

export const runtime = "nodejs";

/**
 * Confirmación al regresar del pago (por si el webhook tarda o no llega,
 * p. ej. en local). Siempre verifica contra el proveedor.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await readJson<{ token?: string; provider?: string; paymentId?: string }>(req);
    const w = await getOrderForPayment(body?.token ?? "");
    if (!w) return fail("Pedido no encontrado.", 404, "NOT_FOUND");

    if (w.payment_status !== "paid" && w.payment_method === "online") {
      if (body?.provider === "mercadopago" && mpConfigured()) {
        const p = body.paymentId ? await getPayment(body.paymentId) : await findApprovedPayment(w.id);
        if (p && p.status === "approved" && p.external_reference === w.id && p.currency_id === "MXN") {
          await markPaid(w.id, "mercadopago", String(p.id), Number(p.transaction_amount));
        }
      } else if (body?.provider === "stripe" && stripeConfigured() && w.payment_provider_ref?.startsWith("pi_")) {
        const pi = await stripe().paymentIntents.retrieve(w.payment_provider_ref);
        if (pi.status === "succeeded" && pi.currency === "mxn" && pi.metadata?.web_order_id === w.id) {
          await markPaid(w.id, "stripe", pi.id, pi.amount_received / 100);
        }
      }
    }
    return ok(await getTracking(w.tracking_token));
  } catch (e) {
    return handleError(e);
  }
}
