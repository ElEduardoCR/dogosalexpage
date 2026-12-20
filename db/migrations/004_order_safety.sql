-- Pedidos web: evitar duplicados por reintentos del navegador y marcar pedidos
-- que necesitan atención (pago tardío, pago con el día cerrado, cobro doble).
begin;

alter table public.web_orders add column if not exists client_request_id uuid;
create unique index if not exists web_orders_client_request_uidx
  on public.web_orders (client_request_id) where client_request_id is not null;

alter table public.web_orders add column if not exists needs_attention text;

create index if not exists web_orders_awaiting_idx
  on public.web_orders (created_at) where status = 'awaiting_payment';

commit;
