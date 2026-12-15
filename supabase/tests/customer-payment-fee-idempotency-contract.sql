DO $contract$
DECLARE
  v_definition text;
  v_private_table boolean;
  v_public_execute boolean;
BEGIN
  IF to_regclass('private.customer_payment_fee_idempotency') IS NULL THEN
    RAISE EXCEPTION 'Private customer payment fee idempotency ledger is missing';
  END IF;

  SELECT pg_get_functiondef(
    'public.record_customer_payment_with_fee_v3(uuid,uuid,uuid,numeric,date,text,text,uuid,text,numeric,text)'::regprocedure
  ) INTO v_definition;

  IF v_definition NOT LIKE '%p_mobile_operator%'
    OR v_definition NOT LIKE '%p_fee_amount%'
    OR v_definition NOT LIKE '%p_fee_bearer%'
    OR v_definition NOT LIKE '%FOR UPDATE%'
    OR v_definition NOT LIKE '%request_digest%'
    OR v_definition NOT LIKE '%result_id%' THEN
    RAISE EXCEPTION 'Customer payment fee idempotency must fingerprint all fee parameters and serialize retries';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE table_schema='private'
      AND table_name='customer_payment_fee_idempotency'
      AND grantee IN ('PUBLIC','anon','authenticated','service_role')
  ) INTO v_public_execute;

  IF v_public_execute THEN
    RAISE EXCEPTION 'Private fee idempotency ledger must not be directly granted to API roles';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.record_customer_payment_with_fee_v3(uuid,uuid,uuid,numeric,date,text,text,uuid,text,numeric,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Authenticated users must retain the guarded payment RPC execution grant';
  END IF;
END;
$contract$;
