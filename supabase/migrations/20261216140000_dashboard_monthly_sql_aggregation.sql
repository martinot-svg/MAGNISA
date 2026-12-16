-- PERF-02: aggregate dashboard activity series in PostgreSQL.
-- Access remains tenant-scoped and permission-gated by the existing authorization helpers.
create or replace function public.dashboard_metrics(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_billing boolean;
  v_sales boolean;
  v_treasury boolean;
  v_month_start date := (date_trunc('month', public.magnisa_business_date())::date - interval '11 months')::date;
  v_months jsonb;
begin
  perform public.assert_org_access(p_org);

  v_billing := public.has_org_permission(p_org, 'billing.view');
  v_sales := public.has_org_permission(p_org, 'sales.view');
  v_treasury := public.has_org_permission(p_org, 'treasury.view');

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'key', to_char(m.month_start, 'YYYY-MM'),
        'revenue', case when v_billing then coalesce(i.total, 0) else 0 end,
        'receipts', case when v_treasury then coalesce(p.total, 0) else 0 end,
        'expenses', case when v_treasury then coalesce(e.total, 0) else 0 end
      ) order by m.month_start
    ),
    '[]'::jsonb
  )
  into v_months
  from generate_series(v_month_start, date_trunc('month', public.magnisa_business_date())::date, interval '1 month')
    as m(month_start)
  left join lateral (
    select sum(subtotal) as total
    from public.invoices
    where organization_id = p_org
      and status not in ('draft', 'cancelled')
      and issue_date >= m.month_start
      and issue_date < (m.month_start + interval '1 month')::date
  ) i on true
  left join lateral (
    select sum(amount) as total
    from public.payments
    where organization_id = p_org
      and status in ('confirmed', 'reconciled')
      and paid_at >= m.month_start
      and paid_at < (m.month_start + interval '1 month')::date
  ) p on true
  left join lateral (
    select sum(amount) as total
    from public.expenses
    where organization_id = p_org
      and status in ('validated', 'paid')
      and expense_date >= m.month_start
      and expense_date < (m.month_start + interval '1 month')::date
  ) e on true;

  return jsonb_build_object(
    'revenue', case when v_billing then coalesce((select sum(subtotal) from public.invoices where organization_id=p_org and status not in ('draft','cancelled')),0) else 0 end,
    'receipts', case when v_treasury then coalesce((select sum(amount) from public.payments where organization_id=p_org and status in ('confirmed','reconciled')),0) else 0 end,
    'expenses', case when v_treasury then coalesce((select sum(amount) from public.expenses where organization_id=p_org and status in ('validated','paid')),0) else 0 end,
    'receivables', case when v_billing then coalesce((select sum(balance_due) from public.invoices where organization_id=p_org and status not in ('draft','cancelled','paid')),0) else 0 end,
    'cash_available', case when v_treasury then coalesce((select sum(balance) from public.financial_accounts where organization_id=p_org and is_active and type in ('bank','cash','mobile_money')),0) else 0 end,
    'invoice_count', case when v_billing then (select count(*) from public.invoices where organization_id=p_org) else 0 end,
    'payment_count', case when v_treasury then (select count(*) from public.payments where organization_id=p_org) else 0 end,
    'expense_count', case when v_treasury then (select count(*) from public.expenses where organization_id=p_org) else 0 end,
    'overdue_invoice_count', case when v_billing then (select count(*) from public.invoices where organization_id=p_org and status not in ('draft','cancelled','paid') and balance_due>0 and due_date<public.magnisa_business_date()) else 0 end,
    'accepted_quote_count', case when v_sales then (select count(*) from public.quotes where organization_id=p_org and status in ('accepted','converted')) else 0 end,
    'months', v_months
  );
end;
$$;

revoke all on function public.dashboard_metrics(uuid) from public, anon;
grant execute on function public.dashboard_metrics(uuid) to authenticated;
