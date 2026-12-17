"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { MenuExtra, MenuItem } from "@/lib/menu";
import { reconcileCart } from "@/lib/store";

export interface MenuData {
  items: MenuItem[];
  extras: MenuExtra[];
  status: { open: boolean; acceptingOrders: boolean };
}

const Ctx = createContext<MenuData>({
  items: [],
  extras: [],
  status: { open: false, acceptingOrders: false },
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
  }, [data]);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const res = await fetch("/api/menu", { cache: "no-store" });
        if (res.ok && alive) setData(await res.json());
      } catch {}
    };
    const t = setInterval(refresh, 60_000);
    const onVis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}
