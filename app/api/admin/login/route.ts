import type { NextRequest } from "next/server";
import { cookieBase, fail, ok, readJson } from "@/lib/server/http";
import { ADMIN_COOKIE, ADMIN_COOKIE_TTL, hmac, safeEqual, signToken } from "@/lib/server/security";

export const runtime = "nodejs";

const attempts = new Map<string, { n: number; until: number }>();

export async function POST(req: NextRequest) {
  const expected = process.env.BACKOFFICE_PASSWORD;
  if (!expected) return fail("Configura BACKOFFICE_PASSWORD en el servidor.", 503, "NOT_CONFIGURED");

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const a = attempts.get(ip);
  if (a && a.n >= 8 && a.until > Date.now()) return fail("Demasiados intentos. Espera unos minutos.", 429);

  const body = await readJson<{ password?: string }>(req);
  const given = body?.password ?? "";
  if (!safeEqual(hmac(given), hmac(expected))) {
    attempts.set(ip, { n: (a?.n ?? 0) + 1, until: Date.now() + 10 * 60 * 1000 });
    return fail("Contraseña incorrecta.", 401, "BAD_PASSWORD");
  }
  attempts.delete(ip);
  const res = ok({ ok: true });
  res.cookies.set(ADMIN_COOKIE, signToken("admin", { r: "admin" }, ADMIN_COOKIE_TTL), {
    ...cookieBase,
    maxAge: ADMIN_COOKIE_TTL,
  });
  return res;
}
