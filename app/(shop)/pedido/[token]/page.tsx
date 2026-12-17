import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getTracking } from "@/lib/server/orders";
import { OrderTracker } from "@/components/order-tracker";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tu pedido · Dogos El Alex",
  robots: { index: false, follow: false },
};

export default async function OrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const order = await getTracking(token);
  if (!order) notFound();
  return (
    <Suspense>
      <OrderTracker initial={order} />
    </Suspense>
  );
}
