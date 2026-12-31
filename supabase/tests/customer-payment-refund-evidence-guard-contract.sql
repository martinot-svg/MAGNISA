-- Database guard for archived refund evidence.
\set ON_ERROR_STOP on
BEGIN;
DO $refund_evidence_guard$
DECLARE v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.assert_customer_payment_refund_has_archived_evidence_v1()'::regprocedure)
    INTO v_definition;
  IF position('customer_payment_refund_evidence_versions' in v_definition)=0
     OR position('NEW.organization_id' in v_definition)=0
     OR position('NEW.id' in v_definition)=0
     OR position('NEW.execution_status' in v_definition)=0 THEN
    RAISE EXCEPTION 'Refund execution guard must require tenant-scoped archived evidence';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.customer_payment_refunds'::regclass
      AND tgname='customer_payment_refund_requires_archived_evidence'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Refund archived-evidence trigger is missing';
  END IF;
  IF has_function_privilege('authenticated',
      'public.assert_customer_payment_refund_has_archived_evidence_v1()','EXECUTE')
     OR has_function_privilege('anon',
      'public.assert_customer_payment_refund_has_archived_evidence_v1()','EXECUTE') THEN
    RAISE EXCEPTION 'Refund evidence guard must not be directly executable by API roles';
  END IF;
END $refund_evidence_guard$;
ROLLBACK;
