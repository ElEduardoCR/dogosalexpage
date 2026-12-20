-- Bandeja de WhatsApp en el back office: conversaciones y mensajes del número
-- del negocio (que ahora vive en la API de Meta y ya no en la app).
begin;

create table if not exists public.web_wa_threads (
  id               uuid primary key default gen_random_uuid(),
  contact_key      text not null unique,          -- 'wa:<wa_id>' o 'u:<id de usuario>'
  wa_id            text,                          -- número como lo manda Meta (521…/52…)
  user_id          text,                          -- id de usuario de WhatsApp (BSUID)
  phone            text,                          -- 10 dígitos (si lo conocemos)
  name             text,                          -- nombre del perfil de WhatsApp
  last_message_at  timestamptz not null default now(),
  last_inbound_at  timestamptz,                   -- ventana de 24 h para contestar gratis
  last_preview     text,
  unread_count     integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists web_wa_threads_last_idx on public.web_wa_threads (last_message_at desc);
create index if not exists web_wa_threads_user_idx on public.web_wa_threads (user_id) where user_id is not null;
create index if not exists web_wa_threads_wa_idx on public.web_wa_threads (wa_id) where wa_id is not null;

create table if not exists public.web_wa_inbox (
  id              uuid primary key default gen_random_uuid(),
  thread_id       uuid not null references public.web_wa_threads(id) on delete cascade,
  direction       text not null check (direction in ('in', 'out')),
  wa_message_id   text unique,                    -- id de Meta (deduplica reintentos)
  type            text not null default 'text',   -- text, image, audio, video, document, sticker, location, contacts, reaction, interactive, unsupported
  body            text,
  media_id        text,
  media_mime      text,
  meta            jsonb,                          -- ubicación, nombre de archivo, etc.
  status          text,                           -- salientes: sent, delivered, read, failed
  error           text,
  automatic       boolean not null default false, -- mensajes del sistema (avisos, confirmaciones)
  sent_by         text,
  created_at      timestamptz not null default now()
);
create index if not exists web_wa_inbox_thread_idx on public.web_wa_inbox (thread_id, created_at desc);

alter table public.web_wa_threads enable row level security;
alter table public.web_wa_inbox enable row level security;

commit;

revoke all on public.web_wa_threads from anon, authenticated;
revoke all on public.web_wa_inbox from anon, authenticated;
