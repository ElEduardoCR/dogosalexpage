import type { NextRequest } from "next/server";
import { activeOrderIds } from "@/lib/server/orders";
import { lastHumanInboundAt, unreadTotal } from "@/lib/server/inbox";
import { fail, handleError, isAdmin, ok } from "@/lib/server/http";

export const runtime = "nodejs";

/** Para los avisos (sonido) en cualquier pantalla del back office. */
export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  try {
    const [orders, lastInbound, unread] = await Promise.all([
      activeOrderIds(),
      lastHumanInboundAt().catch(() => null),
      unreadTotal().catch(() => null),
    ]);
    return ok({ orders, lastInbound, unread });
  } catch (e) {
    return handleError(e);
  }
}
