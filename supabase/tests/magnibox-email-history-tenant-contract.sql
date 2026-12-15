-- Contract: email history business references must remain in the row's tenant.
DO $$
DECLARE
  v_insert text;
  v_update text;
  v_relation text;
  v_relations text[] := ARRAY[
    'public.customers', 'public.quotes', 'public.invoices',
    'public.projects', 'public.credit_notes', 'public.payments'
  ];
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

  FOREACH v_relation IN ARRAY v_relations LOOP
    IF position(v_relation IN v_insert) = 0
      OR position(v_relation IN v_update) = 0 THEN
      RAISE EXCEPTION 'email_history tenant policy is missing the ownership lookup for %', v_relation;
    END IF;
  END LOOP;

  IF position('email_history.organization_id' IN v_insert) = 0
    OR position('email_history.organization_id' IN v_update) = 0 THEN
    RAISE EXCEPTION 'email_history tenant policies must compare referenced organization_id';
  END IF;
END;
$$;
