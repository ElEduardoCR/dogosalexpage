import { formatMXN } from "./menu";
import { computeTotals } from "./pricing";

export const RESTAURANT = {
  name: "Dogos El Alex",
  whatsappDisplay: "(639) 190 0932",
  // E.164 MX format
  whatsappE164: "526391900932",
  city: "Cd. Delicias, Chih.",
  address: "Calle 3a Oriente s/n, Plaza AMDA, Cd. Delicias, Chih.",
  mapsUrl: "https://www.google.com/maps/search/?api=1&query=Plaza%20AMDA%20Calle%203a%20Oriente%20Delicias%20Chihuahua",
  hours: "Lun–Dom · 19:00 – 02:00",
  delivery: "A domicilio en Delicias (hasta 10 km)",
};

export interface WhatsAppOrder {
  mode: "pickup" | "delivery";
  name: string;
  phone: string;
  lines: { qty: number; name: string; unitPrice: number; extras?: { name: string }[]; notes?: string }[];
  address?: string;
  addressRefs?: string;
  pin?: { lat: number; lng: number } | null;
  notes?: string;
}

/** Pedido armado como mensaje de WhatsApp (como funcionaba la página antes). */
export function buildOrderWhatsAppUrl(o: WhatsAppOrder): string {
  const subtotal = o.lines.reduce((t, l) => t + l.unitPrice * l.qty, 0);
  const totals = computeTotals(subtotal, o.mode);
  const items = o.lines
    .map((l) => {
      const extras = l.extras?.length ? ` (+ ${l.extras.map((e) => e.name).join(", ")})` : "";
      const note = l.notes ? ` _(nota: ${l.notes})_` : "";
      return `• ${l.qty}× ${l.name}${extras} — ${formatMXN(l.unitPrice * l.qty)}${note}`;
    })
    .join("\n");
  const where =
    o.mode === "delivery"
      ? `🛵 *A domicilio*\n📍 ${o.address ?? ""}${o.addressRefs ? `\n   (${o.addressRefs})` : ""}` +
        (o.pin ? `\n🗺️ https://www.google.com/maps/search/?api=1&query=${o.pin.lat.toFixed(6)},${o.pin.lng.toFixed(6)}` : "")
      : "🏪 *Para recoger*";
  const message = [
    "Hola *Dogos El Alex* 🌭 Quiero hacer un pedido:",
    "",
    `*${o.name}* · 📞 ${o.phone}`,
    where,
    "💵 Pago en efectivo",
    "",
    "🧾 *Pedido:*",
    items,
    "",
    `Subtotal: ${formatMXN(totals.subtotal)}`,
    o.mode === "delivery" ? `Envío: ${totals.deliveryFee ? formatMXN(totals.deliveryFee) : "gratis"}` : null,
    `*Total: ${formatMXN(totals.total)}*`,
    o.notes ? `\n📝 ${o.notes}` : null,
  ]
    .filter((x) => x !== null)
    .join("\n");
  return `https://wa.me/${RESTAURANT.whatsappE164}?text=${encodeURIComponent(message)}`;
}
