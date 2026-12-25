-- Public receipt verification rate-limit contract.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_allowed boolean;
  v_retry_after integer;
  v_remaining integer;
  v_key text := repeat('a', 64);
  v_index integer;
BEGIN
  IF to_regclass('private.customer_receipt_verification_rate_limits') IS NULL THEN
    RAISE EXCEPTION 'Private receipt verification rate-limit table is missing';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class
    WHERE oid='private.customer_receipt_verification_rate_limits'::regclass) THEN
    RAISE EXCEPTION 'Rate-limit table must have RLS enabled';
  END IF;
  IF has_table_privilege('anon','private.customer_receipt_verification_rate_limits','SELECT')
     OR has_table_privilege('authenticated','private.customer_receipt_verification_rate_limits','SELECT')
     OR has_table_privilege('service_role','private.customer_receipt_verification_rate_limits','SELECT') THEN
    RAISE EXCEPTION 'Rate-limit state must not be directly readable';
  END IF;
  IF has_function_privilege('anon',
      'public.consume_customer_receipt_verification_rate_limit_v1(text,integer,integer)','EXECUTE')
     OR has_function_privilege('authenticated',
      'public.consume_customer_receipt_verification_rate_limit_v1(text,integer,integer)','EXECUTE')
     OR NOT has_function_privilege('service_role',
      'public.consume_customer_receipt_verification_rate_limit_v1(text,integer,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'Rate-limit RPC grants are incorrect';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='private'
      AND table_name='customer_receipt_verification_rate_limits'
      AND column_name='client_key_hash'
  ) OR EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='private'
      AND table_name='customer_receipt_verification_rate_limits'
      AND column_name IN ('ip_address','client_ip','raw_ip')
  ) THEN
    RAISE EXCEPTION 'Rate-limit table must store a pseudonymous key, never a raw IP';
  END IF;

  FOR v_index IN 1..30 LOOP
    SELECT allowed, retry_after_seconds, remaining_requests
      INTO v_allowed, v_retry_after, v_remaining
      FROM public.consume_customer_receipt_verification_rate_limit_v1(v_key, 3600, 30);
    IF NOT v_allowed THEN
      RAISE EXCEPTION 'Rate limit blocked request % before the configured threshold', v_index;
    END IF;
  END LOOP;

  SELECT allowed, retry_after_seconds, remaining_requests
    INTO v_allowed, v_retry_after, v_remaining
    FROM public.consume_customer_receipt_verification_rate_limit_v1(v_key, 3600, 30);
  IF v_allowed OR v_retry_after <= 0 OR v_remaining <> 0 THEN
    RAISE EXCEPTION 'Rate limit did not reject the request above the configured threshold';
  END IF;

  SELECT allowed INTO v_allowed
    FROM public.consume_customer_receipt_verification_rate_limit_v1(repeat('b',64), 3600, 30);
  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Rate-limit buckets must be isolated by client key';
  END IF;

  BEGIN
    PERFORM * FROM public.consume_customer_receipt_verification_rate_limit_v1('invalid', 60, 30);
    RAISE EXCEPTION 'Invalid client key should be rejected';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'Invalid client key should be rejected' THEN RAISE; END IF;
  END;
END $$;
ROLLBACK;
