import type { NextRequest } from "next/server";
import { getTracking } from "@/lib/server/orders";
import { fail, handleError, ok } from "@/lib/server/http";

export const runtime = "nodejs";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const t = await getTracking(token);
    if (!t) return fail("Pedido no encontrado.", 404, "NOT_FOUND");
    return ok(t);
  } catch (e) {
    return handleError(e);
  }
}
