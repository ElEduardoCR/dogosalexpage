"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { MenuExtra, MenuItem } from "@/lib/menu";
import type { StoreStatus } from "@/lib/server/menu";
import { reconcileCart } from "@/lib/store";

export interface MenuData {
  items: MenuItem[];
  extras: MenuExtra[];
  status: StoreStatus;
}

const Ctx = createContext<MenuData>({
  items: [],
  extras: [],
  status: { open: false, acceptingOrders: false, onlineRequired: false, changesInMs: null },
});

export function useMenu() {
  return useContext(Ctx);
}

/**
 * Menú vivo del sistema. Llega pre-renderizado desde el servidor y se
 * refresca cada minuto (precios, agotados, abierto/cerrado).
 */
export function MenuProvider({ initial, children }: { initial: MenuData; children: React.ReactNode }) {
  const [data, setData] = useState<MenuData>(initial);

  useEffect(() => {
    reconcileCart(data.items, data.extras);
  }, [data.items, data.extras]);

  useEffect(() => {
    let alive = true;
    let latest = 0;
    let boundary: ReturnType<typeof setTimeout> | undefined;
    function schedule(status: StoreStatus) {
      clearTimeout(boundary);
      if (status.changesInMs == null) return;
      // Cambia a pago obligatorio o cierra ventas aun con el carrito abierto.
      boundary = setTimeout(() => {
        if (!alive) return;
        const next = status.onlineRequired
          ? { ...status, acceptingOrders: false, onlineRequired: false, changesInMs: null }
          : { ...status, onlineRequired: true, changesInMs: 90 * 60_000 };
        setData((prev) => ({ ...prev, status: next }));
        schedule(next);
        void refresh();
      }, status.changesInMs);
    }
    async function refresh() {
      const id = ++latest;
      try {
        const res = await fetch("/api/menu", { cache: "no-store" });
        if (!res.ok) return;
        const next: MenuData = await res.json();
        if (alive && id === latest) {
          setData(next);
          schedule(next.status);
        }
      } catch {}
    }
    schedule(initial.status);
    const t = setInterval(refresh, 60_000);
    const onVis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      clearInterval(t);
      clearTimeout(boundary);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [initial.status]);

  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}
