-- Forward-only production reconciliation after remote ledger head 20261218073810.
-- Consolidates the previously out-of-order NEXUS, MAGNIBOX and dashboard changes.
-- Original timestamps remain local-replay-only; this file is the production forward path.
-- Public-assets write policies are handled by 20261218234600 before this migration.

-- Forward-only P0 security repair for production.
-- The historical NEXUS migration remains local-replay-only; this migration
-- creates the missing production schema without replaying an out-of-order file.

ALTER TABLE public.organization_members
  ADD COLUMN IF NOT EXISTS job_title text;

CREATE TABLE IF NOT EXISTS public.nexus_user_permissions (
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  permission_key text NOT NULL,
  allowed boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id),
  PRIMARY KEY (organization_id, user_id, permission_key),
  FOREIGN KEY (organization_id, user_id)
    REFERENCES public.organization_members(organization_id, user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS nexus_user_permissions_user_idx
  ON public.nexus_user_permissions(organization_id, user_id);

ALTER TABLE public.nexus_user_permissions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS nexus_user_permissions_read ON public.nexus_user_permissions;
CREATE POLICY nexus_user_permissions_read
  ON public.nexus_user_permissions FOR SELECT TO authenticated
  USING (
    public.is_org_member(organization_id)
    AND (
      user_id = (SELECT auth.uid())
      OR public.has_org_permission(organization_id, 'users.manage')
    )
  );

REVOKE ALL ON public.nexus_user_permissions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.nexus_user_permissions TO authenticated;
GRANT ALL ON public.nexus_user_permissions TO service_role;

-- Keep the live production role defaults intact, while applying individual
-- user overrides before role overrides for non-owner users.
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
      'inventory.manage','reports.view','sales.view','billing.view'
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
      'inventory.manage','reports.view','billing.view'
    ])
    WHEN 'accountant' THEN p_permission = ANY(ARRAY[
      'invoices.issue','payments.record','expenses.record','suppliers.manage','payroll.manage','treasury.reconcile',
      'accounting.manage','reports.export','audit.view',
      'treasury.view','finance.view','accounting.view','payroll.view','suppliers.view','inventory.view',
      'inventory.manage','reports.view','billing.view'
    ])
    WHEN 'sales' THEN p_permission = ANY(ARRAY[
      'customers.create','services.create','quotes.create','quotes.edit','orders.manage',
      'inventory.view','sales.view','billing.view'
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

REVOKE ALL ON FUNCTION public.has_org_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_org_permission(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.nexus_set_user_permission(
  p_org uuid,
  p_user uuid,
  p_permission text,
  p_allowed boolean
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  IF NOT public.has_org_permission(p_org, 'users.manage') THEN
    RAISE EXCEPTION 'Gestion des accès non autorisée.';
  END IF;
  IF p_user IS NULL OR p_permission IS NULL OR length(trim(p_permission)) < 3 THEN
    RAISE EXCEPTION 'Paramètres de permission invalides.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = p_org AND user_id = p_user AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Le membre cible est introuvable ou inactif.';
  END IF;
  IF p_allowed IS TRUE
     AND p_permission IN ('commissions.approve', 'commissions.pay')
     AND NOT EXISTS (
       SELECT 1 FROM public.organization_members
       WHERE organization_id = p_org AND user_id = p_user AND status = 'active'
         AND role IN ('finance_manager', 'accountant')
     ) THEN
    RAISE EXCEPTION 'Les validations et paiements de commissions sont réservés aux rôles Finance.';
  END IF;
  IF p_allowed IS TRUE AND NOT public.has_org_permission(p_org, p_permission) THEN
    RAISE EXCEPTION 'Tu ne peux pas attribuer une permission que tu ne possèdes pas.';
  END IF;

  IF p_allowed IS NULL THEN
    DELETE FROM public.nexus_user_permissions
    WHERE organization_id = p_org AND user_id = p_user AND permission_key = p_permission;
  ELSE
    INSERT INTO public.nexus_user_permissions(
      organization_id, user_id, permission_key, allowed, updated_at, updated_by
    ) VALUES (p_org, p_user, p_permission, p_allowed, now(), auth.uid())
    ON CONFLICT (organization_id, user_id, permission_key)
    DO UPDATE SET allowed = excluded.allowed, updated_at = now(), updated_by = auth.uid();
  END IF;

  PERFORM public.audit_event(
    p_org, 'nexus.user_permission.changed', 'organization_members', p_user, NULL,
    jsonb_build_object('permission', p_permission, 'allowed', p_allowed)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nexus_set_user_permission(uuid, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nexus_set_user_permission(uuid, uuid, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.nexus_set_member_job_title(
  p_org uuid,
  p_user uuid,
  p_job_title text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_title text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  IF NOT public.has_org_permission(p_org, 'users.manage') THEN
    RAISE EXCEPTION 'Gestion des fonctions non autorisée.';
  END IF;
  IF p_user IS NULL THEN RAISE EXCEPTION 'Membre invalide.'; END IF;
  v_title := nullif(trim(coalesce(p_job_title, '')), '');
  IF length(coalesce(v_title, '')) > 100 THEN
    RAISE EXCEPTION 'La fonction ne peut pas dépasser 100 caractères.';
  END IF;
  UPDATE public.organization_members
  SET job_title = v_title
  WHERE organization_id = p_org AND user_id = p_user AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Le membre cible est introuvable ou inactif.'; END IF;
  PERFORM public.audit_event(
    p_org, 'nexus.member_job_title.changed', 'organization_members', p_user, NULL,
    jsonb_build_object('job_title', v_title)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nexus_set_member_job_title(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nexus_set_member_job_title(uuid, uuid, text) TO authenticated;

COMMENT ON COLUMN public.organization_members.job_title IS
  'Libellé métier personnalisable affiché dans NEXUS ; ne détermine jamais les permissions.';
COMMENT ON TABLE public.nexus_user_permissions IS
  'Décisions de permissions individuelles NEXUS. NULL signifie héritage ; les écritures passent par nexus_set_user_permission.';

-- Close the production authorization gap in the privileged goods-receipt path.
CREATE OR REPLACE FUNCTION private.post_goods_receipt(p_receipt_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_receipt public.goods_receipts%ROWTYPE;
  v_order public.purchase_orders%ROWTYPE;
  v_line record;
  v_tracking_mode text;
  v_all_received boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;

  SELECT * INTO v_receipt FROM public.goods_receipts
  WHERE id = p_receipt_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_org_member(v_receipt.organization_id) THEN
    RAISE EXCEPTION 'Goods receipt not found or access denied.';
  END IF;
  PERFORM public.assert_org_access(v_receipt.organization_id);
  PERFORM public.assert_org_permission(v_receipt.organization_id, 'inventory.manage');

  IF v_receipt.status = 'posted' THEN RETURN; END IF;
  IF v_receipt.status <> 'draft' THEN RAISE EXCEPTION 'Only a draft goods receipt can be posted.'; END IF;

  SELECT * INTO v_order FROM public.purchase_orders
  WHERE id = v_receipt.purchase_order_id AND organization_id = v_receipt.organization_id
  FOR UPDATE;
  IF NOT FOUND OR v_order.status NOT IN ('submitted', 'partially_received') THEN
    RAISE EXCEPTION 'The purchase order must be submitted before receipt.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.goods_receipt_lines
    WHERE goods_receipt_id = v_receipt.id AND organization_id = v_receipt.organization_id
  ) THEN RAISE EXCEPTION 'A goods receipt must contain at least one line.'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.goods_receipt_lines grl
    LEFT JOIN public.purchase_order_lines pol
      ON pol.id = grl.purchase_order_line_id AND pol.organization_id = grl.organization_id
    WHERE grl.goods_receipt_id = v_receipt.id AND grl.organization_id = v_receipt.organization_id
      AND (pol.id IS NULL OR pol.purchase_order_id <> v_receipt.purchase_order_id)
  ) THEN RAISE EXCEPTION 'Every goods receipt line must belong to the receipt purchase order.'; END IF;

  PERFORM set_config('magnisa.posting_goods_receipt', 'on', true);

  FOR v_line IN
    SELECT grl.*, pol.item_id, pol.purchase_purpose, pol.quantity_ordered,
      pol.quantity_received AS previously_received, pol.mandate_confirmed,
      pol.supplier_document_names_customer, pol.company_bears_goods_risk,
      pol.exact_cost_supported, pol.mandate_supplier_document_reference
    FROM public.goods_receipt_lines grl
    JOIN public.purchase_order_lines pol
      ON pol.id = grl.purchase_order_line_id AND pol.organization_id = grl.organization_id
    WHERE grl.goods_receipt_id = v_receipt.id AND grl.organization_id = v_receipt.organization_id
    FOR UPDATE OF pol
  LOOP
    IF v_line.purchase_purpose = 'customer_mandate' AND NOT (
      v_line.mandate_confirmed AND v_line.supplier_document_names_customer
      AND NOT v_line.company_bears_goods_risk AND v_line.exact_cost_supported
      AND NULLIF(trim(v_line.mandate_supplier_document_reference), '') IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Customer mandate requires a confirmed mandate, supplier document in customer name, no company goods risk and exact-cost evidence.';
    END IF;

    IF v_line.previously_received + v_line.quantity_received > v_line.quantity_ordered THEN
      RAISE EXCEPTION 'Receipt quantity exceeds the remaining ordered quantity for line %.', v_line.purchase_order_line_id;
    END IF;

    UPDATE public.purchase_order_lines
      SET quantity_received = quantity_received + v_line.quantity_received
      WHERE id = v_line.purchase_order_line_id AND organization_id = v_receipt.organization_id;

    IF v_line.purchase_purpose IN ('resale', 'company_use', 'consumption') THEN
      SELECT tracking_mode INTO v_tracking_mode FROM public.catalog_items
      WHERE id = v_line.item_id AND organization_id = v_receipt.organization_id;

      IF v_line.purchase_purpose = 'resale' AND v_tracking_mode = 'none' THEN
        RAISE EXCEPTION 'Goods acquired for resale must use quantity tracking.';
      END IF;
      IF v_tracking_mode = 'serial' THEN
        RAISE EXCEPTION 'Serial-tracked items require serial number capture, which is not enabled.';
      END IF;
      IF v_tracking_mode = 'quantity' THEN
        IF v_line.stock_location_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM public.stock_locations
          WHERE id = v_line.stock_location_id AND organization_id = v_receipt.organization_id AND is_active
        ) THEN RAISE EXCEPTION 'An active stock location is required for tracked item %.', v_line.item_id; END IF;

        INSERT INTO public.stock_movements(
          organization_id, item_id, stock_location_id, movement_kind, quantity_delta,
          unit_cost, currency, source_type, source_id, source_line_id, event_key, effective_at, created_by
        ) VALUES (
          v_receipt.organization_id, v_line.item_id, v_line.stock_location_id, 'receipt',
          v_line.quantity_received, v_line.unit_cost, v_order.currency,
          'goods_receipt', v_receipt.id, v_line.id, 'goods-receipt:' || v_line.id::text,
          v_receipt.received_at, auth.uid()
        );
      END IF;
    END IF;
  END LOOP;

  SELECT NOT EXISTS (
    SELECT 1 FROM public.purchase_order_lines
    WHERE purchase_order_id = v_order.id AND organization_id = v_order.organization_id
      AND quantity_received < quantity_ordered
  ) INTO v_all_received;

  UPDATE public.purchase_orders
    SET status = CASE WHEN v_all_received THEN 'received' ELSE 'partially_received' END, updated_at = now()
    WHERE id = v_order.id AND organization_id = v_order.organization_id;

  UPDATE public.goods_receipts
    SET status = 'posted', posted_by = auth.uid(), posted_at = now()
    WHERE id = v_receipt.id AND organization_id = v_receipt.organization_id;
END;
$$;

REVOKE ALL ON FUNCTION private.post_goods_receipt(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.post_goods_receipt(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.post_goods_receipt(p_receipt_id uuid)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog, public, private
AS $$ SELECT private.post_goods_receipt(p_receipt_id); $$;
REVOKE ALL ON FUNCTION public.post_goods_receipt(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_goods_receipt(uuid) TO authenticated;

-- Enforce open-period controls at the journal write boundary. This protects all
-- authenticated posting paths, including legacy RPCs that insert journal rows
-- directly instead of calling the central posting engine.
CREATE OR REPLACE FUNCTION private.enforce_open_accounting_period_for_posted_journal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'posted' THEN
      PERFORM public.magnisa_assert_accounting_period_open(NEW.organization_id, NEW.entry_date);
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'posted'
       AND (OLD.status IS DISTINCT FROM NEW.status
         OR OLD.entry_date IS DISTINCT FROM NEW.entry_date
         OR OLD.organization_id IS DISTINCT FROM NEW.organization_id) THEN
      PERFORM public.magnisa_assert_accounting_period_open(NEW.organization_id, NEW.entry_date);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_open_accounting_period_for_posted_journal() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS journal_entries_open_period_guard ON public.journal_entries;
CREATE TRIGGER journal_entries_open_period_guard
  BEFORE INSERT OR UPDATE OF status, entry_date, organization_id
  ON public.journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_open_accounting_period_for_posted_journal();


-- -----------------------------------------------------------------------------

-- Phase 2: enforce tenant ownership for every optional business reference
-- written to email_history. Simple UUID foreign keys only prove existence;
-- they do not prove that the referenced record belongs to the same tenant.

drop policy if exists email_history_insert_own_connection on public.email_history;
create policy email_history_insert_own_connection
on public.email_history
for insert
to authenticated
with check (
  public.is_org_member(organization_id)
  and (created_by is null or created_by = (select auth.uid()))
  and exists (
    select 1
    from public.email_connections ec
    where ec.id = email_history.connection_id
      and ec.organization_id = email_history.organization_id
      and ec.user_id = (select auth.uid())
  )
  and (
    customer_id is null
    or exists (
      select 1 from public.customers c
      where c.id = email_history.customer_id
        and c.organization_id = email_history.organization_id
    )
  )
  and (
    quote_id is null
    or exists (
      select 1 from public.quotes q
      where q.id = email_history.quote_id
        and q.organization_id = email_history.organization_id
    )
  )
  and (
    invoice_id is null
    or exists (
      select 1 from public.invoices i
      where i.id = email_history.invoice_id
        and i.organization_id = email_history.organization_id
    )
  )
  and (
    project_id is null
    or exists (
      select 1 from public.projects p
      where p.id = email_history.project_id
        and p.organization_id = email_history.organization_id
    )
  )
  and (
    credit_note_id is null
    or exists (
      select 1 from public.credit_notes cn
      where cn.id = email_history.credit_note_id
        and cn.organization_id = email_history.organization_id
    )
  )
  and (
    payment_id is null
    or exists (
      select 1 from public.payments pay
      where pay.id = email_history.payment_id
        and pay.organization_id = email_history.organization_id
    )
  )
);

drop policy if exists email_history_update_own_connection on public.email_history;
create policy email_history_update_own_connection
on public.email_history
for update
to authenticated
using (
  public.is_org_member(organization_id)
  and exists (
    select 1
    from public.email_connections ec
    where ec.id = email_history.connection_id
      and ec.organization_id = email_history.organization_id
      and ec.user_id = (select auth.uid())
  )
)
with check (
  public.is_org_member(organization_id)
  and (created_by is null or created_by = (select auth.uid()))
  and exists (
    select 1
    from public.email_connections ec
    where ec.id = email_history.connection_id
      and ec.organization_id = email_history.organization_id
      and ec.user_id = (select auth.uid())
  )
  and (
    customer_id is null
    or exists (
      select 1 from public.customers c
      where c.id = email_history.customer_id
        and c.organization_id = email_history.organization_id
    )
  )
  and (
    quote_id is null
    or exists (
      select 1 from public.quotes q
      where q.id = email_history.quote_id
        and q.organization_id = email_history.organization_id
    )
  )
  and (
    invoice_id is null
    or exists (
      select 1 from public.invoices i
      where i.id = email_history.invoice_id
        and i.organization_id = email_history.organization_id
    )
  )
  and (
    project_id is null
    or exists (
      select 1 from public.projects p
      where p.id = email_history.project_id
        and p.organization_id = email_history.organization_id
    )
  )
  and (
    credit_note_id is null
    or exists (
      select 1 from public.credit_notes cn
      where cn.id = email_history.credit_note_id
        and cn.organization_id = email_history.organization_id
    )
  )
  and (
    payment_id is null
    or exists (
      select 1 from public.payments pay
      where pay.id = email_history.payment_id
        and pay.organization_id = email_history.organization_id
    )
  )
);


-- -----------------------------------------------------------------------------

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


-- -----------------------------------------------------------------------------

-- Durable, tenant-scoped idempotency for Gmail sends.
-- A retry may reuse a confirmed provider result, but never re-submit an
-- operation whose provider outcome is still ambiguous.

CREATE TABLE IF NOT EXISTS private.magnibox_gmail_send_requests (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  request_key uuid NOT NULL,
  request_digest text NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent')),
  provider_message_id text,
  provider_thread_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id, request_key),
  CHECK (
    (status = 'pending' AND provider_message_id IS NULL AND provider_thread_id IS NULL)
    OR (status = 'sent' AND provider_message_id IS NOT NULL AND provider_thread_id IS NOT NULL)
  )
);

REVOKE ALL ON private.magnibox_gmail_send_requests FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.magnibox_reserve_gmail_send(
  p_org uuid,
  p_connection uuid,
  p_request_key uuid,
  p_request_digest text
)
RETURNS TABLE (
  is_new boolean,
  status text,
  provider_message_id text,
  provider_thread_id text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_rows integer;
  v_request private.magnibox_gmail_send_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'email.send');

  IF p_request_key IS NULL OR p_request_digest IS NULL
     OR p_request_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Référence ou empreinte de demande invalide.';
  END IF;

  -- Allow a confirmed retry to repair email_history even if the user has
  -- since disconnected Gmail. This branch never contacts the provider.
  SELECT * INTO v_request
  FROM private.magnibox_gmail_send_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_request.connection_id <> p_connection
       OR v_request.request_digest <> p_request_digest THEN
      RAISE EXCEPTION 'Cette référence de demande est déjà associée à un autre message.';
    END IF;
    RETURN QUERY SELECT false, v_request.status,
      v_request.provider_message_id, v_request.provider_thread_id;
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.email_connections c
    WHERE c.id = p_connection
      AND c.organization_id = p_org
      AND c.user_id = auth.uid()
      AND c.provider = 'google'
      AND c.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Connexion Gmail active introuvable pour cet utilisateur.';
  END IF;

  INSERT INTO private.magnibox_gmail_send_requests(
    organization_id, user_id, connection_id, request_key, request_digest
  ) VALUES (p_org, auth.uid(), p_connection, p_request_key, p_request_digest)
  ON CONFLICT (organization_id, user_id, request_key) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  SELECT * INTO STRICT v_request
  FROM private.magnibox_gmail_send_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF v_request.connection_id <> p_connection
     OR v_request.request_digest <> p_request_digest THEN
    RAISE EXCEPTION 'Cette référence de demande est déjà associée à un autre message.';
  END IF;

  RETURN QUERY SELECT
    (v_rows = 1),
    v_request.status,
    v_request.provider_message_id,
    v_request.provider_thread_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.magnibox_complete_gmail_send(
  p_org uuid,
  p_request_key uuid,
  p_request_digest text,
  p_provider_message_id text,
  p_provider_thread_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_request private.magnibox_gmail_send_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'email.send');

  IF p_request_key IS NULL OR p_request_digest IS NULL
     OR p_request_digest !~ '^[0-9a-f]{64}$'
     OR nullif(trim(p_provider_message_id), '') IS NULL
     OR nullif(trim(p_provider_thread_id), '') IS NULL THEN
    RAISE EXCEPTION 'Résultat Gmail invalide.';
  END IF;

  SELECT * INTO STRICT v_request
  FROM private.magnibox_gmail_send_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF v_request.request_digest <> p_request_digest THEN
    RAISE EXCEPTION 'Empreinte de demande différente.';
  END IF;

  IF v_request.status = 'sent' THEN
    IF v_request.provider_message_id <> p_provider_message_id
       OR v_request.provider_thread_id <> p_provider_thread_id THEN
      RAISE EXCEPTION 'Le résultat Gmail enregistré ne peut pas être remplacé.';
    END IF;
    RETURN;
  END IF;

  UPDATE private.magnibox_gmail_send_requests
  SET status = 'sent',
      provider_message_id = p_provider_message_id,
      provider_thread_id = p_provider_thread_id,
      updated_at = now()
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
    AND request_digest = p_request_digest
    AND status = 'pending';
END;
$$;

ALTER FUNCTION public.magnibox_reserve_gmail_send(uuid,uuid,uuid,text) OWNER TO postgres;
ALTER FUNCTION public.magnibox_complete_gmail_send(uuid,uuid,text,text,text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.magnibox_reserve_gmail_send(uuid,uuid,uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.magnibox_complete_gmail_send(uuid,uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnibox_reserve_gmail_send(uuid,uuid,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.magnibox_complete_gmail_send(uuid,uuid,text,text,text) TO authenticated;


-- -----------------------------------------------------------------------------

-- Durable idempotency for Gmail draft creation and updates.
-- A retry returns a confirmed draft; an ambiguous provider result is never replayed.

CREATE TABLE IF NOT EXISTS private.magnibox_gmail_draft_requests (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  request_key uuid NOT NULL,
  request_digest text NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','saved')),
  draft_id text,
  provider_message_id text,
  provider_thread_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id, request_key),
  CHECK (
    (status = 'pending' AND draft_id IS NULL AND provider_message_id IS NULL AND provider_thread_id IS NULL)
    OR (status = 'saved' AND nullif(trim(draft_id), '') IS NOT NULL)
  )
);

REVOKE ALL ON private.magnibox_gmail_draft_requests FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.magnibox_reserve_gmail_draft(
  p_org uuid,
  p_connection uuid,
  p_request_key uuid,
  p_request_digest text
)
RETURNS TABLE (
  is_new boolean,
  status text,
  draft_id text,
  provider_message_id text,
  provider_thread_id text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_rows integer;
  v_request private.magnibox_gmail_draft_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'email.send');

  IF p_request_key IS NULL OR p_request_digest IS NULL
     OR p_request_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Référence ou empreinte de brouillon invalide.';
  END IF;

  SELECT * INTO v_request
  FROM private.magnibox_gmail_draft_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_request.connection_id <> p_connection
       OR v_request.request_digest <> p_request_digest THEN
      RAISE EXCEPTION 'Cette référence correspond déjà à un autre brouillon.';
    END IF;
    RETURN QUERY SELECT false, v_request.status, v_request.draft_id,
      v_request.provider_message_id, v_request.provider_thread_id;
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.email_connections c
    WHERE c.id = p_connection
      AND c.organization_id = p_org
      AND c.user_id = auth.uid()
      AND c.provider = 'google'
      AND c.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Connexion Gmail active introuvable pour cet utilisateur.';
  END IF;

  INSERT INTO private.magnibox_gmail_draft_requests(
    organization_id, user_id, connection_id, request_key, request_digest
  ) VALUES (p_org, auth.uid(), p_connection, p_request_key, p_request_digest)
  ON CONFLICT (organization_id, user_id, request_key) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  SELECT * INTO STRICT v_request
  FROM private.magnibox_gmail_draft_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF v_request.connection_id <> p_connection
     OR v_request.request_digest <> p_request_digest THEN
    RAISE EXCEPTION 'Cette référence correspond déjà à un autre brouillon.';
  END IF;

  RETURN QUERY SELECT (v_rows = 1), v_request.status, v_request.draft_id,
    v_request.provider_message_id, v_request.provider_thread_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.magnibox_complete_gmail_draft(
  p_org uuid,
  p_request_key uuid,
  p_request_digest text,
  p_draft_id text,
  p_provider_message_id text,
  p_provider_thread_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_request private.magnibox_gmail_draft_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'email.send');

  IF p_request_key IS NULL OR p_request_digest IS NULL
     OR p_request_digest !~ '^[0-9a-f]{64}$'
     OR nullif(trim(p_draft_id), '') IS NULL THEN
    RAISE EXCEPTION 'Résultat Gmail brouillon invalide.';
  END IF;

  SELECT * INTO STRICT v_request
  FROM private.magnibox_gmail_draft_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF v_request.request_digest <> p_request_digest THEN
    RAISE EXCEPTION 'Empreinte de brouillon différente.';
  END IF;

  IF v_request.status = 'saved' THEN
    IF v_request.draft_id <> p_draft_id
       OR v_request.provider_message_id IS DISTINCT FROM p_provider_message_id
       OR v_request.provider_thread_id IS DISTINCT FROM p_provider_thread_id THEN
      RAISE EXCEPTION 'Le résultat Gmail du brouillon ne peut pas être remplacé.';
    END IF;
    RETURN;
  END IF;

  UPDATE private.magnibox_gmail_draft_requests
  SET status = 'saved',
      draft_id = p_draft_id,
      provider_message_id = p_provider_message_id,
      provider_thread_id = p_provider_thread_id,
      updated_at = now()
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
    AND request_digest = p_request_digest
    AND status = 'pending';
END;
$$;

ALTER FUNCTION public.magnibox_reserve_gmail_draft(uuid,uuid,uuid,text) OWNER TO postgres;
ALTER FUNCTION public.magnibox_complete_gmail_draft(uuid,uuid,text,text,text,text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.magnibox_reserve_gmail_draft(uuid,uuid,uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.magnibox_complete_gmail_draft(uuid,uuid,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnibox_reserve_gmail_draft(uuid,uuid,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.magnibox_complete_gmail_draft(uuid,uuid,text,text,text,text) TO authenticated;


-- -----------------------------------------------------------------------------

-- Atomic, database-backed burst protection for Gmail OAuth operations.
-- Retries that resolve to an existing idempotency row do not consume another slot.
-- Defaults are intentionally conservative and can be revised with measured usage.

CREATE TABLE IF NOT EXISTS private.magnibox_gmail_rate_limits (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  operation text NOT NULL CHECK (operation IN ('send','draft')),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  PRIMARY KEY (organization_id, user_id, operation, window_started_at)
);

REVOKE ALL ON private.magnibox_gmail_rate_limits FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.enforce_magnibox_gmail_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_operation text;
  v_limit integer;
  v_window timestamptz;
  v_count integer;
BEGIN
  IF TG_TABLE_NAME = 'magnibox_gmail_send_requests' THEN
    v_operation := 'send';
    v_limit := 5;
  ELSIF TG_TABLE_NAME = 'magnibox_gmail_draft_requests' THEN
    v_operation := 'draft';
    v_limit := 15;
  ELSE
    RAISE EXCEPTION 'Unsupported MAGNIBOX Gmail operation.';
  END IF;

  v_window := date_trunc('minute', statement_timestamp());

  INSERT INTO private.magnibox_gmail_rate_limits(
    organization_id, user_id, operation, window_started_at, request_count
  ) VALUES (
    NEW.organization_id, NEW.user_id, v_operation, v_window, 1
  )
  ON CONFLICT (organization_id, user_id, operation, window_started_at)
  DO UPDATE SET request_count = private.magnibox_gmail_rate_limits.request_count + 1
  WHERE private.magnibox_gmail_rate_limits.request_count < v_limit
  RETURNING request_count INTO v_count;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Limite de débit Gmail dépassée. Réessaie dans une minute.'
      USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM private.magnibox_gmail_rate_limits
  WHERE organization_id = NEW.organization_id
    AND user_id = NEW.user_id
    AND window_started_at < now() - interval '2 days';

  RETURN NEW;
END;
$$;

ALTER FUNCTION private.enforce_magnibox_gmail_rate_limit() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.enforce_magnibox_gmail_rate_limit() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS magnibox_gmail_send_rate_limit ON private.magnibox_gmail_send_requests;
CREATE TRIGGER magnibox_gmail_send_rate_limit
BEFORE INSERT ON private.magnibox_gmail_send_requests
FOR EACH ROW EXECUTE FUNCTION private.enforce_magnibox_gmail_rate_limit();

DROP TRIGGER IF EXISTS magnibox_gmail_draft_rate_limit ON private.magnibox_gmail_draft_requests;
CREATE TRIGGER magnibox_gmail_draft_rate_limit
BEFORE INSERT ON private.magnibox_gmail_draft_requests
FOR EACH ROW EXECUTE FUNCTION private.enforce_magnibox_gmail_rate_limit();


-- -----------------------------------------------------------------------------

-- PERF-02: aggregate dashboard activity series in PostgreSQL.
-- Access remains tenant-scoped and permission-gated by the existing authorization helpers.
create or replace function public.dashboard_metrics(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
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
