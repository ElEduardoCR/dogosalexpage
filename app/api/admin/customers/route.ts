import type { NextRequest } from "next/server";
import { listCustomers } from "@/lib/server/orders";
import { fail, handleError, isAdmin, ok } from "@/lib/server/http";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  try {
    const q = new URL(req.url).searchParams.get("q") ?? "";
    return ok({ customers: await listCustomers(q.slice(0, 40)) });
  } catch (e) {
    return handleError(e);
  }
}
