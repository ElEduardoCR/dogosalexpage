import type { NextRequest } from "next/server";
import { sendOtp } from "@/lib/server/otp";
import { clientIp, fail, handleError, ok, readJson } from "@/lib/server/http";
import { normalizePhone } from "@/lib/pricing";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await readJson<{ phone?: string }>(req);
    const phone = normalizePhone(body?.phone ?? "");
    if (!phone) return fail("Escribe un celular válido de 10 dígitos.");
    const r = await sendOtp(phone, clientIp(req));
    if (!r.ok) return fail(r.error, 429, "OTP_LIMIT");
    return ok({ sent: true, devCode: r.devCode });
  } catch (e) {
    return handleError(e);
  }
}
