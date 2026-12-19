-- Forward reconciliation for production environments where the original
-- 20261216120000_secure_public_assets_storage migration is absent from the
-- Supabase migration registry.
-- Public downloads remain enabled; every anonymous/public write policy targeting
-- this bucket is removed. Existing bucket upload restrictions are preserved.

INSERT INTO storage.buckets (id, name, public)
VALUES ('public-assets', 'public-assets', true)
ON CONFLICT (id) DO UPDATE
SET public = true;

DO $$
DECLARE
  v_policy record;
BEGIN
  FOR v_policy IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND ( 'anon' = ANY(roles) OR 'public' = ANY(roles) )
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      AND concat_ws(' ', coalesce(qual, ''), coalesce(with_check, '')) ILIKE '%public-assets%'
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', v_policy.policyname);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM storage.buckets
    WHERE id = 'public-assets'
      AND public IS TRUE
  ) THEN
    RAISE EXCEPTION 'public-assets must remain a public-read bucket';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND ( 'anon' = ANY(roles) OR 'public' = ANY(roles) )
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      AND concat_ws(' ', coalesce(qual, ''), coalesce(with_check, '')) ILIKE '%public-assets%'
  ) THEN
    RAISE EXCEPTION 'Anonymous/public write policy still targets public-assets';
  END IF;
END;
$$;
