DO $contract$
DECLARE
  v_function text;
  v_send_trigger boolean;
  v_draft_trigger boolean;
  v_direct_grants integer;
BEGIN
  IF to_regclass('private.magnibox_gmail_rate_limits') IS NULL THEN
    RAISE EXCEPTION 'MAGNIBOX Gmail rate-limit ledger is missing';
  END IF;

  SELECT count(*) INTO v_direct_grants
  FROM information_schema.role_table_grants
  WHERE table_schema='private'
    AND table_name='magnibox_gmail_rate_limits'
    AND grantee IN ('PUBLIC','anon','authenticated','service_role');
  IF v_direct_grants > 0 THEN
    RAISE EXCEPTION 'MAGNIBOX Gmail rate-limit ledger must not be directly accessible to API roles';
  END IF;

  SELECT pg_get_functiondef(
    'private.enforce_magnibox_gmail_rate_limit()'::regprocedure
  ) INTO v_function;
  IF v_function NOT LIKE '%v_limit := 5%'
    OR v_function NOT LIKE '%v_limit := 15%'
    OR v_function NOT LIKE '%statement_timestamp%'
    OR v_function NOT LIKE '%request_count < v_limit%' THEN
    RAISE EXCEPTION 'MAGNIBOX Gmail rate limiting must enforce atomic per-minute send and draft quotas';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname='magnibox_gmail_send_rate_limit'
      AND tgrelid='private.magnibox_gmail_send_requests'::regclass
      AND NOT tgisinternal
  ) INTO v_send_trigger;
  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname='magnibox_gmail_draft_rate_limit'
      AND tgrelid='private.magnibox_gmail_draft_requests'::regclass
      AND NOT tgisinternal
  ) INTO v_draft_trigger;

  IF NOT v_send_trigger OR NOT v_draft_trigger THEN
    RAISE EXCEPTION 'Both Gmail send and draft reservation ledgers must be rate limited';
  END IF;

  IF has_function_privilege(
    'anon','private.enforce_magnibox_gmail_rate_limit()','EXECUTE'
  ) OR has_function_privilege(
    'authenticated','private.enforce_magnibox_gmail_rate_limit()','EXECUTE'
  ) THEN
    RAISE EXCEPTION 'API roles must not directly execute the Gmail rate-limit trigger function';
  END IF;
END;
$contract$;
