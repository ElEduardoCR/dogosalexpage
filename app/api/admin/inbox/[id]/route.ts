import type { NextRequest } from "next/server";
import { getThread, replyToThread } from "@/lib/server/inbox";
import { fail, handleError, isAdmin, ok, readJson } from "@/lib/server/http";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mensajes de una conversación. ?read=1 la marca como leída. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  const { id } = await params;
  if (!UUID.test(id)) return fail("Conversación inválida.");
  try {
    const t = await getThread(id, new URL(req.url).searchParams.get("read") === "1");
    if (!t) return fail("Conversación no encontrada.", 404, "NOT_FOUND");
    return ok(t);
  } catch (e) {
    return handleError(e);
  }
}

/** Contestar desde el back office (sólo dentro de las 24 h de WhatsApp). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  const { id } = await params;
  if (!UUID.test(id)) return fail("Conversación inválida.");
  try {
    const body = await readJson<{ text?: string; ref?: string }>(req);
    const ref = typeof body?.ref === "string" && UUID.test(body.ref) ? body.ref : null;
    await replyToThread(id, typeof body?.text === "string" ? body.text : "", ref);
    // Ya se mandó: si leer la conversación falla, igual es éxito (la siguiente consulta la trae)
    return ok(await getThread(id, false).catch(() => ({ sent: true })));
  } catch (e) {
    return handleError(e);
  }
}
