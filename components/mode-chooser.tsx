"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Bike, Store, Clock } from "lucide-react";
import { useCart } from "@/lib/store";
import { DELIVERY_FEE, FREE_DELIVERY_THRESHOLD, SERVICE_FEE_PERCENT, type Fulfillment } from "@/lib/pricing";
import { formatMXN } from "@/lib/menu";
import { useMenu } from "./menu-provider";
import { RESTAURANT } from "@/lib/whatsapp";

const ACK_KEY = "dea_mode_ack";

/** Al entrar: "Para recoger" o "A domicilio". Después abre el menú. */
export function ModeChooser() {
  const setMode = useCart((s) => s.setMode);
  const { status } = useMenu();
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      if (!sessionStorage.getItem(ACK_KEY)) setShow(true);
    } catch {
      setShow(true);
    }
    const reopen = () => setShow(true);
    window.addEventListener("dea:choose-mode", reopen);
    return () => window.removeEventListener("dea:choose-mode", reopen);
  }, []);

  useEffect(() => {
    document.body.style.overflow = show ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [show]);

  const choose = (m: Fulfillment) => {
    setMode(m);
    try {
      sessionStorage.setItem(ACK_KEY, "1");
    } catch {}
    setShow(false);
    setTimeout(() => {
      document.getElementById("menu")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 250);
  };

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[90] flex items-end justify-center bg-ink-900/70 p-4 backdrop-blur-sm sm:items-center"
          data-lenis-prevent
        >
          <motion.div
            initial={{ y: 60, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            className="max-h-[95dvh] w-full max-w-lg overflow-y-auto rounded-[2rem] bg-cream shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mode-title"
          >
            <div className="relative bg-ink-900 px-6 pb-6 pt-7 text-cream">
              <div className="absolute inset-0 grain opacity-30" />
              <div className="relative flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/images/logo.png" alt="" className="h-12 w-12 rounded-full ring-2 ring-brand-500" />
                <div>
                  <div className="font-script text-lg text-brand-400">¡Bienvenido!</div>
                  <h2 id="mode-title" className="font-display text-3xl">¿Cómo quieres tu pedido?</h2>
                </div>
              </div>
            </div>

            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <ModeCard
                icon={<Store className="h-7 w-7" />}
                title="Para recoger"
                subtitle="Pasas por él a la sucursal"
                detail="Sin costo de envío"
                onClick={() => choose("pickup")}
              />
              <ModeCard
                icon={<Bike className="h-7 w-7" />}
                title="A domicilio"
                subtitle="Te lo llevamos a tu casa"
                detail={`Envío ${formatMXN(DELIVERY_FEE)} · gratis desde ${formatMXN(FREE_DELIVERY_THRESHOLD)}`}
                onClick={() => choose("delivery")}
              />
            </div>

            <p className="mx-6 mb-5 text-center text-sm leading-relaxed text-ink-600">
              Solo los pagos en línea tienen un cargo por servicio del {SERVICE_FEE_PERCENT}% sobre los productos.
              {status.acceptingOrders && (
                <span className="mt-1 block font-semibold">
                  {status.onlineRequired
                    ? "Solo pago en línea hasta medianoche."
                    : "Antes de las 10:30 p. m. también puedes pagar en efectivo o con terminal sin cargo por servicio."}
                </span>
              )}
            </p>
            {!status.acceptingOrders && (
              <div className="mx-5 mb-5 flex items-start gap-2 rounded-2xl bg-brand-50 p-3 text-sm text-brand-800">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {RESTAURANT.hours}. Por ahora puedes consultar el menú. Los pedidos se activan al abrir caja.
                </span>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ModeCard({
  icon,
  title,
  subtitle,
  detail,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileHover={{ y: -4 }}
      whileTap={{ scale: 0.97 }}
      className="group flex items-center gap-4 rounded-3xl border-2 border-ink-200 bg-white p-4 text-left transition-colors hover:border-brand-500 hover:bg-brand-50 sm:flex-col sm:items-start sm:gap-2 sm:p-5"
    >
      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-[0_10px_25px_-10px_rgba(242,92,0,0.7)]">
        {icon}
      </div>
      <div>
        <div className="font-display text-3xl text-ink-900 sm:mt-1">{title}</div>
        <div className="text-sm text-ink-600">{subtitle}</div>
        <div className="mt-1.5 inline-block rounded-full bg-ink-100 px-3 py-1 text-xs font-semibold text-ink-700 group-hover:bg-white">
          {detail}
        </div>
      </div>
    </motion.button>
  );
}

/** Píldora para ver/cambiar el modo elegido. */
export function ModePill({ className = "" }: { className?: string }) {
  const mode = useCart((s) => s.mode);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !mode) return null;
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("dea:choose-mode"))}
      className={`inline-flex items-center gap-2 rounded-full border-2 border-brand-500/40 bg-white px-4 py-2 text-sm font-semibold text-ink-800 transition-colors hover:border-brand-500 ${className}`}
    >
      {mode === "delivery" ? <Bike className="h-4 w-4 text-brand-500" /> : <Store className="h-4 w-4 text-brand-500" />}
      {mode === "delivery" ? "A domicilio" : "Para recoger"}
      <span className="text-xs font-normal text-ink-400">· cambiar</span>
    </button>
  );
}
