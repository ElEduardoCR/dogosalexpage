import "server-only";
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

function secret(): string {
  const s = process.env.APP_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error("APP_SECRET (mín. 32 caracteres) es obligatorio en producción.");
  }
  return "dev-only-secret-dogos-el-alex-cambia-esto-en-produccion";
}

const b64url = (buf: Buffer | string) =>
  Buffer.from(buf).toString("base64url");

export function hmac(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * Token firmado (tipo JWT mínimo): base64url(json).firma
 * La firma incluye el PROPÓSITO del token: una cookie de un tipo (p. ej. "celular
 * confirmado") no se puede copiar y usar como otra ("este navegador ya pidió").
 */
export type TokenPurpose = "phone" | "known" | "wav" | "admin";

export function signToken(purpose: TokenPurpose, payload: Record<string, unknown>, ttlSeconds: number): string {
  const body = b64url(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  return `${body}.${hmac(`${purpose}.${body}`)}`;
}

export function verifyToken<T extends Record<string, unknown>>(
  purpose: TokenPurpose,
  token: string | undefined | null,
): (T & { exp: number }) | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig || !safeEqual(sig, hmac(`${purpose}.${body}`))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
    return data;
  } catch {
    return null;
  }
}

export function hashOtp(phone: string, code: string): string {
  return hmac(`otp:${phone}:${code}`);
}

export function randomOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O/1/I
export function publicCode(len = 6): string {
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  return s;
}

export const PHONE_COOKIE = "dea_phone";
export const WA_VERIFY_COOKIE = "dea_wav"; // liga la confirmación por WhatsApp a este navegador
export const ADMIN_COOKIE = "dea_admin";
// Este navegador ya hizo un pedido con ese número → podemos prellenar su dirección guardada.
// (Confirmar el número no basta: alguien podría hacer que otra persona le mande su código.)
export const KNOWN_DEVICE_COOKIE = "dea_known";
export const KNOWN_DEVICE_TTL = 60 * 60 * 24 * 180; // 6 meses

/** Huella de la dirección que ESTE navegador guardó (para no mostrarle una ajena). */
export function addressFingerprint(address: string | null, refs: string | null): string {
  return hmac(`addr:${address ?? ""}|${refs ?? ""}`).slice(0, 32);
}
export const PHONE_COOKIE_TTL = 60 * 60 * 24 * 30; // 30 días
export const ADMIN_COOKIE_TTL = 60 * 60 * 14; // un turno largo
