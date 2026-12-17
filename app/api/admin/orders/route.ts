import type { NextRequest } from "next/server";
import { listBackofficeOrders } from "@/lib/server/orders";
import { fail, handleError, isAdmin, ok } from "@/lib/server/http";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  try {
    return ok({ orders: await listBackofficeOrders() });
  } catch (e) {
    return handleError(e);
  }
}
