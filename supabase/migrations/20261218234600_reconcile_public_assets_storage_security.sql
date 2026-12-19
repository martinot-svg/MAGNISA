-- Forward reconciliation for production environments where the original
-- 20261216120000_secure_public_assets_storage migration is absent from the
-- Supabase migration registry. Public reads remain enabled; anonymous writes
-- to the landing-video object are removed.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('public-assets', 'public-assets', true, 104857600, ARRAY['video/mp4']::text[])
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "temp_upload_landing_video" ON storage.objects;
DROP POLICY IF EXISTS "temp_upload_magnisa_hero_mp4" ON storage.objects;
DROP POLICY IF EXISTS "temp_upload_magnisa_hero_video" ON storage.objects;
DROP POLICY IF EXISTS "temp_upload_magnisa_vdera" ON storage.objects;
DROP POLICY IF EXISTS "temp_update_landing_video" ON storage.objects;
DROP POLICY IF EXISTS "temp_update_magnisa_hero_mp4" ON storage.objects;
DROP POLICY IF EXISTS "temp_update_magnisa_hero_video" ON storage.objects;
DROP POLICY IF EXISTS "temp_update_magnisa_vdera" ON storage.objects;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'public-assets'
      AND public = true
      AND file_size_limit = 104857600
      AND allowed_mime_types = ARRAY['video/mp4']::text[]
  ) THEN
    RAISE EXCEPTION 'public-assets bucket configuration could not be verified';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND 'anon' = ANY(roles)
      AND cmd IN ('INSERT', 'UPDATE', 'ALL')
      AND coalesce(qual, '') ILIKE '%public-assets%'
  ) OR EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND 'anon' = ANY(roles)
      AND cmd IN ('INSERT', 'ALL')
      AND coalesce(with_check, '') ILIKE '%public-assets%'
  ) THEN
    RAISE EXCEPTION 'Anonymous write policy still targets public-assets';
  END IF;
END;
$$;
