"use client";

import { useMemo, useState } from "react";
import { loadStripe, type StripeExpressCheckoutElementConfirmEvent } from "@stripe/stripe-js";
import { Elements, ExpressCheckoutElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { Loader2, Lock, Wallet } from "lucide-react";
import { formatMXN } from "@/lib/menu";
import type { TrackingView } from "@/lib/types";
import { RESTAURANT } from "@/lib/whatsapp";

const waHelp = (code: string) =>
  `https://wa.me/${RESTAURANT.whatsappE164}?text=${encodeURIComponent(`Hola, quiero pagar mi pedido ${code}`)}`;

const PK = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
let stripePromise: ReturnType<typeof loadStripe> | null = null;
const getStripe = () => (stripePromise ??= PK ? loadStripe(PK, { locale: "es-419" }) : null);

/** Pago en línea para pedidos de $200 o más. */
export function PaymentPanel({ order, onUpdate }: { order: TrackingView; onUpdate: (t: TrackingView) => void }) {
  const [busy, setBusy] = useState<null | "mp" | "mock">(null);
  const [error, setError] = useState<string | null>(null);
  const [walletOk, setWalletOk] = useState<boolean | null>(null);
  const [paid, setPaid] = useState(false);
  const { stripe, mercadopago, mock } = order.payments;
  // Sin ningún método, o sólo Stripe en un teléfono sin Apple Pay / Google Pay
  // (p. ej. el navegador de Facebook/Instagram): damos salida por WhatsApp.
  const nothing = (!stripe || walletOk === false) && !mercadopago && !mock;
  const payBy = order.payBy ? new Date(order.payBy) : null;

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
        {payBy && (
          <>
            {" "}Tienes hasta las{" "}
            {payBy.toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit", timeZone: "America/Chihuahua" })} para
            pagar.
          </>
        )}
      </p>
      <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
        Al pagar aceptas que no hay cancelaciones ni devoluciones.
      </p>

      {paid && (
        <p className="mt-6 flex items-center justify-center gap-2 rounded-2xl bg-green-50 p-4 text-sm font-semibold text-green-800">
          <Loader2 className="h-4 w-4 animate-spin" /> Pago recibido, confirmando tu pedido…
        </p>
      )}
      <div className={paid ? "hidden" : "mt-6 space-y-3"}>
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
            <WalletButtons
              order={order}
              onUpdate={onUpdate}
              onError={setError}
              onAvailable={setWalletOk}
              onPaid={() => setPaid(true)}
            />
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
            {stripe
              ? "Tu navegador no tiene Apple Pay ni Google Pay. Abre esta página en Safari (iPhone) o Chrome (Android), o "
              : "El pago en línea todavía no está activo. "}
            <a href={waHelp(order.code)} target="_blank" rel="noopener" className="font-semibold underline">
              escríbenos por WhatsApp
            </a>{" "}
            para completar tu pedido.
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
  onAvailable,
  onPaid,
}: {
  order: TrackingView;
  onUpdate: (t: TrackingView) => void;
  onError: (m: string | null) => void;
  onAvailable: (ok: boolean) => void;
  onPaid: () => void;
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

  // Siempre hay que avisarle a Stripe si falló; si no, la hoja de Apple/Google Pay se queda colgada.
  const onConfirm = async (event: StripeExpressCheckoutElementConfirmEvent) => {
    const fail = (m: string) => {
      event.paymentFailed({ reason: "fail" });
      onError(m);
    };
    if (!stripe || !elements) return fail("El pago no está listo. Intenta de nuevo.");
    onError(null);
    try {
      const { error: submitError } = await elements.submit();
      if (submitError) return fail(submitError.message ?? "Pago cancelado.");
      const res = await fetch("/api/payments/stripe/intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: order.token }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return fail(d.error ?? "No se pudo iniciar el pago.");
      const { error } = await stripe.confirmPayment({
        elements,
        clientSecret: d.clientSecret,
        confirmParams: { return_url: `${window.location.origin}/pedido/${order.token}?pago=stripe` },
        redirect: "if_required",
      });
      if (error) return onError(error.message ?? "El pago no se completó.");
    } catch {
      return fail("Sin conexión. Intenta de nuevo.");
    }
    // El cobro YA se hizo: nunca decir que falló. Confirmamos con reintentos
    // (el webhook de Stripe también lo marca pagado aunque esto falle).
    onPaid();
    for (let i = 0; i < 5; i++) {
      try {
        const conf = await fetch("/api/payments/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: order.token, provider: "stripe" }),
        });
        if (conf.ok) {
          const t: TrackingView = await conf.json();
          if (t.paymentStatus === "paid") return onUpdate(t);
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  };

  return (
    <div>
      <ExpressCheckoutElement
        options={options}
        onConfirm={onConfirm}
        onReady={(e) => {
          const ok = Boolean(e.availablePaymentMethods);
          setAvailable(ok);
          onAvailable(ok);
        }}
      />
      {available === false && (
        <p className="text-center text-xs text-ink-400">Apple Pay / Google Pay no están disponibles en este dispositivo.</p>
      )}
    </div>
  );
}
