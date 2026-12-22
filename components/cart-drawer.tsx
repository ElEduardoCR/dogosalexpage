"use client";

import { motion, AnimatePresence } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Trash2, ShoppingBag, X, ArrowRight, Bike, Store } from "lucide-react";
import { useCart } from "@/lib/store";
import { formatMXN } from "@/lib/menu";
import { computeTotals, FREE_DELIVERY_THRESHOLD, SERVICE_FEE_PERCENT, type Fulfillment, type CheckoutMethod } from "@/lib/pricing";
import { CheckoutForm } from "./checkout-form";
import { ServiceFeeRow } from "./service-fee-row";
import { useMenu } from "./menu-provider";
import { saveLastOrder } from "./last-order";
import { cn } from "@/lib/utils";

export function CartDrawer() {
  const router = useRouter();
  const lines = useCart((s) => s.lines);
  const isOpen = useCart((s) => s.isOpen);
  const close = useCart((s) => s.close);
  const setQty = useCart((s) => s.setQty);
  const remove = useCart((s) => s.remove);
  const subtotal = useCart((s) => s.subtotal());
  const clear = useCart((s) => s.clear);
  const mode = useCart((s) => s.mode);
  const setMode = useCart((s) => s.setMode);
  const { status } = useMenu();

  const [step, setStep] = useState<"cart" | "checkout">("cart");
  const [submitting, setSubmitting] = useState(false);
  const [preferredPayment, setPreferredPayment] = useState<CheckoutMethod>("cash");
  const paymentMethod = status.onlineRequired ? "online" : preferredPayment;
  const effectiveMode: Fulfillment = mode ?? "pickup";
  const totals = computeTotals(subtotal, effectiveMode, paymentMethod === "online" ? "online" : "cash");
  // Conserva el identificador al salir y volver al mismo carrito tras un error de red.
  const requestId = useRef<string | null>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  useEffect(() => {
    requestId.current = null;
  }, [lines, mode, paymentMethod, totals.total]);
  useEffect(() => {
    if (scrollArea.current) scrollArea.current.scrollTop = 0;
  }, [step]);

  useEffect(() => {
    if (!isOpen) {
      const t = setTimeout(() => setStep("cart"), 400);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  // Cerrar con Esc
  useEffect(() => {
    if (!isOpen || submitting) return;
    // El diálogo del cargo por servicio consume primero la tecla Escape.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, close, submitting]);

  useEffect(() => {
    document.body.style.overflow = isOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  useEffect(() => {
    if (lines.length === 0) {
      setStep("cart");
      setPreferredPayment("cash");
    }
  }, [lines.length]);

  const onPlaced = (token: string, code: string) => {
    saveLastOrder(token, code);
    clear();
    close();
    router.push(`/pedido/${token}`);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            onClick={submitting ? undefined : close}
            className="fixed inset-0 z-[60] bg-ink-900/60 backdrop-blur-sm"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 300, damping: 35 }}
            className="fixed right-0 top-0 z-[70] flex h-[100dvh] w-full max-w-md flex-col bg-cream shadow-2xl"
            data-lenis-prevent
            role="dialog"
            aria-modal="true"
            aria-label="Tu pedido"
          >
            <div className="relative flex items-center justify-between border-b border-ink-100 bg-ink-900 px-6 py-5 text-cream">
              <div className="absolute inset-0 grain opacity-30" />
              <div className="relative">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="h-5 w-5 text-brand-400" />
                  <h2 className="font-display text-2xl">{step === "cart" ? "Tu pedido" : "Confirmar pedido"}</h2>
                </div>
                <p className="mt-1 text-xs text-ink-300">
                  {step === "cart"
                    ? `${lines.length} ${lines.length === 1 ? "producto" : "productos"}`
                    : effectiveMode === "delivery"
                      ? "A domicilio"
                      : "Para recoger en sucursal"}
                </p>
              </div>
              <button
                type="button"
                onClick={close}
                disabled={submitting}
                className="relative rounded-full p-3 disabled:opacity-40 transition-colors hover:bg-ink-700"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div ref={scrollArea} className="flex-1 overflow-y-auto overscroll-contain">
              <AnimatePresence mode="wait">
                {step === "cart" ? (
                  <motion.div key="cart" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="px-6 py-6">
                    {lines.length === 0 ? (
                      <EmptyState onClose={close} />
                    ) : (
                      <>
                        <ModeToggle value={effectiveMode} onChange={setMode} />
                        <ul className="mt-5 space-y-4">
                          <AnimatePresence initial={false}>
                            {lines.map((l) => (
                              <motion.li
                                key={l.lineId}
                                layout
                                initial={{ opacity: 0, x: 30 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 50, height: 0 }}
                                transition={{ duration: 0.3 }}
                                className="flex gap-3 rounded-2xl bg-white p-3 shadow-sm"
                              >
                                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-brand-50">
                                  <Image src={l.image} alt={l.name} fill sizes="80px" className="object-cover" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start justify-between gap-2">
                                    <h3 className="line-clamp-2 font-semibold text-ink-900">{l.name}</h3>
                                    <button
                                      type="button"
                                      onClick={() => remove(l.lineId)}
                                      className="rounded-full p-1 text-ink-400 transition-colors hover:bg-red-50 hover:text-red-500"
                                      aria-label="Eliminar"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                  {l.extras.length > 0 && (
                                    <div className="mt-0.5 text-xs text-brand-700">+ {l.extras.map((e) => e.name).join(", ")}</div>
                                  )}
                                  {l.notes && <div className="mt-0.5 text-xs italic text-ink-500">“{l.notes}”</div>}
                                  <div className="mt-1 text-sm text-ink-500">{formatMXN(l.unitPrice)} c/u</div>
                                  <div className="mt-2 flex items-center justify-between">
                                    <div className="flex items-center gap-1 rounded-full border border-ink-200 bg-white">
                                      <button
                                        type="button"
                                        onClick={() => setQty(l.lineId, l.qty - 1)}
                                        className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-brand-50 hover:text-brand-600 disabled:opacity-30"
                                        disabled={l.qty <= 1}
                                        aria-label="Restar"
                                      >
                                        <Minus className="h-3 w-3" />
                                      </button>
                                      <span className="min-w-6 text-center text-sm font-bold">{l.qty}</span>
                                      <button
                                        type="button"
                                        onClick={() => setQty(l.lineId, l.qty + 1)}
                                        className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-brand-50 hover:text-brand-600"
                                        aria-label="Sumar"
                                      >
                                        <Plus className="h-3 w-3" />
                                      </button>
                                    </div>
                                    <div className="font-display text-lg text-brand-500">{formatMXN(l.unitPrice * l.qty)}</div>
                                  </div>
                                </div>
                              </motion.li>
                            ))}
                          </AnimatePresence>
                        </ul>
                      </>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="checkout"
                    initial={{ opacity: 0, x: 30 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -30 }}
                    transition={{ duration: 0.3 }}
                    className="px-6 py-6"
                  >
                    <CheckoutForm
                      onBack={() => setStep("cart")}
                      onPlaced={onPlaced}
                      onSubmitting={setSubmitting}
                      requestId={requestId}
                      paymentMethod={paymentMethod}
                      onPaymentChange={setPreferredPayment}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {lines.length > 0 && step === "cart" && (
              <motion.div initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="max-h-[60dvh] overflow-y-auto border-t border-ink-100 bg-white px-6 py-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink-500">Subtotal</span>
                  <span className="font-semibold text-ink-700">{formatMXN(totals.subtotal)}</span>
                </div>
                {totals.serviceFee > 0 && <ServiceFeeRow amount={totals.serviceFee} />}
                {effectiveMode === "delivery" && (
                  <div className="mt-1 flex items-center justify-between text-sm">
                    <span className="text-ink-500">Envío</span>
                    <span className={totals.deliveryFee ? "font-semibold text-ink-700" : "font-semibold text-green-600"}>
                      {totals.deliveryFee ? formatMXN(totals.deliveryFee) : "¡Gratis!"}
                    </span>
                  </div>
                )}
                <div className="mt-3 flex items-end justify-between border-t border-dashed border-ink-200 pt-3">
                  <span className="font-display text-2xl text-ink-900">Total</span>
                  <span className="font-display text-3xl text-brand-500">{formatMXN(totals.total)}</span>
                </div>
                <p role="status" className="mt-2 text-xs leading-relaxed text-ink-500">
                  {effectiveMode === "delivery" && totals.subtotal < FREE_DELIVERY_THRESHOLD
                    ? `Te faltan ${formatMXN(FREE_DELIVERY_THRESHOLD - totals.subtotal)} para envío gratis. `
                    : ""}
                  {!status.acceptingOrders
                    ? "Los pedidos en línea cierran a medianoche."
                    : status.onlineRequired
                      ? "Confirma tu celular por SMS y paga en línea antes de medianoche."
                      : paymentMethod === "online"
                        ? `Total con pago en línea. Antes de las 10:30 p. m. también puedes pagar ${effectiveMode === "delivery" ? "al recibir" : "al recoger"} sin cargo por servicio.`
                        : `Efectivo o terminal ${effectiveMode === "delivery" ? "al recibir" : "al recoger"}, sin cargo por servicio. El pago en línea suma ${SERVICE_FEE_PERCENT}% sobre los productos. Desde las 10:30 p. m. solo pago en línea.`}
                </p>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  disabled={!status.acceptingOrders}
                  onClick={() => {
                    if (!mode) setMode(effectiveMode);
                    setStep("checkout");
                  }}
                  className="btn-primary mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {status.acceptingOrders ? (
                    <>
                      Continuar
                      <ArrowRight className="h-4 w-4" />
                    </>
                  ) : (
                    "Estamos cerrados"
                  )}
                </motion.button>
              </motion.div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function ModeToggle({ value, onChange }: { value: Fulfillment; onChange: (m: Fulfillment) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1 rounded-full bg-ink-100 p-1">
      {(["pickup", "delivery"] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={cn(
            "flex items-center justify-center gap-2 rounded-full py-2.5 text-sm font-bold transition-colors",
            value === m ? "bg-white text-ink-900 shadow" : "text-ink-500 hover:text-ink-800",
          )}
        >
          {m === "pickup" ? <Store className="h-4 w-4" /> : <Bike className="h-4 w-4" />}
          {m === "pickup" ? "Para recoger" : "A domicilio"}
        </button>
      ))}
    </div>
  );
}

function EmptyState({ onClose }: { onClose: () => void }) {
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center justify-center py-16 text-center">
      <div className="relative">
        <div className="absolute inset-0 animate-pulse-soft rounded-full bg-brand-200 blur-2xl" />
        <div className="relative flex h-24 w-24 items-center justify-center rounded-full bg-brand-100">
          <ShoppingBag className="h-10 w-10 text-brand-500" />
        </div>
      </div>
      <h3 className="mt-6 font-display text-3xl text-ink-900">Tu pedido está vacío</h3>
      <p className="mt-2 max-w-xs text-ink-500">Agrega lo que se te antoje — dogos, burgers, burritos o una bebida bien fría.</p>
      <Link href="/#menu" onClick={onClose} className="btn-primary mt-6">
        Ver el menú
      </Link>
    </motion.div>
  );
}
