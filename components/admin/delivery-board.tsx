"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle, BarChart3, Bike, ChefHat, CheckCircle2, ChevronDown, Copy, LogOut, MapPin, MessageCircle, Navigation, Phone, RefreshCw, Store, Users, XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { BackofficeOrder } from "@/lib/server/orders";
import type { WebOrderStatus } from "@/lib/types";
import { formatMXN } from "@/lib/menu";
import { formatPhone, type CollectionMethod } from "@/lib/pricing";
import { cn } from "@/lib/utils";

const STATUS_LABEL: Record<WebOrderStatus, string> = {
  awaiting_payment: "Esperando pago",
  received: "Recibido",
  preparing: "Preparando",
  ready: "Listo",
  on_the_way: "En camino",
  delivered: "Entregado",
  cancelled: "Cancelado",
};
const STATUS_COLOR: Record<WebOrderStatus, string> = {
  awaiting_payment: "bg-ink-200 text-ink-700",
  received: "bg-amber-100 text-amber-800",
  preparing: "bg-orange-100 text-orange-800",
  ready: "bg-green-100 text-green-800",
  on_the_way: "bg-blue-100 text-blue-800",
  delivered: "bg-ink-100 text-ink-500",
  cancelled: "bg-red-100 text-red-700",
};

type Tab = "delivery" | "pickup" | "all";
type Action = "start_route" | "delivered" | "cancel" | "send_to_kitchen";

function paymentLabel(o: BackofficeOrder) {
  if (o.paymentStatus === "paid") {
    if (o.paymentMethod === "online") {
      if (o.paymentProvider === "mercadopago") return "Pagado · Mercado Pago";
      if (o.paymentProvider === "stripe") return "Pagado · Stripe";
      return "Pagado en línea";
    }
    if (o.posMethod === "card") return "Pagado con terminal";
    if (o.posMethod === "cash") return "Pagado en efectivo";
    return "Pagado";
  }
  if (o.status === "cancelled") return "Cancelado";
  if (o.paymentMethod === "online") return "Pago en línea pendiente";
  if (o.partialPayment) return "Abono en caja";
  if (o.requestedCollectionMethod === "card") return "Cobrar con terminal";
  if (o.requestedCollectionMethod === "cash") return "Cobrar en efectivo";
  return "Pago al recibir";
}

