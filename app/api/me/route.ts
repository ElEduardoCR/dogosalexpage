import type { NextRequest } from "next/server";
import { getKnownCustomer, pendingOtp } from "@/lib/server/otp";
import { cookieBase, handleError, ok, profileFor, verifiedPhoneFrom } from "@/lib/server/http";
import { CHALLENGE_COOKIE, KNOWN_DEVICE_COOKIE, PHONE_COOKIE, verifyToken } from "@/lib/server/security";
import { verifyMethod } from "@/lib/server/verify-method";

export const runtime = "nodejs";

/** Celular ya confirmado en este dispositivo (cookie) + datos guardados. */
export async function GET(req: NextRequest) {
  try {
    const phone = verifiedPhoneFrom(req);
    const method = verifyMethod();
    if (!phone) {
      const challenge = verifyToken<{ p: string; id: string }>(
        "sms-challenge", req.cookies.get(CHALLENGE_COOKIE)?.value,
      );
      const pending = challenge?.id && method === "sms" ? await pendingOtp(challenge.id, challenge.p) : null;
      return ok({ phone: null, customer: null, verifyMethod: method, pending });
    }
    return ok({ phone, customer: profileFor(req, phone, await getKnownCustomer(phone)), verifyMethod: method });
  } catch (e) {
    return handleError(e);
  }
}

/** "No soy yo": olvidar el celular confirmado en este dispositivo. */
export async function DELETE() {
  const res = ok({ ok: true });
  res.cookies.set(PHONE_COOKIE, "", { ...cookieBase, maxAge: 0 });
  res.cookies.set(CHALLENGE_COOKIE, "", { ...cookieBase, maxAge: 0 });
  res.cookies.set(KNOWN_DEVICE_COOKIE, "", { ...cookieBase, maxAge: 0 });
  return res;
}
