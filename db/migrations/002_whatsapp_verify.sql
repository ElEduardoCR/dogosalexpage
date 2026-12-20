-- Confirmación de celular GRATIS por WhatsApp ("reverse OTP"):
-- la página genera un código, el cliente lo manda por WhatsApp al número del
-- negocio y el webhook de la WhatsApp Cloud API lo recibe y confirma el número.
begin;

create table if not exists public.web_wa_verifications (
  id              uuid primary key default gen_random_uuid(),
  code_hash       text not null unique,
  requested_phone text,
  verified_phone  text,
  wa_id           text,
  wa_name         text,
  ip              text,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  verified_at     timestamptz,
  consumed_at     timestamptz
);
create index if not exists web_wa_verifications_created_idx on public.web_wa_verifications (created_at);
create index if not exists web_wa_verifications_ip_idx on public.web_wa_verifications (ip, created_at);

-- Para mandar avisos gratis (dentro de la ventana de 24 h de WhatsApp)
alter table public.web_customers
  add column if not exists wa_id text,
  add column if not exists wa_last_inbound_at timestamptz;

alter table public.web_wa_verifications enable row level security;

commit;

revoke all on public.web_wa_verifications from anon, authenticated;
