-- Read-only treasury forecast model.
-- Every source is included only when the signed-in member has the matching module permission.
-- Amounts are expressed in the organization's reference currency; no FX conversion is inferred.

CREATE OR REPLACE FUNCTION public.get_treasury_forecast(
  p_org uuid,
  p_horizon_days integer DEFAULT 90
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_as_of date;
  v_currency text;
  v_can_billing boolean;
  v_can_suppliers boolean;
  v_can_finance boolean;
  v_can_payroll boolean;
  v_receivables jsonb := '[]'::jsonb;
  v_supplier_payables jsonb := '[]'::jsonb;
  v_loan_installments jsonb := '[]'::jsonb;
  v_payroll_to_schedule jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  PERFORM public.assert_org_access(p_org);
  IF NOT public.has_org_permission(p_org, 'treasury.view') THEN
    RAISE EXCEPTION 'Permission treasury.view requise.';
  END IF;

  IF p_horizon_days IS NULL OR p_horizon_days < 7 OR p_horizon_days > 365 THEN
    RAISE EXCEPTION 'Horizon de prévision invalide (7 à 365 jours).';
  END IF;

  v_as_of := public.magnisa_business_date();
  SELECT currency INTO v_currency
  FROM public.organizations
  WHERE id = p_org;

  IF v_currency IS NULL THEN
    RAISE EXCEPTION 'Devise de référence de l’organisation introuvable.';
  END IF;

  v_can_billing := public.has_org_permission(p_org, 'billing.view');
  v_can_suppliers := public.has_org_permission(p_org, 'suppliers.view');
  v_can_finance := public.has_org_permission(p_org, 'finance.view');
  v_can_payroll := public.has_org_permission(p_org, 'payroll.view');

  IF v_can_billing THEN
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'source', 'customer_invoice',
          'reference', q.number,
          'due_date', q.due_date,
          'amount', q.balance_due,
          'status', q.status,
          'due_state', CASE
            WHEN q.due_date IS NULL THEN 'unscheduled'
            WHEN q.due_date < v_as_of THEN 'overdue'
            ELSE 'upcoming'
          END
        )
        ORDER BY q.due_date NULLS LAST, q.number
      ),
      '[]'::jsonb
    )
    INTO v_receivables
    FROM (
      SELECT number, due_date, balance_due, status
      FROM public.invoices
      WHERE organization_id = p_org
        AND status IN ('issued', 'partially_paid', 'overdue')
        AND balance_due > 0
        AND (due_date IS NULL OR due_date <= v_as_of + p_horizon_days)
      ORDER BY due_date NULLS LAST, issue_date, number
      LIMIT 250
    ) q;
  END IF;

  IF v_can_suppliers THEN
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'source', 'supplier_invoice',
          'reference', q.supplier_number,
          'due_date', q.due_date,
          'amount', q.balance_due,
          'status', q.status,
          'due_state', CASE
            WHEN q.due_date IS NULL THEN 'unscheduled'
            WHEN q.due_date < v_as_of THEN 'overdue'
            ELSE 'upcoming'
          END
        )
        ORDER BY q.due_date NULLS LAST, q.supplier_number
      ),
      '[]'::jsonb
    )
    INTO v_supplier_payables
    FROM (
      SELECT supplier_number, due_date, balance_due, status
      FROM public.supplier_invoices
      WHERE organization_id = p_org
        AND status IN ('validated', 'partially_paid', 'overdue')
        AND balance_due > 0
        AND (due_date IS NULL OR due_date <= v_as_of + p_horizon_days)
      ORDER BY due_date NULLS LAST, invoice_date, supplier_number
      LIMIT 250
    ) q;
  END IF;

  IF v_can_finance THEN
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'source', 'loan_installment',
          'reference', coalesce(l.magnisa_reference, l.contract_reference, l.lender_name)
            || ' · Échéance ' || li.installment_number::text,
          'lender_name', l.lender_name,
          'due_date', li.due_date,
          'amount', greatest(li.total_due - coalesce(paid.amount, 0), 0),
          'status', li.status,
          'due_state', CASE
            WHEN li.due_date < v_as_of THEN 'overdue'
            ELSE 'upcoming'
          END
        )
        ORDER BY li.due_date, l.lender_name, li.installment_number
      ),
      '[]'::jsonb
    )
    INTO v_loan_installments
    FROM public.loan_installments li
    JOIN public.loans l
      ON l.id = li.loan_id
     AND l.organization_id = li.organization_id
     AND l.active_schedule_version_id = li.schedule_version_id
     AND l.status = 'active'
    LEFT JOIN LATERAL (
      SELECT coalesce(sum(r.amount), 0) AS amount
      FROM public.loan_repayments r
      WHERE r.organization_id = li.organization_id
        AND r.installment_id = li.id
        AND r.status = 'posted'
    ) paid ON true
    WHERE li.organization_id = p_org
      AND li.status IN ('planned', 'partial', 'overdue')
      AND li.due_date <= v_as_of + p_horizon_days
      AND greatest(li.total_due - coalesce(paid.amount, 0), 0) > 0;
  END IF;

  IF v_can_payroll THEN
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'source', 'payroll_to_schedule',
          'reference', coalesce(pr.magnisa_reference, 'Paie')
            || ' · ' || to_char(pr.period_start, 'YYYY-MM-DD')
            || ' – ' || to_char(pr.period_end, 'YYYY-MM-DD'),
          'period_start', pr.period_start,
          'period_end', pr.period_end,
          'amount', q.remaining_amount,
          'status', pr.status,
          'due_state', 'unscheduled'
        )
        ORDER BY pr.period_end, pr.magnisa_reference
      ),
      '[]'::jsonb
    )
    INTO v_payroll_to_schedule
    FROM (
      SELECT ps.organization_id, ps.payroll_run_id,
             sum(greatest(ps.net_pay - ps.paid_amount, 0)) AS remaining_amount
      FROM public.payslips ps
      WHERE ps.organization_id = p_org
        AND ps.status IN ('validated', 'partially_paid')
      GROUP BY ps.organization_id, ps.payroll_run_id
      HAVING sum(greatest(ps.net_pay - ps.paid_amount, 0)) > 0
    ) q
    JOIN public.payroll_runs pr
      ON pr.id = q.payroll_run_id
     AND pr.organization_id = q.organization_id
     AND pr.status IN ('validated', 'partially_paid');
  END IF;

  RETURN jsonb_build_object(
    'as_of_date', v_as_of,
    'horizon_days', p_horizon_days,
    'currency', v_currency,
    'sources', jsonb_build_object(
      'customer_invoices', v_can_billing,
      'supplier_invoices', v_can_suppliers,
      'loans', v_can_finance,
      'payroll', v_can_payroll
    ),
    'receivables', v_receivables,
    'supplier_payables', v_supplier_payables,
    'loan_installments', v_loan_installments,
    'payroll_to_schedule', v_payroll_to_schedule
  );
END;
$function$;

ALTER FUNCTION public.get_treasury_forecast(uuid, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_treasury_forecast(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_treasury_forecast(uuid, integer) TO authenticated;
