-- Contract: email history business references must remain in the row's tenant.
DO $$
DECLARE
  v_insert text;
  v_update text;
  v_insert_normalized text;
  v_update_normalized text;
  v_relation text;
  v_relations text[] := ARRAY[
    'public.customersc', 'public.quotesq', 'public.invoicesi',
    'public.projectsp', 'public.credit_notescn', 'public.paymentspay'
  ];
  v_tenant_predicate text;
  v_predicates text[] := ARRAY[
    'c.organization_id=email_history.organization_id',
    'q.organization_id=email_history.organization_id',
    'i.organization_id=email_history.organization_id',
    'p.organization_id=email_history.organization_id',
    'cn.organization_id=email_history.organization_id',
    'pay.organization_id=email_history.organization_id'
  ];
  v_index integer;
BEGIN
  SELECT lower(with_check) INTO v_insert
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'email_history'
    AND policyname = 'email_history_insert_own_connection'
    AND cmd = 'INSERT';

  SELECT lower(with_check) INTO v_update
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'email_history'
    AND policyname = 'email_history_update_own_connection'
    AND cmd = 'UPDATE';

  IF v_insert IS NULL OR v_update IS NULL THEN
    RAISE EXCEPTION 'Tenant-scoped email_history INSERT/UPDATE policies are missing';
  END IF;

  v_insert_normalized := regexp_replace(v_insert, '\s+', '', 'g');
  v_update_normalized := regexp_replace(v_update, '\s+', '', 'g');

  FOREACH v_relation IN ARRAY v_relations LOOP
    IF position(v_relation IN v_insert_normalized) = 0
      OR position(v_relation IN v_update_normalized) = 0 THEN
      RAISE EXCEPTION 'email_history tenant policy is missing the ownership lookup for %', v_relation;
    END IF;
  END LOOP;

  FOREACH v_tenant_predicate IN ARRAY v_predicates LOOP
    IF position(v_tenant_predicate IN v_insert_normalized) = 0
      OR position(v_tenant_predicate IN v_update_normalized) = 0 THEN
      RAISE EXCEPTION 'email_history tenant policy is missing organization equality: %', v_tenant_predicate;
    END IF;
  END LOOP;
END;
$$;
