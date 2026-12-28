-- Refund history must be visible to users allowed to manage customer payments.
-- Treasury-only execution remains protected by treasury.transfer in the RPC.
DROP POLICY IF EXISTS customer_payment_refunds_select ON public.customer_payment_refunds;

CREATE POLICY customer_payment_refunds_select
  ON public.customer_payment_refunds
  FOR SELECT
  TO authenticated
  USING (
    public.has_org_permission(organization_id, 'treasury.view')
    OR public.has_org_permission(organization_id, 'payments.record')
  );

GRANT SELECT ON public.customer_payment_refunds TO authenticated;
