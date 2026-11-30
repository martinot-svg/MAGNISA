-- NEXUS governance layer: preserve the existing technical roles and permission engine.
-- NEXUS levels are presentation/governance classifications, not automatic grants.
alter table public.organization_members
  add column if not exists job_title text;

create table if not exists public.nexus_user_permissions (
  organization_id uuid not null,
  user_id uuid not null,
  permission_key text not null,
  allowed boolean not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  primary key (organization_id, user_id, permission_key),
  foreign key (organization_id, user_id)
    references public.organization_members(organization_id, user_id) on delete cascade
);

create index if not exists nexus_user_permissions_user_idx
  on public.nexus_user_permissions(organization_id, user_id);

alter table public.nexus_user_permissions enable row level security;
drop policy if exists nexus_user_permissions_read on public.nexus_user_permissions;
create policy nexus_user_permissions_read
  on public.nexus_user_permissions for select to authenticated
  using (
    public.is_org_member(organization_id)
    and (
      user_id = auth.uid()
      or public.has_org_permission(organization_id, 'users.manage')
    )
  );

-- Writes are RPC-only. This prevents clients from bypassing the grant-authority checks.
revoke all on public.nexus_user_permissions from anon, authenticated;
grant select on public.nexus_user_permissions to authenticated;

create or replace function public.has_org_permission(p_org uuid, p_permission text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_override boolean;
begin
  if auth.uid() is null then return false; end if;

  select role into v_role
  from public.organization_members
  where organization_id = p_org
    and user_id = auth.uid()
    and status = 'active'
  limit 1;

  if v_role is null then return false; end if;

  -- Finance approval/payment remain limited to the established finance roles,
  -- while explicit denials can still remove the privilege from an eligible user/role.
  if p_permission in ('commissions.approve', 'commissions.pay')
     and v_role not in ('finance_manager', 'accountant') then
    return false;
  end if;

  if v_role = 'owner' then return true; end if;

  -- Explicit per-user decision takes precedence over role defaults and role overrides.
  select allowed into v_override
  from public.nexus_user_permissions
  where organization_id = p_org
    and user_id = auth.uid()
    and permission_key = p_permission;
  if found then return coalesce(v_override, false); end if;

  select allowed into v_override
  from public.role_permissions
  where organization_id = p_org
    and role = v_role
    and permission_key = p_permission
  limit 1;
  if found then return coalesce(v_override, false); end if;

  if p_permission = 'prospects.convert' then
    return v_role in ('admin', 'director', 'finance_manager', 'accountant', 'sales');
  end if;
  if p_permission = 'commissions.policy.manage' then
    return v_role in ('admin', 'finance_manager');
  end if;
  if p_permission in ('commissions.view_team', 'commissions.audit') then
    return v_role in ('admin', 'director', 'finance_manager', 'accountant', 'auditor');
  end if;
  if p_permission in ('commissions.contribute', 'commissions.view_own') then
    return v_role in ('admin', 'director', 'finance_manager', 'accountant', 'sales', 'cashier', 'hr', 'employee');
  end if;
  if p_permission = 'commissions.calculate' then
    return v_role in ('admin', 'director', 'finance_manager', 'accountant', 'sales');
  end if;

  return case v_role
    when 'admin' then p_permission = any(array[
      'customers.create','services.create','quotes.create','quotes.edit','quotes.accept',
      'orders.manage','invoices.create','invoices.issue','invoices.cancel','payments.record',
      'expenses.record','treasury.transfer','suppliers.manage','payroll.manage','payroll.pay',
      'accounting.manage','reports.export','settings.manage','users.manage','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','sales.view','billing.view'
    ])
    when 'director' then p_permission = any(array[
      'customers.create','services.create','quotes.create','quotes.edit','quotes.accept',
      'orders.manage','invoices.create','invoices.issue','payments.record','expenses.record',
      'treasury.transfer','suppliers.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','sales.view','billing.view'
    ])
    when 'finance_manager' then p_permission = any(array[
      'invoices.issue','invoices.cancel','payments.record','expenses.record','treasury.transfer',
      'suppliers.manage','payroll.pay','accounting.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','billing.view'
    ])
    when 'accountant' then p_permission = any(array[
      'invoices.issue','payments.record','expenses.record','suppliers.manage','payroll.manage',
      'accounting.manage','reports.export','audit.view','treasury.view','finance.view',
      'accounting.view','payroll.view','suppliers.view','inventory.view','inventory.manage',
      'reports.view','billing.view'
    ])
    when 'sales' then p_permission = any(array[
      'customers.create','services.create','quotes.create','quotes.edit','orders.manage',
      'sales.view','inventory.view','billing.view'
    ])
    when 'cashier' then p_permission = any(array[
      'payments.record','expenses.record','treasury.view','billing.view'
    ])
    when 'hr' then p_permission = any(array['payroll.manage','payroll.view'])
    when 'auditor' then p_permission = any(array[
      'reports.export','audit.view','accounting.view','inventory.view','reports.view','billing.view'
    ])
    else false
  end;
end;
$$;

-- Preserve the API's authenticated-only permission-check contract after replacing
-- the existing SECURITY DEFINER implementation.
revoke all on function public.has_org_permission(uuid, text) from public, anon;
grant execute on function public.has_org_permission(uuid, text) to authenticated, service_role;

create or replace function public.nexus_set_user_permission(
  p_org uuid,
  p_user uuid,
  p_permission text,
  p_allowed boolean
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Session requise.'; end if;
  perform public.assert_org_access(p_org);
  if not public.has_org_permission(p_org, 'users.manage') then
    raise exception 'Gestion des accès non autorisée.';
  end if;
  if p_user is null or p_permission is null or length(trim(p_permission)) < 3 then
    raise exception 'Paramètres de permission invalides.';
  end if;
  if not exists (
    select 1 from public.organization_members
    where organization_id = p_org and user_id = p_user and status = 'active'
  ) then
    raise exception 'Le membre cible est introuvable ou inactif.';
  end if;
  if p_allowed is true
     and p_permission in ('commissions.approve', 'commissions.pay')
     and not exists (
       select 1 from public.organization_members
       where organization_id = p_org and user_id = p_user and status = 'active'
         and role in ('finance_manager', 'accountant')
     ) then
    raise exception 'Les validations et paiements de commissions sont réservés aux rôles Finance.';
  end if;

  -- A manager cannot grant a privilege they do not personally possess.
  if p_allowed is true and not public.has_org_permission(p_org, p_permission) then
    raise exception 'Tu ne peux pas attribuer une permission que tu ne possèdes pas.';
  end if;

  if p_allowed is null then
    delete from public.nexus_user_permissions
    where organization_id = p_org and user_id = p_user and permission_key = p_permission;
  else
    insert into public.nexus_user_permissions(
      organization_id, user_id, permission_key, allowed, updated_at, updated_by
    ) values (p_org, p_user, p_permission, p_allowed, now(), auth.uid())
    on conflict (organization_id, user_id, permission_key)
    do update set allowed = excluded.allowed, updated_at = now(), updated_by = auth.uid();
  end if;

  perform public.audit_event(
    p_org,
    'nexus.user_permission.changed',
    'organization_members',
    p_user,
    null,
    jsonb_build_object('permission', p_permission, 'allowed', p_allowed)
  );
end;
$$;

revoke all on function public.nexus_set_user_permission(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.nexus_set_user_permission(uuid, uuid, text, boolean) to authenticated;

comment on column public.organization_members.job_title is
  'Libellé métier personnalisable affiché dans NEXUS ; ne détermine jamais les permissions.';
comment on table public.nexus_user_permissions is
  'Décisions de permissions individuelles NEXUS. NULL signifie héritage ; les écritures passent par nexus_set_user_permission.';


-- Job-title writes also go through a permission-checked RPC because organization_members
-- intentionally has no broad client UPDATE policy.
create or replace function public.nexus_set_member_job_title(
  p_org uuid,
  p_user uuid,
  p_job_title text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_title text;
begin
  if auth.uid() is null then raise exception 'Session requise.'; end if;
  perform public.assert_org_access(p_org);
  if not public.has_org_permission(p_org, 'users.manage') then
    raise exception 'Gestion des fonctions non autorisée.';
  end if;
  if p_user is null then raise exception 'Membre invalide.'; end if;
  v_title := nullif(trim(coalesce(p_job_title, '')), '');
  if length(coalesce(v_title, '')) > 100 then
    raise exception 'La fonction ne peut pas dépasser 100 caractères.';
  end if;
  update public.organization_members
  set job_title = v_title
  where organization_id = p_org and user_id = p_user and status = 'active';
  if not found then raise exception 'Le membre cible est introuvable ou inactif.'; end if;
  perform public.audit_event(
    p_org,
    'nexus.member_job_title.changed',
    'organization_members',
    p_user,
    null,
    jsonb_build_object('job_title', v_title)
  );
end;
$$;

revoke all on function public.nexus_set_member_job_title(uuid, uuid, text) from public, anon;
grant execute on function public.nexus_set_member_job_title(uuid, uuid, text) to authenticated;

-- Direct PostgREST writes must obey the same users.manage gate as the Server Actions.
-- A role label alone is not sufficient: an administrator can have users.manage denied.
drop policy if exists role_permissions_admin_insert on public.role_permissions;
create policy role_permissions_admin_insert
  on public.role_permissions for insert to authenticated
  with check (
    public.has_org_role(organization_id, array['owner','admin'])
    and public.has_org_permission(organization_id, 'users.manage')
  );

drop policy if exists role_permissions_admin_update on public.role_permissions;
create policy role_permissions_admin_update
  on public.role_permissions for update to authenticated
  using (
    public.has_org_role(organization_id, array['owner','admin'])
    and public.has_org_permission(organization_id, 'users.manage')
  )
  with check (
    public.has_org_role(organization_id, array['owner','admin'])
    and public.has_org_permission(organization_id, 'users.manage')
  );

-- Allow only authorized administrators to remove a role override and restore defaults.
drop policy if exists role_permissions_admin_delete on public.role_permissions;
create policy role_permissions_admin_delete
  on public.role_permissions for delete to authenticated
  using (
    public.has_org_role(organization_id, array['owner','admin'])
    and public.has_org_permission(organization_id, 'users.manage')
  );
grant delete on public.role_permissions to authenticated;
