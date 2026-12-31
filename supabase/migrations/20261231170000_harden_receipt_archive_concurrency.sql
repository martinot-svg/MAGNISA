-- Give each receipt upload a unique object key and serialize version assignment per receipt.
DROP FUNCTION IF EXISTS public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text);

CREATE OR REPLACE FUNCTION public.register_customer_payment_receipt_version_v1(
  p_org uuid,
  p_receipt uuid,
  p_object_path text,
  p_sha256 text,
  p_byte_size bigint,
  p_snapshot jsonb,
  p_reason text,
  p_created_by uuid DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE v_version integer;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'Accès serveur requis'; END IF;
  IF p_object_path IS NULL
     OR p_object_path !~ ('^' || p_org::text || '/receipts/' || p_receipt::text || '/v-upload-[0-9a-f-]{36}[.]pdf$')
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
  ) VALUES (
    p_org,p_receipt,v_version,p_object_path,p_sha256,p_byte_size,
    coalesce(p_snapshot,'{}'::jsonb),btrim(p_reason),p_created_by
  );
  RETURN v_version;
END;
$$;

ALTER FUNCTION public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text,uuid) TO service_role;
