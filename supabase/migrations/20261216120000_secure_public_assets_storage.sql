-- SEC-001: public-assets is a public delivery bucket, not an anonymous upload endpoint.
-- Public downloads remain available; writes are reserved to trusted server-side service-role tooling.
-- Ensure the bucket exists in clean local replays as well as on existing projects.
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

UPDATE storage.buckets
SET file_size_limit = 104857600,
    allowed_mime_types = ARRAY['video/mp4']::text[]
WHERE id = 'public-assets';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'public-assets') THEN
    RAISE EXCEPTION 'Required Storage bucket public-assets does not exist';
  END IF;
END;
$$;
