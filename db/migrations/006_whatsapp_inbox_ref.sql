-- Bandeja: evitar mandar dos veces la misma respuesta si se cae la conexión
-- (cada borrador lleva un id único que manda el navegador).
begin;
alter table public.web_wa_inbox add column if not exists client_ref uuid;
create unique index if not exists web_wa_inbox_client_ref_uidx on public.web_wa_inbox (client_ref) where client_ref is not null;
create index if not exists web_wa_inbox_in_idx on public.web_wa_inbox (created_at desc) where direction = 'in';
commit;
