-- NEXUS permission governance contract: database-side authorization must match the Server Actions.
-- All fixtures are isolated and rolled back; no production data is touched.
BEGIN;

DO $contract$
DECLARE
  v_policy text;
BEGIN
  IF NOT has_table_privilege('anon', 'public.nexus_user_permissions', 'SELECT')
     AND NOT has_table_privilege('anon', 'public.nexus_user_permissions', 'INSERT')
     AND NOT has_table_privilege('anon', 'public.nexus_user_permissions', 'UPDATE')
     AND NOT has_table_privilege('anon', 'public.nexus_user_permissions', 'DELETE') THEN
    NULL;
  ELSE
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

-- Auth signup is protected by the private age-staging trigger. Seed valid,
-- short-lived fixtures before inserting synthetic users so this permissions
-- contract exercises NEXUS authorization rather than failing at signup.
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
SELECT set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000101', true);

DO $blocked$
DECLARE
  v_denied boolean := false;
  v_rows integer;
  v_message text;
BEGIN
  BEGIN
    INSERT INTO public.role_permissions (
      organization_id, role, permission_key, allowed, updated_at, updated_by
    ) VALUES (
      '91000000-0000-4000-8000-000000000101', 'sales', 'customers.create', true, now(),
      auth.uid()
    );
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'Admin with users.manage denied unexpectedly inserted a role permission';
  END IF;

  UPDATE public.role_permissions
  SET allowed = true
  WHERE organization_id = '91000000-0000-4000-8000-000000000101'
    AND role = 'admin' AND permission_key = 'users.manage';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN
    RAISE EXCEPTION 'Admin with users.manage denied unexpectedly updated role permissions';
  END IF;

  DELETE FROM public.role_permissions
  WHERE organization_id = '91000000-0000-4000-8000-000000000101'
    AND role = 'admin' AND permission_key = 'users.manage';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN
    RAISE EXCEPTION 'Admin with users.manage denied unexpectedly deleted role permissions';
  END IF;

  BEGIN
    PERFORM public.nexus_set_user_permission(
      '91000000-0000-4000-8000-000000000101',
      '90000000-0000-4000-8000-000000000104',
      'customers.create',
      false
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    v_denied := position('Gestion des accès non autorisée' IN v_message) > 0;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'Admin with users.manage denied unexpectedly used the NEXUS permission RPC';
  END IF;
END;
$blocked$;

RESET ROLE;

-- A normal administrator with the default users.manage permission can use the
-- same database policies and the guarded RPC, while the RPC's individual deny
-- overrides the target administrator's role default.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000102', true);

DO $allowed$
DECLARE
  v_rows integer;
BEGIN
  INSERT INTO public.role_permissions (
    organization_id, role, permission_key, allowed, updated_at, updated_by
  ) VALUES (
    '91000000-0000-4000-8000-000000000102', 'sales', 'customers.create', true, now(),
    auth.uid()
  );

  UPDATE public.role_permissions
  SET allowed = false
  WHERE organization_id = '91000000-0000-4000-8000-000000000102'
    AND role = 'sales' AND permission_key = 'customers.create';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'Authorized admin could not update role permissions'; END IF;

  DELETE FROM public.role_permissions
  WHERE organization_id = '91000000-0000-4000-8000-000000000102'
    AND role = 'sales' AND permission_key = 'customers.create';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'Authorized admin could not delete role permissions'; END IF;

  PERFORM public.nexus_set_user_permission(
    '91000000-0000-4000-8000-000000000102',
    '90000000-0000-4000-8000-000000000103',
    'payments.record',
    false
  );
END;
$allowed$;

RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000103', true);

DO $target$
DECLARE
  v_count integer;
BEGIN
  IF public.has_org_permission('91000000-0000-4000-8000-000000000102', 'payments.record') THEN
    RAISE EXCEPTION 'Individual deny must override the target administrator role default';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.nexus_user_permissions
  WHERE organization_id = '91000000-0000-4000-8000-000000000102'
    AND user_id = auth.uid() AND permission_key = 'payments.record';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'An active member must be able to read their own permission override';
  END IF;
END;
$target$;

RESET ROLE;

-- A user whose membership is no longer active must not retain access to their
-- personal NEXUS permission rows.
UPDATE public.organization_members
SET status = 'invited'
WHERE organization_id = '91000000-0000-4000-8000-000000000102'
  AND user_id = '90000000-0000-4000-8000-000000000103';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000103', true);

DO $inactive$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.nexus_user_permissions
  WHERE organization_id = '91000000-0000-4000-8000-000000000102'
    AND user_id = auth.uid();
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Inactive organization members must not read NEXUS permission overrides';
  END IF;
END;
$inactive$;

RESET ROLE;
ROLLBACK;
