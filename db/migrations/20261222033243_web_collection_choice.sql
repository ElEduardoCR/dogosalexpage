-- Preferencia del cliente y forma de cobro confirmada son datos distintos.
-- Los pedidos de versiones anteriores conservan la preferencia nula.
alter table public.web_orders
  add column if not exists requested_collection_method text
    check (requested_collection_method is null or
           (payment_method = 'cash' and requested_collection_method in ('cash','card'))),
  add column if not exists collected_method text
    check (collected_method is null or
           (payment_method = 'cash' and collected_method in ('cash','card','mixed')));

-- Al recoger en mostrador, el mesero puede completar la venta sin pasar
-- por el tablero web. Conservar el cobro al cerrar el turno y purgar el POS.
create or replace function public._web_copy_collection()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  actual_method text;
begin
  select o.payment_method into actual_method from public.orders o
   where o.id = new.pos_order_id and o.status = 'completed';
  if actual_method in ('cash','card','mixed') then
    new.collected_method := actual_method;
    if new.payment_status = 'pending' then
      new.payment_status := 'paid';
      new.paid_at := coalesce(new.paid_at, now());
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public._web_copy_collection() from public, anon, authenticated;
create or replace trigger trg_web_copy_collection
  before update of status on public.web_orders
  for each row when (new.status = 'delivered' and old.status is distinct from new.status
    and new.payment_method = 'cash' and new.collected_method is null and new.pos_order_id is not null)
  execute function public._web_copy_collection();
