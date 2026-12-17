"use client";

import Image from "next/image";
import { motion } from "motion/react";
import { Plus, Check, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { MenuItem } from "@/lib/menu";
import { formatMXN } from "@/lib/menu";
import { useCart } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useMenu } from "./menu-provider";

export function MenuCard({
  item,
  index,
  canOrder,
  onCustomize,
}: {
  item: MenuItem;
  index: number;
  canOrder: boolean;
  onCustomize: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const add = useCart((s) => s.add);
  const { extras } = useMenu();
  const disabled = !canOrder || item.soldOut;

  const handleAdd = () => {
    if (disabled) return;
    add(item);
    setAdding(true);
    setTimeout(() => setAdding(false), 1200);
  };

  return (
    <motion.article
      initial={{ opacity: 0, y: 30 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-50px" }}
      transition={{ duration: 0.5, delay: index * 0.05, ease: [0.22, 1, 0.36, 1] }}
      className={cn("card-product group flex h-full flex-col", item.soldOut && "opacity-70")}
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-brand-100 to-brand-300">
        <Image
          src={item.image}
          alt={item.name}
          fill
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
          className={cn(
            "object-cover transition-transform duration-700 group-hover:scale-110",
            item.soldOut && "grayscale",
          )}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-900/40 via-transparent to-transparent" />
        {item.badge && !item.soldOut && (
          <div className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-cream/95 px-3 py-1 text-xs font-bold uppercase tracking-wider text-brand-600 shadow-md backdrop-blur">
            {item.badge === "Bestseller" && "⭐ "}
            {item.badge === "Signature" && "👑 "}
            {item.badge}
          </div>
        )}
        {item.soldOut && (
          <div className="absolute left-3 top-3 rounded-full bg-ink-900 px-3 py-1 text-xs font-bold uppercase tracking-wider text-cream">
            Agotado por hoy
          </div>
        )}
        <div className="absolute right-3 top-3 rounded-full bg-ink-900/80 px-3 py-1.5 font-display text-lg text-white shadow-md backdrop-blur">
          {formatMXN(item.price)}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <h3 className="font-display text-2xl leading-tight text-ink-900">{item.name}</h3>
        <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-500">{item.description}</p>

        <div className="mt-4 flex gap-2">
          <motion.button
            type="button"
            onClick={handleAdd}
            disabled={disabled}
            whileTap={disabled ? undefined : { scale: 0.95 }}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 rounded-full px-5 py-3 font-semibold transition-all duration-300",
              disabled
                ? "cursor-not-allowed bg-ink-100 text-ink-400"
                : adding
                  ? "bg-ink-900 text-cream"
                  : "bg-brand-500 text-white hover:bg-brand-600 hover:shadow-[0_10px_25px_-10px_rgba(242,92,0,0.6)]",
            )}
          >
            {item.soldOut ? (
              "Agotado"
            ) : !canOrder ? (
              "Cerrado"
            ) : adding ? (
              <>
                <Check className="h-4 w-4" />
                ¡Agregado!
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                Agregar
              </>
            )}
          </motion.button>
          {!disabled && item.allowsExtras && extras.length > 0 && (
            <button
              type="button"
              onClick={onCustomize}
              className="flex items-center justify-center gap-1.5 rounded-full border-2 border-ink-200 bg-white px-4 text-sm font-semibold text-ink-700 transition-colors hover:border-brand-500 hover:text-brand-600"
              aria-label={`Personalizar ${item.name}`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">Extras</span>
            </button>
          )}
        </div>
      </div>
    </motion.article>
  );
}
