"use client";

import { useMemo, useState } from "react";
import { loadStripe } from "@stripe/stripe-js";
import { Elements, ExpressCheckoutElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { Loader2, Lock, Wallet } from "lucide-react";
import { formatMXN } from "@/lib/menu";
import type { TrackingView } from "@/lib/types";

const PK = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
let stripePromise: ReturnType<typeof loadStripe> | null = null;
const getStripe = () => (stripePromise ??= PK ? loadStripe(PK, { locale: "es-419" }) : null);

/** Pago en línea para pedidos de $200 o más. */
export function PaymentPanel({ order, onUpdate }: { order: TrackingView; onUpdate: (t: TrackingView) => void }) {
  const [busy, setBusy] = useState<null | "mp" | "mock">(null);
  const [error, setError] = useState<string | null>(null);
  const { stripe, mercadopago, mock } = order.payments;
  const nothing = !stripe && !mercadopago && !mock;

  const payMp = async () => {
    setBusy("mp");
    setError(null);
    try {
      const res = await fetch("/api/payments/mercadopago/preference", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: order.token }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      window.location.href = d.url;
    } catch (e) {
      setError((e as Error).message || "No se pudo abrir Mercado Pago.");
      setBusy(null);
    }
  };

  const payMock = async () => {
    setBusy("mock");
    try {
      const res = await fetch("/api/payments/mock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: order.token }),
      });
      if (res.ok) onUpdate(await res.json());
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-3xl bg-white p-6 shadow-[0_2px_30px_-12px_rgba(0,0,0,0.2)]">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-600">
        <Lock className="h-3.5 w-3.5" /> Pago seguro
      </div>
      <h2 className="mt-2 font-display text-4xl text-ink-900">Paga {formatMXN(order.total)}</h2>
      <p className="mt-1 text-sm text-ink-500">
        Tu pedido entra a cocina en cuanto se confirme el pago.
      </p>

      <div className="mt-6 space-y-3">
        {stripe && getStripe() && (
          <Elements
            stripe={getStripe()}
            options={{
              mode: "payment",
              amount: Math.round(order.total * 100),
              currency: "mxn",
              appearance: { theme: "stripe", variables: { colorPrimary: "#f25c00", borderRadius: "16px" } },
            }}
          >
            <WalletButtons order={order} onUpdate={onUpdate} onError={setError} />
          </Elements>
        )}

        {mercadopago && (
          <button
            type="button"
            onClick={payMp}
            disabled={busy !== null}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#009ee3] font-semibold text-white transition-colors hover:bg-[#0089c7] disabled:opacity-60"
          >
            {busy === "mp" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />}
            Pagar con Mercado Pago
          </button>
        )}

        {mock && (
          <button
            type="button"
            onClick={payMock}
            disabled={busy !== null}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-dashed border-ink-300 text-sm font-semibold text-ink-600"
          >
            {busy === "mock" && <Loader2 className="h-4 w-4 animate-spin" />}
            Simular pago aprobado (sólo pruebas)
          </button>
        )}

        {nothing && (
          <p className="rounded-2xl bg-brand-50 p-4 text-sm text-brand-800">
            El pago en línea todavía no está activo. Escríbenos por WhatsApp para completar tu pedido.
          </p>
        )}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}

function WalletButtons({
  order,
  onUpdate,
  onError,
}: {
  order: TrackingView;
  onUpdate: (t: TrackingView) => void;
  onError: (m: string | null) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [available, setAvailable] = useState<boolean | null>(null);

  const options = useMemo(
    () => ({
      paymentMethods: {
        applePay: "always" as const,
        googlePay: "always" as const,
        link: "never" as const,
        amazonPay: "never" as const,
        paypal: "never" as const,
        klarna: "never" as const,
      },
      buttonType: { applePay: "order" as const, googlePay: "order" as const },
      buttonHeight: 48,
    }),
    [],
  );

  const onConfirm = async () => {
    if (!stripe || !elements) return;
    onError(null);
    const { error: submitError } = await elements.submit();
    if (submitError) return onError(submitError.message ?? "Pago cancelado.");
    const res = await fetch("/api/payments/stripe/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: order.token }),
    });
    const d = await res.json();
    if (!res.ok) return onError(d.error ?? "No se pudo iniciar el pago.");
    const { error } = await stripe.confirmPayment({
      elements,
      clientSecret: d.clientSecret,
      confirmParams: { return_url: `${window.location.origin}/pedido/${order.token}?pago=stripe` },
      redirect: "if_required",
    });
    if (error) return onError(error.message ?? "El pago no se completó.");
    const conf = await fetch("/api/payments/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: order.token, provider: "stripe" }),
    });
    if (conf.ok) onUpdate(await conf.json());
  };

  return (
    <div>
      <ExpressCheckoutElement
        options={options}
        onConfirm={onConfirm}
        onReady={(e) => setAvailable(Boolean(e.availablePaymentMethods))}
      />
      {available === false && (
        <p className="text-center text-xs text-ink-400">Apple Pay / Google Pay no están disponibles en este dispositivo.</p>
      )}
    </div>
  );
}
