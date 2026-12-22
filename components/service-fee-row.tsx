"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { CircleHelp } from "lucide-react";
import { formatMXN } from "@/lib/menu";
import { SERVICE_FEE_PERCENT } from "@/lib/pricing";

export function ServiceFeeRow({ amount }: { amount: number }) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <Dialog.Root>
        <Dialog.Trigger
          type="button"
          title="¿Por qué pago esto?"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-left text-ink-600 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-600"
        >
          <span>Cargos por servicio ({SERVICE_FEE_PERCENT}%)</span>
          <CircleHelp aria-hidden className="h-5 w-5 shrink-0 text-brand-600" />
          <span className="sr-only">¿Por qué pago esto?</span>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[90] bg-ink-900/60 backdrop-blur-sm" />
          <Dialog.Content
            data-lenis-prevent
            className="fixed left-1/2 top-1/2 z-[91] max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl bg-cream p-6 shadow-float"
          >
            <Dialog.Title className="font-display text-3xl text-ink-900">¿Por qué pago esto?</Dialog.Title>
            <Dialog.Description asChild>
              <div className="mt-4 space-y-3 text-sm leading-relaxed text-ink-700">
                <p>
                  El cargo por servicio del <strong>{SERVICE_FEE_PERCENT}%</strong> nos ayuda a mantener nuestra plataforma en
                  funcionamiento, cubrir los costos de operación y procesamiento de pagos en línea, y seguir mejorando tu
                  experiencia al ordenar.
                </p>
                <p>Solo aplica a los pagos en línea con Apple Pay, Google Pay o Mercado Pago. Se calcula sobre los productos, sin incluir el envío.</p>
                <p>Gracias por ayudarnos a mantener este servicio disponible para ti. 🌭</p>
              </div>
            </Dialog.Description>
            <Dialog.Close type="button" className="btn-primary mt-5 w-full">
              Entendido
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <span className="shrink-0 font-semibold text-ink-900">{formatMXN(amount)}</span>
    </div>
  );
}
