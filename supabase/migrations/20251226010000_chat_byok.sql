-- Multi-model chat workbench + BYOK provider configs
-- Idempotent: safe to re-run after 20251226000000_init.sql

create table if not exists public.llm_providers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  preset text not null check (preset in ('openai', 'anthropic', 'gemini', 'deepseek', 'openrouter', 'custom')),
  display_name text not null,
  base_url text not null default '',
  api_key text not null default '',
  model_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists llm_providers_user_idx on public.llm_providers (user_id, updated_at desc);

create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default '新对话',
  agent_id uuid references public.agents (id) on delete set null,
  provider_id text not null default 'demo',
  model_id text not null default 'demo-mock',
  is_archived boolean not null default false,
  transcript_plain text,
  transcript_gz text,
  original_bytes integer not null default 0,
  compressed_bytes integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists chat_sessions_user_idx on public.chat_sessions (user_id, is_archived, updated_at desc);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('system', 'user', 'assistant')),
  content text not null default '',
  content_gz text,
  provider_id text,
  model_id text,
  original_bytes integer not null default 0,
  compressed_bytes integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_session_idx on public.chat_messages (session_id, created_at);

alter table public.llm_providers enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;

drop policy if exists llm_providers_own on public.llm_providers;
create policy llm_providers_own on public.llm_providers
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists chat_sessions_own on public.chat_sessions;
create policy chat_sessions_own on public.chat_sessions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists chat_messages_own on public.chat_messages;
create policy chat_messages_own on public.chat_messages
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.llm_providers to authenticated;
grant select, insert, update, delete on public.chat_sessions to authenticated;
grant select, insert, update, delete on public.chat_messages to authenticated;
