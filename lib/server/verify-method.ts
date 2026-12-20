import "server-only";
import { waConfigured } from "./whatsapp";
import { smsConfigured } from "./sms";

/**
 * Cómo confirmamos el celular: WhatsApp (gratis) > SMS (Twilio) > modo prueba local.
 * "manual": en producción sin WhatsApp ni SMS listos, los pedidos chicos se mandan
 * por mensaje de WhatsApp al negocio (como funcionaba la página antes).
 */
export type VerifyMethod = "whatsapp" | "sms" | "dev" | "manual";

export function verifyMethod(): VerifyMethod {
  if (waConfigured() || (process.env.NODE_ENV !== "production" && process.env.WHATSAPP_DRY_RUN === "true")) {
    return "whatsapp";
  }
  if (smsConfigured()) return "sms";
  return process.env.NODE_ENV === "production" ? "manual" : "dev";
}
