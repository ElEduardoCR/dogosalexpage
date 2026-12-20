import type { Metadata } from "next";
import { RESTAURANT } from "@/lib/whatsapp";

export const metadata: Metadata = {
  title: "Aviso de privacidad · Dogos El Alex",
};

export default function PrivacidadPage() {
  return (
    <section className="container-page max-w-3xl py-28">
      <h1 className="font-display text-5xl text-ink-900">Aviso de privacidad</h1>
      <p className="mt-2 text-sm text-ink-500">Última actualización: diciembre de 2026</p>

      <div className="mt-8 space-y-6 text-ink-700 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:text-ink-900">
        <p>
          <b>{RESTAURANT.name}</b>, con domicilio en {RESTAURANT.address}, es responsable del uso de los datos
          personales que nos das al hacer un pedido en este sitio.
        </p>

        <div>
          <h2>Qué datos usamos</h2>
          <p className="mt-2">
            Nombre, número de celular, dirección y ubicación en el mapa (sólo en pedidos a domicilio), notas del pedido
            y el detalle de lo que pides. Si confirmas tu número por WhatsApp, también recibimos el nombre de tu perfil
            de WhatsApp. Los pagos en línea los procesan Mercado Pago o Stripe: nosotros no vemos ni guardamos los datos
            de tu tarjeta.
          </p>
        </div>

        <div>
          <h2>Para qué los usamos</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Confirmar tu número y evitar pedidos falsos.</li>
            <li>Preparar, entregar y cobrar tu pedido.</li>
            <li>Avisarte por WhatsApp o en esta página cómo va tu pedido.</li>
            <li>Contestar los mensajes que nos mandas por WhatsApp (los atiende nuestro personal).</li>
            <li>Recordar tus datos para que tu siguiente pedido sea más rápido.</li>
          </ul>
          <p className="mt-2">No usamos tus datos para publicidad ni los vendemos.</p>
        </div>

        <div>
          <h2>Con quién se comparten</h2>
          <p className="mt-2">
            Sólo con los servicios necesarios para operar: WhatsApp (Meta) para confirmar tu número y mandarte avisos,
            Mercado Pago y Stripe para pagos, Google Maps para la ubicación, y nuestros proveedores de hospedaje y base
            de datos (Vercel y Supabase).
          </p>
        </div>

        <div>
          <h2>Tus derechos</h2>
          <p className="mt-2">
            Puedes pedir ver, corregir o borrar tus datos, u oponerte a su uso (derechos ARCO), escribiéndonos por
            WhatsApp al {RESTAURANT.whatsappDisplay}. Te respondemos en un plazo máximo de 20 días.
          </p>
        </div>

        <div>
          <h2>Cambios</h2>
          <p className="mt-2">Si cambiamos este aviso, lo publicaremos en esta misma página.</p>
        </div>
      </div>
    </section>
  );
}
