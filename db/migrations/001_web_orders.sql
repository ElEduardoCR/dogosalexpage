-- =====================================================================
-- 001_web_orders.sql  (página web Dogos El Alex)
--
-- Tablas PROPIAS de la página web, en la misma base del sistema
-- Dogos El Alex. Sirven para diferenciar de dónde viene el pedido:
--
--   web_customers   → números de celular guardados + nombre asociado
--   web_orders      → pedido hecho en la página (recoger / domicilio,
--                     pago, ubicación, seguimiento para el cliente)
--   web_otp_codes   → códigos de confirmación enviados por SMS
--   web_payment_events → bitácora de webhooks de pago (auditoría)
--
-- Cuando un pedido web se confirma (código SMS o pago en línea) se crea
-- también en `orders`/`order_items` con la RPC existente `create_order`,
-- para que aparezca automáticamente en cocina y mesero. El trigger de
-- abajo copia los cambios de estado de cocina hacia web_orders.status.
--
-- Todo es ADITIVO: no se modifica ninguna tabla ni función existente.
-- RLS activado SIN políticas → anon/authenticated NO pueden leer
-- teléfonos ni direcciones; sólo el servidor de la página (rol postgres).
-- =====================================================================

begin;

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- Clientes (números guardados y nombres asociados)
-- ---------------------------------------------------------------------
create table if not exists web_customers (
  id                 uuid primary key default gen_random_uuid(),
  phone              text not null unique check (phone ~ '^[0-9]{10}$'),
  name               text,
  phone_verified_at  timestamptz,
  last_address       text,
  last_address_refs  text,
  last_lat           double precision,
  last_lng           double precision,
  orders_count       integer not null default 0,
  total_spent        numeric(10,2) not null default 0,
  last_order_at      timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Pedidos web
-- ---------------------------------------------------------------------
create table if not exists web_orders (
  id                    uuid primary key default gen_random_uuid(),
  public_code           text not null unique,            -- código corto visible (ej. 7KQ2XM)
  tracking_token        text not null unique,            -- secreto para la URL de seguimiento
  customer_id           uuid references web_customers(id) on delete set null,
  customer_name         text not null,
  customer_phone        text not null check (customer_phone ~ '^[0-9]{10}$'),
  phone_verified        boolean not null default false,
  fulfillment           text not null check (fulfillment in ('pickup','delivery')),
  items                 jsonb not null,                  -- snapshot de lo pedido (precios del servidor)
  subtotal              numeric(10,2) not null,
  delivery_fee          numeric(10,2) not null default 0,
  total                 numeric(10,2) not null,
  payment_method        text not null check (payment_method in ('cash','online')),
  payment_provider      text check (payment_provider in ('mercadopago','stripe','mock')),
  payment_status        text not null default 'pending'
                          check (payment_status in ('pending','paid','failed','refunded','not_required')),
  payment_provider_ref  text,
  paid_at               timestamptz,
  address_text          text,
  address_refs          text,
  lat                   double precision,
  lng                   double precision,
  notes                 text,
  status                text not null default 'awaiting_payment'
                          check (status in ('awaiting_payment','received','preparing','ready','on_the_way','delivered','cancelled')),
  pos_order_id          uuid references orders(id) on delete set null,
  pos_external_id       text unique,
  pos_order_number      integer,
  sent_to_pos_at        timestamptz,
  route_started_at      timestamptz,
  delivered_at          timestamptz,
  cancelled_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint web_orders_delivery_address check (
    fulfillment = 'pickup' or address_text is not null
  )
);

create index if not exists idx_web_orders_created     on web_orders (created_at desc);
create index if not exists idx_web_orders_status      on web_orders (status);
create index if not exists idx_web_orders_pos_order   on web_orders (pos_order_id);
create index if not exists idx_web_orders_customer    on web_orders (customer_id);

-- ---------------------------------------------------------------------
-- Códigos de confirmación por SMS
-- ---------------------------------------------------------------------
create table if not exists web_otp_codes (
  id           uuid primary key default gen_random_uuid(),
  phone        text not null check (phone ~ '^[0-9]{10}$'),
  code_hash    text not null,
  expires_at   timestamptz not null,
  attempts     integer not null default 0,
  consumed_at  timestamptz,
  ip           text,
  created_at   timestamptz not null default now()
);
create index if not exists idx_web_otp_phone_created on web_otp_codes (phone, created_at desc);

-- ---------------------------------------------------------------------
-- Bitácora de eventos de pago
-- ---------------------------------------------------------------------
create table if not exists web_payment_events (
  id            uuid primary key default gen_random_uuid(),
  web_order_id  uuid references web_orders(id) on delete set null,
  provider      text not null,
  event_type    text,
  payload       jsonb,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- RLS: activado y SIN políticas → sólo el servidor (rol postgres) accede.
-- ---------------------------------------------------------------------
alter table web_customers      enable row level security;
alter table web_orders         enable row level security;
alter table web_otp_codes      enable row level security;
alter table web_payment_events enable row level security;

-- ---------------------------------------------------------------------
-- Sincronización cocina → página: cuando cambia orders.status, avanzar
-- web_orders.status (nunca retrocede). En domicilio, "completed" NO marca
-- entregado: eso lo hace el repartidor desde el back office.
-- El trigger JAMÁS debe tumbar una operación del sistema: cualquier error
-- se registra como warning y se ignora.
-- ---------------------------------------------------------------------
create or replace function _web_status_rank(s text) returns int
language sql immutable as $$
  select case s
    when 'awaiting_payment' then 0
    when 'received'         then 1
    when 'preparing'        then 2
    when 'ready'            then 3
    when 'on_the_way'       then 4
    when 'delivered'        then 5
    when 'cancelled'        then 9
    else 0 end
$$;

create or replace function _web_sync_from_pos() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target text;
begin
  begin
    v_target := case new.status
      when 'pending'   then 'received'
      when 'preparing' then 'preparing'
      when 'ready'     then 'ready'
      when 'completed' then 'delivered'
      else null end;
    if v_target is null then
      return new;
    end if;

    update web_orders w
       set status       = v_target,
           delivered_at = case when v_target = 'delivered' then coalesce(w.delivered_at, now()) else w.delivered_at end,
           pos_order_number = coalesce(w.pos_order_number, new.order_number),
           updated_at   = now()
     where w.pos_order_id = new.id
       and w.status <> 'cancelled'
       and _web_status_rank(v_target) > _web_status_rank(w.status)
       and not (v_target = 'delivered' and w.fulfillment = 'delivery');
  exception when others then
    raise warning '_web_sync_from_pos: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_web_sync_from_pos on orders;
create trigger trg_web_sync_from_pos
  after update of status, order_number on orders
  for each row
  when (old.status is distinct from new.status or old.order_number is distinct from new.order_number)
  execute function _web_sync_from_pos();

commit;

-- Defensa extra: quitar privilegios por defecto de Supabase a anon/authenticated
revoke all on web_customers, web_orders, web_otp_codes, web_payment_events from anon, authenticated;
revoke execute on function _web_status_rank(text) from anon, authenticated, public;
revoke execute on function _web_sync_from_pos() from anon, authenticated, public;
