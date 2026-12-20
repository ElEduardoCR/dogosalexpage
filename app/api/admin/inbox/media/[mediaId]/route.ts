import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { isKnownMedia } from "@/lib/server/inbox";
import { waFetchMedia } from "@/lib/server/whatsapp";
import { fail, handleError, isAdmin } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;

// Lo que el navegador puede mostrar directo; lo demás se descarga (nunca se abre como página)
const INLINE = /^(image\/(jpeg|png|webp|gif)|audio\/|video\/)/;

/** Fotos, audios y documentos que mandó el cliente (se piden a Meta con el token, nunca públicos). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ mediaId: string }> }) {
  if (!isAdmin(req)) return fail("No autorizado.", 401, "UNAUTHORIZED");
  const { mediaId } = await params;
  if (!/^\d{5,30}$/.test(mediaId)) return fail("Archivo inválido.");
  try {
    if (!(await isKnownMedia(mediaId))) return fail("Archivo no encontrado.", 404, "NOT_FOUND");
    const f = await waFetchMedia(mediaId, req.headers.get("range"));
    if (!f?.body) return fail("WhatsApp ya no tiene este archivo (se guardan 30 días).", 404, "NOT_FOUND");
    const mime = f.mime.split(";")[0].trim().toLowerCase();
    const headers: Record<string, string> = {
      "Content-Type": f.mime,
      // datos de clientes: no dejarlos guardados en el navegador
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Content-Disposition": INLINE.test(mime) ? "inline" : "attachment",
      "Accept-Ranges": "bytes",
    };
    for (const h of ["content-length", "content-range"]) {
      const v = f.headers.get(h);
      if (v) headers[h] = v;
    }
    // Se pasa en streaming (sin límite de 4.5 MB de Vercel para respuestas armadas en memoria)
    return new NextResponse(f.body, { status: f.status === 206 ? 206 : 200, headers });
  } catch (e) {
    return handleError(e);
  }
}
