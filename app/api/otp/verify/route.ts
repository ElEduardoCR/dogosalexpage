import type { NextRequest } from "next/server";
import { verifyOtp } from "@/lib/server/otp";
import { cookieBase, fail, handleError, ok, profileFor, readJson } from "@/lib/server/http";
import { verifyMethod } from "@/lib/server/verify-method";
import { PHONE_COOKIE, PHONE_COOKIE_TTL, signToken } from "@/lib/server/security";
import { normalizePhone } from "@/lib/pricing";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    if (verifyMethod() === "whatsapp") return fail("Confirma tu número por WhatsApp.", 404, "NOT_FOUND");
    const body = await readJson<{ phone?: string; code?: string }>(req);
    const phone = normalizePhone(body?.phone ?? "");
    const code = (body?.code ?? "").replace(/\D/g, "");
    if (!phone || code.length !== 6) return fail("Escribe el código de 6 dígitos.");
    const r = await verifyOtp(phone, code);
    if (!r.ok) return fail(r.error, 400, "OTP_INVALID");
    const res = ok({ verified: true, phone, customer: profileFor(req, phone, r.customer) });
    res.cookies.set(PHONE_COOKIE, signToken("phone", { p: phone }, PHONE_COOKIE_TTL), {
      ...cookieBase,
      maxAge: PHONE_COOKIE_TTL,
    });
    return res;
  } catch (e) {
    return handleError(e);
  }
}
