import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { logPaymentEvent, markPaid } from "@/lib/server/orders";
import { stripe, stripeConfigured } from "@/lib/server/payments/stripe";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripeConfigured() || !secret) return new NextResponse(null, { status: 200 });

  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(raw, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return new NextResponse("bad signature", { status: 400 });
  }

  if (event.type === "payment_intent.succeeded") {
    const pi = event.data.object as Stripe.PaymentIntent;
    const id = pi.metadata?.web_order_id ?? null;
    await logPaymentEvent(id, "stripe", event.type, { id: pi.id, amount: pi.amount_received });
    if (id && pi.currency === "mxn") {
      try {
        await markPaid(id, "stripe", pi.id, pi.amount_received / 100);
      } catch (e) {
        console.error("Stripe webhook markPaid", e);
        return new NextResponse(null, { status: 500 });
      }
    }
  }
  return new NextResponse(null, { status: 200 });
}
