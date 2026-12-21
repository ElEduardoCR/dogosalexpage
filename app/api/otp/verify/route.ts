import type { NextRequest } from "next/server";
import { verifyOtp } from "@/lib/server/otp";
import { cookieBase, fail, handleError, ok, profileFor, readJson } from "@/lib/server/http";
import { CHALLENGE_COOKIE, PHONE_COOKIE, PHONE_COOKIE_TTL, signToken, verifyToken } from "@/lib/server/security";
import { normalizePhone } from "@/lib/pricing";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await readJson<{ phone?: string; code?: string }>(req);
    const phone = normalizePhone(body?.phone ?? "");
    const code = body?.code;
    if (!phone || typeof code !== "string" || !/^\d{6}$/.test(code))
      return fail("Escribe el código de 6 dígitos.");
    const challenge = verifyToken<{ p: string; id: string }>(
      "sms-challenge",
      req.cookies.get(CHALLENGE_COOKIE)?.value,
    );
    if (!challenge?.id || challenge.p !== phone) {
      return fail("El código venció o se pidió en otro navegador. Solicita otro aquí.", 400, "OTP_INVALID");
    }
    const r = await verifyOtp(phone, code, challenge.id);
    if (!r.ok) return fail(r.error, r.status, "OTP_INVALID");
    const res = ok({ verified: true, phone, customer: profileFor(req, phone, r.customer) });
    res.cookies.set(PHONE_COOKIE, signToken("sms-phone", { p: phone }, PHONE_COOKIE_TTL), {
      ...cookieBase,
      maxAge: PHONE_COOKIE_TTL,
    });
    res.cookies.set(CHALLENGE_COOKIE, "", { ...cookieBase, maxAge: 0 });
    return res;
  } catch (e) {
    return handleError(e);
  }
}
