/**
 * Reglas de negocio de la página (compartidas cliente/servidor).
 * El servidor SIEMPRE recalcula con precios de la base; el cliente sólo
 * las usa para mostrar totales.
 */
export type Fulfillment = "pickup" | "delivery";

/** "cash" en la base indica pago al recibir, en efectivo o con terminal física. */
export type PaymentMethod = "cash" | "online";
export type CollectionMethod = "cash" | "card";
export type CheckoutMethod = CollectionMethod | "online";

export function collectionLabel(method: CollectionMethod | null): string {
  return method === "card" ? "con terminal" : method === "cash" ? "en efectivo" : "en efectivo o con terminal";
}

export const SERVICE_FEE_PERCENT = 6.5;
const SERVICE_BASIS_POINTS = SERVICE_FEE_PERCENT * 100;
export const FREE_DELIVERY_THRESHOLD = 200;
export const DELIVERY_FEE = 35;

export function deliveryFeeFor(subtotal: number, mode: Fulfillment): number {
  if (mode !== "delivery") return 0;
  return subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
}

/** Los tres importes se suman en centavos. Sólo se redondea el cargo del pedido completo. */
export function computeTotals(subtotal: number, mode: Fulfillment, method: PaymentMethod) {
  const products = Math.round(subtotal * 100);
  const service = method === "online" ? Math.round((products * SERVICE_BASIS_POINTS) / 10_000) : 0;
  const deliveryFee = deliveryFeeFor(products / 100, mode);
  return {
    subtotal: products / 100,
    serviceFee: service / 100,
    deliveryFee,
    total: (products + service + deliveryFee * 100) / 100,
  };
}

/** Reconstruye el desglose ya aceptado sin volver a cotizar pedidos anteriores. */
export function savedServiceFee(total: number, subtotal: number, deliveryFee: number) {
  return (Math.round(total * 100) - Math.round(subtotal * 100) - Math.round(deliveryFee * 100)) / 100;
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
