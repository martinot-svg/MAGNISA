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
  ) THEN
    RAISE EXCEPTION 'A public SECURITY DEFINER function is executable by anon';
  END IF;

  RAISE NOTICE 'PASS: public RLS coverage, % closed RLS tables, and anon SECURITY DEFINER execution contract',
    v_checked;
END;
$contract$;
