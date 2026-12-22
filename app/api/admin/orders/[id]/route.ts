import type { NextRequest } from "next/server";
import { cancelUnpaid, markDelivered, sendToKitchen, startRoute } from "@/lib/server/orders";
import { fail, handleError, isAdmin, ok, readJson } from "@/lib/server/http";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  const { id } = await params;
  if (!UUID.test(id)) return fail("Pedido inválido.", 400);
  const body = await readJson<{ action?: string; collectionMethod?: string }>(req);
  try {
    switch (body?.action) {
      case "start_route":
        await startRoute(id);
        break;
      case "delivered":
        if (body.collectionMethod !== undefined && body.collectionMethod !== "cash" && body.collectionMethod !== "card") {
          return fail("Método de cobro inválido.", 400);
        }
        await markDelivered(id, body.collectionMethod);
        break;
      case "cancel":
        await cancelUnpaid(id);
        break;
      case "send_to_kitchen":
        await sendToKitchen(id);
        break;
      default:
        return fail("Acción inválida.");
    }
    return ok({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
