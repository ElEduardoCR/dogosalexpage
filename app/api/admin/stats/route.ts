import type { NextRequest } from "next/server";
import { getStats } from "@/lib/server/stats";
import { fail, handleError, isAdmin, ok } from "@/lib/server/http";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  try {
    return ok(await getStats());
  } catch (e) {
    return handleError(e);
  }
}
