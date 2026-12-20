import "server-only";
import { db } from "./db";
import { hmac, publicCode } from "./security";
import { getKnownCustomer, type KnownCustomer } from "./otp";
import { extractCode, sendWaRequestContact, sendWaText, waLink } from "./whatsapp";

/**
 * Confirmación de celular por WhatsApp ("reverse OTP"), gratis:
 *  1. La página pide un código (startWaVerification) y abre wa.me con el mensaje ya escrito.
 *  2. El cliente lo envía; el webhook (handleInboundMessage) lo recibe y marca
 *     verificado el número desde el que escribió (WhatsApp ya lo garantiza).
 *  3. La página consulta (checkWaVerification) y recibe la cookie de celular confirmado.
 */
export const WA_CODE_TTL_MIN = 15;
const MAX_PER_HOUR_IP = 15;

const codeHash = (code: string) => hmac(`wa:${code.toUpperCase()}`);

export async function startWaVerification(
  requestedPhone: string,
  ip: string | null,
): Promise<{ ok: true; id: string; code: string; link: string } | { ok: false; error: string }> {
  const pool = db();
  if (ip) {
    const { rows } = await pool.query(
      `select count(*)::int as n from web_wa_verifications where ip = $1 and created_at > now() - interval '1 hour'`,
      [ip],
    );
    if (rows[0].n >= MAX_PER_HOUR_IP) return { ok: false, error: "Demasiados intentos. Intenta más tarde." };
  }
  const code = `DEA-${publicCode(6)}`;
  const { rows } = await pool.query(
    `insert into web_wa_verifications (code_hash, requested_phone, ip, expires_at)
     values ($1, $2, $3, now() + make_interval(mins => $4)) returning id`,
    [codeHash(code), requestedPhone, ip, WA_CODE_TTL_MIN],
  );
  return { ok: true, id: rows[0].id, code, link: waLink(waPrefill(code)) };
}

export const waPrefill = (code: string) => `Hola Dogos El Alex 👋 Confirmo mi número para mi pedido. Código: ${code}`;

export type WaCheck =
  | { status: "pending"; code: string | null; shareContact: boolean }
  | { status: "expired" }
  | { status: "verified"; phone: string; waName: string | null; customer: KnownCustomer | null };

/** wa_id de un celular de México (52 o 521 + 10 dígitos) → 10 dígitos; si no, null. */
function mexicanPhone(waId: string): string | null {
  const d = waId.replace(/\D/g, "");
  return /^521?\d{10}$/.test(d) ? d.slice(-10) : null;
}

