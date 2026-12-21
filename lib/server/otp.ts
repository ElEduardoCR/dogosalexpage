import "server-only";
import { db, withTx } from "./db";
import { OTP_TTL_SECONDS, sendSms, smsProvider, verifySms, type Provider } from "./sms";

const RESEND_SECONDS = 60;
const MAX_PER_HOUR_PHONE = 4;
const MAX_PER_HOUR_IP = 12;
const MAX_ATTEMPTS = 5;

type Denied = { ok: false; error: string; status: 400 | 429 | 503; retryIn?: number };
const unavailable: Denied = { ok: false, status: 503, error: "No pudimos enviar el SMS. Intenta más tarde." };
const expired: Denied = { ok: false, status: 400, error: "El código venció o ya se usó. Solicita otro." };

// Medir desde la reserva en la base de datos, también al volver del lector de SMS.
const timers = `ceil(extract(epoch from (expires_at - now())))::int as "expiresIn",
  greatest(0, ${RESEND_SECONDS} - floor(extract(epoch from (now() - created_at)))::int) as "retryIn"`;
type Timers = { expiresIn: number; retryIn: number };

export async function pendingOtp(id: string, phone: string) {
  const { rows: [row] } = await db().query<Timers>(
    `select ${timers} from web_otp_codes
      where id=$1 and phone=$2 and consumed_at is null and expires_at>now() and attempts<$3`,
    [id, phone, MAX_ATTEMPTS],
  );
  return row ? { phone, ...row } : null;
}

// Reservar antes de llamar a la red. El bloqueo dura sólo lo que duran las consultas.
// El registro documenta la solicitud explícita de un SMS y limita también los reintentos fallidos.
async function reserve(provider: Provider, phone: string, ip: string | null) {
  return withTx<{ ok: true; id: string } | Denied>(async (c) => {
    await c.query("select pg_advisory_xact_lock(719203, 1)");
    const {
      rows: [limits],
    } = await c.query(
      `select
        floor(extract(epoch from (now() - max(created_at) filter (where phone = $1))))::int as elapsed,
        count(*) filter (where phone = $1 and created_at > now() - interval '1 hour')::int as by_phone,
        count(*) filter (where ip = $2 and created_at > now() - interval '1 hour')::int as by_ip,
        count(*) filter (where code_hash like $3 and code_hash not like '%:failed'
          and created_at >= case when $4::boolean then now() - interval '24 hours'
                             else date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' end)::int as used
       from web_otp_codes where created_at > now() - interval '32 days'`,
      [phone, ip, provider + ":%", provider === "textbelt-free"],
    );
    if (limits.elapsed !== null && limits.elapsed < RESEND_SECONDS) {
      return {
        ok: false,
        status: 429,
        error: "Espera antes de solicitar otro SMS.",
        retryIn: RESEND_SECONDS - limits.elapsed,
      };
    }
    if (limits.by_phone >= MAX_PER_HOUR_PHONE || (ip && limits.by_ip >= MAX_PER_HOUR_IP)) {
      return { ok: false, status: 429, error: "Demasiados intentos. Intenta más tarde." };
    }
    if (limits.used >= (provider === "textbelt-free" ? 1 : 100)) {
      return { ok: false, status: 429, error: "Se agotaron los SMS disponibles. Intenta más tarde." };
    }
    const { rows } = await c.query(
      `insert into web_otp_codes (phone, code_hash, expires_at, ip)
       values ($1, $2, now() + make_interval(secs => $3), $4) returning id`,
      [phone, provider + ":pending", OTP_TTL_SECONDS, ip],
    );
    return { ok: true, id: rows[0].id as string };
  });
}

export async function sendOtp(
  phone: string,
  ip: string | null,
): Promise<({ ok: true; id: string } & Timers) | Denied> {
  const provider = smsProvider();
  if (!provider) return unavailable;
  const result = await reserve(provider, phone, ip);
  if (!result.ok) return result;
  const { id } = result;
  let marker: string;
  try {
    marker = await sendSms(provider, phone, id);
  } catch {
    await db().query("update web_otp_codes set consumed_at=now(), code_hash=$2 where id=$1", [
      id,
      provider + ":failed",
    ]);
    return { ...unavailable, retryIn: RESEND_SECONDS };
  }
  // Un envío fallido no sustituye el código anterior. Un envío exitoso lo invalida.
  const active = await withTx(async (c) => {
    const sent = await c.query<Timers>(
      `update web_otp_codes set code_hash=$2 where id=$1 and consumed_at is null and expires_at>now() returning ${timers}`,
      [id, marker],
    );
    if (!sent.rowCount) return false;
    await c.query(
      "update web_otp_codes set consumed_at=now() where phone=$1 and id<>$2 and consumed_at is null and created_at <= (select created_at from web_otp_codes where id=$2)",
      [phone, id],
    );
    return sent.rows[0];
  });
  return active ? { ok: true, id, ...active } : expired;
}

export interface KnownCustomer {
  name: string | null;
  lastAddress: string | null;
  lastAddressRefs: string | null;
  lastLat: number | null;
  lastLng: number | null;
}

export async function verifyOtp(
  phone: string,
  code: string,
  challenge: string,
): Promise<{ ok: true; customer: KnownCustomer } | Denied> {
  const provider = smsProvider();
  if (!provider) return unavailable;
  const {
    rows: [row],
  } = await db().query(
    `update web_otp_codes set attempts = attempts + 1
      where id=$1 and phone=$2 and consumed_at is null and expires_at>now() and attempts<$3
      returning code_hash, attempts`,
    [challenge, phone, MAX_ATTEMPTS],
  );
  if (!row) return expired;
  let valid: boolean;
  try {
    valid = await verifySms(provider, phone, code, challenge, row.code_hash);
  } catch {
    return { ok: false, status: 503, error: "No pudimos comprobar tu código. Intenta de nuevo." };
  }
  if (!valid) {
    return {
      ok: false,
      status: 400,
      error:
        row.attempts >= MAX_ATTEMPTS
          ? "Demasiados intentos. Solicita otro código."
          : "Código incorrecto o vencido.",
    };
  }

  // Una sola solicitud gana aun si llegan dos confirmaciones simultáneas.
  return withTx(async (c) => {
    const used = await c.query(
      `update web_otp_codes set consumed_at=now()
       where id=$1 and phone=$2 and consumed_at is null and expires_at>now() returning id`,
      [challenge, phone],
    );
    if (!used.rowCount) return expired;
    const {
      rows: [customer],
    } = await c.query(
      `insert into web_customers (phone, phone_verified_at) values ($1, now())
       on conflict (phone) do update set phone_verified_at=now(), updated_at=now()
       returning name, last_address as "lastAddress", last_address_refs as "lastAddressRefs",
                 last_lat as "lastLat", last_lng as "lastLng"`,
      [phone],
    );
    return { ok: true as const, customer };
  });
}

export async function getKnownCustomer(phone: string): Promise<KnownCustomer | null> {
  const { rows } = await db().query(
    `select name, last_address, last_address_refs, last_lat, last_lng
       from web_customers where phone = $1`,
    [phone],
  );
  const c = rows[0];
  if (!c) return null;
  return {
    name: c.name,
    lastAddress: c.last_address,
    lastAddressRefs: c.last_address_refs,
    lastLat: c.last_lat,
    lastLng: c.last_lng,
  };
}
