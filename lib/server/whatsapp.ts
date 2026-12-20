import "server-only";
import { createHmac } from "node:crypto";
import { safeEqual } from "./security";

/**
 * WhatsApp Business Platform (Cloud API de Meta).
 * Lo usamos GRATIS: el cliente nos escribe primero (manda su código) y
 * contestamos con texto libre dentro de la ventana de 24 h.
 *   WHATSAPP_TOKEN            token permanente (usuario del sistema)
 *   WHATSAPP_PHONE_NUMBER_ID  id del número (no es el número)
 *   WHATSAPP_APP_SECRET       secreto de la app (firma del webhook)
 *   WHATSAPP_VERIFY_TOKEN     texto que inventamos para validar el webhook
 *   WHATSAPP_BUSINESS_NUMBER  número del negocio, ej. 526391900932 (para wa.me)
 */
const GRAPH = `https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION || "v25.0"}`;

export function waConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_TOKEN &&
      process.env.WHATSAPP_PHONE_NUMBER_ID &&
      process.env.WHATSAPP_APP_SECRET &&
      process.env.WHATSAPP_VERIFY_TOKEN &&
      businessNumber(),
  );
}

/** Sólo pruebas locales: no llama a Meta, imprime en consola. */
function dryRun(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.WHATSAPP_DRY_RUN === "true";
}

export function businessNumber(): string {
  return (process.env.WHATSAPP_BUSINESS_NUMBER ?? "").replace(/\D/g, "");
}

export function waLink(text: string): string {
  return `https://wa.me/${businessNumber()}?text=${encodeURIComponent(text)}`;
}

/** Firma X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, cuerpo crudo). */
export function verifyWaSignature(raw: string, header: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest("hex");
  return safeEqual(expected, header.slice("sha256=".length));
}

/** Texto libre: gratis dentro de las 24 h desde el último mensaje del cliente. */
export async function sendWaText(to: string, body: string): Promise<boolean> {
  if (dryRun()) {
    console.log(`💬 [WHATSAPP DRY RUN] a ${to}: ${body}`);
    return true;
  }
  if (!waConfigured()) return false;
  try {
    const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { preview_url: false, body },
      }),
    });
    if (!res.ok) {
      console.error("WhatsApp send error", res.status, await res.text());
      return false;
    }
    return true;
  } catch (e) {
    console.error("WhatsApp send error", e);
    return false;
  }
}

/** Busca un código tipo "DEA-7K2P9Q" dentro del mensaje del cliente. */
export function extractCode(text: string): string | null {
  const m = text.toUpperCase().match(/DEA[\s-]?([A-HJ-NP-Z2-9]{6})\b/);
  return m ? `DEA-${m[1]}` : null;
}

/**
 * Pide al cliente compartir su número (botón de WhatsApp). Se usa cuando el cliente
 * tiene "nombre de usuario" y Meta no nos manda su número; se le escribe por su id de usuario.
 */
export async function sendWaRequestContact(userId: string, body: string): Promise<boolean> {
  if (dryRun()) {
    console.log(`💬 [WHATSAPP DRY RUN] pedir número a ${userId}: ${body}`);
    return true;
  }
  if (!waConfigured()) return false;
  try {
    const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        recipient: userId,
        type: "interactive",
        interactive: { type: "request_contact_info", body: { text: body }, action: { name: "request_contact_info" } },
      }),
    });
    if (!res.ok) {
      console.error("WhatsApp request_contact_info error", res.status, await res.text());
      return false;
    }
    return true;
  } catch (e) {
    console.error("WhatsApp request_contact_info error", e);
    return false;
  }
}