export function mapsUrl(o: Pick<BackofficeOrder, "lat" | "lng" | "addressText">): string {
  if (o.lat != null && o.lng != null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${o.lat},${o.lng}&travelmode=driving`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.addressText ?? "")}`;
}

export function DeliveryBoard() {
  const [orders, setOrders] = useState<BackofficeOrder[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [tab, setTab] = useState<Tab>("delivery");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/orders", { cache: "no-store" });
      if (res.status === 401) return window.location.reload();
      if (!res.ok) return; // falla temporal: dejamos la lista como está (sin falsas alertas)
      const d = await res.json();
      setOrders(d.orders ?? []);
      // Contador de mensajes (los avisos con sonido los da BackofficeAlerts en todo el back office)
      if (typeof d.unreadMessages === "number") setUnread(d.unreadMessages);
    } catch {
      // se reintenta en el siguiente ciclo
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (o: BackofficeOrder, action: Action, collectionMethod?: CollectionMethod) => {
    if (action === "start_route" && o.status !== "ready" && !confirm("Cocina aún no lo marca como listo. ¿Iniciar viaje de todos modos?")) return;
    if (action === "delivered" && o.paymentMethod === "cash" && o.paymentStatus !== "paid") {
      if (!collectionMethod || o.partialPayment) return;
      const card = collectionMethod === "card";
      const changed = o.requestedCollectionMethod && o.requestedCollectionMethod !== collectionMethod
        ? card
          ? "El cliente eligió efectivo. Vas a registrar un pago con terminal."
          : "El cliente eligió terminal. Vas a registrar un pago en efectivo."
        : "";
      const shipping = o.deliveryFee > 0
        ? card
          ? `El negocio te entrega ${formatMXN(o.deliveryFee)} por el envío.`
          : `${formatMXN(o.total - o.deliveryFee)} van a caja y ${formatMXN(o.deliveryFee)} son del repartidor.`
        : "";
      const prompt = card
        ? `¿La terminal ya aprobó el cobro de ${formatMXN(o.total)}? Este botón solo registra el pago.`
        : `¿Ya recibiste ${formatMXN(o.total)} en efectivo?`;
      if (!confirm([changed, prompt, shipping].filter(Boolean).join("\n\n"))) return;
    }
    if (action === "cancel" && !confirm("¿Cancelar este pedido sin pagar?")) return;
    if (action === "send_to_kitchen" && !confirm("¿Ya hablaste con el cliente? El pedido entra a cocina ahora.")) return;
    setBusyId(o.id);
    try {
      const res = await fetch(`/api/admin/orders/${o.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, collectionMethod }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      toast.success(
        action === "start_route" ? "Viaje iniciado: el cliente ya ve «En camino»"
          : action === "delivered" ? "Pedido entregado"
          : action === "send_to_kitchen" ? "Enviado a cocina"
          : "Pedido cancelado",
      );
      await load();
    } catch (e) {
      toast.error((e as Error).message || "No se pudo actualizar");
    } finally {
      setBusyId(null);
    }
  };

  const logout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    window.location.reload();
  };

  const filtered = (orders ?? []).filter((o) => tab === "all" || o.fulfillment === tab);
  const active = filtered.filter((o) => !["delivered", "cancelled"].includes(o.status));
  const done = filtered.filter((o) => ["delivered", "cancelled"].includes(o.status));
  const count = (t: Tab) =>
    (orders ?? []).filter((o) => (t === "all" || o.fulfillment === t) && !["delivered", "cancelled"].includes(o.status)).length;

  return (
    <div className="mx-auto max-w-3xl px-4 pb-20 pt-4">
      <header className="sticky top-0 z-10 -mx-4 mb-4 bg-ink-900 px-4 py-3 text-cream shadow-lg">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/logo.png" alt="" className="h-10 w-10 rounded-full ring-2 ring-brand-500" />
            <div>
              <div className="font-display text-xl leading-none">Pedidos web</div>
              <div className="text-xs text-ink-300">Se actualiza solo cada 10 s</div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={load} className="rounded-full p-2 hover:bg-ink-700" aria-label="Actualizar">
              <RefreshCw className={cn("h-5 w-5", loading && "animate-spin")} />
            </button>
            <Link href="/repartidor/mensajes" className="relative rounded-full p-2 hover:bg-ink-700" aria-label={`Mensajes${unread ? ` (${unread} sin leer)` : ""}`}>
              <MessageCircle className="h-5 w-5" />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#25D366] px-1 text-[10px] font-bold text-white">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
            <Link href="/repartidor/estadisticas" className="rounded-full p-2 hover:bg-ink-700" aria-label="Estadísticas">
              <BarChart3 className="h-5 w-5" />
            </Link>
            <Link href="/repartidor/clientes" className="rounded-full p-2 hover:bg-ink-700" aria-label="Clientes">
              <Users className="h-5 w-5" />
            </Link>
            <button onClick={logout} className="rounded-full p-2 hover:bg-ink-700" aria-label="Salir">
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1 rounded-full bg-ink-700 p-1 text-sm font-bold">
          {([
            ["delivery", "Domicilio"],
            ["pickup", "Recoger"],
            ["all", "Todos"],
          ] as const).map(([t, label]) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn("rounded-full py-2", tab === t ? "bg-brand-500 text-white" : "text-ink-200")}
            >
              {label} {count(t) > 0 && <span className="ml-1 rounded-full bg-white/20 px-1.5">{count(t)}</span>}
            </button>
          ))}
        </div>
      </header>

      {orders === null ? (
        <p className="py-20 text-center text-ink-500">Cargando…</p>
      ) : active.length === 0 ? (
        <p className="py-16 text-center text-ink-500">No hay pedidos activos.</p>
      ) : (
        <div className="space-y-4">
          {active.map((o) => (
            <OrderCard key={o.id} o={o} busy={busyId === o.id} onAct={act} />
          ))}
        </div>
      )}

      {done.length > 0 && (
        <details className="mt-8">
          <summary className="cursor-pointer text-sm font-bold uppercase tracking-wider text-ink-500">
            Entregados / cancelados ({done.length})
          </summary>
          <div className="mt-3 space-y-3 opacity-80">
            {done.map((o) => (
              <OrderCard key={o.id} o={o} busy={false} onAct={act} compact />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function OrderCard({
  o,
  busy,
  onAct,
  compact = false,
}: {
  o: BackofficeOrder;
  busy: boolean;
  onAct: (o: BackofficeOrder, a: Action, collectionMethod?: CollectionMethod) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(!compact);
  const time = new Date(o.createdAt).toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Chihuahua",
  });
  const canStart = o.fulfillment === "delivery" && ["received", "preparing", "ready"].includes(o.status) && o.sentToPos;
  const canDeliver =
    o.sentToPos &&
    ((o.fulfillment === "delivery" && o.status === "on_the_way") ||
      (o.fulfillment === "pickup" && ["received", "preparing", "ready"].includes(o.status)));
  const needsCollection = o.paymentMethod === "cash" && o.paymentStatus !== "paid";
  const expectsCard = needsCollection && !o.partialPayment && o.requestedCollectionMethod === "card";
  const bringTerminal = canStart && expectsCard;
  const payment = paymentLabel(o);
  const canSendToKitchen = o.paymentStatus === "paid" && !o.sentToPos && o.status !== "delivered";
  const fullAddress = [o.addressText, o.addressRefs].filter(Boolean).join(" · ");

  return (
    <article className={cn("overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-ink-100", o.status === "ready" && "ring-2 ring-green-500")}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ink-900 text-cream">
            {o.fulfillment === "delivery" ? <Bike className="h-5 w-5" /> : <Store className="h-5 w-5" />}
          </span>
          <div>
            <div className="font-display text-2xl leading-none text-ink-900">
              {o.code}
              {o.posOrderNumber != null && <span className="ml-2 text-base text-ink-400">#{o.posOrderNumber}</span>}
            </div>
            <div className="text-sm text-ink-500">
              {o.customerName} · {time}
            </div>
            {bringTerminal ? (
              <span className="mt-1 inline-block rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">
                Llevar terminal
              </span>
            ) : !open && o.status !== "cancelled" && (
              <div className={cn("mt-1 text-xs font-bold", o.paymentStatus === "paid" ? "text-green-800" : "text-amber-900")}>
                {payment}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn("rounded-full px-3 py-1 text-xs font-bold", STATUS_COLOR[o.status])}>{STATUS_LABEL[o.status]}</span>
          <ChevronDown className={cn("h-4 w-4 text-ink-400 transition-transform", open && "rotate-180")} />
        </div>
      </button>

      {open && (
        <div className="space-y-4 border-t border-ink-100 px-5 py-4">
          {o.fulfillment === "delivery" && (
            <div className="rounded-2xl bg-ink-50 p-4">
              <div className="flex items-start gap-2 text-ink-900">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
                <div>
                  <div className="font-semibold">{o.addressText}</div>
                  {o.addressRefs && <div className="text-sm text-ink-600">{o.addressRefs}</div>}
                  {o.lat == null && <div className="mt-1 text-xs text-amber-700">Sin pin en el mapa: se buscará por la dirección escrita.</div>}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <a
                  href={mapsUrl(o)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 rounded-full bg-[#1a73e8] py-3 text-sm font-bold text-white"
                >
                  <Navigation className="h-4 w-4" /> Google Maps
                </a>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(fullAddress);
                    toast.success("Dirección copiada");
                  }}
                  className="flex items-center justify-center gap-2 rounded-full border-2 border-ink-200 bg-white py-3 text-sm font-bold text-ink-700"
                >
                  <Copy className="h-4 w-4" /> Copiar dirección
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 text-sm">
            <a href={`tel:+52${o.customerPhone}`} className="flex items-center gap-1.5 rounded-full bg-ink-100 px-3 py-2 font-semibold text-ink-800">
              <Phone className="h-4 w-4" /> {formatPhone(o.customerPhone)}
            </a>
            <a
              href={`https://wa.me/52${o.customerPhone}?text=${encodeURIComponent(`Hola ${o.customerName}, soy de Dogos El Alex, sobre tu pedido ${o.code}.`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-[#25D366] px-3 py-2 font-semibold text-white"
            >
              WhatsApp
            </a>
          </div>

          <ul className="space-y-1 text-sm">
            {o.items.map((l, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>
                  <b>{l.qty}×</b> {l.name}
                  {l.extras.length > 0 && <span className="text-brand-700"> + {l.extras.map((e) => e.name).join(", ")}</span>}
                  {l.notes && <span className="italic text-ink-500"> “{l.notes}”</span>}
                </span>
                <span className="shrink-0 text-ink-500">{formatMXN(l.unitPrice * l.qty)}</span>
              </li>
            ))}
            {o.notes && <li className="rounded-xl bg-amber-50 px-3 py-2 text-amber-900">📝 {o.notes}</li>}
          </ul>

          <div
            className={cn(
              "rounded-2xl px-4 py-3",
              o.paymentStatus === "paid" ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900",
            )}
          >
            <div className="flex items-center justify-between gap-2 font-bold">
              <span>{payment}</span>
              <span className="shrink-0 font-display text-2xl">{formatMXN(o.total)}</span>
            </div>
            <div className="mt-1 space-y-0.5 text-xs font-semibold">
              <div className="flex justify-between"><span>Productos</span><span>{formatMXN(o.subtotal)}</span></div>
              {o.serviceFee > 0 && (
                <div className="flex justify-between"><span>Cargos por servicio</span><span>{formatMXN(o.serviceFee)}</span></div>
              )}
              {o.fulfillment === "delivery" && (
                <>
                  <div className="flex justify-between">
                    <span>Envío del repartidor</span>
                    <span>{o.deliveryFee > 0 ? formatMXN(o.deliveryFee) : "Gratis"}</span>
                  </div>
                  {o.deliveryFee > 0 && o.paymentMethod === "cash" && !o.partialPayment && !expectsCard && o.posMethod !== "card" && (
                    <div className="flex justify-between border-t border-current/20 pt-1 font-bold">
                      <span>A caja</span><span>{formatMXN(o.total - o.deliveryFee)}</span>
                    </div>
                  )}
                  {o.deliveryFee > 0 && expectsCard && (
                    <p className="mt-2 border-t border-current/20 pt-2 text-sm">
                      El total ya incluye el envío. Si cobras con terminal, el negocio te entrega {formatMXN(o.deliveryFee)}.
                    </p>
                  )}
                  {o.paymentStatus === "paid" && (
                    <p className="mt-2 border-t border-current/20 pt-2 text-sm font-bold">
                      El pedido ya está pagado. No vuelvas a cobrarlo.
                      {o.deliveryFee > 0 && (o.paymentMethod === "online" || o.posMethod === "card")
                        && ` El negocio te paga ${formatMXN(o.deliveryFee)} por el envío.`}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          {o.needsAttention && (
            <div className="flex gap-2 rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{o.needsAttention}</span>
            </div>
          )}

          {!compact && (
            <div className="grid gap-2">
              {canSendToKitchen && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAct(o, "send_to_kitchen")}
                  className="flex items-center justify-center gap-2 rounded-full bg-ink-900 py-4 text-base font-bold text-cream disabled:opacity-50"
                >
                  <ChefHat className="h-5 w-5" /> Mandar a cocina
                </button>
              )}
              {canStart && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAct(o, "start_route")}
                  className="flex items-center justify-center gap-2 rounded-full bg-brand-500 py-4 text-base font-bold text-white disabled:opacity-50"
                >
                  <Bike className="h-5 w-5" /> Iniciar viaje
                </button>
              )}
              {canDeliver && needsCollection && (
                o.partialPayment ? (
                  <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                    Hay un pago parcial. Completa el cobro en caja antes de marcar la entrega.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-center text-sm font-semibold">Registrar pago y marcar como {o.fulfillment === "delivery" ? "entregado" : "recogido"}</p>
                    <div className="grid grid-cols-2 gap-2">
                      {(["cash", "card"] as const).map((method) => (
                        <button
                          key={method}
                          type="button"
                          disabled={busy}
                          onClick={() => onAct(o, "delivered", method)}
                          className={cn(
                            "min-h-12 rounded-full border-2 border-green-700 px-2 py-2 text-sm font-semibold disabled:opacity-50",
                            o.requestedCollectionMethod && o.requestedCollectionMethod !== method
                              ? "bg-white text-green-800"
                              : "bg-green-700 text-white",
                          )}
                        >
                          {method === "cash" ? "Efectivo" : "Terminal"}
                          {o.requestedCollectionMethod === method && (
                            <span className="block text-xs font-normal">Opción del cliente</span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              )}
              {canDeliver && !needsCollection && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAct(o, "delivered")}
                  className="flex items-center justify-center gap-2 rounded-full bg-green-600 py-4 text-base font-bold text-white disabled:opacity-50"
                >
                  <CheckCircle2 className="h-5 w-5" /> {o.fulfillment === "delivery" ? "Entregado" : "Ya lo recogió"}
                </button>
              )}
              {o.status === "awaiting_payment" && o.paymentStatus !== "paid" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAct(o, "cancel")}
                  className="flex items-center justify-center gap-2 rounded-full border-2 border-red-200 py-3 text-sm font-bold text-red-600"
                >
                  <XCircle className="h-4 w-4" /> Cancelar (no pagó)
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
