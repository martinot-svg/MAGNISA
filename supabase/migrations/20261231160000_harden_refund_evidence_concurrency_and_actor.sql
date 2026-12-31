-- Harden refund evidence uploads against concurrent requests and preserve the authenticated actor.
-- Object keys are unique before registration; the RPC locks the refund row and assigns sequential versions.
DROP FUNCTION IF EXISTS public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text);

CREATE OR REPLACE FUNCTION public.register_customer_payment_refund_evidence_version_v1(
  p_org uuid, p_refund uuid, p_object_path text, p_filename text,
  p_mime_type text, p_sha256 text, p_byte_size bigint, p_reason text,
  p_created_by uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE v_version integer;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'Accès serveur requis'; END IF;
  IF p_created_by IS NULL
     OR p_object_path IS NULL
     OR p_object_path !~ ('^' || p_org::text || '/refunds/' || p_refund::text || '/v-upload-[0-9a-f-]{36}[.](pdf|jpg|png)$')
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
    organization_id,refund_id,version,object_path,original_filename,mime_type,
    sha256,byte_size,change_reason,created_by
  ) VALUES (
    p_org,p_refund,v_version,p_object_path,btrim(p_filename),p_mime_type,
    p_sha256,p_byte_size,btrim(p_reason),p_created_by
  );
  RETURN v_version;
END;
$$;

ALTER FUNCTION public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text,uuid) TO service_role;
