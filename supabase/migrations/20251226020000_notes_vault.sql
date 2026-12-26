-- Obsidian-style academic notes vault
-- Idempotent: safe to re-run after previous mydesktop migrations

create table if not exists public.note_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  path text not null,
  created_at timestamptz not null default now(),
  unique (user_id, path)
);

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  slug text not null,
  title text not null,
  folder text not null default '',
  tags text[] not null default '{}',
  is_starred boolean not null default false,
  is_archived boolean not null default false,
  visibility text not null default 'private' check (visibility in ('private', 'shared')),
  source_platform text not null default '',
  source_model text not null default '',
  source_agent_id uuid references public.agents (id) on delete set null,
  citation_ref text not null default '',
  wikilinks text[] not null default '{}',
  excerpt text not null default '',
  content text not null default '',
  content_gzip text,
  original_bytes integer not null default 0,
  compressed_bytes integer not null default 0,
  search_vector tsvector generated always as (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(excerpt, '') || ' ' || coalesce(folder, ''))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug)
);

create index if not exists notes_user_archived_idx on public.notes (user_id, is_archived, updated_at desc);
create index if not exists notes_user_folder_idx on public.notes (user_id, folder);
create index if not exists notes_tags_idx on public.notes using gin (tags);
create index if not exists notes_wikilinks_idx on public.notes using gin (wikilinks);
create index if not exists notes_search_idx on public.notes using gin (search_vector);
create index if not exists note_folders_user_idx on public.note_folders (user_id, path);

alter table public.note_folders enable row level security;
alter table public.notes enable row level security;

drop policy if exists note_folders_own on public.note_folders;
create policy note_folders_own on public.note_folders
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists notes_own on public.notes;
create policy notes_own on public.notes
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists notes_shared_read on public.notes;
create policy notes_shared_read on public.notes
  for select using (visibility = 'shared' and is_archived = false);

grant select, insert, update, delete on public.note_folders to authenticated;
grant select, insert, update, delete on public.notes to authenticated;
