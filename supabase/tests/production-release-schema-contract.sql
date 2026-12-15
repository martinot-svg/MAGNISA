-- Production release schema contract.
-- Run after the reviewed migration allowlist has been applied to a clean replay,
-- a disposable production restore, or production itself.
DO $$
BEGIN
  IF to_regprocedure('public.magnibox_has_internal_reader(uuid,uuid)') IS NULL
    OR to_regprocedure('public.magnibox_list_deliverable_mailboxes(uuid)') IS NULL
    OR to_regprocedure('public.magnibox_can_send_internal(uuid,uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'MAGNIBOX internal mailbox permission functions are missing';
  END IF;

  IF NOT has_function_privilege('authenticated','public.magnibox_has_internal_reader(uuid,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.magnibox_has_internal_reader(uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.magnibox_list_deliverable_mailboxes(uuid)','EXECUTE')
    OR has_function_privilege('anon','public.magnibox_list_deliverable_mailboxes(uuid)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.magnibox_can_send_internal(uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.magnibox_can_send_internal(uuid,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'MAGNIBOX permission function grants violate the least-privilege contract';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'magnibox_internal_messages'
      AND policyname = 'magnibox_messages_select'
      AND position('sender_mailbox_id' in coalesce(qual,'')) > 0
      AND position('send' in coalesce(qual,'')) > 0
  ) THEN
    RAISE EXCEPTION 'MAGNIBOX sent-folder read policy is missing';
  END IF;

  IF to_regprocedure('private.magnisa_generate_username(text,text)') IS NULL
    OR to_regprocedure('private.magnisa_issue_profile_id()') IS NULL
    OR to_regprocedure('public.claim_magnisa_identity(text,text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'MAGNISA username identity functions are missing';
  END IF;

  IF NOT has_function_privilege('authenticated','public.claim_magnisa_identity(text,text,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.claim_magnisa_identity(text,text,text,text)','EXECUTE')
    OR has_function_privilege('authenticated','private.magnisa_generate_username(text,text)','EXECUTE')
    OR has_function_privilege('anon','private.magnisa_generate_username(text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'MAGNISA identity function grants violate the least-privilege contract';
  END IF;


  IF to_regclass('private.magnisa_user_residence') IS NULL
    OR to_regprocedure('public.register_magnisa_signup_residence(uuid,text,text,text,text,text)') IS NULL
    OR to_regprocedure('public.get_magnisa_user_residence()') IS NULL
    OR to_regprocedure('public.update_magnisa_user_residence(text,text,text,text,text)') IS NULL
    OR to_regprocedure('public.get_magnisa_signup_residence_for_service(uuid)') IS NULL THEN
    RAISE EXCEPTION 'MAGNISA private residence storage or RPCs are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid='private.magnisa_user_residence'::regclass AND relrowsecurity
  ) OR has_table_privilege('anon','private.magnisa_user_residence','SELECT')
    OR has_table_privilege('authenticated','private.magnisa_user_residence','SELECT')
    OR has_table_privilege('authenticated','private.magnisa_user_residence','INSERT')
    OR has_table_privilege('authenticated','private.magnisa_user_residence','UPDATE') THEN
    RAISE EXCEPTION 'MAGNISA residence table must remain private with RLS and no direct API grants';
  END IF;

  IF NOT has_function_privilege('service_role','public.register_magnisa_signup_residence(uuid,text,text,text,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.register_magnisa_signup_residence(uuid,text,text,text,text,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.register_magnisa_signup_residence(uuid,text,text,text,text,text)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.get_magnisa_user_residence()','EXECUTE')
    OR has_function_privilege('anon','public.get_magnisa_user_residence()','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.update_magnisa_user_residence(text,text,text,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.update_magnisa_user_residence(text,text,text,text,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.get_magnisa_signup_residence_for_service(uuid)','EXECUTE')
    OR has_function_privilege('anon','public.get_magnisa_signup_residence_for_service(uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.get_magnisa_signup_residence_for_service(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'MAGNISA residence RPC grants violate the least-privilege contract';
  END IF;

  IF to_regprocedure('public.get_my_organization_invitations()') IS NULL
    OR to_regprocedure('public.respond_to_organization_invitation(uuid,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Organization invitation RPCs are missing';
  END IF;

  IF NOT has_function_privilege('authenticated','public.get_my_organization_invitations()','EXECUTE')
    OR has_function_privilege('anon','public.get_my_organization_invitations()','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.respond_to_organization_invitation(uuid,boolean)','EXECUTE')
    OR has_function_privilege('anon','public.respond_to_organization_invitation(uuid,boolean)','EXECUTE') THEN
    RAISE EXCEPTION 'Organization invitation RPC grants violate the least-privilege contract';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.organization_members'::regclass
      AND conname = 'organization_members_status_check'
      AND pg_get_constraintdef(oid) ILIKE '%invited%'
      AND pg_get_constraintdef(oid) ILIKE '%declined%'
  ) THEN
    RAISE EXCEPTION 'Organization invitation membership states are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'notifications'
      AND policyname = 'notifications_select_own'
      AND position('invited' in coalesce(qual,'')) > 0
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'notifications'
      AND policyname = 'notifications_update_own'
      AND position('invited' in coalesce(qual,'')) > 0
  ) THEN
    RAISE EXCEPTION 'Pending invitation notification policies are missing';
  END IF;

  IF to_regclass('public.company_settings_member_view') IS NULL THEN
    RAISE EXCEPTION 'Permission-aware company settings view is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'company_settings_member_view'
      AND c.reloptions @> ARRAY['security_barrier=true']
      AND c.reloptions @> ARRAY['security_invoker=true']
  ) THEN
    RAISE EXCEPTION 'Company settings member view must use security_barrier and security_invoker';
  END IF;

  IF position('get_company_settings_member_read_model' in lower(pg_get_viewdef('public.company_settings_member_view'::regclass, true))) = 0
    OR position('can_bank' in lower(pg_get_functiondef('public.get_company_settings_member_read_model()'::regprocedure))) = 0
    OR position('can_identity' in lower(pg_get_functiondef('public.get_company_settings_member_read_model()'::regprocedure))) = 0
    OR position('can_fiscal' in lower(pg_get_functiondef('public.get_company_settings_member_read_model()'::regprocedure))) = 0 THEN
    RAISE EXCEPTION 'Company settings member view must preserve owner/admin and field-level masking through its read model';
  END IF;

  IF position('get_company_settings_member_read_model' in lower(pg_get_viewdef('public.company_settings_member_view'::regclass, true))) = 0
    OR position('is_org_member' in lower(pg_get_functiondef('public.get_company_settings_member_read_model()'::regprocedure))) = 0
    OR to_regprocedure('public.is_org_member(uuid)') IS NULL
    OR to_regprocedure('public.has_org_permission(uuid,text)') IS NULL
    OR to_regprocedure('public.has_org_role(uuid,text[])') IS NULL THEN
    RAISE EXCEPTION 'Company settings member read model must keep active-member and permission filters';
  END IF;

  IF position('auth.uid' in lower(pg_get_functiondef('public.is_org_member(uuid)'::regprocedure))) = 0
    OR position('active' in lower(pg_get_functiondef('public.is_org_member(uuid)'::regprocedure))) = 0
    OR position('auth.uid' in lower(pg_get_functiondef('public.has_org_permission(uuid,text)'::regprocedure))) = 0
    OR position('active' in lower(pg_get_functiondef('public.has_org_permission(uuid,text)'::regprocedure))) = 0
    OR position('auth.uid' in lower(pg_get_functiondef('public.has_org_role(uuid,text[])'::regprocedure))) = 0
    OR position('active' in lower(pg_get_functiondef('public.has_org_role(uuid,text[])'::regprocedure))) = 0 THEN
    RAISE EXCEPTION 'Organization membership and permission helpers must remain bound to the authenticated active member';
  END IF;

  IF NOT has_table_privilege('authenticated','public.company_settings_member_view','SELECT')
    OR has_table_privilege('anon','public.company_settings_member_view','SELECT') THEN
    RAISE EXCEPTION 'Company settings member view grants are incorrect';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.company_settings'::regclass
      AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Company settings base table must keep RLS enabled';
  END IF;

  IF NOT has_table_privilege('authenticated','public.company_settings','SELECT')
    OR NOT has_table_privilege('authenticated','public.company_settings','INSERT')
    OR NOT has_table_privilege('authenticated','public.company_settings','UPDATE')
    OR has_table_privilege('authenticated','public.company_settings','DELETE') THEN
    RAISE EXCEPTION 'Company settings base-table grants violate the expected read/write/no-delete contract';
  END IF;

  IF (
    SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'company_settings'
      AND policyname IN (
        'company_settings_admin_select_guard',
        'company_settings_admin_insert_guard',
        'company_settings_admin_update_guard'
      )
      AND permissive = 'RESTRICTIVE'
  ) <> 3 THEN
    RAISE EXCEPTION 'Company settings raw-table restrictive guards are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.organizations'::regclass
      AND conname = 'organizations_reference_currency_mga_only'
      AND convalidated
      AND pg_get_constraintdef(oid) ILIKE '%currency = ''MGA''%'
  ) THEN
    RAISE EXCEPTION 'Organization reference currency must be constrained to MGA';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.company_settings'::regclass
      AND conname = 'company_settings_onboarding_country_mg_only'
      AND convalidated
      AND pg_get_constraintdef(oid) ILIKE '%onboarding_profile%country%MG%'
  ) THEN
    RAISE EXCEPTION 'Organization onboarding country metadata must be constrained to Madagascar';
  END IF;

  IF position('upper(trim(coalesce(p_currency' in lower(pg_get_functiondef('public.create_organization(text,text)'::regprocedure))) = 0
    OR position('doit être mga' in lower(pg_get_functiondef('public.create_organization(text,text)'::regprocedure))) = 0
    OR position('has_magnisa_signup_age_check' in lower(pg_get_functiondef('public.create_organization(text,text)'::regprocedure))) = 0
    OR position('v_country <> ''mg''' in lower(pg_get_functiondef('public.magnisa_create_onboarded_company(jsonb)'::regprocedure))) = 0
    OR position('v_currency <> ''mga''' in lower(pg_get_functiondef('public.magnisa_create_onboarded_company(jsonb)'::regprocedure))) = 0 THEN
    RAISE EXCEPTION 'Organization creation RPCs must enforce Madagascar and MGA independently of the client';
  END IF;

  IF has_function_privilege('anon','public.create_organization(text,text)','EXECUTE')
    OR has_function_privilege('anon','public.magnisa_create_onboarded_company(jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous users must not execute organization creation RPCs';
  END IF;
END;
$$;


-- P0 security and accounting guard contract.
DO $$
DECLARE
  v_definition text;
BEGIN
  IF to_regclass('public.nexus_user_permissions') IS NULL THEN
    RAISE EXCEPTION 'NEXUS individual permission table is missing';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.nexus_user_permissions'::regclass) THEN
    RAISE EXCEPTION 'NEXUS individual permission table must have RLS enabled';
  END IF;
  IF has_table_privilege('anon','public.nexus_user_permissions','SELECT')
     OR NOT has_table_privilege('authenticated','public.nexus_user_permissions','SELECT') THEN
    RAISE EXCEPTION 'NEXUS individual permission table grants are incorrect';
  END IF;
  IF has_function_privilege('anon','public.nexus_set_user_permission(uuid,uuid,text,boolean)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.nexus_set_user_permission(uuid,uuid,text,boolean)','EXECUTE')
     OR has_function_privilege('anon','public.nexus_set_member_job_title(uuid,uuid,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.nexus_set_member_job_title(uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'NEXUS permission-management RPC grants are incorrect';
  END IF;

  SELECT pg_get_functiondef('public.has_org_permission(uuid,text)'::regprocedure) INTO v_definition;
  IF position('nexus_user_permissions' in v_definition)=0 THEN
    RAISE EXCEPTION 'Effective SQL permissions do not include individual NEXUS overrides';
  END IF;

  SELECT pg_get_functiondef('private.post_goods_receipt(uuid)'::regprocedure) INTO v_definition;
  IF position('assert_org_permission' in v_definition)=0
     OR position('inventory.manage' in v_definition)=0 THEN
    RAISE EXCEPTION 'Goods receipt posting does not enforce inventory.manage';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.journal_entries'::regclass
      AND tgname='journal_entries_open_period_guard'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Posted journal entries are missing the accounting-period guard';
  END IF;
  SELECT pg_get_functiondef('private.enforce_open_accounting_period_for_posted_journal()'::regprocedure)
    INTO v_definition;
  IF position('magnisa_assert_accounting_period_open' in v_definition)=0 THEN
    RAISE EXCEPTION 'Journal-entry guard does not call the accounting-period validator';
  END IF;
END;
$$;
