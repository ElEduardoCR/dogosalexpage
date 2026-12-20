import "server-only";
import { waConfigured } from "./whatsapp";
import { smsConfigured } from "./sms";

/** Cómo confirmamos el celular: WhatsApp (gratis) > SMS (Twilio) > modo prueba local. */
export type VerifyMethod = "whatsapp" | "sms" | "dev";

export function verifyMethod(): VerifyMethod {
  if (waConfigured() || (process.env.NODE_ENV !== "production" && process.env.WHATSAPP_DRY_RUN === "true")) {
    return "whatsapp";
  }
  if (smsConfigured()) return "sms";
  return "dev";
}
