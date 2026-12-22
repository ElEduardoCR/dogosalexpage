import "server-only";
import { after } from "next/server";
import { db } from "./db";
import { waConfigured } from "./whatsapp";
import { sendText } from "./inbox";
import { collectionLabel } from "@/lib/pricing";
import { formatMXN } from "@/lib/menu";

/**
 * Avisos al cliente por WhatsApp. Sólo si nos escribió en las últimas ~23 h
 * (ventana de atención de WhatsApp → mensajes de texto libre sin costo).
 * Nunca truena el flujo del pedido: si falla, sólo se registra en consola.
 */
type Kind = "received" | "on_the_way";

export async function notifyCustomer(webOrderId: string, kind: Kind): Promise<void> {
  if (process.env.WHATSAPP_ORDER_NOTIFICATIONS !== "true") return;
  if (!waConfigured() && process.env.WHATSAPP_DRY_RUN !== "true") return;
  try {
    const { rows } = await db().query(
      `select w.public_code, w.fulfillment, w.total::float8 as total, w.payment_status, w.tracking_token, w.requested_collection_method,
              c.wa_id, c.wa_last_inbound_at > now() - interval '23 hours' as in_window,
              o.status = 'completed' or jsonb_array_length(o.payments) > 0 as collected_in_pos
         from web_orders w join web_customers c on c.id = w.customer_id
         left join orders o on o.id = w.pos_order_id
        where w.id = $1`,
      [webOrderId],
    );
    const r = rows[0];
    if (!r?.wa_id || !r.in_window) return;
    const base = (process.env.PUBLIC_BASE_URL ?? "").replace(/\/$/, "");
    const link = base ? `\n${base}/pedido/${r.tracking_token}` : "";
    const cash = r.payment_status !== "paid" && !r.collected_in_pos;
    const preference = collectionLabel(r.requested_collection_method);
    const text =
      kind === "received"
        ? `🌭 Recibimos tu pedido ${r.public_code}.` +
          (r.fulfillment === "delivery"
            ? cash ? ` Paga ${formatMXN(r.total)} ${preference} al recibirlo.` : " Ya está pagado."
            : cash ? ` Paga ${formatMXN(r.total)} ${preference} al recogerlo.` : " Ya está pagado.") +
          (link ? ` Síguelo aquí:${link}` : "")
        : `🛵 Tu pedido ${r.public_code} va en camino.${cash ? ` Paga ${formatMXN(r.total)} ${preference} al recibirlo.` : ""}`;
    await sendText({ waId: r.wa_id }, text, { automatic: true });
  } catch (e) {
    console.error("notifyCustomer", e);
  }
}

/** Manda el aviso después de responder (en Vercel la función sigue viva con after()). */
export function notifyLater(webOrderId: string, kind: Kind): void {
  try {
    after(() => notifyCustomer(webOrderId, kind));
  } catch {
    void notifyCustomer(webOrderId, kind); // fuera de una petición (scripts)
  }
}
