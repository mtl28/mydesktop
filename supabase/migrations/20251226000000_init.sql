-- mydesktop MVP schema
-- Idempotent: safe to re-run in the Supabase SQL editor.

create extension if not exists "pgcrypto";
create extension if not exists "vector";
create extension if not exists "pg_trgm";

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Categories
-- ---------------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  slug text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, slug)
);

-- ---------------------------------------------------------------------------
-- Agents
-- ---------------------------------------------------------------------------
create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  slug text not null,
  name text not null,
  description text not null default '',
  category text not null default '',
  tags text[] not null default '{}',
  visibility text not null default 'private' check (visibility in ('private', 'shared')),
  is_archived boolean not null default false,
  persona text not null default '',
  skills jsonb not null default '[]'::jsonb,
  current_commit_id uuid,
  handoff_summary text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug)
);

create index if not exists agents_user_archived_idx on public.agents (user_id, is_archived);
create index if not exists agents_user_category_idx on public.agents (user_id, category);
create index if not exists agents_tags_idx on public.agents using gin (tags);

-- ---------------------------------------------------------------------------
-- Commits (version history)
-- ---------------------------------------------------------------------------
create table if not exists public.agent_commits (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  message text not null,
  persona text not null default '',
  skills jsonb not null default '[]'::jsonb,
  snapshot_gz text,
  snapshot_plain text,
  original_bytes integer not null default 0,
  compressed_bytes integer not null default 0,
  parent_commit_id uuid references public.agent_commits (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists agent_commits_agent_idx on public.agent_commits (agent_id, created_at desc);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'agents_current_commit_fk'
  ) then
    alter table public.agents
      add constraint agents_current_commit_fk
      foreign key (current_commit_id) references public.agent_commits (id) on delete set null;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Memories (shared travels with the repo; private stays with the user)
-- ---------------------------------------------------------------------------
create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  scope text not null check (scope in ('shared', 'private')),
  title text not null,
  content text not null default '',
  content_gz text,
  tags text[] not null default '{}',
  category text not null default '',
  is_archived boolean not null default false,
  original_bytes integer not null default 0,
  compressed_bytes integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists memories_agent_scope_idx on public.memories (agent_id, scope, is_archived);
create index if not exists memories_user_idx on public.memories (user_id);
create index if not exists memories_tags_idx on public.memories using gin (tags);

-- ---------------------------------------------------------------------------
-- Knowledge items + chunks
-- ---------------------------------------------------------------------------
create table if not exists public.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  agent_id uuid references public.agents (id) on delete cascade,
  title text not null,
  source_type text not null default 'note',
  file_name text,
  mime_type text,
  storage_path text,
  content text not null default '',
  content_gz text,
  tags text[] not null default '{}',
  category text not null default '',
  is_archived boolean not null default false,
  original_bytes integer not null default 0,
  compressed_bytes integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists knowledge_items_user_idx on public.knowledge_items (user_id, is_archived);
create index if not exists knowledge_items_agent_idx on public.knowledge_items (agent_id);
create index if not exists knowledge_items_tags_idx on public.knowledge_items using gin (tags);

create table if not exists public.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  knowledge_item_id uuid not null references public.knowledge_items (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  embedding vector(1536),
  fts tsvector generated always as (to_tsvector('simple', coalesce(content, ''))) stored,
  created_at timestamptz not null default now()
);

create index if not exists knowledge_chunks_item_idx on public.knowledge_chunks (knowledge_item_id, chunk_index);
create index if not exists knowledge_chunks_fts_idx on public.knowledge_chunks using gin (fts);
create index if not exists knowledge_chunks_trgm_idx on public.knowledge_chunks using gin (content gin_trgm_ops);

do $$
begin
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relname = 'knowledge_chunks_embedding_idx' and n.nspname = 'public'
  ) then
    create index knowledge_chunks_embedding_idx
      on public.knowledge_chunks
      using ivfflat (embedding vector_cosine_ops)
      with (lists = 100);
  end if;
exception
  when others then
    -- ivfflat requires rows; ignore until embeddings exist
    null;
end $$;

