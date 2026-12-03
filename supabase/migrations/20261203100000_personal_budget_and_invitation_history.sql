-- MAGNISA personal budget and immutable organization invitation history.
-- Personal finance data is intentionally independent from organization-scoped ledgers.

create table if not exists public.personal_budget_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 100),
  currency text not null default 'MGA' check (currency ~ '^[A-Z]{3}$'),
  opening_balance numeric(18,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, id, currency)
);

create table if not exists public.personal_budget_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  kind text not null default 'both' check (kind in ('income','expense','both')),
  color text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, name, kind)
);

create table if not exists public.personal_budget_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null,
  category_id uuid,
  kind text not null check (kind in ('income','expense')),
  amount numeric(18,2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  transaction_date date not null default current_date,
  description text not null check (char_length(btrim(description)) between 2 and 240),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint personal_budget_transactions_account_owner_fk
    foreign key (user_id, account_id, currency)
    references public.personal_budget_accounts(user_id, id, currency) on delete cascade,
  constraint personal_budget_transactions_category_owner_fk
    foreign key (user_id, category_id)
    references public.personal_budget_categories(user_id, id) on delete set null (category_id)
);

create table if not exists public.personal_budget_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  target_amount numeric(18,2) not null check (target_amount > 0),
  current_amount numeric(18,2) not null default 0 check (current_amount >= 0),
  currency text not null default 'MGA' check (currency ~ '^[A-Z]{3}$'),
  target_date date,
  status text not null default 'active' check (status in ('active','completed','paused','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (current_amount <= target_amount),
  unique (user_id, id)
);

create table if not exists public.personal_budget_access_grants (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (user_id, session_id)
);
alter table public.personal_budget_access_grants enable row level security;
revoke all on public.personal_budget_access_grants from public, anon, authenticated;
grant select, insert, update, delete on public.personal_budget_access_grants to service_role;

create or replace function public.has_personal_budget_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $budget_access$
  select exists (
    select 1
    from public.personal_budget_access_grants g
    where g.user_id = (select auth.uid())
      and g.session_id = nullif((select auth.jwt()->>'session_id'), '')::uuid
      and g.expires_at > now()
  );
$budget_access$;

revoke all on function public.has_personal_budget_access() from public, anon, service_role;
grant execute on function public.has_personal_budget_access() to authenticated;

create or replace function public.enforce_personal_budget_transaction_integrity()
returns trigger
language plpgsql
set search_path = ''
as $budget_integrity$
declare
  account_currency text;
  category_kind text;
begin
  select a.currency into account_currency
  from public.personal_budget_accounts a
  where a.id = new.account_id and a.user_id = new.user_id and a.is_active;
  if account_currency is null then
    raise exception 'Personal budget account is unavailable';
  end if;
  if account_currency <> new.currency then
    raise exception 'Transaction currency must match its personal account';
  end if;

  if new.category_id is not null then
    select c.kind into category_kind
    from public.personal_budget_categories c
    where c.id = new.category_id and c.user_id = new.user_id;
    if category_kind is null then
      raise exception 'Personal budget category is unavailable';
    end if;
    if category_kind not in ('both', new.kind) then
      raise exception 'Personal budget category kind does not match transaction kind';
    end if;
  end if;
  return new;
end;
$budget_integrity$;

revoke all on function public.enforce_personal_budget_transaction_integrity() from public, anon, authenticated, service_role;
drop trigger if exists personal_budget_transaction_integrity on public.personal_budget_transactions;
create trigger personal_budget_transaction_integrity
  before insert or update of user_id, account_id, category_id, kind, currency
  on public.personal_budget_transactions
  for each row execute function public.enforce_personal_budget_transaction_integrity();

alter table public.personal_budget_accounts enable row level security;
alter table public.personal_budget_categories enable row level security;
alter table public.personal_budget_transactions enable row level security;
alter table public.personal_budget_goals enable row level security;

drop policy if exists personal_budget_accounts_owner_all on public.personal_budget_accounts;
create policy personal_budget_accounts_owner_all on public.personal_budget_accounts
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.has_personal_budget_access()))
  with check (user_id = (select auth.uid()) and (select public.has_personal_budget_access()));

drop policy if exists personal_budget_categories_owner_all on public.personal_budget_categories;
create policy personal_budget_categories_owner_all on public.personal_budget_categories
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.has_personal_budget_access()))
  with check (user_id = (select auth.uid()) and (select public.has_personal_budget_access()));

drop policy if exists personal_budget_transactions_owner_all on public.personal_budget_transactions;
create policy personal_budget_transactions_owner_all on public.personal_budget_transactions
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.has_personal_budget_access()))
  with check (user_id = (select auth.uid()) and (select public.has_personal_budget_access()));

drop policy if exists personal_budget_goals_owner_all on public.personal_budget_goals;
create policy personal_budget_goals_owner_all on public.personal_budget_goals
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.has_personal_budget_access()))
  with check (user_id = (select auth.uid()) and (select public.has_personal_budget_access()));

revoke all on public.personal_budget_accounts, public.personal_budget_categories,
  public.personal_budget_transactions, public.personal_budget_goals from anon, public, service_role;
grant select, insert, update, delete on public.personal_budget_accounts,
  public.personal_budget_categories, public.personal_budget_transactions,
  public.personal_budget_goals to authenticated;

create index if not exists personal_budget_accounts_user_idx
  on public.personal_budget_accounts(user_id, created_at desc);
create index if not exists personal_budget_categories_user_idx
  on public.personal_budget_categories(user_id, kind, name);
create index if not exists personal_budget_transactions_user_date_idx
  on public.personal_budget_transactions(user_id, transaction_date desc, created_at desc);
