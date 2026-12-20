import type { NextRequest } from "next/server";
import { startWaVerification, WA_CODE_TTL_MIN } from "@/lib/server/wa-verify";
import { verifyMethod } from "@/lib/server/verify-method";
import { clientIp, cookieBase, fail, handleError, ok, readJson } from "@/lib/server/http";
import { signToken, WA_VERIFY_COOKIE } from "@/lib/server/security";
import { normalizePhone } from "@/lib/pricing";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    if (verifyMethod() !== "whatsapp") return fail("WhatsApp no está configurado.", 400, "WA_DISABLED");
    const body = await readJson<{ phone?: string }>(req);
    const requested = normalizePhone(body?.phone ?? "");
    if (!requested) return fail("Escribe tu celular a 10 dígitos.");
    const r = await startWaVerification(requested, clientIp(req));
    if (!r.ok) return fail(r.error, 429, "WA_LIMIT");
    const ttl = WA_CODE_TTL_MIN * 60 + 600;
    const res = ok({ code: r.code, link: r.link, expiresIn: WA_CODE_TTL_MIN * 60 });
    // Guardamos también el código para poder mostrarlo otra vez si se recarga la página
    res.cookies.set(WA_VERIFY_COOKIE, signToken("wav", { v: r.id, c: r.code }, ttl), { ...cookieBase, maxAge: ttl });
    return res;
  } catch (e) {
    return handleError(e);
  }
}
