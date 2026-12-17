"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Receipt } from "lucide-react";

const KEY = "dea_last_order";
const TTL_MS = 12 * 60 * 60 * 1000;

export function saveLastOrder(token: string, code: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ token, code, at: Date.now() }));
    window.dispatchEvent(new Event("dea:last-order"));
  } catch {}
}

/** Acceso rápido al seguimiento del último pedido (12 h). */
export function LastOrderLink({ className = "" }: { className?: string }) {
  const [last, setLast] = useState<{ token: string; code: string } | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return;
        const d = JSON.parse(raw);
        if (Date.now() - d.at < TTL_MS) setLast(d);
      } catch {}
    };
    read();
    window.addEventListener("dea:last-order", read);
    return () => window.removeEventListener("dea:last-order", read);
  }, []);
  if (!last) return null;
  return (
    <Link
      href={`/pedido/${last.token}`}
      className={`flex h-11 items-center gap-2 rounded-full border-2 border-brand-500 bg-white px-4 text-sm font-semibold text-brand-600 transition-colors hover:bg-brand-50 ${className}`}
    >
      <Receipt className="h-4 w-4" />
      <span className="hidden sm:inline">Mi pedido</span>
    </Link>
  );
}
