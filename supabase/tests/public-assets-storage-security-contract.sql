-- SEC-001 contract: no anonymous/public write policy for public-assets.
DO $$
DECLARE
  v_bucket storage.buckets%ROWTYPE;
  v_unsafe_policies integer;
BEGIN
  SELECT * INTO v_bucket FROM storage.buckets WHERE id = 'public-assets';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'public-assets bucket missing';
  END IF;
  IF v_bucket.public IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'public-assets must remain publicly readable';
  END IF;
  IF v_bucket.file_size_limit IS DISTINCT FROM 104857600 THEN
    RAISE EXCEPTION 'public-assets size limit must be 100 MiB';
  END IF;
  IF v_bucket.allowed_mime_types IS DISTINCT FROM ARRAY['video/mp4']::text[] THEN
    RAISE EXCEPTION 'public-assets must accept only video/mp4';
  END IF;

  SELECT count(*) INTO v_unsafe_policies
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND ('anon' = ANY(roles) OR 'public' = ANY(roles))
    AND (
      COALESCE(qual, '') ILIKE '%public-assets%'
      OR COALESCE(with_check, '') ILIKE '%public-assets%'
    )
    AND cmd IN ('INSERT', 'UPDATE', 'ALL');

  IF v_unsafe_policies <> 0 THEN
    RAISE EXCEPTION 'public-assets still has % anonymous/public write policies', v_unsafe_policies;
  END IF;
END;
$$;
