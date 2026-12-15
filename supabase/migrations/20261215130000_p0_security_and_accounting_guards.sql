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
