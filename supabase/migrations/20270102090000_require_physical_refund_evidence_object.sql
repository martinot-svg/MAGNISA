-- Verify the archived evidence row still points to a real object in the private bucket.
-- Metadata alone is insufficient: an orphaned version row must never authorize refund execution.
CREATE OR REPLACE FUNCTION public.assert_customer_payment_refund_has_archived_evidence_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF NEW.execution_status = 'executed'
     AND OLD.execution_status IS DISTINCT FROM 'executed'
     AND NOT EXISTS (
       SELECT 1
       FROM public.customer_payment_refund_evidence_versions AS evidence
       JOIN storage.objects AS archived_object
         ON archived_object.bucket_id = 'customer-payment-documents'
        AND archived_object.name = evidence.object_path
       WHERE evidence.organization_id = NEW.organization_id
         AND evidence.refund_id = NEW.id
     ) THEN
    RAISE EXCEPTION 'Un justificatif PDF, JPEG ou PNG présent dans l''archive privée est obligatoire avant l''exécution du remboursement.';
  END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.assert_customer_payment_refund_has_archived_evidence_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assert_customer_payment_refund_has_archived_evidence_v1() FROM PUBLIC, anon, authenticated, service_role;
