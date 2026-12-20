import "server-only";
import { createHmac } from "node:crypto";
import { safeEqual } from "./security";

/**
 * WhatsApp Business Platform (Cloud API de Meta).
 * Lo usamos GRATIS: el cliente nos escribe primero (manda su código) y
 * contestamos con texto libre dentro de la ventana de 24 h.
 *   WHATSAPP_TOKEN            token permanente (usuario del sistema)
 *   WHATSAPP_PHONE_NUMBER_ID  id del número (no es el número)
 *   WHATSAPP_APP_SECRET       secreto de la app (firma del webhook)
 *   WHATSAPP_VERIFY_TOKEN     texto que inventamos para validar el webhook
 *   WHATSAPP_BUSINESS_NUMBER  número del negocio, ej. 526391900932 (para wa.me)
 */
const GRAPH = `https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION || "v25.0"}`;

export function waConfigured(): boolean {
  // WHATSAPP_ENABLED=false mientras el número no esté registrado en la API de Meta
  if (process.env.WHATSAPP_ENABLED === "false") return false;
  return Boolean(
    process.env.WHATSAPP_TOKEN &&
      process.env.WHATSAPP_PHONE_NUMBER_ID &&
      process.env.WHATSAPP_APP_SECRET &&
      process.env.WHATSAPP_VERIFY_TOKEN &&
      businessNumber(),
  );
}

/** Sólo pruebas locales: no llama a Meta, imprime en consola. */
function dryRun(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.WHATSAPP_DRY_RUN === "true";
}

export function businessNumber(): string {
  return (process.env.WHATSAPP_BUSINESS_NUMBER ?? "").replace(/\D/g, "");
}

export function waLink(text: string): string {
  return `https://wa.me/${businessNumber()}?text=${encodeURIComponent(text)}`;
}

/** Firma X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, cuerpo crudo). */
export function verifyWaSignature(raw: string, header: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest("hex");
  return safeEqual(expected, header.slice("sha256=".length));
}

/** A quién mandar: su número (wa_id) o, si usa nombre de usuario, su id de usuario. */
export interface WaTarget {
  waId?: string | null;
  userId?: string | null;
}
export type WaSendResult = { ok: true; id: string } | { ok: false; error: string; unknown?: boolean };

/** Envío genérico a la Cloud API. Regresa el id del mensaje para seguir su estado. */
export async function waSend(target: WaTarget, payload: Record<string, unknown>): Promise<WaSendResult> {
  const address = target.waId ? { to: target.waId } : target.userId ? { recipient: target.userId } : null;
  if (!address) return { ok: false, error: "Sin destinatario" };
  if (dryRun()) {
    console.log(`💬 [WHATSAPP DRY RUN] a ${target.waId ?? target.userId}: ${JSON.stringify(payload).slice(0, 300)}`);
    return { ok: true, id: `dryrun.${Date.now()}.${Math.random().toString(36).slice(2, 8)}` };
  }
  if (!waConfigured()) return { ok: false, error: "WhatsApp no está configurado" };
  try {
    const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...address, ...payload }),
      signal: AbortSignal.timeout(10_000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = j?.error?.error_data?.details ?? j?.error?.message ?? `HTTP ${res.status}`;
      console.error("WhatsApp send error", res.status, error);
      return { ok: false, error: String(error) };
    }
    return { ok: true, id: String(j?.messages?.[0]?.id ?? "") };
  } catch (e) {
    console.error("WhatsApp send error", e);
    // Si se agotó el tiempo, el mensaje pudo haber salido: no decir que falló
    const timeout = (e as Error)?.name === "TimeoutError" || (e as Error)?.name === "AbortError";
    return timeout
      ? { ok: false, error: "WhatsApp tardó en responder; puede que sí haya llegado.", unknown: true }
      : { ok: false, error: "Sin conexión con WhatsApp" };
  }
}

/** Texto libre: gratis dentro de las 24 h desde el último mensaje del cliente. */
export const waTextPayload = (body: string) => ({ type: "text", text: { preview_url: false, body } });

/** Botón para que el cliente comparta su número (clientes con nombre de usuario). */
export const waRequestContactPayload = (body: string) => ({
  type: "interactive",
  interactive: { type: "request_contact_info", body: { text: body }, action: { name: "request_contact_info" } },
});

/**
 * Descarga una foto/audio/documento que mandó el cliente (sólo para el back office).
 * Se pasa en "streaming" (sin cargarlo completo en memoria) y respeta Range,
 * que es como el iPhone pide audios y videos.
 */
export async function waFetchMedia(
  mediaId: string,
  range: string | null,
): Promise<{ status: number; body: ReadableStream<Uint8Array> | null; headers: Headers; mime: string; size: number | null } | null> {
  if (!waConfigured() || !/^\d{5,30}$/.test(mediaId)) return null;
  const auth = { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` };
  const meta = await fetch(`${GRAPH}/${mediaId}`, { headers: auth, signal: AbortSignal.timeout(10_000) });
  if (!meta.ok) return null;
  const info = (await meta.json()) as { url?: string; mime_type?: string; file_size?: number };
  // Sólo descargamos de servidores de Meta (nunca de una URL arbitraria)
  let host = "";
  try {
    host = new URL(info.url ?? "").hostname;
  } catch {}
  if (!host || !(host.endsWith(".fbcdn.net") || host.endsWith(".whatsapp.net") || host.endsWith(".facebook.com"))) return null;
  const file = await fetch(info.url!, {
    headers: { ...auth, ...(range && /^bytes=\d*-\d*$/.test(range) ? { Range: range } : {}) },
    signal: AbortSignal.timeout(25_000),
  });
  if (!file.ok && file.status !== 206) return null;
  return {
    status: file.status,
    body: file.body,
    headers: file.headers,
    mime: info.mime_type ?? file.headers.get("content-type") ?? "application/octet-stream",
    size: typeof info.file_size === "number" ? info.file_size : null,
  };
}

/** Busca un código tipo "DEA-7K2P9Q" dentro del mensaje del cliente. */
export function extractCode(text: string): string | null {
  const m = text.match(/\bDEA-([A-HJ-NP-Z2-9]{6})\b/);
  return m ? `DEA-${m[1]}` : null;
}
