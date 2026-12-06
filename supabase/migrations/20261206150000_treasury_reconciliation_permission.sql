-- Dedicated permission for importing and matching external bank statements.
-- Read-only treasury access and transfer execution remain separate capabilities.

CREATE OR REPLACE FUNCTION public.has_org_permission(p_org uuid, p_permission text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_role text;
  v_override boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  SELECT role INTO v_role
  FROM public.organization_members
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND status = 'active'
  LIMIT 1;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  IF p_permission = 'commissions.approve' OR p_permission = 'commissions.pay' THEN
    RETURN v_role IN ('finance_manager', 'accountant');
  END IF;

  IF v_role = 'owner' THEN
    RETURN true;
  END IF;

  SELECT allowed INTO v_override
  FROM public.role_permissions
  WHERE organization_id = p_org
    AND role = v_role
    AND permission_key = p_permission
  LIMIT 1;

  IF FOUND THEN
    RETURN coalesce(v_override, false);
  END IF;

  IF p_permission = 'prospects.convert' THEN
    RETURN v_role IN ('admin', 'director', 'finance_manager', 'accountant', 'sales');
  END IF;
  IF p_permission = 'commissions.policy.manage' THEN
    RETURN v_role IN ('admin', 'finance_manager');
  END IF;
  IF p_permission = 'commissions.view_team' OR p_permission = 'commissions.audit' THEN
    RETURN v_role IN ('admin', 'director', 'finance_manager', 'accountant', 'auditor');
  END IF;
  IF p_permission = 'commissions.contribute' OR p_permission = 'commissions.view_own' THEN
    RETURN v_role IN ('admin', 'director', 'finance_manager', 'accountant', 'sales', 'cashier', 'hr', 'employee');
  END IF;
  IF p_permission = 'commissions.calculate' THEN
    RETURN v_role IN ('admin', 'director', 'finance_manager', 'accountant', 'sales');
  END IF;

  RETURN CASE v_role
    WHEN 'admin' THEN p_permission = ANY(ARRAY[
      'customers.create','services.create','quotes.create','quotes.edit','quotes.accept',
      'orders.manage','invoices.create','invoices.issue','invoices.cancel','payments.record',
      'expenses.record','treasury.transfer','treasury.reconcile','suppliers.manage','payroll.manage','payroll.pay',
      'accounting.manage','reports.export','settings.manage','users.manage','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','reports.view',
      'sales.view','billing.view'
    ])
    WHEN 'director' THEN p_permission = ANY(ARRAY[
      'customers.create','services.create','quotes.create','quotes.edit','quotes.accept',
      'orders.manage','invoices.create','invoices.issue','payments.record','expenses.record',
      'treasury.transfer','treasury.reconcile','suppliers.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','suppliers.view','reports.view',
      'sales.view','billing.view'
    ])
    WHEN 'finance_manager' THEN p_permission = ANY(ARRAY[
      'invoices.issue','invoices.cancel','payments.record','expenses.record','treasury.transfer','treasury.reconcile',
      'suppliers.manage','payroll.pay','accounting.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','reports.view',
      'billing.view'
    ])
    WHEN 'accountant' THEN p_permission = ANY(ARRAY[
      'invoices.issue','payments.record','expenses.record','suppliers.manage','payroll.manage','treasury.reconcile',
      'accounting.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','reports.view',
      'billing.view'
    ])
    WHEN 'sales' THEN p_permission = ANY(ARRAY['customers.create','services.create','quotes.create','quotes.edit','sales.view','billing.view'])
    WHEN 'cashier' THEN p_permission = ANY(ARRAY['payments.record','expenses.record','treasury.view','billing.view'])
    WHEN 'hr' THEN p_permission = ANY(ARRAY['payroll.manage','payroll.view'])
    WHEN 'auditor' THEN p_permission = ANY(ARRAY['reports.export','audit.view','accounting.view','reports.view','billing.view'])
    ELSE false
  END;
END;
$function$;
