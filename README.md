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
2. El menú (precios, disponibilidad, agotados y si estamos abiertos) se lee **en vivo** de la base del sistema (`menu_items`, `extras`, `daily_inventory`). Fotos/descripciones viven en `lib/menu.ts` (`PRESENTATION`).
3. Reglas (en `lib/pricing.ts`), sobre el subtotal de productos:
   - **< $200** → sólo celular + **código por SMS**; paga en efectivo al recoger/recibir. A domicilio se cobra **$35 de envío**.
   - **≥ $200** → **pago en línea** (Apple Pay / Google Pay vía Stripe, o Mercado Pago). Envío gratis.
4. Al confirmarse (SMS o pago) el pedido se crea en `orders`/`order_items` con la RPC `create_order` del sistema → aparece solo en cocina y mesero (`external_id = web-<uuid>`, mesero "🌐 Web · Domicilio/Recoger").
5. El cliente sigue su pedido en `/pedido/<token>`: Recibido → Preparando → Pedido listo → En camino → Entregado.
6. **Back office del repartidor** en `/repartidor` (contraseña `BACKOFFICE_PASSWORD`): pedidos a domicilio con botón a **Google Maps**, dirección escrita, "Iniciar viaje" (el cliente ve "En camino") y "Entregado" (cierra y cobra el pedido en el sistema). Clientes guardados en `/repartidor/clientes`.

### Tablas propias de la página (misma base, prefijo `web_`)

`web_customers` (celulares y nombres), `web_orders`, `web_otp_codes`, `web_payment_events`. Migración: `db/migrations/001_web_orders.sql` (ya aplicada). RLS activado sin políticas: sólo el servidor puede leerlas.

### Webhooks

- Mercado Pago: `https://TU-DOMINIO/api/payments/mercadopago/webhook` (evento *Pagos*)
- Stripe: `https://TU-DOMINIO/api/payments/stripe/webhook` (evento `payment_intent.succeeded`) y registrar el dominio para Apple Pay.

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
