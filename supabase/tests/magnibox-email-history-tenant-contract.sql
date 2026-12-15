-- Contract: email history business references must remain in the row's tenant.
DO $$
DECLARE
  v_insert text;
  v_update text;
  v_column text;
  v_columns text[] := ARRAY[
    'customer_id', 'quote_id', 'invoice_id',
    'project_id', 'credit_note_id', 'payment_id'
  ];
BEGIN
  SELECT with_check INTO v_insert
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'email_history'
    AND policyname = 'email_history_insert_own_connection'
    AND cmd = 'INSERT';

  SELECT with_check INTO v_update
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'email_history'
    AND policyname = 'email_history_update_own_connection'
    AND cmd = 'UPDATE';

  IF v_insert IS NULL OR v_update IS NULL THEN
    RAISE EXCEPTION 'Tenant-scoped email_history INSERT/UPDATE policies are missing';
  END IF;

  FOREACH v_column IN ARRAY v_columns LOOP
    IF position(v_column IN lower(v_insert)) = 0
      OR position(v_column IN lower(v_update)) = 0 THEN
      RAISE EXCEPTION 'email_history tenant policy is missing ownership validation for %', v_column;
    END IF;
  END LOOP;

  IF position('organization_id' IN lower(v_insert)) = 0
    OR position('organization_id' IN lower(v_update)) = 0 THEN
    RAISE EXCEPTION 'email_history tenant policies must compare referenced organization_id';
  END IF;
END;
$$;
