DO $contract$
DECLARE
  v_reserve text;
  v_complete text;
  v_direct_grants integer;
BEGIN
  IF to_regclass('private.magnibox_gmail_draft_requests') IS NULL THEN
    RAISE EXCEPTION 'MAGNIBOX Gmail draft idempotency ledger is missing';
  END IF;

  SELECT count(*) INTO v_direct_grants
  FROM information_schema.role_table_grants
  WHERE table_schema='private'
    AND table_name='magnibox_gmail_draft_requests'
    AND grantee IN ('PUBLIC','anon','authenticated','service_role');
  IF v_direct_grants > 0 THEN
    RAISE EXCEPTION 'MAGNIBOX Gmail draft ledger must not be directly accessible to API roles';
  END IF;

  SELECT pg_get_functiondef(
    'public.magnibox_reserve_gmail_draft(uuid,uuid,uuid,text)'::regprocedure
  ) INTO v_reserve;
  SELECT pg_get_functiondef(
    'public.magnibox_complete_gmail_draft(uuid,uuid,text,text,text,text)'::regprocedure
  ) INTO v_complete;

  IF v_reserve NOT LIKE '%assert_org_access%'
    OR v_reserve NOT LIKE '%assert_org_permission%'
    OR v_reserve NOT LIKE '%email.send%'
    OR v_reserve NOT LIKE '%FOR UPDATE%'
    OR v_reserve NOT LIKE '%request_digest%' THEN
    RAISE EXCEPTION 'MAGNIBOX draft reservation must enforce tenant, permission, locking and fingerprint checks';
  END IF;

  IF v_complete NOT LIKE '%assert_org_access%'
    OR v_complete NOT LIKE '%assert_org_permission%'
    OR v_complete NOT LIKE '%email.send%'
    OR v_complete NOT LIKE '%FOR UPDATE%'
    OR v_complete NOT LIKE '%draft_id%' THEN
    RAISE EXCEPTION 'MAGNIBOX draft completion must enforce tenant, permission and immutable provider result';
  END IF;

  IF NOT has_function_privilege(
    'authenticated','public.magnibox_reserve_gmail_draft(uuid,uuid,uuid,text)','EXECUTE'
  ) OR NOT has_function_privilege(
    'authenticated','public.magnibox_complete_gmail_draft(uuid,uuid,text,text,text,text)','EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Authenticated users must execute guarded MAGNIBOX draft idempotency RPCs';
  END IF;

  IF has_function_privilege(
    'anon','public.magnibox_reserve_gmail_draft(uuid,uuid,uuid,text)','EXECUTE'
  ) OR has_function_privilege(
    'anon','public.magnibox_complete_gmail_draft(uuid,uuid,text,text,text,text)','EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Anonymous users must not execute MAGNIBOX draft idempotency RPCs';
  END IF;
END;
$contract$;
