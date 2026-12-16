-- OBS-01: privacy-minimized real-user performance metrics.
create table if not exists public.performance_metrics (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  route_group text not null check (route_group in ('dashboard','finance','sales','hr','projects','settings','other')),
  device_class text not null check (device_class in ('mobile','tablet','desktop')),
  metric_name text not null check (metric_name in ('LCP','INP','CLS')),
  metric_value numeric(12,4) not null check (metric_value >= 0 and metric_value <= 60000),
  metric_rating text not null check (metric_rating in ('good','needs-improvement','poor')),
  navigation_type text not null default 'navigate' check (navigation_type in ('navigate','reload','back_forward','prerender')),
  created_at timestamptz not null default now()
);

create index if not exists performance_metrics_created_at_idx
  on public.performance_metrics (created_at desc);
create index if not exists performance_metrics_grouped_idx
  on public.performance_metrics (organization_id, route_group, device_class, metric_name, created_at desc);

alter table public.performance_metrics enable row level security;
revoke all on public.performance_metrics from public, anon, authenticated;
grant insert on public.performance_metrics to authenticated;
grant usage, select on sequence public.performance_metrics_id_seq to authenticated;

drop policy if exists performance_metrics_member_insert on public.performance_metrics;
create policy performance_metrics_member_insert
  on public.performance_metrics
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.organization_members m
      where m.organization_id = performance_metrics.organization_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
    )
  );

comment on table public.performance_metrics is
  'Privacy-minimized Web Vitals telemetry; no user id, IP, URL, query string, session id or business payload is stored.';
