import "server-only";
import Stripe from "stripe";

/**
 * Stripe → Apple Pay y Google Pay (Express Checkout Element).
 *   STRIPE_SECRET_KEY, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET
 * Apple Pay requiere registrar el dominio en Stripe → Settings → Payment method domains.
 */
let client: Stripe | null = null;

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
}

export function stripe(): Stripe {
  if (!client) client = new Stripe(process.env.STRIPE_SECRET_KEY!);
  return client;
}

export function toCents(mxn: number): number {
  return Math.round(mxn * 100);
}

export async function getOrCreateIntent(opts: {
  webOrderId: string;
  code: string;
  total: number;
  existingRef: string | null;
}): Promise<Stripe.PaymentIntent> {
  const s = stripe();
  if (opts.existingRef?.startsWith("pi_")) {
    const pi = await s.paymentIntents.retrieve(opts.existingRef);
    if (pi.amount === toCents(opts.total) && pi.status !== "canceled") return pi;
  }
  return s.paymentIntents.create(
    {
      amount: toCents(opts.total),
      currency: "mxn",
      automatic_payment_methods: { enabled: true },
      description: `Pedido Dogos El Alex ${opts.code}`,
      // La cuenta de Stripe se llama "VOXA": así el estado de cuenta dice "VOXA* DOGOS EL ALEX"
      statement_descriptor_suffix: "DOGOS EL ALEX",
      metadata: { web_order_id: opts.webOrderId, code: opts.code },
    },
    { idempotencyKey: `web-${opts.webOrderId}-${toCents(opts.total)}` },
  );
}
