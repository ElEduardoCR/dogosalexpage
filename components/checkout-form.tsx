"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, Loader2, Send, CreditCard, Banknote } from "lucide-react";
import { useCart } from "@/lib/store";
import { formatMXN } from "@/lib/menu";
import { computeTotals, SERVICE_FEE_PERCENT, type CheckoutMethod } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { LocationPicker, type LatLng } from "./location-picker";
import { checkDeliveryZone, DELIVERY_MAX_KM } from "@/lib/zone";
import { useMenu } from "./menu-provider";
import { SmsVerification, type KnownCustomer } from "./sms-verification";
import { ServiceFeeRow } from "./service-fee-row";

export function CheckoutForm({
  onBack,
  onPlaced,
  onSubmitting,
  requestId,
  paymentMethod,
  onPaymentChange,
}: {
  onBack: () => void;
  onPlaced: (token: string, code: string) => void;
  onSubmitting: (active: boolean) => void;
  requestId: React.RefObject<string | null>;
  paymentMethod: CheckoutMethod;
  onPaymentChange: (method: CheckoutMethod) => void;
}) {
  const lines = useCart((s) => s.lines);
  const mode = useCart((s) => s.mode) ?? "pickup";
  const subtotal = useCart((s) => s.subtotal());
  const { status } = useMenu();
  const paymentChannel = paymentMethod === "online" ? "online" : "cash";
  const totals = computeTotals(subtotal, mode, paymentChannel);
  const when = mode === "delivery" ? "al recibir" : "al recoger";

  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [verificationKey, setVerificationKey] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [addressRefs, setAddressRefs] = useState("");
  const [addressTouched, setAddressTouched] = useState(false);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isVerified = !!verifiedPhone;
  const busy = submitting || verifying;

  const acceptPhone = useCallback((phone: string, c: KnownCustomer | null) => {
    setVerifiedPhone(phone);
    setError(null);
    if (!c) return;
    if (c.name) setName((n) => n || c.name!);
    if (c.lastAddress) {
      setAddress((a) => a || c.lastAddress!);
      setAddressTouched(true);
    }
    if (c.lastAddressRefs) setAddressRefs((r) => r || c.lastAddressRefs!);
    if (c.lastLat != null && c.lastLng != null) setPin((p) => p ?? { lat: c.lastLat!, lng: c.lastLng! });
  }, []);

  const forgetPhone = () => {
    setVerifiedPhone(null);
    setName("");
    setAddress("");
    setAddressRefs("");
    setAddressTouched(false);
    setPin(null);
    setNotes("");
    setError(null);
    requestId.current = null;
  };

  const zone = mode === "delivery" && pin ? checkDeliveryZone(pin) : null;

  const validation = useMemo(() => {
    if (!status.acceptingOrders) return "Estamos cerrados en este momento.";
    if (!isVerified) return "Confirma tu celular con el código del SMS.";
    if (name.trim().length < 2) return "Escribe tu nombre.";
    if (mode === "delivery") {
      if (!pin) return "Marca tu ubicación en el mapa.";
      if (zone && !zone.ok) return zone.message;
      if (address.trim().length < 6) return "Escribe tu dirección (calle, número y colonia).";
    }
    return null;
  }, [status.acceptingOrders, isVerified, name, mode, pin, address, zone]);

  const submit = async () => {
    if (!verifiedPhone || verifying || submittingRef.current) return;
    if (validation) return setError(validation);
    submittingRef.current = true;
    setError(null);
    setSubmitting(true);
    onSubmitting(true);
    try {
      requestId.current ??= crypto.randomUUID();
      const res = await fetch("/api/orders", {
        method: "POST",
        signal: AbortSignal.timeout?.(30_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          paymentMethod: paymentChannel,
          requestedCollectionMethod: paymentMethod === "online" ? undefined : paymentMethod,
          expectedTotal: totals.total,
          name,
          phone: verifiedPhone,
          lines: lines.map((l) => ({
            itemId: l.itemId,
            qty: l.qty,
            extraIds: l.extras.map((x) => x.id),
            notes: l.notes,
          })),
          address: mode === "delivery" ? address : undefined,
          addressRefs: mode === "delivery" ? addressRefs : undefined,
          lat: mode === "delivery" ? pin?.lat ?? null : null,
          lng: mode === "delivery" ? pin?.lng ?? null : null,
          notes,
          requestId: requestId.current,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status < 500 && res.status !== 408) requestId.current = null;
        if (d.code === "PHONE_NOT_VERIFIED") {
          forgetPhone();
          setVerificationKey((v) => v + 1);
        }
        if (d.code === "ONLINE_REQUIRED") onPaymentChange("online");
        setError(d.error || "No se pudo crear el pedido. Intenta de nuevo.");
        return;
      }
      if (!d.token || !d.code) throw new Error("Respuesta incompleta");
      onPlaced(d.token, d.code);
      requestId.current = null;
    } catch {
      setError("Se perdió la conexión. Vuelve a confirmar para recuperar tu pedido sin duplicarlo.");
    } finally {
      onSubmitting(false);
      setSubmitting(false);
      submittingRef.current = false;
    }
  };

  const alert = error && (
    <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>
  );

  return (
    <div className="space-y-5">
      <SmsVerification
        key={verificationKey}
        canRequest={status.acceptingOrders}
        disabled={submitting}
        onVerified={acceptPhone}
        onReset={forgetPhone}
        onBusyChange={setVerifying}
      />
      {!isVerified && alert}

      {isVerified && (
        <motion.fieldset disabled={busy} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-w-0 space-y-5">
          <legend className="sr-only">Datos del pedido</legend>
          <div>
            <Label htmlFor="checkout-name">Tu nombre</Label>
            <input
              id="checkout-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value.slice(0, 60));
                setError(null);
              }}
              autoComplete="given-name"
              aria-label="Tu nombre"
              placeholder="¿A nombre de quién?"
              className="mt-1.5 w-full rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-base outline-none focus:border-brand-500"
            />
          </div>

          {mode === "delivery" && (
            <div className="space-y-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-ink-700">Tu ubicación en el mapa</p>
                <LocationPicker
                  value={pin}
                  onChange={(point) => {
                    setPin(point);
                    setError(null);
                  }}
                  onAddressSuggestion={(a) => {
                    if (!addressTouched) setAddress(a);
                  }}
                />
                {zone && !zone.ok ? (
                  <p className="mt-1 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{zone.message}</p>
                ) : (
                  <p className="mt-1 text-xs text-ink-500">Entregamos sólo en Cd. Delicias, hasta {DELIVERY_MAX_KM} km del local.</p>
                )}
                {process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY && (
                  <p className="mt-1 text-xs text-ink-500">Mueve el mapa hasta que el pin quede en tu puerta.</p>
                )}
              </div>
              <div>
                <Label htmlFor="checkout-address">Dirección escrita</Label>
                <input
                  id="checkout-address"
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value.slice(0, 200));
                    setAddressTouched(true);
                    setError(null);
                  }}
                  autoComplete="street-address"
                  aria-label="Dirección escrita"
                  placeholder="Calle, número y colonia"
                  className="mt-1.5 w-full rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-base outline-none focus:border-brand-500"
                />
              </div>
              <div>
                <Label htmlFor="checkout-refs">Referencias (opcional)</Label>
                <input
                  id="checkout-refs"
                  value={addressRefs}
                  onChange={(e) => setAddressRefs(e.target.value.slice(0, 200))}
                  placeholder="Casa azul, portón negro, junto a la tienda…"
                  aria-label="Referencias de la dirección"
                  className="mt-1.5 w-full rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-base outline-none focus:border-brand-500"
                />
              </div>
            </div>
          )}

          <div>
            <Label htmlFor="checkout-notes">Notas del pedido (opcional)</Label>
            <textarea
              id="checkout-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value.slice(0, 300))}
              rows={2}
              placeholder="Algo que debamos saber"
              aria-label="Notas del pedido"
              className="mt-1.5 w-full resize-none rounded-2xl border-2 border-ink-200 bg-white px-4 py-3 text-base text-ink-900 outline-none transition-colors focus:border-brand-500"
            />
          </div>
        </motion.fieldset>
      )}

      {status.acceptingOrders && (
        <fieldset disabled={busy} className="min-w-0">
          <legend className="text-xs font-bold uppercase tracking-wider text-ink-700">Forma de pago</legend>
          {!status.onlineRequired && (
            <div className="mt-2 grid gap-2">
              {(["cash", "card", "online"] as const).map((method) => (
                <label
                  key={method}
                  className={cn(
                    "flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border-2 px-3 py-3 text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-600 has-[:focus-visible]:ring-offset-2",
                    paymentMethod === method ? "border-brand-500 bg-brand-50 text-brand-800" : "border-ink-200 bg-white text-ink-700",
                  )}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={method}
                    checked={paymentMethod === method}
                    onChange={() => {
                      onPaymentChange(method);
                      setError(null);
                    }}
                    className="h-4 w-4 shrink-0 accent-brand-600"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                      <span>{method === "online" ? "En línea" : `${method === "cash" ? "Efectivo" : "Terminal"} ${when}`}</span>
                      <span className="text-xs font-medium">
                        {method === "online" ? `+${SERVICE_FEE_PERCENT}% de servicio` : "$0 de servicio"}
                      </span>
                    </span>
                    {method === "online" && (
                      <span className="mt-0.5 block text-xs font-normal">Apple Pay, Google Pay o Mercado Pago</span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          )}
          <p
            role="status"
            className={cn(
              "mt-2 text-xs leading-relaxed",
              status.onlineRequired ? "rounded-xl bg-brand-100 px-3 py-2 font-semibold text-brand-800" : "text-ink-600",
            )}
          >
            {status.onlineRequired
              ? "Desde las 10:30 p. m. el pago en línea es obligatorio. Cerramos los pedidos a medianoche."
              : `Si confirmas antes de las 10:30 p. m., puedes pagar ${when}. A partir de esa hora solo aceptamos pago en línea.`}
          </p>
        </fieldset>
      )}

      <div className="rounded-2xl border border-dashed border-brand-300 bg-brand-50/50 p-4 text-sm">
        <Row label="Subtotal" value={formatMXN(totals.subtotal)} />
        {totals.serviceFee > 0 && <ServiceFeeRow amount={totals.serviceFee} />}
        {mode === "delivery" && (
          <Row label="Envío" value={totals.deliveryFee ? formatMXN(totals.deliveryFee) : "¡Gratis!"} />
        )}
        <div className="mt-2 flex items-end justify-between border-t border-dashed border-brand-200 pt-2">
          <span className="font-display text-xl text-ink-900">Total</span>
          <span aria-live="polite" aria-atomic="true" className="font-display text-2xl text-brand-500">{formatMXN(totals.total)}</span>
        </div>
        {status.acceptingOrders && (
          <div className="mt-3 flex items-start gap-2 text-xs text-ink-600" aria-live="polite">
            {paymentMethod === "online" ? (
              <>
                <CreditCard aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                Tu pedido entra a cocina cuando se confirme el pago en línea. No hay cancelaciones ni devoluciones.
              </>
            ) : (
              <>
                {paymentMethod === "card"
                  ? <CreditCard aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                  : <Banknote aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />}
                <span>
                  Paga {paymentMethod === "card" ? "con terminal" : "en efectivo"} {when}, sin cargo por servicio.
                  {paymentMethod === "card" && mode === "delivery" && " Le avisaremos al repartidor que lleve la terminal."}
                  {" "}Al confirmar, tu pedido pasa a cocina.
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {!status.acceptingOrders && <p role="status" className="text-sm font-medium text-red-700">Estamos cerrados en este momento.</p>}
      {isVerified && alert}
      <div className="flex flex-col gap-2">
        {isVerified && (
          <motion.button
            type="button"
            onClick={submit}
            whileTap={{ scale: 0.98 }}
            disabled={busy || !status.acceptingOrders}
            className={cn("btn-primary w-full px-3 text-sm min-[390px]:text-base disabled:opacity-50", validation && "opacity-80")}
          >
            {submitting ? (
              <><Loader2 aria-hidden className="h-4 w-4 animate-spin" /> Confirmando…</>
            ) : (
              <>
                <Send aria-hidden className="h-4 w-4 shrink-0" />
                {paymentMethod === "online" ? "Continuar al pago" : "Confirmar pedido"} · {formatMXN(totals.total)}
              </>
            )}
          </motion.button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onBack}
          className="flex min-h-11 items-center justify-center gap-1 text-sm font-semibold text-ink-700 underline"
        >
          <ArrowLeft aria-hidden className="h-4 w-4" />
          Volver al carrito
        </button>
      </div>
      <p className="text-center text-xs text-ink-600">
        Al pedir aceptas nuestro{" "}
        <a href="/privacidad" target="_blank" className="underline">
          aviso de privacidad
        </a>
        .
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-ink-600">{label}</span>
      <span className="font-semibold text-ink-900">{value}</span>
    </div>
  );
}

function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-bold uppercase tracking-wider text-ink-700">
      {children}
    </label>
  );
}
