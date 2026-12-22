"use client";

import { collectionLabel } from "@/lib/pricing";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { Bike, Check, ChefHat, ClipboardCheck, Home, MapPin, PackageCheck, Store, XCircle } from "lucide-react";
import { formatMXN } from "@/lib/menu";
import type { TrackingView, WebOrderStatus } from "@/lib/types";
import { RESTAURANT } from "@/lib/whatsapp";
import { cn } from "@/lib/utils";
import { ServiceFeeRow } from "./service-fee-row";
import { PaymentPanel } from "./payment-panel";
import { saveLastOrder } from "./last-order";

const FINAL: WebOrderStatus[] = ["delivered", "cancelled"];
const REVIVE_WINDOW_MS = 3 * 60 * 60 * 1000;

/** Un pedido en línea cancelado sin pago aún puede revivir si el pago llega tarde. */
const mayRevive = (o: TrackingView) =>
  o.status === "cancelled" &&
  o.paymentMethod === "online" &&
  o.paymentStatus !== "paid" &&
  Date.now() - new Date(o.createdAt).getTime() < REVIVE_WINDOW_MS;

function steps(order: TrackingView) {
  const delivery = order.fulfillment === "delivery";
  return [
    { key: "received", label: "Recibido", hint: "Tu pedido ya está en el sistema", icon: ClipboardCheck },
    { key: "preparing", label: "Preparando", hint: "Está en la parrilla", icon: ChefHat },
    {
      key: "ready",
      label: delivery ? "Pedido listo" : "Listo para recoger",
      hint: delivery ? "Esperando al repartidor" : "Pasa por él a la sucursal",
      icon: PackageCheck,
    },
    ...(delivery ? [{ key: "on_the_way", label: "En camino", hint: "El repartidor va hacia tu casa", icon: Bike }] : []),
    {
      key: "delivered",
      label: delivery ? "Entregado" : "Recogido",
      hint: "¡Buen provecho!",
      icon: delivery ? Home : Store,
    },
  ] as const;
}

const RANK: Record<WebOrderStatus, number> = {
  awaiting_payment: 0, received: 1, preparing: 2, ready: 3, on_the_way: 4, delivered: 5, cancelled: -1,
};

