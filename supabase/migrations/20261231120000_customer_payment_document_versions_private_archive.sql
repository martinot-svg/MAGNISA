-- Immutable private document archive for customer payment receipts and refund evidence.
-- Files are uploaded by trusted server-side code; authenticated clients have read-only
-- access through tenant-scoped Storage policies. No production application is performed here.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('customer-payment-documents', 'customer-payment-documents', false, 10485760,
   ARRAY['application/pdf','image/jpeg','image/png']::text[])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.customer_payment_receipt_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  receipt_id uuid NOT NULL REFERENCES public.customer_payment_receipts(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  object_path text NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  mime_type text NOT NULL DEFAULT 'application/pdf' CHECK (mime_type = 'application/pdf'),
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(snapshot) = 'object'),
  change_reason text NOT NULL CHECK (char_length(btrim(change_reason)) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  UNIQUE (organization_id, receipt_id, version),
  UNIQUE (object_path),
  FOREIGN KEY (receipt_id, organization_id)
    REFERENCES public.customer_payment_receipts(id, organization_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS customer_payment_receipt_versions_history_idx
  ON public.customer_payment_receipt_versions (organization_id, receipt_id, version DESC);

CREATE TABLE IF NOT EXISTS public.customer_payment_refund_evidence_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  refund_id uuid NOT NULL REFERENCES public.customer_payment_refunds(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  object_path text NOT NULL,
  original_filename text NOT NULL CHECK (char_length(btrim(original_filename)) BETWEEN 1 AND 180),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  change_reason text NOT NULL CHECK (char_length(btrim(change_reason)) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  UNIQUE (organization_id, refund_id, version),
  UNIQUE (object_path),
  FOREIGN KEY (refund_id, organization_id)
    REFERENCES public.customer_payment_refunds(id, organization_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS customer_payment_refund_evidence_history_idx
  ON public.customer_payment_refund_evidence_versions (organization_id, refund_id, version DESC);

ALTER TABLE public.customer_payment_receipt_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_payment_refund_evidence_versions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.customer_payment_receipt_versions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.customer_payment_refund_evidence_versions FROM PUBLIC, anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.customer_payment_receipt_versions FROM service_role;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.customer_payment_refund_evidence_versions FROM service_role;
GRANT SELECT ON public.customer_payment_receipt_versions TO authenticated;
GRANT SELECT ON public.customer_payment_refund_evidence_versions TO authenticated;
GRANT SELECT, INSERT ON public.customer_payment_receipt_versions TO service_role;
GRANT SELECT, INSERT ON public.customer_payment_refund_evidence_versions TO service_role;

DROP POLICY IF EXISTS customer_payment_receipt_versions_select ON public.customer_payment_receipt_versions;
CREATE POLICY customer_payment_receipt_versions_select
  ON public.customer_payment_receipt_versions FOR SELECT TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.view'));

DROP POLICY IF EXISTS customer_payment_refund_evidence_versions_select ON public.customer_payment_refund_evidence_versions;
CREATE POLICY customer_payment_refund_evidence_versions_select
  ON public.customer_payment_refund_evidence_versions FOR SELECT TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.view'));

-- Storage objects are immutable to application users. Server-side service-role code
-- owns uploads and short-lived signed URL creation after tenant authorization.
DROP POLICY IF EXISTS customer_payment_documents_select ON storage.objects;
CREATE POLICY customer_payment_documents_select
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'customer-payment-documents'
    AND (
      EXISTS (
        SELECT 1 FROM public.customer_payment_receipt_versions AS v
        WHERE v.object_path = storage.objects.name
          AND v.organization_id::text = (storage.foldername(storage.objects.name))[1]
          AND public.has_org_permission(v.organization_id, 'treasury.view')
      )
      OR EXISTS (
        SELECT 1 FROM public.customer_payment_refund_evidence_versions AS e
        WHERE e.object_path = storage.objects.name
          AND e.organization_id::text = (storage.foldername(storage.objects.name))[1]
          AND public.has_org_permission(e.organization_id, 'treasury.view')
      )
    )
  );

DROP POLICY IF EXISTS customer_payment_documents_insert ON storage.objects;
DROP POLICY IF EXISTS customer_payment_documents_update ON storage.objects;
DROP POLICY IF EXISTS customer_payment_documents_delete ON storage.objects;

-- The database accepts metadata only from service_role after the server has uploaded
-- and SHA-256 hashed the object. Paths are tenant-prefixed and never overwritten.
CREATE OR REPLACE FUNCTION public.register_customer_payment_receipt_version_v1(
  p_org uuid, p_receipt uuid, p_object_path text, p_sha256 text,
  p_byte_size bigint, p_snapshot jsonb, p_reason text
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE v_version integer;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'Accès serveur requis'; END IF;
  IF p_object_path IS NULL OR p_object_path !~ ('^' || p_org::text || '/receipts/' || p_receipt::text || '/v[1-9][0-9]*[.]pdf$')
     OR p_sha256 !~ '^[0-9a-f]{64}$'
     OR p_byte_size <= 0 OR p_byte_size > 10485760
     OR jsonb_typeof(coalesce(p_snapshot, '{}'::jsonb)) <> 'object'
     OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Métadonnées de version de reçu invalides';
  END IF;
  PERFORM 1 FROM public.customer_payment_receipts
    WHERE id=p_receipt AND organization_id=p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reçu introuvable'; END IF;
  SELECT coalesce(max(version),0)+1 INTO v_version
    FROM public.customer_payment_receipt_versions
    WHERE organization_id=p_org AND receipt_id=p_receipt;
  INSERT INTO public.customer_payment_receipt_versions(
    organization_id,receipt_id,version,object_path,sha256,byte_size,snapshot,change_reason,created_by
  ) VALUES (p_org,p_receipt,v_version,p_object_path,p_sha256,p_byte_size,
            coalesce(p_snapshot,'{}'::jsonb),btrim(p_reason),auth.uid());
  RETURN v_version;
END;
$$;
ALTER FUNCTION public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text) TO service_role;

CREATE OR REPLACE FUNCTION public.register_customer_payment_refund_evidence_version_v1(
  p_org uuid, p_refund uuid, p_object_path text, p_filename text,
  p_mime_type text, p_sha256 text, p_byte_size bigint, p_reason text
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE v_version integer;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'Accès serveur requis'; END IF;
  IF p_object_path IS NULL OR p_object_path !~ ('^' || p_org::text || '/refunds/' || p_refund::text || '/v[1-9][0-9]*[.](pdf|jpg|png)$')
     OR char_length(btrim(coalesce(p_filename,''))) NOT BETWEEN 1 AND 180
     OR p_mime_type NOT IN ('application/pdf','image/jpeg','image/png')
     OR p_sha256 !~ '^[0-9a-f]{64}$'
     OR p_byte_size <= 0 OR p_byte_size > 10485760
     OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Métadonnées de justificatif invalides';
  END IF;
  PERFORM 1 FROM public.customer_payment_refunds
    WHERE id=p_refund AND organization_id=p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Remboursement introuvable'; END IF;
  SELECT coalesce(max(version),0)+1 INTO v_version
    FROM public.customer_payment_refund_evidence_versions
    WHERE organization_id=p_org AND refund_id=p_refund;
  INSERT INTO public.customer_payment_refund_evidence_versions(
    organization_id,refund_id,version,object_path,original_filename,mime_type,sha256,byte_size,change_reason,created_by
  ) VALUES (p_org,p_refund,v_version,p_object_path,btrim(p_filename),p_mime_type,
            p_sha256,p_byte_size,btrim(p_reason),auth.uid());
  RETURN v_version;
END;
$$;
ALTER FUNCTION public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text) TO service_role;
