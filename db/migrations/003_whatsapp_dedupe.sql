-- WhatsApp: deduplicar reintentos de Meta (por id de mensaje) y guardar el
-- id de usuario de WhatsApp (BSUID) cuando el cliente usa nombre de usuario
-- y Meta no manda su número.
begin;

create table if not exists public.web_wa_messages (
  id          text primary key,
  received_at timestamptz not null default now()
);
create index if not exists web_wa_messages_received_idx on public.web_wa_messages (received_at);

alter table public.web_wa_verifications add column if not exists wa_user_id text;
alter table public.web_customers add column if not exists wa_user_id text;

alter table public.web_wa_messages enable row level security;

commit;

revoke all on public.web_wa_messages from anon, authenticated;
