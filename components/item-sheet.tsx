"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Check, Minus, Plus, X } from "lucide-react";
import { formatMXN, type MenuExtra, type MenuItem } from "@/lib/menu";
import { useCart } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useMenu } from "./menu-provider";

/** Personalizar un producto: extras del sistema + notas + cantidad. */
export function ItemSheet({ item, onClose }: { item: MenuItem | null; onClose: () => void }) {
  const { extras } = useMenu();
  const add = useCart((s) => s.add);
  const openCart = useCart((s) => s.open);
  const [selected, setSelected] = useState<MenuExtra[]>([]);
  const [notes, setNotes] = useState("");
  const [qty, setQty] = useState(1);

  useEffect(() => {
    setSelected([]);
    setNotes("");
    setQty(1);
  }, [item?.id]);

  const toggle = (e: MenuExtra) =>
    setSelected((s) => (s.some((x) => x.id === e.id) ? s.filter((x) => x.id !== e.id) : [...s, e]));

  const unit = (item?.price ?? 0) + selected.reduce((s, e) => s + e.price, 0);

  return (
    <AnimatePresence>
      {item && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[80] bg-ink-900/60 backdrop-blur-sm"
          />
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="fixed inset-x-0 bottom-0 z-[85] mx-auto flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-[2rem] bg-cream shadow-2xl"
            data-lenis-prevent
            role="dialog"
            aria-modal="true"
          >
            <div className="relative h-40 shrink-0 bg-brand-100">
              <Image src={item.image} alt={item.name} fill sizes="512px" className="object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-ink-900/70 to-transparent" />
              <button
                type="button"
                onClick={onClose}
                className="absolute right-4 top-4 rounded-full bg-cream/90 p-2 text-ink-900"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
              <div className="absolute bottom-4 left-5 right-5 text-cream">
                <h3 className="font-display text-3xl">{item.name}</h3>
                <div className="text-sm opacity-90">{formatMXN(item.price)}</div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5">
              <div className="text-xs font-bold uppercase tracking-wider text-ink-700">Extras</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {extras.map((e) => {
                  const on = selected.some((x) => x.id === e.id);
                  return (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => toggle(e)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-full border-2 px-3.5 py-2 text-sm font-semibold transition-colors",
                        on ? "border-brand-500 bg-brand-500 text-white" : "border-ink-200 bg-white text-ink-700 hover:border-brand-300",
                      )}
                    >
                      {on && <Check className="h-3.5 w-3.5" />}
                      {e.name}
                      <span className={on ? "text-white/80" : "text-ink-400"}>+{formatMXN(e.price)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 text-xs font-bold uppercase tracking-wider text-ink-700">Notas para cocina</div>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value.slice(0, 140))}
                placeholder="Sin cebolla, bien dorado…"
                className="mt-1.5 w-full rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-sm outline-none focus:border-brand-500"
              />
            </div>

            <div className="flex items-center gap-3 border-t border-ink-100 bg-white px-5 py-4">
              <div className="flex items-center gap-1 rounded-full border border-ink-200">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-brand-50"
                  aria-label="Restar"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-6 text-center font-bold">{qty}</span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(30, q + 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-brand-50"
                  aria-label="Sumar"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              <button
                type="button"
                className="btn-primary flex-1"
                onClick={() => {
                  add(item, { qty, extras: selected, notes });
                  onClose();
                  openCart();
                }}
              >
                Agregar · {formatMXN(unit * qty)}
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
