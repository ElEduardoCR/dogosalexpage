import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { logPaymentEvent, markPaid } from "@/lib/server/orders";
import { getPayment, mpConfigured, verifyMpSignature } from "@/lib/server/payments/mercadopago";

export const runtime = "nodejs";

/**
 * Notificaciones de Mercado Pago. Nunca confiamos en el cuerpo: re-consultamos
 * el pago a la API y verificamos monto + external_reference antes de marcar pagado.
 */
export async function POST(req: NextRequest) {
  if (!mpConfigured()) return new NextResponse(null, { status: 200 });
  const url = new URL(req.url);
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {}
  const type = (body.type as string) ?? url.searchParams.get("type") ?? url.searchParams.get("topic");
  const dataId =
    ((body.data as { id?: string | number } | undefined)?.id?.toString()) ??
    url.searchParams.get("data.id") ??
    url.searchParams.get("id");

  if (type !== "payment" || !dataId) return new NextResponse(null, { status: 200 });

  if (!verifyMpSignature(req.headers.get("x-signature"), req.headers.get("x-request-id"), dataId)) {
    // Sin escribir en la base: cualquiera puede llamar a esta URL.
    console.warn("MP webhook: firma inválida", dataId);
    return new NextResponse(null, { status: 401 });
  }

  try {
    const p = await getPayment(dataId);
    await logPaymentEvent(p?.external_reference ?? null, "mercadopago", `payment.${p?.status ?? "unknown"}`, p);
    if (p && p.status === "approved" && p.external_reference && p.currency_id === "MXN") {
      await markPaid(p.external_reference, "mercadopago", String(p.id), Number(p.transaction_amount));
    }
  } catch (e) {
    console.error("MP webhook error", e);
    return new NextResponse(null, { status: 500 }); // MP reintenta
  }
  return new NextResponse(null, { status: 200 });
}