export function OrderTracker({ initial }: { initial: TrackingView }) {
  const [order, setOrder] = useState(initial);
  const params = useSearchParams();
  const confirmed = useRef(false);

  useEffect(() => saveLastOrder(initial.token, initial.code), [initial.token, initial.code]);

  // Regreso desde Mercado Pago / Stripe → confirmar contra el proveedor
  useEffect(() => {
    const pago = params.get("pago");
    // También si aparece "cancelado": el pago pudo llegar justo después de cancelar
    if (!pago || confirmed.current || order.paymentMethod !== "online" || order.paymentStatus === "paid") return;
    confirmed.current = true;
    fetch("/api/payments/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: order.token,
        provider: pago === "mp" ? "mercadopago" : "stripe",
        paymentId: params.get("payment_id") ?? undefined,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((t) => t && setOrder(t))
      .catch(() => {});
  }, [params, order.paymentMethod, order.paymentStatus, order.token]);

  // Seguimiento en vivo
  useEffect(() => {
    const revivable = mayRevive(order);
    if (FINAL.includes(order.status) && !revivable) return;
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch(`/api/orders/${order.token}`, { cache: "no-store" });
        if (res.ok && alive) setOrder(await res.json());
      } catch {}
    };
    const t = setInterval(tick, revivable ? 15000 : order.status === "awaiting_payment" ? 5000 : 8000);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.status, order.token, order.paymentStatus]);

  const list = steps(order);
  const current = RANK[order.status];
  const currentStep = list.find((s) => s.key === order.status);

  return (
    <div className="container-page max-w-3xl pb-24 pt-28">
      <div className="text-center">
        <div className="inline-flex items-center gap-2 rounded-full border-2 border-brand-500/30 bg-brand-50 px-4 py-1.5 text-sm font-bold uppercase tracking-wider text-brand-600">
          {order.fulfillment === "delivery" ? <Bike className="h-4 w-4" /> : <Store className="h-4 w-4" />}
          {order.fulfillment === "delivery" ? "A domicilio" : "Para recoger"}
        </div>
        <h1 className="mt-5 font-display text-5xl text-ink-900 sm:text-6xl">
          Pedido <span className="text-brand-500">{order.code}</span>
        </h1>
        <p className="mt-2 text-ink-600">
          {order.customerName}
          {order.posOrderNumber != null && (
            <>
              {" · "}
              <span className="font-semibold">Número de cocina #{order.posOrderNumber}</span>
            </>
          )}
        </p>
      </div>

      <div className="mt-10">
        {order.paidWaiting ? (
          <div className="rounded-3xl bg-amber-50 p-6 text-amber-900">
            <div className="font-display text-3xl">Recibimos tu pago</div>
            <p className="mt-1 text-sm">
              Tu pedido está en espera de revisión. No vuelvas a pagar. Si necesitas ayuda, escríbenos al{" "}
              <a href={`https://wa.me/${RESTAURANT.whatsappE164}`} className="font-semibold underline">
                {RESTAURANT.whatsappDisplay}
              </a>
              .
            </p>
          </div>
        ) : order.status === "awaiting_payment" ? (
          <PaymentPanel order={order} onUpdate={setOrder} />
        ) : order.status === "cancelled" ? (
          <div className="flex items-center gap-3 rounded-3xl bg-red-50 p-6 text-red-700">
            <XCircle className="h-6 w-6" /> Este pedido fue cancelado.
          </div>
        ) : (
          <div className="rounded-3xl bg-white p-6 shadow-[0_2px_30px_-12px_rgba(0,0,0,0.2)] sm:p-8">
            {currentStep && (
              <motion.div key={order.status} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-8 text-center">
                <div className="font-display text-4xl text-ink-900">{currentStep.label}</div>
                <div className="mt-1 text-ink-500">{currentStep.hint}</div>
              </motion.div>
            )}
            <ol className="relative space-y-6">
              {list.map((s, i) => {
                const done = RANK[s.key as WebOrderStatus] < current || order.status === "delivered";
                const active = s.key === order.status;
                const Icon = s.icon;
                return (
                  <li key={s.key} className="relative flex items-center gap-4">
                    {i < list.length - 1 && (
                      <span
                        className={cn(
                          "absolute left-6 top-12 h-6 w-0.5 -translate-x-1/2",
                          done ? "bg-brand-500" : "bg-ink-200",
                        )}
                      />
                    )}
                    <span
                      className={cn(
                        "relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                        done && "border-brand-500 bg-brand-500 text-white",
                        active && !done && "border-brand-500 bg-brand-50 text-brand-600",
                        !done && !active && "border-ink-200 bg-white text-ink-300",
                      )}
                    >
                      {done ? <Check className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
                      {active && !done && <span className="absolute inset-0 animate-ping rounded-full border-2 border-brand-400" />}
                    </span>
                    <div>
                      <div className={cn("font-bold", done || active ? "text-ink-900" : "text-ink-400")}>{s.label}</div>
                      {active && <div className="text-sm text-ink-500">{s.hint}</div>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </div>

      <div className="mt-6 rounded-3xl bg-white p-6 shadow-[0_2px_30px_-12px_rgba(0,0,0,0.15)]">
        <h2 className="font-display text-2xl text-ink-900">Tu pedido</h2>
        <ul className="mt-4 divide-y divide-ink-100">
          {order.items.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 py-2.5 text-sm">
              <div>
                <span className="font-semibold">{l.qty}× {l.name}</span>
                {l.extras.length > 0 && <div className="text-xs text-brand-700">+ {l.extras.map((e) => e.name).join(", ")}</div>}
                {l.notes && <div className="text-xs italic text-ink-500">“{l.notes}”</div>}
              </div>
              <span className="shrink-0 font-semibold">{formatMXN(l.unitPrice * l.qty)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 space-y-1 border-t border-dashed border-ink-200 pt-3 text-sm">
          <div className="flex justify-between"><span className="text-ink-500">Subtotal</span><span>{formatMXN(order.subtotal)}</span></div>
          {order.serviceFee > 0 && <ServiceFeeRow amount={order.serviceFee} />}
          {order.fulfillment === "delivery" && (
            <div className="flex justify-between"><span className="text-ink-500">Envío</span><span>{order.deliveryFee ? formatMXN(order.deliveryFee) : "Gratis"}</span></div>
          )}
          <div className="flex justify-between pt-1 font-display text-2xl"><span>Total</span><span className="text-brand-500">{formatMXN(order.total)}</span></div>
          <div className="pt-1 text-ink-600">
            {order.paymentMethod === "online"
              ? order.paymentStatus === "paid" ? "✅ Pagado en línea" : "Pago en línea pendiente"
              : order.paymentStatus === "paid"
                ? order.posMethod === "card" ? "✅ Pagado con terminal" : order.posMethod === "cash" ? "✅ Pagado en efectivo" : "✅ Pagado"
                : `Pagas ${collectionLabel(order.requestedCollectionMethod)} ${order.fulfillment === "delivery" ? "al recibir" : "al recoger"}`}
          </div>
        </div>
        {order.addressText && (
          <div className="mt-4 flex items-start gap-2 rounded-2xl bg-ink-50 p-3 text-sm text-ink-700">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" /> {order.addressText}
          </div>
        )}
      </div>

      <p className="mt-6 text-center text-sm text-ink-500">
        ¿Dudas con tu pedido? Escríbenos al{" "}
        <a className="font-semibold text-brand-600" href={`https://wa.me/${RESTAURANT.whatsappE164}?text=${encodeURIComponent(`Hola, pregunto por mi pedido ${order.code}`)}`} target="_blank" rel="noopener noreferrer">
          WhatsApp {RESTAURANT.whatsappDisplay}
        </a>
      </p>
    </div>
  );
}
