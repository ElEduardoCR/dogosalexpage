"use client";

import { motion, useScroll, useTransform } from "motion/react";
import { Utensils } from "lucide-react";
import { useEffect, useState } from "react";
import { useCart } from "@/lib/store";

/**
 * Floating mobile CTA — aparece cuando el carrito no está abierto
 * y permite volver al menú o al carrito.
 */
export function FloatingCTA() {
  const [visible, setVisible] = useState(false);
  const { scrollY } = useScroll();
  const opacity = useTransform(scrollY, [0, 300], [0, 1]);
  // Se calcula desde el estado (no con count()) para que el servidor y el navegador coincidan
  const count = useCart((s) => s.lines.reduce((acc, l) => acc + l.qty, 0));
  const openCart = useCart((s) => s.open);
  const isOpen = useCart((s) => s.isOpen);

  useEffect(() => {
    const unsub = opacity.on("change", (v) => setVisible(v > 0.5));
    return () => unsub();
  }, [opacity]);

  if (isOpen) return null;

  return (
    <motion.div
      initial={{ y: 100 }}
      animate={{ y: visible ? 0 : 100 }}
      transition={{ type: "spring", stiffness: 300, damping: 30 }}
      className="fixed bottom-4 left-4 right-4 z-40 md:hidden"
    >
      <div className="flex items-center gap-2 rounded-full border-2 border-ink-900 bg-cream p-1.5 shadow-2xl">
        <a
          href="#menu"
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-brand-500 text-sm font-bold text-white"
        >
          <Utensils className="h-4 w-4" />
          Ver menú
        </a>
        <button
          type="button"
          onClick={openCart}
          className="relative flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-ink-900 text-sm font-bold text-cream"
        >
          Ver pedido
          {count > 0 && (
            <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-500 px-1.5 text-xs font-bold text-white">
              {count}
            </span>
          )}
        </button>
      </div>
    </motion.div>
  );
}
