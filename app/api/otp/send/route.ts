import type { NextRequest } from "next/server";
import { sendOtp } from "@/lib/server/otp";
import { clientIp, fail, handleError, ok, readJson } from "@/lib/server/http";
import { normalizePhone } from "@/lib/pricing";
import { verifyMethod } from "@/lib/server/verify-method";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    // Con WhatsApp activo no hay SMS: así nadie puede adivinar códigos por esta vía
    if (verifyMethod() === "whatsapp") return fail("Confirma tu número por WhatsApp.", 404, "NOT_FOUND");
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
