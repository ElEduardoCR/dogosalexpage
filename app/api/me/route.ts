import type { NextRequest } from "next/server";
import { getKnownCustomer } from "@/lib/server/otp";
import { cookieBase, handleError, ok, verifiedPhoneFrom } from "@/lib/server/http";
import { PHONE_COOKIE } from "@/lib/server/security";

export const runtime = "nodejs";

/** Celular ya confirmado en este dispositivo (cookie) + datos guardados. */
export async function GET(req: NextRequest) {
  try {
    const phone = verifiedPhoneFrom(req);
    if (!phone) return ok({ phone: null, customer: null });
    return ok({ phone, customer: await getKnownCustomer(phone) });
  } catch (e) {
    return handleError(e);
  }
}

/** "No soy yo": olvidar el celular confirmado en este dispositivo. */
export async function DELETE() {
  const res = ok({ ok: true });
  res.cookies.set(PHONE_COOKIE, "", { ...cookieBase, maxAge: 0 });
  return res;
}
