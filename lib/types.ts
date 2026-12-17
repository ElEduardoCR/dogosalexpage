import type { Fulfillment } from "./pricing";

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
  name: string;
  phone: string;
  lines: OrderLineInput[];
  address?: string;
  addressRefs?: string;
  lat?: number | null;
  lng?: number | null;
  notes?: string;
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
  deliveryFee: number;
  total: number;
  paymentMethod: "cash" | "online";
  paymentStatus: "pending" | "paid" | "failed" | "refunded" | "not_required";
  posOrderNumber: number | null;
  addressText: string | null;
  createdAt: string;
  routeStartedAt: string | null;
  deliveredAt: string | null;
  payments: { mercadopago: boolean; stripe: boolean; mock: boolean };
}