export async function checkWaVerification(id: string, code: string | null = null): Promise<WaCheck> {
  const { rows } = await db().query(
    `select verified_phone, wa_name, wa_id, wa_user_id, verified_at, expires_at,
            consumed_at is not null and consumed_at < now() - interval '10 minutes' as stale
       from web_wa_verifications where id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r || r.stale) return { status: "expired" };
  if (r.verified_at && r.verified_phone) {
    await db().query(`update web_wa_verifications set consumed_at = coalesce(consumed_at, now()) where id = $1`, [id]);
    return {
      status: "verified",
      phone: r.verified_phone,
      waName: r.wa_name,
      // Sin número de WhatsApp (cliente con nombre de usuario) no prellenamos datos guardados
      customer: r.wa_id ? await getKnownCustomer(r.verified_phone) : null,
    };
  }
  return new Date(r.expires_at) < new Date() ? { status: "expired" } : { status: "pending", code, shareContact: Boolean(r.wa_user_id) };
}

/**
 * Mensaje entrante de WhatsApp (ya con la firma validada).
 * - Meta reintenta webhooks: deduplicamos por id de mensaje.
 * - Si el cliente usa "nombre de usuario" en WhatsApp, Meta puede NO mandar su
 *   número (sólo un id de usuario). Entonces le pedimos con un botón que comparta
 *   su número y lo comparamos con el que escribió en la página.
 * - Para ahorrar mensajes (Meta regala 1,000 al mes) NO contestamos al confirmar:
 *   la página lo muestra sola. Sólo avisamos si el código venció.
 */
export async function handleInboundMessage(msg: {
  messageId: string | null;
  waId: string | null;
  userId: string | null;
  profileName: string | null;
  text: string;
  sharedPhones?: string[];
}): Promise<void> {
  const pool = db();
  if (msg.messageId) {
    const dup = await pool.query(
      `insert into web_wa_messages (id) values ($1) on conflict (id) do nothing returning id`,
      [msg.messageId],
    );
    if (dup.rowCount === 0) return; // reintento de Meta: ya procesado
  }

  try {
    await processInbound(msg);
  } catch (e) {
    // Que el reintento de Meta sí lo procese
    if (msg.messageId) await pool.query(`delete from web_wa_messages where id = $1`, [msg.messageId]).catch(() => {});
    throw e;
  }
}

async function processInbound(msg: {
  waId: string | null;
  userId: string | null;
  profileName: string | null;
  text: string;
  sharedPhones?: string[];
}): Promise<void> {
  const pool = db();
  const waPhone = msg.waId ? mexicanPhone(msg.waId) : null;
  if (msg.waId && !waPhone) {
    // Número de otro país: no puede confirmar un celular de México
    if (extractCode(msg.text)) await sendWaText(msg.waId, "Sólo podemos confirmar celulares de México (+52).");
    return;
  }
  if (!waPhone && !msg.userId) return;

  // Cualquier mensaje abre/renueva la ventana de 24 h para avisos gratis
  if (waPhone) {
    await pool.query(
      `update web_customers set wa_id = $2, wa_last_inbound_at = now(), updated_at = now() where phone = $1`,
      [waPhone, msg.waId],
    );
  }

  const code = extractCode(msg.text);
  if (!code) {
    // ¿Es la respuesta de un cliente con nombre de usuario al que le pedimos su número?
    if (msg.userId) await finishUsernameVerification(msg, waPhone);
    return; // si no, no contestamos (lo atiende el negocio)
  }

  if (!waPhone) {
    // Cliente con nombre de usuario: Meta no nos dio su número. Ligamos el código a su
    // id de usuario y le pedimos compartir su número con un botón.
    const { rowCount } = await pool.query(
      `update web_wa_verifications set wa_user_id = $2, wa_name = $3
        where code_hash = $1 and verified_at is null and expires_at > now()`,
      [codeHash(code), msg.userId, msg.profileName],
    );
    if (rowCount) {
      await sendWaRequestContact(msg.userId!, "Para confirmar tu pedido toca el botón y comparte tu número de celular. 📲");
    }
    return;
  }

  const { rows } = await pool.query(
    `update web_wa_verifications
        set verified_phone = $2, wa_id = $3, wa_user_id = $4, wa_name = $5, verified_at = now()
      where code_hash = $1 and verified_at is null and expires_at > now()
      returning verified_phone`,
    [codeHash(code), waPhone, msg.waId, msg.userId, msg.profileName],
  );
  if (!rows[0]) {
    const { rows: old } = await pool.query(
      `select verified_phone from web_wa_verifications where code_hash = $1`,
      [codeHash(code)],
    );
    if (old[0]?.verified_phone) return; // ya estaba confirmado
    await sendWaText(msg.waId!, "Ese código ya venció o no es válido. Vuelve a la página y toca otra vez «Confirmar con WhatsApp».");
    return;
  }
  await saveVerifiedCustomer(waPhone, msg.profileName, msg.waId, msg.userId);
}

/**
 * Segundo paso para clientes con nombre de usuario: nos compartieron su contacto
 * (o ya nos llega su número porque les escribimos). Sólo aceptamos el número que el
 * propio WhatsApp reporta como remitente, o un contacto compartido que coincida con
 * el número que escribieron en la página.
 */
async function finishUsernameVerification(
  msg: { waId: string | null; userId: string | null; profileName: string | null; sharedPhones?: string[] },
  waPhone: string | null,
): Promise<void> {
  const pool = db();
  const { rows } = await pool.query(
    `select id, requested_phone, wa_name from web_wa_verifications
      where wa_user_id = $1 and verified_at is null and expires_at > now()
      order by created_at desc limit 1`,
    [msg.userId],
  );
  const v = rows[0];
  if (!v) return;
  const shared = (msg.sharedPhones ?? []).map(mexicanPhone).filter((p): p is string => Boolean(p));
  const phone = waPhone ?? (shared.includes(v.requested_phone) ? v.requested_phone : null);
  if (!phone) {
    if (shared.length) {
      await sendWaRequestContact(
        msg.userId!,
        "Ese número no coincide con el que escribiste en la página. Comparte tu propio número para confirmar. 📲",
      );
    }
    return;
  }
  const done = await pool.query(
    `update web_wa_verifications set verified_phone = $2, wa_id = $3, verified_at = now()
      where id = $1 and verified_at is null returning id`,
    [v.id, phone, msg.waId],
  );
  if (done.rowCount) await saveVerifiedCustomer(phone, msg.profileName ?? v.wa_name, msg.waId, msg.userId);
}

async function saveVerifiedCustomer(phone: string, profileName: string | null, waId: string | null, userId: string | null) {
  await db().query(
    `insert into web_customers (phone, name, phone_verified_at, wa_id, wa_user_id, wa_last_inbound_at)
     values ($1, $2, now(), $3, $4, case when $3::text is not null then now() end)
     on conflict (phone) do update set
       phone_verified_at = now(),
       wa_id = coalesce(excluded.wa_id, web_customers.wa_id),
       wa_user_id = coalesce(excluded.wa_user_id, web_customers.wa_user_id),
       wa_last_inbound_at = coalesce(excluded.wa_last_inbound_at, web_customers.wa_last_inbound_at),
       name = coalesce(web_customers.name, excluded.name), updated_at = now()`,
    [phone, profileName?.slice(0, 60) ?? null, waId, userId],
  );
}
