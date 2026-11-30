-- NEXUS permission-governance contract.
-- This test deliberately does not create or simulate an age-verified identity.
-- It validates grants, RLS policy definitions, hardened SECURITY DEFINER functions,
-- and the unauthenticated denial path without bypassing the majority-validation gate.
BEGIN;

DO $contract$
DECLARE
  v_policy text;
  v_enabled boolean;
BEGIN
  SELECT c.relrowsecurity INTO v_enabled
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'nexus_user_permissions';
  IF v_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RLS must be enabled on nexus_user_permissions';
  END IF;

  SELECT c.relrowsecurity INTO v_enabled
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'role_permissions';
  IF v_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RLS must be enabled on role_permissions';
  END IF;

  IF has_table_privilege('anon', 'public.nexus_user_permissions', 'SELECT')
     OR has_table_privilege('anon', 'public.nexus_user_permissions', 'INSERT')
     OR has_table_privilege('anon', 'public.nexus_user_permissions', 'UPDATE')
     OR has_table_privilege('anon', 'public.nexus_user_permissions', 'DELETE') THEN
    RAISE EXCEPTION 'Anonymous role must have no access to NEXUS user permissions';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.nexus_user_permissions', 'SELECT')
     OR has_table_privilege('authenticated', 'public.nexus_user_permissions', 'INSERT')
     OR has_table_privilege('authenticated', 'public.nexus_user_permissions', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.nexus_user_permissions', 'DELETE') THEN
    RAISE EXCEPTION 'NEXUS user permissions must be readable but writable only through guarded RPCs';
  END IF;

  IF has_function_privilege('anon', 'public.has_org_permission(uuid,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.nexus_set_user_permission(uuid,uuid,text,boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.nexus_set_member_job_title(uuid,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role must not execute NEXUS permission RPCs';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.has_org_permission(uuid,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.nexus_set_user_permission(uuid,uuid,text,boolean)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.nexus_set_member_job_title(uuid,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role is missing an intended NEXUS permission RPC grant';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'has_org_permission'
      AND p.prosecdef
      AND EXISTS (
        SELECT 1 FROM unnest(p.proconfig) cfg
        WHERE cfg LIKE 'search_path=pg_catalog, public%'
      )
  ) THEN
    RAISE EXCEPTION 'has_org_permission must be SECURITY DEFINER with a pinned search_path';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'nexus_set_user_permission'
      AND p.prosecdef
      AND EXISTS (
        SELECT 1 FROM unnest(p.proconfig) cfg
        WHERE cfg LIKE 'search_path=pg_catalog, public%'
      )
  ) THEN
    RAISE EXCEPTION 'nexus_set_user_permission must be SECURITY DEFINER with a pinned search_path';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'nexus_set_member_job_title'
      AND p.prosecdef
      AND EXISTS (
        SELECT 1 FROM unnest(p.proconfig) cfg
        WHERE cfg LIKE 'search_path=pg_catalog, public%'
      )
  ) THEN
    RAISE EXCEPTION 'nexus_set_member_job_title must be SECURITY DEFINER with a pinned search_path';
  END IF;

  SELECT qual INTO v_policy
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'nexus_user_permissions'
    AND policyname = 'nexus_user_permissions_read';
  IF v_policy IS NULL OR position('is_org_member' IN v_policy) = 0 THEN
    RAISE EXCEPTION 'NEXUS permission rows must be visible only to active organization members';
  END IF;

  SELECT coalesce(qual, '') || ' ' || coalesce(with_check, '') INTO v_policy
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'role_permissions'
    AND policyname = 'role_permissions_admin_insert';
  IF v_policy IS NULL OR position('has_org_permission' IN v_policy) = 0
     OR position('users.manage' IN v_policy) = 0 THEN
    RAISE EXCEPTION 'Role permission INSERT must require users.manage at the database layer';
  END IF;

  SELECT coalesce(qual, '') || ' ' || coalesce(with_check, '') INTO v_policy
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'role_permissions'
    AND policyname = 'role_permissions_admin_update';
  IF v_policy IS NULL OR position('has_org_permission' IN v_policy) = 0
     OR position('users.manage' IN v_policy) = 0 THEN
    RAISE EXCEPTION 'Role permission UPDATE must require users.manage at the database layer';
  END IF;

  SELECT coalesce(qual, '') INTO v_policy
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'role_permissions'
    AND policyname = 'role_permissions_admin_delete';
  IF v_policy IS NULL OR position('has_org_permission' IN v_policy) = 0
     OR position('users.manage' IN v_policy) = 0 THEN
    RAISE EXCEPTION 'Role permission DELETE must require users.manage at the database layer';
  END IF;
END;
$contract$;

SET LOCAL ROLE authenticated;
RESET request.jwt.claim.sub;

DO $unauthenticated$
DECLARE
  v_denied boolean := false;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Unauthenticated NEXUS contract must not have an auth.uid';
  END IF;

  IF public.has_org_permission(
    '91000000-0000-4000-8000-000000000101',
    'users.manage'
  ) THEN
    RAISE EXCEPTION 'has_org_permission must deny requests without an authenticated user';
  END IF;

  BEGIN
    PERFORM public.nexus_set_user_permission(
      '91000000-0000-4000-8000-000000000101',
      '91000000-0000-4000-8000-000000000201',
      'payments.record',
      false
    );
  EXCEPTION WHEN OTHERS THEN
    v_denied := true;
  END;

  IF NOT v_denied THEN
    RAISE EXCEPTION 'nexus_set_user_permission must reject unauthenticated requests';
  END IF;

  v_denied := false;
  BEGIN
    PERFORM public.nexus_set_member_job_title(
      '91000000-0000-4000-8000-000000000101',
      '91000000-0000-4000-8000-000000000201',
      'Test'
    );
  EXCEPTION WHEN OTHERS THEN
    v_denied := true;
  END;

  IF NOT v_denied THEN
    RAISE EXCEPTION 'nexus_set_member_job_title must reject unauthenticated requests';
  END IF;
END;
$unauthenticated$;

RESET ROLE;
ROLLBACK;
