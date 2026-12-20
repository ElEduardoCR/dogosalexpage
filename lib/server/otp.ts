import "server-only";
import { db } from "./db";
import { hashOtp, randomOtp, safeEqual } from "./security";
import { sendSms, smsConfigured } from "./sms";

const CODE_TTL_MIN = 10;
const RESEND_SECONDS = 45;
const MAX_PER_HOUR_PHONE = 5;
const MAX_PER_HOUR_IP = 15;
const MAX_ATTEMPTS = 5;

export type OtpSendResult =
  | { ok: true; devCode?: string }
  | { ok: false; error: string; retryIn?: number };

export async function sendOtp(phone: string, ip: string | null): Promise<OtpSendResult> {
  const pool = db();
  const { rows } = await pool.query(
    `select
        (select extract(epoch from (now() - max(created_at)))::int from web_otp_codes where phone = $1) as since_last,
        (select count(*)::int from web_otp_codes where phone = $1 and created_at > now() - interval '1 hour') as phone_hour,
        (select count(*)::int from web_otp_codes where ip = $2 and created_at > now() - interval '1 hour') as ip_hour`,
    [phone, ip],
  );
  const { since_last, phone_hour, ip_hour } = rows[0];
  if (since_last !== null && since_last < RESEND_SECONDS) {
    return { ok: false, error: "Espera unos segundos para pedir otro código.", retryIn: RESEND_SECONDS - since_last };
  }
  if (phone_hour >= MAX_PER_HOUR_PHONE || (ip && ip_hour >= MAX_PER_HOUR_IP)) {
    return { ok: false, error: "Demasiados intentos. Intenta más tarde." };
  }

  const code = randomOtp();
  await pool.query(
    `insert into web_otp_codes (phone, code_hash, expires_at, ip)
     values ($1, $2, now() + make_interval(mins => $3), $4)`,
    [phone, hashOtp(phone, code), CODE_TTL_MIN, ip],
  );

  const sent = await sendSms(
    phone,
    `Dogos El Alex: tu código para confirmar tu pedido es ${code}. Vence en ${CODE_TTL_MIN} min.`,
  );
  if (!sent.ok) return { ok: false, error: sent.error ?? "No se pudo enviar el SMS." };

  const exposeDev = process.env.NODE_ENV !== "production" && !smsConfigured();
  return exposeDev ? { ok: true, devCode: code } : { ok: true };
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
): Promise<{ ok: true; customer: KnownCustomer } | { ok: false; error: string }> {
  const pool = db();
  // Contamos el intento ANTES de comparar y en una sola operación atómica:
  // así varias peticiones en paralelo no pueden saltarse el límite de intentos.
  const { rows } = await pool.query(
    `update web_otp_codes set attempts = attempts + 1
      where id = (select id from web_otp_codes
                   where phone = $1 and consumed_at is null and expires_at > now()
                   order by created_at desc limit 1)
        and attempts < $2
      returning id, code_hash`,
    [phone, MAX_ATTEMPTS],
  );
  const row = rows[0];
  if (!row) {
    const live = await pool.query(
      `select 1 from web_otp_codes where phone = $1 and consumed_at is null and expires_at > now() limit 1`,
      [phone],
    );
    return { ok: false, error: live.rowCount ? "Demasiados intentos. Pide un código nuevo." : "El código venció. Pide uno nuevo." };
  }
  if (!safeEqual(row.code_hash, hashOtp(phone, code))) return { ok: false, error: "Código incorrecto." };

  const used = await pool.query(
    `update web_otp_codes set consumed_at = now() where id = $1 and consumed_at is null returning id`,
    [row.id],
  );
  if (!used.rowCount) return { ok: false, error: "El código venció. Pide uno nuevo." };
  const cust = await pool.query(
    `insert into web_customers (phone, phone_verified_at)
     values ($1, now())
     on conflict (phone) do update set phone_verified_at = now(), updated_at = now()
     returning name, last_address, last_address_refs, last_lat, last_lng`,
    [phone],
  );
  const c = cust.rows[0];
  return {
    ok: true,
    customer: {
      name: c.name,
      lastAddress: c.last_address,
      lastAddressRefs: c.last_address_refs,
      lastLat: c.last_lat,
      lastLng: c.last_lng,
    },
  };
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
