DO $$
DECLARE
  v_rls_enabled boolean;
  v_policy_count integer;
BEGIN
  SELECT c.relrowsecurity
    INTO v_rls_enabled
  FROM pg_class AS c
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'fiscal_rules';

  IF v_rls_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'public.fiscal_rules must have row-level security enabled';
  END IF;

  SELECT count(*)
    INTO v_policy_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'fiscal_rules';

  IF v_policy_count <> 0 THEN
    RAISE EXCEPTION 'public.fiscal_rules is a closed server-side catalog and must not expose client row policies';
  END IF;

  IF has_table_privilege('anon', 'public.fiscal_rules', 'select')
    OR has_table_privilege('anon', 'public.fiscal_rules', 'insert')
    OR has_table_privilege('anon', 'public.fiscal_rules', 'update')
    OR has_table_privilege('anon', 'public.fiscal_rules', 'delete')
    OR has_table_privilege('authenticated', 'public.fiscal_rules', 'select')
    OR has_table_privilege('authenticated', 'public.fiscal_rules', 'insert')
    OR has_table_privilege('authenticated', 'public.fiscal_rules', 'update')
    OR has_table_privilege('authenticated', 'public.fiscal_rules', 'delete')
  THEN
    RAISE EXCEPTION 'public.fiscal_rules must not grant direct table access to anon or authenticated';
  END IF;
END;
$$;
