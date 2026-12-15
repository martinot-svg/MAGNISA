-- Restore MAGNIBOX email.send defaults after the project/budget permission
-- migration replaced has_org_permission. Preserve all project/budget defaults
-- and NEXUS individual/role override precedence from 20261215190000.

CREATE OR REPLACE FUNCTION public.has_org_permission(p_org uuid, p_permission text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_role text;
  v_override boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;

  SELECT role INTO v_role
  FROM public.organization_members
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND status = 'active'
  LIMIT 1;

  IF v_role IS NULL THEN RETURN false; END IF;

  IF p_permission IN ('commissions.approve', 'commissions.pay')
     AND v_role NOT IN ('finance_manager', 'accountant') THEN
    RETURN false;
  END IF;

  IF v_role = 'owner' THEN RETURN true; END IF;

  SELECT allowed INTO v_override
  FROM public.nexus_user_permissions
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND permission_key = p_permission;
  IF FOUND THEN RETURN coalesce(v_override, false); END IF;

  SELECT allowed INTO v_override
  FROM public.role_permissions
  WHERE organization_id = p_org
    AND role = v_role
    AND permission_key = p_permission
  LIMIT 1;
  IF FOUND THEN RETURN coalesce(v_override, false); END IF;

  IF p_permission IN ('commissions.approve', 'commissions.pay') THEN
    RETURN v_role IN ('finance_manager', 'accountant');
  END IF;

  IF p_permission = 'prospects.convert' THEN
    RETURN v_role IN ('admin', 'director', 'finance_manager', 'accountant', 'sales');
  END IF;
  IF p_permission = 'commissions.policy.manage' THEN
    RETURN v_role IN ('admin', 'finance_manager');
  END IF;
  IF p_permission IN ('commissions.view_team', 'commissions.audit') THEN
    RETURN v_role IN ('admin', 'director', 'finance_manager', 'accountant', 'auditor');
  END IF;
  IF p_permission IN ('commissions.contribute', 'commissions.view_own') THEN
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
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','sales.view','billing.view','projects.manage','budget.manage','email.send'
    ])
    WHEN 'director' THEN p_permission = ANY(ARRAY[
      'customers.create','services.create','quotes.create','quotes.edit','quotes.accept',
      'orders.manage','invoices.create','invoices.issue','payments.record','expenses.record',
      'treasury.transfer','treasury.reconcile','suppliers.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','sales.view','billing.view','projects.manage','budget.manage','email.send'
    ])
    WHEN 'finance_manager' THEN p_permission = ANY(ARRAY[
      'invoices.issue','invoices.cancel','payments.record','expenses.record','treasury.transfer','treasury.reconcile',
      'suppliers.manage','payroll.pay','accounting.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','billing.view','budget.manage','email.send'
    ])
    WHEN 'accountant' THEN p_permission = ANY(ARRAY[
      'invoices.issue','payments.record','expenses.record','suppliers.manage','payroll.manage','treasury.reconcile',
      'accounting.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','billing.view','budget.manage','email.send'
    ])
    WHEN 'sales' THEN p_permission = ANY(ARRAY[
      'customers.create','services.create','quotes.create','quotes.edit','orders.manage',
      'inventory.view','sales.view','billing.view','projects.manage','email.send'
    ])
    WHEN 'cashier' THEN p_permission = ANY(ARRAY[
      'payments.record','expenses.record','treasury.view','billing.view'
    ])
    WHEN 'hr' THEN p_permission = ANY(ARRAY['payroll.manage','payroll.view'])
    WHEN 'auditor' THEN p_permission = ANY(ARRAY[
      'reports.export','audit.view','accounting.view','reports.view','billing.view'
    ])
    ELSE false
  END;
END;
$$;
