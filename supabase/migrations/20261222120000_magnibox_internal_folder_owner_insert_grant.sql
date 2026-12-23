-- Explicitly bind private folder ownership to the authenticated actor.
-- RLS still enforces owner_user_id = auth.uid() and organization membership.
grant insert (owner_user_id) on public.magnibox_internal_folders to authenticated;
