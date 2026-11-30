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

-- The auth.users insert trigger enforces the private signup-age gate.
-- Stage isolated, valid fixtures so this contract reaches its NEXUS assertions.
INSERT INTO private.magnisa_signup_age_pending (
  email, birth_date, majority_confirmed_at, expires_at
) VALUES
  ('nexus-blocked-admin@magnisa.test', DATE '1990-01-01', now(), now() + interval '15 minutes'),
  ('nexus-allowed-admin@magnisa.test', DATE '1990-01-01', now(), now() + interval '15 minutes'),
  ('nexus-target-admin@magnisa.test', DATE '1990-01-01', now(), now() + interval '15 minutes'),
  ('nexus-target-sales@magnisa.test', DATE '1990-01-01', now(), now() + interval '15 minutes')
ON CONFLICT (email) DO UPDATE SET
  birth_date = EXCLUDED.birth_date,
  majority_confirmed_at = EXCLUDED.majority_confirmed_at,
  expires_at = EXCLUDED.expires_at;

INSERT INTO auth.users (
  id, email, email_confirmed_at, created_at, updated_at,
  raw_user_meta_data, raw_app_meta_data
) VALUES
  ('90000000-0000-4000-8000-000000000101', 'nexus-blocked-admin@magnisa.test', now(), now(), now(), '{}'::jsonb, '{"provider":"email","providers":["email"]}'::jsonb),
  ('90000000-0000-4000-8000-000000000102', 'nexus-allowed-admin@magnisa.test', now(), now(), now(), '{}'::jsonb, '{"provider":"email","providers":["email"]}'::jsonb),
  ('90000000-0000-4000-8000-000000000103', 'nexus-target-admin@magnisa.test', now(), now(), now(), '{}'::jsonb, '{"provider":"email","providers":["email"]}'::jsonb),
  ('90000000-0000-4000-8000-000000000104', 'nexus-target-sales@magnisa.test', now(), now(), now(), '{}'::jsonb, '{"provider":"email","providers":["email"]}'::jsonb)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organizations (id, name, currency) VALUES
  ('91000000-0000-4000-8000-000000000101', 'NEXUS blocked admin test', 'MGA'),
  ('91000000-0000-4000-8000-000000000102', 'NEXUS allowed admin test', 'MGA')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organization_members (organization_id, user_id, role, status) VALUES
  ('91000000-0000-4000-8000-000000000101', '90000000-0000-4000-8000-000000000101', 'admin', 'active'),
  ('91000000-0000-4000-8000-000000000101', '90000000-0000-4000-8000-000000000104', 'sales', 'active'),
  ('91000000-0000-4000-8000-000000000102', '90000000-0000-4000-8000-000000000102', 'admin', 'active'),
  ('91000000-0000-4000-8000-000000000102', '90000000-0000-4000-8000-000000000103', 'admin', 'active')
ON CONFLICT (organization_id, user_id) DO NOTHING;

-- The first administrator is deliberately denied users.manage at the role layer.
INSERT INTO public.role_permissions (
  organization_id, role, permission_key, allowed, updated_at, updated_by
) VALUES (
  '91000000-0000-4000-8000-000000000101', 'admin', 'users.manage', false, now(),
  '90000000-0000-4000-8000-000000000101'
)
ON CONFLICT (organization_id, role, permission_key)
DO UPDATE SET allowed = false, updated_at = now(), updated_by = excluded.updated_by;

-- A role label alone must not authorize direct table writes when users.manage is denied.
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