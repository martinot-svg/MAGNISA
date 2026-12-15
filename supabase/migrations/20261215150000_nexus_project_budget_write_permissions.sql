-- Align project and budget write authorization with NEXUS individual overrides.
-- Preserve the pre-existing role allowlists while allowing explicit per-user denies.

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
      'inventory.manage','reports.view','sales.view','billing.view','projects.manage','budget.manage','projects.manage','budget.manage'
    ])
    WHEN 'director' THEN p_permission = ANY(ARRAY[
      'customers.create','services.create','quotes.create','quotes.edit','quotes.accept',
      'orders.manage','invoices.create','invoices.issue','payments.record','expenses.record',
      'treasury.transfer','treasury.reconcile','suppliers.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','sales.view','billing.view'
    ])
    WHEN 'finance_manager' THEN p_permission = ANY(ARRAY[
      'invoices.issue','invoices.cancel','payments.record','expenses.record','treasury.transfer','treasury.reconcile',
      'suppliers.manage','payroll.pay','accounting.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','billing.view','budget.manage','budget.manage'
    ])
    WHEN 'accountant' THEN p_permission = ANY(ARRAY[
      'invoices.issue','payments.record','expenses.record','suppliers.manage','payroll.manage','treasury.reconcile',
      'accounting.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','billing.view'
    ])
    WHEN 'sales' THEN p_permission = ANY(ARRAY[
      'customers.create','services.create','quotes.create','quotes.edit','orders.manage',
      'inventory.view','sales.view','billing.view','projects.manage'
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

DROP POLICY IF EXISTS budgets_finance_insert ON public.budgets;
DROP POLICY IF EXISTS budgets_finance_update ON public.budgets;
CREATE POLICY budgets_manage_insert ON public.budgets
  FOR INSERT TO authenticated
  WITH CHECK (public.has_org_permission(organization_id, 'budget.manage'));
CREATE POLICY budgets_manage_update ON public.budgets
  FOR UPDATE TO authenticated
  USING (public.has_org_permission(organization_id, 'budget.manage'))
  WITH CHECK (public.has_org_permission(organization_id, 'budget.manage'));

DROP POLICY IF EXISTS projects_sales_insert ON public.projects;
DROP POLICY IF EXISTS projects_sales_update ON public.projects;
CREATE POLICY projects_manage_insert ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK (public.has_org_permission(organization_id, 'projects.manage'));
CREATE POLICY projects_manage_update ON public.projects
  FOR UPDATE TO authenticated
  USING (public.has_org_permission(organization_id, 'projects.manage'))
  WITH CHECK (public.has_org_permission(organization_id, 'projects.manage'));
