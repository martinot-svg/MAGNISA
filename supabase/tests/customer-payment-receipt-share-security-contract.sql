-- Security contract for public customer receipt links.
DO $$
DECLARE
  v_create text;
  v_resolve text;
BEGIN
  IF has_table_privilege('anon', 'public.customer_payment_receipt_shares', 'SELECT')
     OR has_table_privilege('anon', 'public.customer_payment_receipt_shares', 'INSERT')
     OR has_table_privilege('authenticated', 'public.customer_payment_receipt_shares', 'SELECT')
     OR has_table_privilege('authenticated', 'public.customer_payment_receipt_shares', 'INSERT') THEN
    RAISE EXCEPTION 'TEST FAILED: receipt share ledger must not be directly accessible';
  END IF;

  IF NOT has_function_privilege('anon', 'public.resolve_customer_payment_receipt_share_v1(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'TEST FAILED: anon must resolve a supplied share token';
  END IF;
  IF has_function_privilege('anon', 'public.create_customer_payment_receipt_share_v1(uuid,uuid,text,timestamp with time zone,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.create_customer_payment_receipt_share_v1(uuid,uuid,text,timestamp with time zone,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'TEST FAILED: share creation must remain server-role only';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.create_customer_payment_receipt_share_v1(uuid,uuid,text,timestamp with time zone,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'TEST FAILED: server role must create share records';
  END IF;
  IF has_function_privilege('anon', 'public.revoke_customer_payment_receipt_share_v1(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.update_customer_payment_receipt_identity_v1(uuid,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'TEST FAILED: anon must not revoke shares or edit receipt identity';
  END IF;

  SELECT pg_get_functiondef(
    'public.create_customer_payment_receipt_share_v1(uuid,uuid,text,timestamp with time zone,uuid)'::regprocedure
  ) INTO v_create;
  SELECT pg_get_functiondef(
    'public.resolve_customer_payment_receipt_share_v1(text)'::regprocedure
  ) INTO v_resolve;

  IF position('v_payment.status NOT IN (' in v_create)=0
     OR position('confirmed' in v_create)=0
     OR position('reconciled' in v_create)=0 THEN
    RAISE EXCEPTION 'TEST FAILED: share creation must reject payments that are not confirmed or reconciled';
  END IF;
  IF position('p.status IN (' in v_resolve)=0
     OR position('confirmed' in v_resolve)=0
     OR position('reconciled' in v_resolve)=0 THEN
    RAISE EXCEPTION 'TEST FAILED: public token resolution must expose only confirmed or reconciled payments';
  END IF;
END;
$$;
