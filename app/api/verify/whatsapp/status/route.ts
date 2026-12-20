import type { NextRequest } from "next/server";
import { checkWaVerification } from "@/lib/server/wa-verify";
import { cookieBase, handleError, ok, profileFor } from "@/lib/server/http";
import { waLink } from "@/lib/server/whatsapp";
import { waPrefill } from "@/lib/server/wa-verify";
import { PHONE_COOKIE, PHONE_COOKIE_TTL, signToken, verifyToken, WA_VERIFY_COOKIE } from "@/lib/server/security";

export const runtime = "nodejs";

/** La página pregunta cada par de segundos si ya llegó su mensaje de WhatsApp. */
export async function GET(req: NextRequest) {
  try {
    const t = verifyToken<{ v: string; c?: string }>("wav", req.cookies.get(WA_VERIFY_COOKIE)?.value);
    if (!t?.v) return ok({ status: "none" });
    const r = await checkWaVerification(t.v, t.c ?? null);
    if (r.status === "pending") {
      return ok({ status: "pending", code: r.code, link: r.code ? waLink(waPrefill(r.code)) : null, shareContact: r.shareContact });
    }
    if (r.status !== "verified") return ok({ status: r.status });
    const res = ok({ status: "verified", phone: r.phone, waName: r.waName, customer: profileFor(req, r.phone, r.customer) });
    res.cookies.set(PHONE_COOKIE, signToken("phone", { p: r.phone }, PHONE_COOKIE_TTL), { ...cookieBase, maxAge: PHONE_COOKIE_TTL });
    res.cookies.set(WA_VERIFY_COOKIE, "", { ...cookieBase, maxAge: 0 });
    return res;
  } catch (e) {
    return handleError(e);
  }
}

/** El cliente canceló la confirmación por WhatsApp en esta página. */
export async function DELETE() {
  const res = ok({ ok: true });
  res.cookies.set(WA_VERIFY_COOKIE, "", { ...cookieBase, maxAge: 0 });
  return res;
}
