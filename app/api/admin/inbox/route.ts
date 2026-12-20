import type { NextRequest } from "next/server";
import { listThreads } from "@/lib/server/inbox";
import { fail, handleError, isAdmin, ok } from "@/lib/server/http";

export const runtime = "nodejs";

/** Conversaciones de WhatsApp (más recientes primero). */
export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  try {
    return ok(await listThreads(new URL(req.url).searchParams.get("q") ?? ""));
  } catch (e) {
    return handleError(e);
  }
}