-- ---------------------------------------------------------------------------
-- API tokens for MCP
-- ---------------------------------------------------------------------------
create table if not exists public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  token_prefix text not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists api_tokens_user_idx on public.api_tokens (user_id);

-- ---------------------------------------------------------------------------
-- Storage bucket for large files
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'knowledge-files',
  'knowledge-files',
  false,
  52428800,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'text/markdown',
    'text/plain',
    'application/octet-stream'
  ]
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Search helpers
-- ---------------------------------------------------------------------------
create or replace function public.search_knowledge_fts(
  p_user_id uuid,
  p_query text,
  p_agent_id uuid default null,
  p_include_archived boolean default false,
  p_limit integer default 20
)
returns table (
  chunk_id uuid,
  knowledge_item_id uuid,
  agent_id uuid,
  title text,
  content text,
  rank real,
  is_archived boolean
)
language sql
stable
as $$
  select
    c.id as chunk_id,
    i.id as knowledge_item_id,
    i.agent_id,
    i.title,
    c.content,
    ts_rank(c.fts, plainto_tsquery('simple', p_query))
      + case when c.content ilike '%' || p_query || '%' then 0.5 else 0 end as rank,
    i.is_archived
  from public.knowledge_chunks c
  join public.knowledge_items i on i.id = c.knowledge_item_id
  where c.user_id = p_user_id
    and (p_agent_id is null or i.agent_id = p_agent_id)
    and (p_include_archived or i.is_archived = false)
    and (
      c.fts @@ plainto_tsquery('simple', p_query)
      or c.content ilike '%' || p_query || '%'
      or i.title ilike '%' || p_query || '%'
    )
  order by rank desc, i.updated_at desc
  limit greatest(p_limit, 1);
$$;

create or replace function public.search_knowledge_semantic(
  p_user_id uuid,
  p_embedding vector(1536),
  p_agent_id uuid default null,
  p_include_archived boolean default false,
  p_limit integer default 20
)
returns table (
  chunk_id uuid,
  knowledge_item_id uuid,
  agent_id uuid,
  title text,
  content text,
  rank real,
  is_archived boolean
)
language sql
stable
as $$
  select
    c.id as chunk_id,
    i.id as knowledge_item_id,
    i.agent_id,
    i.title,
    c.content,
    (1 - (c.embedding <=> p_embedding))::real as rank,
    i.is_archived
  from public.knowledge_chunks c
  join public.knowledge_items i on i.id = c.knowledge_item_id
  where c.user_id = p_user_id
    and c.embedding is not null
    and (p_agent_id is null or i.agent_id = p_agent_id)
    and (p_include_archived or i.is_archived = false)
  order by c.embedding <=> p_embedding
  limit greatest(p_limit, 1);
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.agents enable row level security;
alter table public.agent_commits enable row level security;
alter table public.memories enable row level security;
alter table public.knowledge_items enable row level security;
alter table public.knowledge_chunks enable row level security;
alter table public.api_tokens enable row level security;

drop policy if exists profiles_own on public.profiles;
create policy profiles_own on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists categories_own on public.categories;
create policy categories_own on public.categories
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists agents_own on public.agents;
create policy agents_own on public.agents
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists agents_shared_read on public.agents;
create policy agents_shared_read on public.agents
  for select using (visibility = 'shared' and is_archived = false);

drop policy if exists commits_own on public.agent_commits;
create policy commits_own on public.agent_commits
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists memories_own on public.memories;
create policy memories_own on public.memories
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists knowledge_items_own on public.knowledge_items;
create policy knowledge_items_own on public.knowledge_items
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists knowledge_chunks_own on public.knowledge_chunks;
create policy knowledge_chunks_own on public.knowledge_chunks
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists api_tokens_own on public.api_tokens;
create policy api_tokens_own on public.api_tokens
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists knowledge_files_own on storage.objects;
create policy knowledge_files_own on storage.objects
  for all
  using (bucket_id = 'knowledge-files' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'knowledge-files' and auth.uid()::text = (storage.foldername(name))[1]);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.search_knowledge_fts to authenticated, service_role;
grant execute on function public.search_knowledge_semantic to authenticated, service_role;
