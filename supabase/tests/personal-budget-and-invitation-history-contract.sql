-- Contract checks for personal finance isolation and invitation lifecycle history.
do $$
declare
  t text;
  policy_expression text;
  constraint_definition text;
  function_is_definer boolean;
begin
  if to_regclass('public.personal_budget_access_grants') is null
     or not (select relrowsecurity from pg_class where oid = 'public.personal_budget_access_grants'::regclass) then
    raise exception 'Session-scoped personal budget access grant table must exist with RLS enabled';
  end if;
  if has_table_privilege('anon', 'public.personal_budget_access_grants', 'SELECT')
     or has_table_privilege('anon', 'public.personal_budget_access_grants', 'INSERT')
     or has_table_privilege('anon', 'public.personal_budget_access_grants', 'UPDATE')
     or has_table_privilege('anon', 'public.personal_budget_access_grants', 'DELETE')
     or has_table_privilege('authenticated', 'public.personal_budget_access_grants', 'SELECT')
     or has_table_privilege('authenticated', 'public.personal_budget_access_grants', 'INSERT')
     or has_table_privilege('authenticated', 'public.personal_budget_access_grants', 'UPDATE')
     or has_table_privilege('authenticated', 'public.personal_budget_access_grants', 'DELETE')
     or not has_table_privilege('service_role', 'public.personal_budget_access_grants', 'INSERT')
     or not has_table_privilege('service_role', 'public.personal_budget_access_grants', 'UPDATE')
     or not has_table_privilege('service_role', 'public.personal_budget_access_grants', 'DELETE') then
    raise exception 'Only the trusted server service role may manage personal budget access grants';
  end if;

  foreach t in array array[
    'personal_budget_accounts',
    'personal_budget_categories',
    'personal_budget_transactions',
    'personal_budget_goals',
    'organization_invitation_history'
  ] loop
    if to_regclass('public.' || t) is null then
      raise exception 'Missing required table public.%', t;
    end if;
    if not (select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.' || t)) then
      raise exception 'RLS is not enabled on public.%', t;
    end if;
    if has_table_privilege('anon', 'public.' || t, 'SELECT')
       or has_table_privilege('anon', 'public.' || t, 'INSERT')
       or has_table_privilege('anon', 'public.' || t, 'UPDATE')
       or has_table_privilege('anon', 'public.' || t, 'DELETE') then
      raise exception 'Anonymous role has a direct table privilege on public.%', t;
    end if;
    if t <> 'organization_invitation_history' and (
       has_table_privilege('service_role', 'public.' || t, 'SELECT')
       or has_table_privilege('service_role', 'public.' || t, 'INSERT')
       or has_table_privilege('service_role', 'public.' || t, 'UPDATE')
       or has_table_privilege('service_role', 'public.' || t, 'DELETE')
    ) then
      raise exception 'Service role must not access isolated personal budget data directly: public.%', t;
    end if;
  end loop;

  foreach t in array array[
    'personal_budget_accounts',
    'personal_budget_categories',
    'personal_budget_transactions',
    'personal_budget_goals'
  ] loop
    select qual into policy_expression
    from pg_policies
    where schemaname = 'public' and tablename = t
      and policyname = replace(t, 'personal_budget_', 'personal_budget_') || '_owner_all';
    if policy_expression is null or policy_expression not like '%auth.uid()%' or
       policy_expression not like '%user_id%' or policy_expression not like '%has_personal_budget_access%' then
      raise exception 'Owner-only and session-authorized RLS policy is missing or unsafe on public.%', t;
    end if;
    if not has_table_privilege('authenticated', 'public.' || t, 'SELECT')
       or not has_table_privilege('authenticated', 'public.' || t, 'INSERT')
       or not has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
       or not has_table_privilege('authenticated', 'public.' || t, 'DELETE') then
      raise exception 'Authenticated CRUD grants are incomplete on public.%', t;
    end if;
  end loop;

  select qual into policy_expression
  from pg_policies
  where schemaname = 'public' and tablename = 'organization_invitation_history'
    and policyname = 'organization_invitation_history_recipient_read'
    and cmd = 'SELECT';
  if policy_expression is null or policy_expression not like '%auth.uid()%' or policy_expression not like '%user_id%' then
    raise exception 'Invitation history recipient-only read policy is missing or unsafe';
  end if;
  if has_table_privilege('authenticated', 'public.organization_invitation_history', 'INSERT')
     or has_table_privilege('authenticated', 'public.organization_invitation_history', 'UPDATE')
     or has_table_privilege('authenticated', 'public.organization_invitation_history', 'DELETE')
     or has_table_privilege('service_role', 'public.organization_invitation_history', 'INSERT')
     or has_table_privilege('service_role', 'public.organization_invitation_history', 'UPDATE')
     or has_table_privilege('service_role', 'public.organization_invitation_history', 'DELETE') then
    raise exception 'Invitation history must be append-only through its trigger; direct user/service-role writes are forbidden';
  end if;

  if has_table_privilege('authenticated', 'public.personal_budget_account_balances', 'INSERT')
     or has_table_privilege('authenticated', 'public.personal_budget_account_balances', 'UPDATE')
     or has_table_privilege('authenticated', 'public.personal_budget_account_balances', 'DELETE')
     or has_table_privilege('service_role', 'public.personal_budget_account_balances', 'INSERT')
     or has_table_privilege('service_role', 'public.personal_budget_account_balances', 'UPDATE')
     or has_table_privilege('service_role', 'public.personal_budget_account_balances', 'DELETE')
     or has_table_privilege('authenticated', 'public.personal_budget_monthly_reports', 'INSERT')
     or has_table_privilege('authenticated', 'public.personal_budget_monthly_reports', 'UPDATE')
     or has_table_privilege('authenticated', 'public.personal_budget_monthly_reports', 'DELETE')
     or has_table_privilege('service_role', 'public.personal_budget_monthly_reports', 'INSERT')
     or has_table_privilege('service_role', 'public.personal_budget_monthly_reports', 'UPDATE')
     or has_table_privilege('service_role', 'public.personal_budget_monthly_reports', 'DELETE') then
    raise exception 'Personal budget aggregate views must be read-only';
  end if;

  if not exists (
    select 1 from pg_class c
    where c.oid = 'public.personal_budget_account_balances'::regclass
      and coalesce(c.reloptions, array[]::text[]) @> array['security_invoker=true']
  ) or not exists (
    select 1 from pg_class c
    where c.oid = 'public.personal_budget_monthly_reports'::regclass
      and coalesce(c.reloptions, array[]::text[]) @> array['security_invoker=true']
  ) then
    raise exception 'Personal budget aggregate views must use security_invoker=true';
  end if;

  select pg_get_constraintdef(oid) into constraint_definition
  from pg_constraint
  where conname = 'personal_budget_transactions_category_owner_fk'
    and conrelid = 'public.personal_budget_transactions'::regclass;
  if constraint_definition is null or constraint_definition not like '%ON DELETE SET NULL (category_id)%' then
    raise exception 'Deleting a category must preserve its transaction and user owner';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname = 'personal_budget_transaction_integrity'
      and tgrelid = 'public.personal_budget_transactions'::regclass
      and not tgisinternal
  ) then
    raise exception 'Personal budget transaction integrity trigger is missing';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname in ('organization_members_invitation_history','organization_members_invitation_delete_history')
      and tgrelid = 'public.organization_members'::regclass
      and not tgisinternal
    group by tgrelid
    having count(*) = 2
  ) then
    raise exception 'Invitation lifecycle capture trigger is missing';
  end if;
  select prosecdef into function_is_definer
  from pg_proc
  where oid = 'public.capture_organization_invitation_history()'::regprocedure;
  if function_is_definer is distinct from true then
    raise exception 'Invitation history trigger function must be SECURITY DEFINER';
  end if;
  if not exists (
    select 1 from pg_proc
    where oid = 'public.has_personal_budget_access()'::regprocedure
      and prosecdef
  ) or not has_function_privilege('authenticated', 'public.has_personal_budget_access()', 'EXECUTE')
     or has_function_privilege('anon', 'public.has_personal_budget_access()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.has_personal_budget_access()', 'EXECUTE') then
    raise exception 'Session-scoped personal budget RLS helper must be SECURITY DEFINER and callable only by authenticated policy evaluation';
  end if;

  if has_function_privilege('authenticated', 'public.capture_organization_invitation_history()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.capture_organization_invitation_history()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.enforce_personal_budget_transaction_integrity()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.enforce_personal_budget_transaction_integrity()', 'EXECUTE') then
    raise exception 'Internal trigger functions must not be directly executable by client or service roles';
  end if;
end;
$$;

select 'Personal budget RLS and invitation history contract passed.' as result;
