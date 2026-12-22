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
3. Antes de ordenar, el cliente solicita un SMS y valida el código de seis dígitos. El servidor vincula la sesión al teléfono durante 30 días en ese navegador. Cambiar de número requiere verificar el nuevo. El cliente revisa los datos y confirma el pedido desde la página.
   - Solo los pagos en línea con Apple Pay, Google Pay o Mercado Pago suman un cargo de servicio de 6.5% sobre el subtotal de productos con extras, redondeado una vez a centavos. El envío cuesta $35, gratis desde $200 en productos. El cargo no aumenta la base para obtener envío gratis.
   - Antes de las 22:30 se puede elegir pago al recibir (efectivo o terminal física, sin cargo de servicio) o pago en línea sin restricción de importe. Desde las 22:30 se exige pago en línea. A medianoche se suspenden las ventas web aunque siga abierta la caja. El reloj del servidor usa America/Chihuahua y se requiere un turno nuevo para reabrir.
   - El servidor valida el importe mostrado y el método elegido. El pago vence a los 30 minutos o a medianoche, lo que ocurra primero. Las confirmaciones recibidas después del cierre se registran para revisión sin enviar una comanda automática.
4. **Zona de entrega** (`lib/zone.ts`, sin costo de API): se entrega si el punto está a ≤ 5.5 km del local, o a ≤ 10 km y dentro del municipio de Delicias (polígono de OpenStreetMap/INEGI). Así quedan fuera Rosales (8.9 km) y Meoqui (8.7 km). Se valida en la página y otra vez en el servidor.
5. Al confirmarse, el pedido entra al sistema (`orders`/`order_items`, RPC `create_order`) → aparece solo en cocina y mesero (`🌐 Web · Domicilio/Recoger`). En pagos en línea el cargo por servicio se registra como línea sin preparación en caja. El cliente puede elegir efectivo o terminal al recibir o recoger. Ambas opciones mantienen el canal `cash` de `web_orders`. La elección queda en `requested_collection_method` y se avisa en la comanda y el tablero. Al entregar se confirma el medio real en `collected_method`, aunque cambie respecto a la elección inicial. El envío es del repartidor y se mantiene separado. Si se pagó en línea o con terminal, el negocio entrega ese importe al repartidor. Los pedidos anteriores conservan su importe original.
6. El cliente sigue la preparación en `/pedido/<token>`. La web no necesita mensajes de WhatsApp para crear ni seguir el pedido.
7. **Back office** `/repartidor` (contraseña `BACKOFFICE_PASSWORD`): Google Maps, dirección escrita, "Iniciar viaje", "Entregado" (cobra en el sistema sólo los productos). Clientes en `/repartidor/clientes`, **estadísticas de envíos** en `/repartidor/estadisticas`.

### Verificación por SMS

- Configura `DESCOPE_PROJECT_ID` en el servidor. En Descope, abre Authentication Methods → One-time Password, activa Enable API & SDK y configura el conector de SMS con vencimiento de tres minutos. El proyecto debe ser exclusivo para la página. No uses usuarios de prueba para autorizar ventas.
- Si el cliente vuelve al carrito o recarga en el mismo navegador, puede completar la verificación mientras el código siga vigente. El contador recupera el tiempo restante del servidor sin enviar otro SMS.
- Abre `/verificar` para comprobar un teléfono incluso con caja cerrada. Esto no cobra ni genera una orden. El mismo navegador conservará la verificación para el siguiente pedido.
- Los envíos se reservan en PostgreSQL antes de llamar al proveedor. Se permite uno por minuto por teléfono, cuatro por hora por teléfono, doce por hora por IP y hasta 100 al mes UTC. El [cupo de Descope](https://www.descope.com/pricing) también cuenta las llamadas y los SMS iniciados fuera de esta web. No hay cambio automático a un proveedor de pago. Si falla el SMS, la página conserva el carrito.
- Para una prueba independiente con la clave pública de Textbelt, se puede seleccionar explícitamente `SMS_PROVIDER=textbelt-free`. Se limita a un mensaje cada 24 horas para todo el sitio. El modo habitual es `descope`.
- En Supabase se reutilizan `web_otp_codes`, `web_customers`, `web_orders` y `web_payment_events`, protegidas por RLS. El servidor guarda el estado del envío y verifica el número devuelto por el proveedor. Los JWT de Descope no se guardan ni se devuelven al navegador. La tabla histórica `web_wa_verifications` ya no interviene.

### Pruebas locales

Ejecuta `npm run test:sms` con los repositorios de la página y `dogos_el_alex` en la misma carpeta, o indica la ruta de las migraciones del sistema en `POS_MIGRATIONS`. Las pruebas usan PostgreSQL en memoria, menú ficticio y respuestas de SMS y pagos simuladas. No requieren credenciales.

### Webhooks

Dominio actual: `https://dogosalexpage.vercel.app`

- WhatsApp (Meta): `https://dogosalexpage.vercel.app/api/whatsapp/webhook` (campo `messages`, token = `WHATSAPP_VERIFY_TOKEN`)
  - Usa un **número nuevo dedicado** (Meta no permite el mismo número en la app de WhatsApp Business y en la API sin un intermediario).
  - Con las claves en `.env.local`: `node --env-file=.env.local scripts/whatsapp-setup.mjs --register` registra el número y suscribe el webhook.
  - Pon la app de Meta en modo **Live** (pide la URL de privacidad: `https://dogosalexpage.vercel.app/privacidad`).

### Bandeja de WhatsApp (`/repartidor/mensajes`)
Si se activa la API de Meta para atención al cliente, los chats se atienden desde el back office:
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

Variables de entorno: ver `.env.example` (base de datos, `APP_SECRET`, `BACKOFFICE_PASSWORD`, Descope, Mercado Pago, Stripe, Google Maps).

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
├── pricing.ts   # Importes de productos, servicio y envío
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
