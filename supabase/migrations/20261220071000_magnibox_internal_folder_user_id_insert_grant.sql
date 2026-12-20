-- Allow authenticated collaborators to provide their own folder-label owner.
-- RLS still requires user_id = auth.uid(), and the composite FK binds the
-- assignment to a folder owned by that same user in the same organization.
grant insert (user_id)
  on public.magnibox_internal_message_folders
  to authenticated;
