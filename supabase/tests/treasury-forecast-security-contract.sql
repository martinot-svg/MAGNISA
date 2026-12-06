-- Read-only contract for the permission-aware treasury forecast RPC.
DO $$
DECLARE
  v_oid oid;
  v_source text;
  v_security_definer boolean;
  v_config text[];
BEGIN
  SELECT p.oid, p.prosrc, p.prosecdef, p.proconfig
    INTO v_oid, v_source, v_security_definer, v_config
  FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.get_treasury_forecast(uuid,integer)');

  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'get_treasury_forecast(uuid, integer) is missing';
  END IF;

  IF NOT v_security_definer THEN
    RAISE EXCEPTION 'Treasury forecast must execute as SECURITY DEFINER';
  END IF;

  IF coalesce(array_to_string(v_config, ','), '') NOT LIKE '%search_path=pg_catalog, public, pg_temp%' THEN
    RAISE EXCEPTION 'Treasury forecast must pin its search_path';
  END IF;

  IF position('public.assert_org_access(p_org)' in v_source) = 0
     OR position('public.has_org_permission(p_org, ''treasury.view'')' in v_source) = 0
     OR position('public.has_org_permission(p_org, ''billing.view'')' in v_source) = 0
     OR position('public.has_org_permission(p_org, ''suppliers.view'')' in v_source) = 0
     OR position('public.has_org_permission(p_org, ''finance.view'')' in v_source) = 0
     OR position('public.has_org_permission(p_org, ''payroll.view'')' in v_source) = 0 THEN
    RAISE EXCEPTION 'Treasury forecast is missing an organization or source permission boundary';
  END IF;

  IF upper(v_source) LIKE '%INSERT INTO%'
     OR upper(v_source) LIKE '%UPDATE PUBLIC.%'
     OR upper(v_source) LIKE '%DELETE FROM%' THEN
    RAISE EXCEPTION 'Treasury forecast must remain read-only';
  END IF;

  IF NOT has_function_privilege('authenticated', v_oid, 'EXECUTE')
     OR has_function_privilege('anon', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Treasury forecast execute grants are not restricted to authenticated users';
  END IF;
END;
$$;
