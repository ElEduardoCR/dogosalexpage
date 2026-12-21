import type { NextRequest } from "next/server";
import { sendOtp } from "@/lib/server/otp";
import { OTP_TTL_SECONDS } from "@/lib/server/sms";
import { CHALLENGE_COOKIE, signToken } from "@/lib/server/security";
import { clientIp, cookieBase, fail, handleError, ok, readJson } from "@/lib/server/http";
import { normalizePhone } from "@/lib/pricing";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    if (
      req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    ) {
      return fail("Solicitud inválida.", 403);
    }
    const body = await readJson<{ phone?: string; consent?: boolean }>(req);
    const phone = normalizePhone(body?.phone ?? "");
    if (!phone) return fail("Escribe un celular válido de 10 dígitos.");
    if (body?.consent !== true) return fail("Confirma que deseas recibir un código por SMS.");
    const r = await sendOtp(phone, clientIp(req));
    if (!r.ok) {
      return ok(
        { error: r.error, retryIn: r.retryIn },
        {
          status: r.status,
          headers: r.retryIn ? { "Retry-After": String(r.retryIn) } : {},
        },
      );
    }
    const res = ok({ sent: true, retryIn: r.retryIn, expiresIn: r.expiresIn });
    res.cookies.set(CHALLENGE_COOKIE, signToken("sms-challenge", { p: phone, id: r.id }, OTP_TTL_SECONDS), {
      ...cookieBase,
      maxAge: OTP_TTL_SECONDS,
    });
    return res;
  } catch (e) {
    return handleError(e);
  }
}
