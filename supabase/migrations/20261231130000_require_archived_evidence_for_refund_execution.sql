-- Require a real, immutable archived evidence object before a refund can be posted.
-- The trigger is a final database guard: callers cannot bypass the API upload flow.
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
       WHERE evidence.organization_id = NEW.organization_id
         AND evidence.refund_id = NEW.id
     ) THEN
    RAISE EXCEPTION 'Un justificatif PDF, JPEG ou PNG archivé est obligatoire avant l''exécution du remboursement.';
  END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.assert_customer_payment_refund_has_archived_evidence_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assert_customer_payment_refund_has_archived_evidence_v1() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS customer_payment_refund_requires_archived_evidence ON public.customer_payment_refunds;
CREATE TRIGGER customer_payment_refund_requires_archived_evidence
BEFORE UPDATE OF execution_status ON public.customer_payment_refunds
FOR EACH ROW
EXECUTE FUNCTION public.assert_customer_payment_refund_has_archived_evidence_v1();
