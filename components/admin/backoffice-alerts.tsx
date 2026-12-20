"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";

/**
 * Avisos con sonido para TODO el back office (tablero, mensajes, estadísticas…):
 * pedido nuevo y mensaje nuevo de WhatsApp. Lo visto se guarda en la sesión para
 * no perder avisos al cambiar de pantalla ni repetirlos al volver.
 */

// Un solo AudioContext, activado al soltar el dedo (iPhone sólo lo permite así)
let audio: AudioContext | null = null;
function unlockAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state !== "running") void audio.resume();
  } catch {}
}
const UNLOCK_EVENTS = ["pointerup", "touchend", "click", "keydown"] as const;

function beep(freq = 880) {
  try {
    const ctx = audio;
    if (!ctx || ctx.state !== "running") return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.2, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    o.start();
    o.stop(ctx.currentTime + 0.5);
  } catch {}
}

const KEY = "dea_alerts_v1";
type Seen = { orders: string[]; lastInbound: string | null };

export function BackofficeAlerts() {
  const path = usePathname();
  const pathRef = useRef(path);
  pathRef.current = path;

  useEffect(() => {
    let stopped = false;
    let seq = 0;
    const read = (): Seen | null => {
      try {
        return JSON.parse(sessionStorage.getItem(KEY) ?? "null");
      } catch {
        return null;
      }
    };
    const tick = async () => {
      const mine = ++seq;
      try {
        const res = await fetch("/api/admin/alerts", { cache: "no-store" });
        if (res.status === 401) {
          stopped = true; // pantalla de entrada: nada que avisar
          return;
        }
        if (!res.ok || mine !== seq) return; // respuesta vieja: se ignora
        const d: { orders: string[]; lastInbound: string | null } = await res.json();
        const prev = read();
        if (prev) {
          const fresh = d.orders.filter((id) => !prev.orders.includes(id));
          if (fresh.length) {
            beep();
            toast.success(fresh.length > 1 ? `¡${fresh.length} pedidos web nuevos!` : "¡Nuevo pedido web!", {
              action: pathRef.current !== "/repartidor" ? { label: "Ver", onClick: () => (window.location.href = "/repartidor") } : undefined,
            });
          }
          if (d.lastInbound && (!prev.lastInbound || d.lastInbound > prev.lastInbound)) {
            beep(660);
            toast("💬 Nuevo mensaje de WhatsApp", {
              action: pathRef.current.startsWith("/repartidor/mensajes")
                ? undefined
                : { label: "Ver", onClick: () => (window.location.href = "/repartidor/mensajes") },
            });
          }
        }
        // Se guardan también los que ya se atendieron para no volver a avisar si reaparecen
        const orders = Array.from(new Set([...(prev?.orders ?? []), ...d.orders])).slice(-300);
        sessionStorage.setItem(KEY, JSON.stringify({ orders, lastInbound: d.lastInbound ?? prev?.lastInbound ?? null }));
      } catch {}
    };
    tick();
    const t = setInterval(() => !stopped && tick(), 10_000);
    UNLOCK_EVENTS.forEach((e) => window.addEventListener(e, unlockAudio, { capture: true }));
    return () => {
      clearInterval(t);
      UNLOCK_EVENTS.forEach((e) => window.removeEventListener(e, unlockAudio, { capture: true }));
    };
  }, []);

  return null;
}
