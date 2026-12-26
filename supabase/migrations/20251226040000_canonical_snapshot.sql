alter table public.agents
  add column if not exists canonical_snapshot jsonb;
