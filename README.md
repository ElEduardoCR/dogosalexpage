# Dogos El Alex · Web

Sitio web oficial de **Dogos El Alex** — dogos, burgers y burritos desde 1990, en Chihuahua.

## Stack

- **Next.js 15** (App Router) + **React 19**
- **TypeScript** (strict)
- **Tailwind CSS v4** (config en CSS, sin `tailwind.config.js`)
- **Motion** (ex-Framer Motion) — transiciones de página, layout, spring physics
- **Lenis** — smooth scroll
- **Zustand** — estado del carrito, persiste en `localStorage`
- **View Transitions API** nativa del browser
- **Sonner** — toasts
- **Lucide React** — iconos
- **next/font** — Anton, Inter, Caveat

## Pedidos en línea (conectados al sistema Dogos El Alex)

1. Al entrar, el cliente elige **Para recoger** o **A domicilio** y se abre el menú.
2. El menú (precios, disponibilidad, agotados y si estamos abiertos) se lee **en vivo** de la base del sistema. Fotos/descripciones/ocultos en `lib/menu.ts` (`PRESENTATION`).
3. Reglas (`lib/pricing.ts`), sobre el subtotal de **productos** (el envío no cuenta):
   - **< $200** → confirma su número **por WhatsApp (gratis)**: toca un botón, se abre WhatsApp con un mensaje y código ya escritos, lo envía y queda confirmado. Paga en efectivo. A domicilio: **+$35 de envío**.
   - **≥ $200** → **pago en línea** (Apple Pay / Google Pay vía Stripe, o Mercado Pago). Envío gratis. **Sin cancelaciones ni devoluciones.**
4. **Zona de entrega** (`lib/zone.ts`, sin costo de API): se entrega si el punto está a ≤ 5.5 km del local, o a ≤ 10 km y dentro del municipio de Delicias (polígono de OpenStreetMap/INEGI). Así quedan fuera Rosales (8.9 km) y Meoqui (8.7 km). Se valida en la página y otra vez en el servidor.
5. Al confirmarse, el pedido entra al sistema (`orders`/`order_items`, RPC `create_order`) → aparece solo en cocina y mesero (`🌐 Web · Domicilio/Recoger`). **El envío no entra al sistema ni a caja**: es del repartidor.
6. Seguimiento del cliente en `/pedido/<token>`: Recibido → Preparando → Pedido listo → En camino → Entregado. Si confirmó por WhatsApp, también le llegan dos avisos ahí (recibido y en camino). Meta regala 1,000 mensajes al mes por número (≈500 pedidos); después cuesta ~$0.16 MXN c/u.
7. **Back office** `/repartidor` (contraseña `BACKOFFICE_PASSWORD`): Google Maps, dirección escrita, "Iniciar viaje", "Entregado" (cobra en el sistema sólo los productos). Clientes en `/repartidor/clientes`, **estadísticas de envíos** en `/repartidor/estadisticas`.

### Tablas propias de la página (misma base, prefijo `web_`)

`web_customers` (celulares y nombres), `web_orders`, `web_otp_codes`, `web_wa_verifications`, `web_payment_events`. Migraciones en `db/migrations/` (ya aplicadas). RLS activado sin políticas: sólo el servidor puede leerlas.

### Webhooks

Dominio actual: `https://dogosalexpage.vercel.app`

- WhatsApp (Meta): `https://dogosalexpage.vercel.app/api/whatsapp/webhook` (campo `messages`, token = `WHATSAPP_VERIFY_TOKEN`)
  - Usa un **número nuevo dedicado** (Meta no permite el mismo número en la app de WhatsApp Business y en la API sin un intermediario).
  - Con las claves en `.env.local`: `node --env-file=.env.local scripts/whatsapp-setup.mjs --register` registra el número y suscribe el webhook.
  - Pon la app de Meta en modo **Live** (pide la URL de privacidad: `https://dogosalexpage.vercel.app/privacidad`).

### Bandeja de WhatsApp (`/repartidor/mensajes`)
El número del negocio vive en la API de Meta (ya no en la app), así que los chats se atienden desde el back office:
textos, fotos, audios, documentos y ubicaciones; se contesta dentro de las 24 h desde el último mensaje del cliente
(regla de WhatsApp, gratis). Los avisos de pedido nuevo y mensaje nuevo suenan en cualquier pantalla del back office.
- Mercado Pago: `https://dogosalexpage.vercel.app/api/payments/mercadopago/webhook` (evento *Pagos*)
- Stripe: `https://dogosalexpage.vercel.app/api/payments/stripe/webhook` (evento `payment_intent.succeeded`) y registrar `dogosalexpage.vercel.app` en *Payment method domains* (Apple Pay / Google Pay).

## Comandos

```bash
npm install      # Instalar deps
npm run dev      # Dev server
npm run build    # Build de producción
npm run start    # Servir build
npm run lint     # Lint
npm run typecheck
```

## Despliegue

Vercel-ready. Solo conectar el repo `ElEduardoCR/dogosalexpage` desde el dashboard de Vercel — detecta Next.js automáticamente.

Variables de entorno: ver `.env.example` (base de datos, `APP_SECRET`, `BACKOFFICE_PASSWORD`, Twilio, Mercado Pago, Stripe, Google Maps).

## Estructura

```
app/             # Rutas (App Router)
├── layout.tsx   # Providers, fuentes, smooth scroll, cart drawer
├── page.tsx     # Home (hero + menú + historia + contacto)
└── globals.css  # Tailwind v4 + tokens de marca

components/      # UI components
├── nav.tsx
├── hero.tsx
├── menu-section.tsx
├── menu-card.tsx
├── cart-drawer.tsx
├── checkout-form.tsx
├── story.tsx
├── contact.tsx
├── footer.tsx
├── smooth-scroll.tsx
└── floating-cta.tsx

lib/
├── menu.ts      # Presentación del menú (fotos, descripciones) por id del sistema
├── pricing.ts   # Reglas: $200, envío $35
├── store.ts     # Carrito (Zustand + persist)
├── server/      # Sólo servidor: DB, pedidos, OTP/SMS, pagos
└── utils.ts     # cn() helper
```

## Personalizar menú

Precios, nombres y disponibilidad se editan en el **sistema Dogos El Alex** (Configuración → Menú); la página los toma solos.
Para foto, descripción, badge u ocultar un producto, edita `PRESENTATION` en `lib/menu.ts` usando el id del producto en el sistema.

## Personalizar contacto

Editar `lib/whatsapp.ts`:

```ts
export const RESTAURANT = {
  whatsappDisplay: "(639) 190 0932",
  whatsappE164: "526391900932",   // 52 + 10 dígitos, sin espacios
  // ...
};
```

## Créditos

Hecho con 🧡 para Dogos El Alex.
