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
            y el detalle de lo que pides. Al solicitar el SMS registramos tu número, la fecha, la dirección IP y los intentos
            de verificación. Mercado Pago o Stripe procesan los pagos en línea. No vemos ni guardamos los datos
            de tu tarjeta.
          </p>
        </div>

        <div>
          <h2>Para qué los usamos</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Confirmar tu celular por SMS y evitar pedidos falsos. Recordamos la verificación en este navegador durante 30 días.</li>
            <li>Preparar, entregar y cobrar tu pedido.</li>
            <li>Mostrarte en esta página cómo va tu pedido.</li>
            <li>Contestar los mensajes que nos mandas por WhatsApp (los atiende nuestro personal).</li>
            <li>Recordar tus datos para que tu siguiente pedido sea más rápido.</li>
          </ul>
          <p className="mt-2">No usamos tus datos para publicidad ni los vendemos.</p>
        </div>

        <div>
          <h2>Con quién se comparten</h2>
          <p className="mt-2">
            Al pedir el código compartimos tu número con Descope para enviar el SMS y registrar la verificación.
            En pruebas con Textbelt, ese proveedor recibe el número y el mensaje. Usamos WhatsApp (Meta) si nos
            escribes por ese medio, Mercado Pago y Stripe para pagos, Google Maps para la ubicación, y Vercel y
            Supabase para alojar la página y sus datos.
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