create index if not exists personal_budget_transactions_account_idx
  on public.personal_budget_transactions(user_id, account_id, transaction_date desc);
create index if not exists personal_budget_goals_user_status_idx
  on public.personal_budget_goals(user_id, status, target_date);

create or replace view public.personal_budget_account_balances
with (security_invoker = true) as
select
  a.user_id,
  a.id as account_id,
  a.name as account_name,
  a.currency,
  a.opening_balance,
  a.opening_balance
    + coalesce(sum(case when t.kind = 'income' then t.amount else -t.amount end), 0) as current_balance
from public.personal_budget_accounts a
left join public.personal_budget_transactions t
  on t.user_id = a.user_id and t.account_id = a.id and t.currency = a.currency
where a.is_active
group by a.user_id, a.id, a.name, a.currency, a.opening_balance;

create or replace view public.personal_budget_monthly_reports
with (security_invoker = true) as
select
  user_id,
  date_trunc('month', transaction_date)::date as month,
  currency,
  coalesce(sum(amount) filter (where kind = 'income'), 0) as total_income,
  coalesce(sum(amount) filter (where kind = 'expense'), 0) as total_expenses,
  coalesce(sum(case when kind = 'income' then amount else -amount end), 0) as net_total,
  count(*)::integer as transaction_count
from public.personal_budget_transactions
group by user_id, date_trunc('month', transaction_date)::date, currency;

revoke all on public.personal_budget_account_balances, public.personal_budget_monthly_reports from anon, public, authenticated, service_role;
grant select on public.personal_budget_account_balances, public.personal_budget_monthly_reports to authenticated;

-- Invitation records are written only by this trigger. Users can read only their own history.
create table if not exists public.organization_invitation_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_name text not null,
  role text not null,
  status text not null check (status in ('invited','accepted','declined','revoked')),
  invited_at timestamptz not null default now(),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'invited' and responded_at is null) or
         (status <> 'invited' and responded_at is not null))
);

alter table public.organization_invitation_history enable row level security;
drop policy if exists organization_invitation_history_recipient_read on public.organization_invitation_history;
create policy organization_invitation_history_recipient_read
  on public.organization_invitation_history for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.organization_invitation_history from anon, public, authenticated, service_role;
grant select on public.organization_invitation_history to authenticated;
create index if not exists organization_invitation_history_user_idx
  on public.organization_invitation_history(user_id, invited_at desc);

create or replace function public.capture_organization_invitation_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'invited' then
      update public.organization_invitation_history h
      set status = 'revoked', responded_at = now()
      where h.id = (
        select h2.id from public.organization_invitation_history h2
        where h2.organization_id = old.organization_id
          and h2.user_id = old.user_id
          and h2.status = 'invited'
        order by h2.invited_at desc
        limit 1
      );
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'invited' then
      insert into public.organization_invitation_history
        (organization_id, user_id, organization_name, role, status, invited_at)
      values (new.organization_id, new.user_id, (select o.name from public.organizations o where o.id = new.organization_id), new.role, 'invited', new.created_at);
    end if;
    return new;
  end if;

  if old.status = 'invited' and new.status = 'invited' and old.role is distinct from new.role then
    update public.organization_invitation_history h
    set role = new.role
    where h.id = (
      select h2.id from public.organization_invitation_history h2
      where h2.organization_id = new.organization_id
        and h2.user_id = new.user_id
        and h2.status = 'invited'
      order by h2.invited_at desc
      limit 1
    );
  end if;

  if old.status is distinct from new.status then
    if new.status = 'invited' then
      insert into public.organization_invitation_history
        (organization_id, user_id, organization_name, role, status, invited_at)
      values (new.organization_id, new.user_id, (select o.name from public.organizations o where o.id = new.organization_id), new.role, 'invited', now());
    elsif old.status = 'invited' and new.status in ('active','declined') then
      update public.organization_invitation_history h
      set status = case when new.status = 'active' then 'accepted' else 'declined' end,
          responded_at = now(),
          role = new.role
      where h.id = (
        select h2.id from public.organization_invitation_history h2
        where h2.organization_id = new.organization_id
          and h2.user_id = new.user_id
          and h2.status = 'invited'
        order by h2.invited_at desc
        limit 1
      );
    elsif old.status = 'invited' and new.status not in ('invited','active','declined') then
      update public.organization_invitation_history h
      set status = 'revoked', responded_at = now(), role = new.role
      where h.id = (
        select h2.id from public.organization_invitation_history h2
        where h2.organization_id = new.organization_id
          and h2.user_id = new.user_id
          and h2.status = 'invited'
        order by h2.invited_at desc
        limit 1
      );
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.capture_organization_invitation_history() from public, anon, authenticated, service_role;
drop trigger if exists organization_members_invitation_history on public.organization_members;
create trigger organization_members_invitation_history
  after insert or update of status, role on public.organization_members
  for each row execute function public.capture_organization_invitation_history();
drop trigger if exists organization_members_invitation_delete_history on public.organization_members;
create trigger organization_members_invitation_delete_history
  after delete on public.organization_members
  for each row execute function public.capture_organization_invitation_history();

-- Best-effort backfill for invitations that were already answered before history existed.
insert into public.organization_invitation_history
  (organization_id, user_id, organization_name, role, status, invited_at, responded_at)
select
  om.organization_id, om.user_id, o.name, om.role,
  case when om.status = 'invited' then 'invited'
       when om.status = 'declined' then 'declined'
       else 'accepted' end,
  om.created_at,
  case when om.status = 'invited' then null else om.created_at end
from public.organization_members om
join public.organizations o on o.id = om.organization_id
where om.status in ('invited','declined')
   or (om.status = 'active' and om.role <> 'owner')
on conflict do nothing;
