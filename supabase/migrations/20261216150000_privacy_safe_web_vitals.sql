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


-- Aggregated observability endpoint: no raw event or user identifiers are returned.
create or replace function public.performance_metrics_summary(
  p_org uuid,
  p_days integer default 28
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 28), 90));
  v_result jsonb;
begin
  perform public.assert_org_access(p_org);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'metric_name', metric_name,
        'route_group', route_group,
        'device_class', device_class,
        'samples', sample_count,
        'p50', p50,
        'p75', p75,
        'p95', p95
      )
      order by metric_name, route_group, device_class
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select
      metric_name,
      route_group,
      device_class,
      count(*) as sample_count,
      round((percentile_cont(0.50) within group (order by metric_value))::numeric, 2) as p50,
      round((percentile_cont(0.75) within group (order by metric_value))::numeric, 2) as p75,
      round((percentile_cont(0.95) within group (order by metric_value))::numeric, 2) as p95
    from public.performance_metrics
    where organization_id = p_org
      and created_at >= now() - make_interval(days => v_days)
    group by metric_name, route_group, device_class
  ) grouped;

  return jsonb_build_object('days', v_days, 'groups', v_result);
end;
$$;

revoke all on function public.performance_metrics_summary(uuid, integer) from public, anon;
grant execute on function public.performance_metrics_summary(uuid, integer) to authenticated;


-- Keep only a bounded 90-day operational window for raw Web Vitals samples.
create extension if not exists pg_cron with schema pg_catalog;
do $$
begin
  if not exists (
    select 1 from cron.job where jobname = 'magnisa-performance-metrics-retention'
  ) then
    perform cron.schedule(
      'magnisa-performance-metrics-retention',
      '17 3 * * *',
      $job$delete from public.performance_metrics where created_at < now() - interval '90 days'$job$
    );
  end if;
end;
$$;
