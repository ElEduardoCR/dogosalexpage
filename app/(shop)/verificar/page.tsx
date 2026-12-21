import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Smartphone } from "lucide-react";
import { SmsVerification } from "@/components/sms-verification";

export const metadata: Metadata = {
  title: "Confirma tu celular · Dogos El Alex",
  robots: { index: false, follow: false },
};

export default function VerifyPhonePage() {
  return (
    <section className="mx-auto w-full max-w-lg px-4 pb-20 pt-28 sm:px-6">
      <div className="rounded-3xl bg-white p-5 shadow-lg sm:p-8">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-700">
          <Smartphone aria-hidden className="h-4 w-4" />
          Dogos El Alex
        </div>
        <h1 className="mt-3 font-display text-4xl text-ink-900 sm:text-5xl">Confirma tu celular</h1>
        <p className="mb-6 mt-3 text-sm leading-relaxed text-ink-700">
          Aquí puedes verificar tu número por SMS, incluso cuando estamos cerrados. Esta prueba no genera pedidos ni cobros.
        </p>
        <SmsVerification />
        <p className="mt-5 text-xs text-ink-600">
          Consulta nuestro{" "}
          <Link href="/privacidad" target="_blank" className="font-semibold underline">aviso de privacidad</Link>.
        </p>
      </div>
      <Link href="/#menu" className="btn-primary mt-6 w-full">
        <ArrowLeft aria-hidden className="h-4 w-4" /> Volver al menú
      </Link>
    </section>
  );
}
