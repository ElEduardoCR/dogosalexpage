import type { NextRequest } from "next/server";
import { assertPayable, getOrderForPayment, getTracking, markPaid, mockPaymentsEnabled } from "@/lib/server/orders";
import { fail, handleError, ok, readJson } from "@/lib/server/http";

export const runtime = "nodejs";

/** SÓLO desarrollo (PAYMENTS_MOCK=true y NODE_ENV≠production): simula un pago aprobado. */
export async function POST(req: NextRequest) {
  if (!mockPaymentsEnabled()) return fail("No disponible.", 404, "NOT_FOUND");
  try {
    const body = await readJson<{ token?: string }>(req);
    const w = await getOrderForPayment(body?.token ?? "");
    if (!w) return fail("Pedido no encontrado.", 404, "NOT_FOUND");
    await assertPayable(w);
    await markPaid(w.id, "mock", `mock-${Date.now()}`, Number(w.total));
    return ok(await getTracking(w.tracking_token));
  } catch (e) {
    return handleError(e);
  }
}
