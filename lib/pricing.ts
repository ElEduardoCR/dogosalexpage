/**
 * Reglas de negocio de la página (compartidas cliente/servidor).
 * El servidor SIEMPRE recalcula con precios de la base; el cliente sólo
 * las usa para mostrar totales.
 */
export type Fulfillment = "pickup" | "delivery";

/** A partir de este subtotal (productos) se paga en línea y el envío es gratis. */
export const ONLINE_PAYMENT_THRESHOLD = 200;
export const FREE_DELIVERY_THRESHOLD = 200;
export const DELIVERY_FEE = 35;

export function deliveryFeeFor(subtotal: number, mode: Fulfillment): number {
  if (mode !== "delivery") return 0;
  return subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
}

/** Todos confirman el celular. A partir del umbral se pide además el pago en línea. */
export function requiresOnlinePayment(subtotal: number): boolean {
  return subtotal >= ONLINE_PAYMENT_THRESHOLD;
}

export function computeTotals(subtotal: number, mode: Fulfillment) {
  const deliveryFee = deliveryFeeFor(subtotal, mode);
  return {
    subtotal,
    deliveryFee,
    total: subtotal + deliveryFee,
    online: requiresOnlinePayment(subtotal),
  };
}

export function normalizePhone(input: string): string | null {
  if (typeof input !== "string" || !/^[+0-9()\s-]{10,24}$/.test(input)) return null;
  let d = input.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("52")) d = d.slice(2);
  if (d.length === 13 && d.startsWith("521")) d = d.slice(3);
  return /^[2-9][0-9]{9}$/.test(d) ? d : null;
}

export function formatPhone(p: string): string {
  return p.length === 10 ? `(${p.slice(0, 3)}) ${p.slice(3, 6)} ${p.slice(6)}` : p;
}
