-- Personal folder ownership must remain database-generated from auth.uid().
-- The application INSERT deliberately omits owner_user_id; RLS verifies the
-- generated owner and organization. Revoke the accidental column-level grant
-- introduced by 20261222120000 without changing the safe organization/name
-- insert grants established by 20261121122500.
revoke insert (owner_user_id)
  on public.magnibox_internal_folders
  from authenticated;
