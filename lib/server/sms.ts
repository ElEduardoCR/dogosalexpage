import "server-only";
import { hashOtp, randomOtp, safeEqual } from "./security";

// Solo se selecciona un proveedor. Nunca se compra saldo ni se deriva a un servicio de pago.
export type Provider = "descope" | "textbelt-free";

export function smsProvider(): Provider | null {
  if (process.env.SMS_PROVIDER === "textbelt-free") return "textbelt-free";
  if (process.env.SMS_PROVIDER && process.env.SMS_PROVIDER !== "descope") return null;
  return process.env.DESCOPE_PROJECT_ID?.trim() ? "descope" : null;
}

export const OTP_TTL_SECONDS = 3 * 60;

// No reenviar al navegador respuestas, JWT, datos personales ni mensajes internos del proveedor.
async function descope(action: "signup-in" | "verify", phone: string, code?: string) {
  const res = await fetch(`https://api.descope.com/v1/auth/otp/${action}/sms`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.DESCOPE_PROJECT_ID!.trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ loginId: `+52${phone}`, code }),
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
    redirect: "error",
  });
  if (!res.ok) {
    console.warn("Descope SMS", action, res.status);
    if (action === "verify" && res.status === 400) return null;
    throw new Error("Proveedor de SMS no disponible");
  }
  return (await res.json()) as {
    user?: { phone?: string; verifiedPhone?: boolean; test?: boolean };
    errorCode?: string;
  };
}

/** El valor devuelto es un marcador, nunca el código original. */
export async function sendSms(provider: Provider, phone: string, challenge: string): Promise<string> {
  if (provider === "descope") {
    const data = await descope("signup-in", phone);
    if (!data || data.errorCode) throw new Error("SMS rechazado");
    return "descope:sent";
  }

  // Piloto opcional sin cuenta. La clave pública de Textbelt sólo habilita su cupo gratuito.
  const code = randomOtp();
  const res = await fetch("https://textbelt.com/text", {
    method: "POST",
    body: new URLSearchParams({
      phone: `+52${phone}`,
      message: `Dogos El Alex: tu codigo es ${code}. Vence en 3 min. No lo compartas.`,
      key: "textbelt",
    }),
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
    redirect: "error",
  });
  if (!res.ok || (await res.json()).success !== true) throw new Error("SMS rechazado");
  return "textbelt-free:" + hashOtp(`${challenge}:${phone}`, code);
}

export async function verifySms(provider: Provider, phone: string, code: string, id: string, marker: string) {
  if (provider === "descope") {
    if (marker !== "descope:sent") return false;
    const data = await descope("verify", phone, code);
    const user = data?.user;
    return !data?.errorCode && user?.verifiedPhone === true && !user.test && user.phone === `+52${phone}`;
  }
  return safeEqual(marker, "textbelt-free:" + hashOtp(`${id}:${phone}`, code));
}
