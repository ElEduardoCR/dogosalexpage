"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { MenuExtra, MenuItem } from "./menu";
import type { Fulfillment } from "./pricing";

export interface CartLine {
  lineId: string; // itemId + extras + notas
  itemId: string;
  name: string;
  basePrice: number;
  extras: MenuExtra[];
  unitPrice: number; // base + extras (sólo para mostrar; el servidor recalcula)
  qty: number;
  image: string;
  notes?: string;
}

function lineKey(itemId: string, extras: MenuExtra[], notes?: string) {
  return [itemId, extras.map((e) => e.id).sort().join(","), (notes ?? "").trim().toLowerCase()].join("|");
}

interface CartState {
  lines: CartLine[];
  mode: Fulfillment | null;
  isOpen: boolean;
  add: (item: MenuItem, opts?: { qty?: number; extras?: MenuExtra[]; notes?: string }) => void;
  remove: (lineId: string) => void;
  setQty: (lineId: string, qty: number) => void;
  clear: () => void;
  setMode: (m: Fulfillment) => void;
  open: () => void;
  close: () => void;
  toggle: () => void;
  count: () => number;
  subtotal: () => number;
}

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      lines: [],
      mode: null,
      isOpen: false,
      add: (item, opts) => {
        const qty = opts?.qty ?? 1;
        const extras = opts?.extras ?? [];
        const notes = opts?.notes?.trim() || undefined;
        const key = lineKey(item.id, extras, notes);
        const existing = get().lines.find((l) => l.lineId === key);
        if (existing) {
          set({ lines: get().lines.map((l) => (l.lineId === key ? { ...l, qty: l.qty + qty } : l)) });
          return;
        }
        set({
          lines: [
            ...get().lines,
            {
              lineId: key,
              itemId: item.id,
              name: item.name,
              basePrice: item.price,
              extras,
              unitPrice: item.price + extras.reduce((s, e) => s + e.price, 0),
              qty,
              image: item.image,
              notes,
            },
          ],
        });
      },
      remove: (lineId) => set({ lines: get().lines.filter((l) => l.lineId !== lineId) }),
      setQty: (lineId, qty) => {
        if (qty <= 0) {
          set({ lines: get().lines.filter((l) => l.lineId !== lineId) });
          return;
        }
        set({ lines: get().lines.map((l) => (l.lineId === lineId ? { ...l, qty: Math.min(qty, 30) } : l)) });
      },
      clear: () => set({ lines: [] }),
      setMode: (mode) => set({ mode }),
      open: () => set({ isOpen: true }),
      close: () => set({ isOpen: false }),
      toggle: () => set({ isOpen: !get().isOpen }),
      count: () => get().lines.reduce((acc, l) => acc + l.qty, 0),
      subtotal: () => get().lines.reduce((acc, l) => acc + l.unitPrice * l.qty, 0),
    }),
    {
      name: "dogosalex-cart-v2",
      partialize: (s) => ({ lines: s.lines, mode: s.mode }),
    },
  ),
);

/** Sincroniza precios del carrito con el menú vivo y quita lo que ya no existe. */
export function reconcileCart(items: MenuItem[], extras: MenuExtra[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const exById = new Map(extras.map((e) => [e.id, e]));
  const { lines } = useCart.getState();
  let changed = false;
  const next: CartLine[] = [];
  for (const l of lines) {
    const it = byId.get(l.itemId);
    if (!it || it.soldOut) {
      changed = true;
      continue;
    }
    const ex = l.extras.map((e) => exById.get(e.id)).filter((e): e is MenuExtra => Boolean(e));
    const unit = it.price + ex.reduce((s, e) => s + e.price, 0);
    if (unit !== l.unitPrice || ex.length !== l.extras.length || it.name !== l.name) changed = true;
    next.push({ ...l, name: it.name, basePrice: it.price, extras: ex, unitPrice: unit, image: it.image });
  }
  if (changed) useCart.setState({ lines: next });
  return changed;
}
