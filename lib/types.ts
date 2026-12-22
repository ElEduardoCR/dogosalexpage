import type { CollectionMethod, Fulfillment, PaymentMethod } from "./pricing";

export type WebOrderStatus =
  | "awaiting_payment"
  | "received"
  | "preparing"
  | "ready"
  | "on_the_way"
  | "delivered"
  | "cancelled";

export interface OrderLineInput {
  itemId: string;
  qty: number;
  extraIds?: string[];
  notes?: string;
}

export interface CreateOrderInput {
  mode: Fulfillment;
  paymentMethod: PaymentMethod;
  requestedCollectionMethod?: CollectionMethod;
  expectedTotal: number;
  name: string;
  phone: string;
  lines: OrderLineInput[];
  address?: string;
  addressRefs?: string;
  lat?: number | null;
  lng?: number | null;
  notes?: string;
  /** Id único por intento de envío (evita pedidos duplicados al reintentar). */
  requestId?: string;
}

export interface OrderSnapshotLine {
  itemId: string;
  name: string;
  qty: number;
  unitPrice: number; // precio base + extras
  extras: { id: string; name: string; price: number }[];
  notes?: string;
}

export interface TrackingView {
  code: string;
  token: string;
  status: WebOrderStatus;
  fulfillment: Fulfillment;
  customerName: string;
  items: OrderSnapshotLine[];
  subtotal: number;
  serviceFee: number;
  deliveryFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  requestedCollectionMethod: CollectionMethod | null;
  posMethod: string | null;
  paymentStatus: "pending" | "paid" | "failed" | "refunded" | "not_required";
  posOrderNumber: number | null;
  addressText: string | null;
  createdAt: string;
  routeStartedAt: string | null;
  deliveredAt: string | null;
  /** Límite para pagar en línea (sólo mientras espera el pago). */
  payBy: string | null;
  /** Pagó pero el pedido quedó en espera (pago tardío o con el día cerrado). */
  paidWaiting: boolean;
  payments: { mercadopago: boolean; stripe: boolean; mock: boolean };
}
