-- Folder assignment is still constrained by RLS and the composite owner FK.
-- Table-level INSERT avoids PostgREST upsert privilege gaps across the three
-- original column grants plus the explicit user_id column grant.
grant insert on public.magnibox_internal_message_folders to authenticated;
