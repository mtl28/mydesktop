-- Shared visibility stays an owner-controlled flag for server-side fork.
-- Direct table reads stay limited to the signed-in owner.
drop policy if exists agents_shared_read on public.agents;
drop policy if exists notes_shared_read on public.notes;
