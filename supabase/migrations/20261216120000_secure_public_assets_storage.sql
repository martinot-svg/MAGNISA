-- SEC-001: public-assets is a public delivery bucket, not an anonymous upload endpoint.
-- Public downloads remain available; writes are reserved to trusted server-side service-role tooling.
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
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Required Storage bucket public-assets does not exist';
  END IF;
END;
$$;
