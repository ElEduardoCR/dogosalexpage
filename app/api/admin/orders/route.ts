import type { NextRequest } from "next/server";
import { listBackofficeOrders } from "@/lib/server/orders";
import { unreadTotal } from "@/lib/server/inbox";
import { fail, handleError, isAdmin, ok } from "@/lib/server/http";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  try {
    // El contador de mensajes nunca debe tumbar la lista de pedidos
    const [orders, unreadMessages] = await Promise.all([
      listBackofficeOrders(),
      unreadTotal().catch((e) => {
        console.error("unreadTotal", e);
        return null;
      }),
    ]);
    return ok({ orders, unreadMessages });
  } catch (e) {
    return handleError(e);
  }
}
