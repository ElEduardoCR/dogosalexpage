import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { OrderError } from "./orders";
import { InboxError } from "./inbox";
import { addressFingerprint, ADMIN_COOKIE, KNOWN_DEVICE_COOKIE, PHONE_COOKIE, verifyToken } from "./security";

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, { ...init, headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) } });
}

export function fail(message: string, status = 400, code = "BAD_REQUEST") {
  return NextResponse.json({ error: message, code }, { status, headers: { "Cache-Control": "no-store" } });
}

export function handleError(e: unknown) {
  if (e instanceof OrderError) return fail(e.message, e.status, e.code);
  if (e instanceof InboxError) return fail(e.message, e.status, e.code);
  console.error(e);
  return fail("Algo salió mal. Intenta de nuevo.", 500, "INTERNAL");
}

export function clientIp(req: NextRequest): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd ? fwd.split(",")[0].trim() : req.headers.get("x-real-ip")) || null;
}

export function baseUrl(req: NextRequest): string {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, "");
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost:3000";
  return `${proto}://${host}`;
}

export function verifiedPhoneFrom(req: NextRequest): string | null {
  const t = verifyToken<{ p: string }>("sms-phone", req.cookies.get(PHONE_COOKIE)?.value);
  return t?.p ?? null;
}

/**
 * Datos guardados del cliente. La dirección sólo se regresa si ESTE navegador fue el
 * que la guardó (cookie con la huella de esa dirección). Confirmar el número no basta:
 * alguien podría hacer que otra persona le mande su código y ver dónde vive.
 */
export function profileFor<
  T extends { lastAddress: string | null; lastAddressRefs: string | null } | null,
>(req: NextRequest, phone: string, c: T): T {
  if (!c) return c;
  const k = verifyToken<{ p: string; h: string }>("known", req.cookies.get(KNOWN_DEVICE_COOKIE)?.value);
  if (c.lastAddress && k?.p === phone && k.h === addressFingerprint(c.lastAddress, c.lastAddressRefs)) return c;
  return { ...c, lastAddress: null, lastAddressRefs: null, lastLat: null, lastLng: null };
}

export function isAdmin(req: NextRequest): boolean {
  const t = verifyToken<{ r: string }>("admin", req.cookies.get(ADMIN_COOKIE)?.value);
  return t?.r === "admin";
}

export async function readJson<T>(req: NextRequest): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

export const cookieBase = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};
