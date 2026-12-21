import type { NextRequest } from "next/server";
import { getKnownCustomer } from "@/lib/server/otp";
import { cookieBase, handleError, ok, profileFor, verifiedPhoneFrom } from "@/lib/server/http";
import { CHALLENGE_COOKIE, KNOWN_DEVICE_COOKIE, PHONE_COOKIE } from "@/lib/server/security";
import { verifyMethod } from "@/lib/server/verify-method";

export const runtime = "nodejs";

/** Celular ya confirmado en este dispositivo (cookie) + datos guardados. */
export async function GET(req: NextRequest) {
  try {
    const phone = verifiedPhoneFrom(req);
    const method = verifyMethod();
    if (!phone) return ok({ phone: null, customer: null, verifyMethod: method });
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
