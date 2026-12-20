import "server-only";
import type { PoolClient } from "pg";
import { db } from "./db";
import { extractCode, waRequestContactPayload, waSend, waTextPayload, type WaTarget } from "./whatsapp";

/**
 * Bandeja de WhatsApp del back office.
 * El número del negocio vive en la API de Meta (ya no en la app), así que aquí
 * se guarda TODO lo que escriben los clientes y lo que les contestamos.
 *
 * Regla de WhatsApp: el texto libre sólo se puede mandar dentro de las 24 h
 * desde el último mensaje del cliente (y así es gratis). Fuera de esa ventana
 * habría que usar plantillas de pago, que no usamos.
 */
export const REPLY_WINDOW_HOURS = 24;
const MAX_TEXT = 4096;

/** Mensaje entrante tal como lo manda Meta (sólo lo que usamos). */
export interface RawWaMessage {
  id?: string;
  from?: string;
  from_user_id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { id?: string; mime_type?: string; caption?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
  video?: { id?: string; mime_type?: string; caption?: string };
  document?: { id?: string; mime_type?: string; caption?: string; filename?: string };
  sticker?: { id?: string; mime_type?: string };
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[];
  reaction?: { message_id?: string; emoji?: string };
}

interface Parsed {
  type: string;
  body: string | null;
  mediaId: string | null;
  mediaMime: string | null;
  meta: Record<string, unknown> | null;
  preview: string;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Convierte cualquier tipo de mensaje de WhatsApp en algo que la bandeja sepa mostrar. */
export function parseInbound(m: RawWaMessage): Parsed {
  const t = m.type ?? "unsupported";
  const media = (x?: { id?: string; mime_type?: string }) => ({ mediaId: x?.id ?? null, mediaMime: x?.mime_type ?? null });
  switch (t) {
    case "text": {
      const body = m.text?.body ?? "";
      return { type: t, body, mediaId: null, mediaMime: null, meta: extractCode(body) ? { kind: "verify" } : null, preview: clip(body, 80) };
    }
    case "button":
    case "interactive": {
      const body = m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "(respuesta)";
      return { type: "interactive", body, mediaId: null, mediaMime: null, meta: null, preview: clip(body, 80) };
    }
    case "image":
      return { type: t, body: m.image?.caption ?? null, ...media(m.image), meta: null, preview: "📷 Foto" };
    case "sticker":
      return { type: t, body: null, ...media(m.sticker), meta: null, preview: "Sticker" };
    case "audio":
      return { type: t, body: null, ...media(m.audio), meta: null, preview: "🎤 Audio" };
    case "video":
      return { type: t, body: m.video?.caption ?? null, ...media(m.video), meta: null, preview: "🎥 Video" };
    case "document":
      return {
        type: t,
        body: m.document?.caption ?? null,
        ...media(m.document),
        meta: { filename: m.document?.filename ?? "archivo" },
        preview: `📄 ${m.document?.filename ?? "Documento"}`,
      };
    case "location": {
      const l = m.location ?? {};
      return {
        type: t,
        body: [l.name, l.address].filter(Boolean).join(" · ") || null,
        mediaId: null,
        mediaMime: null,
        meta: { lat: l.latitude, lng: l.longitude },
        preview: "📍 Ubicación",
      };
    }
    case "contacts": {
      const c = (m.contacts ?? []).map((x) => ({ name: x.name?.formatted_name ?? "", phones: (x.phones ?? []).map((p) => p.phone ?? "") }));
      return { type: t, body: c.map((x) => `${x.name} ${x.phones.join(", ")}`.trim()).join("\n") || null, mediaId: null, mediaMime: null, meta: { contacts: c }, preview: "👤 Contacto" };
    }
    case "reaction":
      return { type: t, body: m.reaction?.emoji ?? null, mediaId: null, mediaMime: null, meta: null, preview: `Reaccionó ${m.reaction?.emoji ?? ""}`.trim() };
    default:
      return { type: "unsupported", body: null, mediaId: null, mediaMime: null, meta: { original: t }, preview: "(mensaje no compatible)" };
  }
}

/** Busca (o crea) la conversación de un contacto. */
async function threadFor(
  c: PoolClient | ReturnType<typeof db>,
  who: { waId: string | null; userId: string | null; phone: string | null; name: string | null },
): Promise<string> {
  if (who.userId) {
    const { rows } = await c.query(`select id from web_wa_threads where user_id = $1 order by created_at limit 1`, [who.userId]);
    if (rows[0]) {
      await c.query(
        `update web_wa_threads set wa_id = coalesce($2, wa_id), phone = coalesce($3, phone), name = coalesce($4, name), updated_at = now() where id = $1`,
        [rows[0].id, who.waId, who.phone, who.name],
      );
      return rows[0].id;
    }
  }
  if (who.waId) {
    // El mismo cliente pudo empezar sin número (nombre de usuario): reusar esa conversación
    const { rows } = await c.query(`select id from web_wa_threads where wa_id = $1 order by created_at limit 1`, [who.waId]);
    if (rows[0]) {
      await c.query(
        `update web_wa_threads set user_id = coalesce(user_id, $2), phone = coalesce($3, phone), name = coalesce($4, name), updated_at = now() where id = $1`,
        [rows[0].id, who.userId, who.phone, who.name],
      );
      return rows[0].id;
    }
  }
  const key = who.waId ? `wa:${who.waId}` : `u:${who.userId}`;
  const { rows } = await c.query(
    `insert into web_wa_threads (contact_key, wa_id, user_id, phone, name)
     values ($1, $2, $3, $4, $5)
     on conflict (contact_key) do update set
       user_id = coalesce(excluded.user_id, web_wa_threads.user_id),
       phone = coalesce(excluded.phone, web_wa_threads.phone),
       name = coalesce(excluded.name, web_wa_threads.name),
       updated_at = now()
     returning id`,
    [key, who.waId, who.userId, who.phone, who.name],
  );
  return rows[0].id;
}

const tenDigits = (waId: string | null) => {
  const d = (waId ?? "").replace(/\D/g, "");
  return /^521?\d{10}$/.test(d) ? d.slice(-10) : null;
};

/** Guarda un mensaje del cliente. Idempotente: Meta puede mandar el mismo mensaje varias veces. */
export async function recordInbound(m: RawWaMessage, profileName: string | null): Promise<void> {
  const waId = m.from ?? null;
  const userId = m.from_user_id ?? null;
  if (!waId && !userId) return;
  const p = parseInbound(m);
  const at = m.timestamp && /^\d+$/.test(m.timestamp) ? new Date(Number(m.timestamp) * 1000) : new Date();
  const pool = db();
  const client = await pool.connect();
  try {
    await client.query("begin");
    const threadId = await threadFor(client, { waId, userId, phone: tenDigits(waId), name: profileName?.slice(0, 80) ?? null });
    const ins = await client.query(
      `insert into web_wa_inbox (thread_id, direction, wa_message_id, type, body, media_id, media_mime, meta, created_at)
       values ($1, 'in', $2, $3, $4, $5, $6, $7::jsonb, $8)
       on conflict (wa_message_id) do nothing returning id`,
      [threadId, m.id ?? null, p.type, p.body, p.mediaId, p.mediaMime, p.meta ? JSON.stringify(p.meta) : null, at],
    );
    if (ins.rowCount) {
      await client.query(
        `update web_wa_threads set
           last_preview = case when $2 >= last_message_at then $3 else last_preview end,
           last_message_at = greatest(last_message_at, $2),
           last_inbound_at = greatest(coalesce(last_inbound_at, $2), $2),
           unread_count = unread_count + case when $4 then 0 else 1 end,
           updated_at = now()
         where id = $1`,
        // Reacciones y confirmaciones de pedido (las atiende el sistema) no cuentan como pendientes
        [threadId, at, p.preview, p.type === "reaction" || p.meta?.kind === "verify"],
      );
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 9 };

/** Estado de los mensajes que mandamos (enviado / entregado / leído / falló). */
export async function recordStatus(s: { id?: string; status?: string; errors?: { title?: string; message?: string; error_data?: { details?: string } }[] }) {
  if (!s.id || !s.status || !(s.status in STATUS_RANK)) return;
  const err = s.errors?.[0];
  await db().query(
    `update web_wa_inbox set status = $2, error = coalesce($3, error)
      where wa_message_id = $1 and direction = 'out'
        and coalesce(status, '') <> 'failed'
        and (case status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 0 end) < $4`,
    [s.id, s.status, err ? (err.error_data?.details ?? err.message ?? err.title ?? "Error") : null, STATUS_RANK[s.status]],
  );
}

/**
 * Manda un texto y lo registra en la bandeja (lo ve el negocio).
 * automatic = avisos o respuestas del sistema (no escritos por una persona).
 */
export async function sendText(
  target: WaTarget,
  body: string,
  opts: { automatic?: boolean; sentBy?: string; name?: string | null; clientRef?: string | null } = {},
): Promise<{ ok: boolean; error?: string; unknown?: boolean; duplicate?: boolean }> {
  return sendAndRecord(target, waTextPayload(body.slice(0, MAX_TEXT)), "text", body.slice(0, MAX_TEXT), opts);
}

export async function sendRequestContact(target: WaTarget, body: string) {
  return sendAndRecord(target, waRequestContactPayload(body), "interactive", `${body}\n[Botón: Compartir mi número]`, { automatic: true });
}

/**
 * Primero se guarda el mensaje como "enviando" y luego se manda: así nunca se pierde
 * el registro de algo que sí le llegó al cliente, y un reintento con el mismo
 * clientRef no lo manda dos veces.
 */
async function sendAndRecord(
  target: WaTarget,
  payload: Record<string, unknown>,
  type: string,
  body: string,
  opts: { automatic?: boolean; sentBy?: string; name?: string | null; clientRef?: string | null },
): Promise<{ ok: boolean; error?: string; unknown?: boolean; duplicate?: boolean }> {
  const pool = db();
  let rowId: string | null = null;
  try {
    const threadId = await threadFor(pool, {
      waId: target.waId ?? null,
      userId: target.userId ?? null,
      phone: tenDigits(target.waId ?? null),
      name: opts.name ?? null,
    });
    const ins = await pool.query(
      `insert into web_wa_inbox (thread_id, direction, type, body, status, automatic, sent_by, client_ref)
       values ($1, 'out', $2, $3, 'pending', $4, $5, $6)
       on conflict (client_ref) where client_ref is not null do nothing
       returning id`,
      [threadId, type, body, Boolean(opts.automatic), opts.sentBy ?? null, opts.clientRef ?? null],
    );
    if (!ins.rows[0]) return { ok: true, duplicate: true }; // ya se había mandado (reintento del navegador)
    rowId = ins.rows[0].id;
    await pool.query(`update web_wa_threads set last_message_at = now(), last_preview = $2, updated_at = now() where id = $1`, [
      threadId,
      clip(`${opts.automatic ? "🤖" : "Tú:"} ${body}`, 80),
    ]);
  } catch (e) {
    console.error("inbox: no se pudo registrar el mensaje", e);
    // Un aviso automático sí se manda aunque no se pueda registrar; una respuesta escrita no
    if (!opts.automatic) return { ok: false, error: "No se pudo guardar el mensaje. Intenta de nuevo." };
  }

  const r = await waSend(target, payload);
  if (rowId) {
    await pool
      .query(`update web_wa_inbox set wa_message_id = $2, status = $3, error = $4 where id = $1`, [
        rowId,
        r.ok ? r.id || null : null,
        r.ok ? "sent" : r.unknown ? "unknown" : "failed",
        r.ok ? null : r.error,
      ])
      .catch((e) => console.error("inbox: no se pudo actualizar el estado", e));
  }
  return r.ok ? { ok: true } : { ok: false, error: r.error, unknown: r.unknown };
}

/** Marca de tiempo del último mensaje escrito por un cliente (para avisar en el tablero). */
export async function lastHumanInboundAt(): Promise<string | null> {
  const { rows } = await db().query(
    `select max(created_at) as at from web_wa_inbox
      where direction = 'in' and type <> 'reaction' and coalesce(meta->>'kind', '') <> 'verify'`,
  );
  return rows[0]?.at ? new Date(rows[0].at).toISOString() : null;
}

// ─────────────────────────── Back office ───────────────────────────

export interface ThreadSummary {
  id: string;
  name: string | null;
  phone: string | null;
  waId: string | null;
  lastMessageAt: string;
  lastPreview: string | null;
  unread: number;
  canReply: boolean;
  customerName: string | null;
}

const toSummary = (r: Record<string, unknown>): ThreadSummary => ({
  id: r.id as string,
  name: (r.name as string) ?? null,
  phone: (r.phone as string) ?? null,
  waId: (r.wa_id as string) ?? null,
  lastMessageAt: new Date(r.last_message_at as string).toISOString(),
  lastPreview: (r.last_preview as string) ?? null,
  unread: Number(r.unread_count ?? 0),
  canReply: Boolean(r.can_reply),
  customerName: (r.customer_name as string) ?? null,
});

const SUMMARY_SQL = `
  select t.*, c.name as customer_name,
         t.last_inbound_at is not null and t.last_inbound_at > now() - make_interval(hours => ${REPLY_WINDOW_HOURS}) as can_reply
    from web_wa_threads t left join web_customers c on c.phone = t.phone`;

export async function listThreads(q = ""): Promise<{ threads: ThreadSummary[]; unread: number }> {
  const term = q.trim().replace(/[%_\\]/g, "").slice(0, 40);
  const digits = term.replace(/\D/g, "");
  const { rows } = await db().query(
    `${SUMMARY_SQL}
      where ($1 = ''
             or t.name ilike '%' || $1 || '%' or c.name ilike '%' || $1 || '%'
             or ($2 <> '' and (t.phone like '%' || $2 || '%' or t.wa_id like '%' || $2 || '%')))
      order by t.last_message_at desc limit 150`,
    [term, digits.length >= 3 ? digits : ""],
  );
  return { threads: rows.map(toSummary), unread: await unreadTotal() };
}

export async function unreadTotal(): Promise<number> {
  const { rows } = await db().query(`select coalesce(sum(unread_count), 0)::int as n from web_wa_threads`);
  return rows[0].n;
}

export interface InboxMessage {
  id: string;
  direction: "in" | "out";
  type: string;
  body: string | null;
  mediaId: string | null;
  mediaMime: string | null;
  meta: Record<string, unknown> | null;
  status: string | null;
  error: string | null;
  automatic: boolean;
  sentBy: string | null;
  createdAt: string;
}

export async function getThread(id: string, markRead: boolean) {
  const t = await db().query(`${SUMMARY_SQL} where t.id = $1`, [id]);
  if (!t.rows[0]) return null;
  if (markRead && t.rows[0].unread_count > 0) {
    await db().query(`update web_wa_threads set unread_count = 0 where id = $1`, [id]);
  }
  const { rows } = await db().query(
    `select * from (select * from web_wa_inbox where thread_id = $1 order by created_at desc limit 200) x order by created_at`,
    [id],
  );
  return {
    thread: { ...toSummary(t.rows[0]), unread: markRead ? 0 : Number(t.rows[0].unread_count) },
    messages: rows.map(
      (m): InboxMessage => ({
        id: m.id,
        direction: m.direction,
        type: m.type,
        body: m.body,
        mediaId: m.media_id,
        mediaMime: m.media_mime,
        meta: m.meta,
        status: m.status,
        error: m.error,
        automatic: m.automatic,
        sentBy: m.sent_by,
        createdAt: new Date(m.created_at).toISOString(),
      }),
    ),
  };
}

export class InboxError extends Error {
  constructor(message: string, public status = 400, public code = "BAD_REQUEST") {
    super(message);
  }
}

/** El negocio contesta desde el back office. */
export async function replyToThread(id: string, text: string, clientRef: string | null): Promise<void> {
  const body = text.replace(/\r\n/g, "\n").trim();
  if (!body) throw new InboxError("Escribe un mensaje.");
  if (body.length > MAX_TEXT) throw new InboxError("El mensaje es demasiado largo.");
  const { rows } = await db().query(
    `select wa_id, user_id,
            last_inbound_at is not null and last_inbound_at > now() - make_interval(hours => ${REPLY_WINDOW_HOURS}) as can_reply
       from web_wa_threads where id = $1`,
    [id],
  );
  const t = rows[0];
  if (!t) throw new InboxError("Conversación no encontrada.", 404, "NOT_FOUND");
  if (!t.can_reply) {
    throw new InboxError(
      "Pasaron más de 24 h desde el último mensaje del cliente. WhatsApp sólo deja contestar cuando el cliente vuelve a escribir.",
      409,
      "WINDOW_CLOSED",
    );
  }
  const r = await sendText({ waId: t.wa_id, userId: t.user_id }, body, { sentBy: "Back office", clientRef });
  if (!r.ok && r.unknown) throw new InboxError(r.error ?? "No sabemos si llegó.", 504, "SEND_UNKNOWN");
  if (!r.ok) throw new InboxError(`WhatsApp no aceptó el mensaje: ${r.error ?? "error"}`, 502, "SEND_FAILED");
}

/** ¿Este media_id pertenece a un mensaje que recibimos? (para no servir archivos ajenos) */
export async function isKnownMedia(mediaId: string): Promise<string | null> {
  const { rows } = await db().query(`select media_mime from web_wa_inbox where media_id = $1 limit 1`, [mediaId]);
  return rows[0] ? (rows[0].media_mime ?? "application/octet-stream") : null;
}
