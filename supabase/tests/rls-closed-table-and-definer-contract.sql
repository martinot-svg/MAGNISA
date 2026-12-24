-- Security contract for tables intentionally closed by RLS.
-- A table without policies is safe only while API roles have no table privileges.
DO $contract$
DECLARE
  v_table record;
  v_checked integer := 0;
  v_unprotected text;
BEGIN
  SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY c.relname)
    INTO v_unprotected
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relrowsecurity;

  IF v_unprotected IS NOT NULL THEN
    RAISE EXCEPTION 'Public tables without RLS: %', v_unprotected;
  END IF;

  FOR v_table IN
    SELECT c.oid, n.nspname, c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'private')
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = n.nspname
          AND p.tablename = c.relname
      )
  LOOP
    v_checked := v_checked + 1;
    IF has_table_privilege('anon', v_table.oid, 'SELECT')
       OR has_table_privilege('anon', v_table.oid, 'INSERT')
       OR has_table_privilege('anon', v_table.oid, 'UPDATE')
       OR has_table_privilege('anon', v_table.oid, 'DELETE')
       OR has_table_privilege('authenticated', v_table.oid, 'SELECT')
       OR has_table_privilege('authenticated', v_table.oid, 'INSERT')
       OR has_table_privilege('authenticated', v_table.oid, 'UPDATE')
       OR has_table_privilege('authenticated', v_table.oid, 'DELETE') THEN
      RAISE EXCEPTION 'RLS table %.% has no policy but is granted to an API role',
        v_table.nspname, v_table.relname;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND has_function_privilege('anon', p.oid, 'EXECUTE')
      -- This single resolver is intentionally public: it accepts only a
      -- SHA-256 token hash and returns the matching receipt identifiers.
      -- It exposes no table privileges and is read-only, expiring and revocable.
      AND p.oid <> 'public.resolve_customer_payment_receipt_share_v1(text)'::regprocedure
  ) THEN
    RAISE EXCEPTION 'An unapproved public SECURITY DEFINER function is executable by anon';
  END IF;

  IF NOT has_function_privilege(
    'anon',
    'public.resolve_customer_payment_receipt_share_v1(text)'::regprocedure,
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'The token-scoped public receipt resolver is not executable by anon';
  END IF;

  IF has_function_privilege(
    'authenticated',
    'public.resolve_customer_payment_receipt_share_v1(text)'::regprocedure,
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Authenticated role must not receive the anonymous receipt resolver grant';
  END IF;

  RAISE NOTICE 'PASS: public RLS coverage, % closed RLS tables, and allowlisted anon SECURITY DEFINER execution contract',
    v_checked;
END;
$contract$;
