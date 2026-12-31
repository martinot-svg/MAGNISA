-- Expose only operational refund-history fields to payment operators.
-- Sensitive treasury evidence remains available through the table only to treasury viewers.
DROP POLICY IF EXISTS customer_payment_refunds_select ON public.customer_payment_refunds;

CREATE POLICY customer_payment_refunds_select
  ON public.customer_payment_refunds
  FOR SELECT
  TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.view'));

CREATE OR REPLACE FUNCTION public.list_customer_payment_refund_history_v1(
  p_org uuid,
  p_payment_ids uuid[]
)
RETURNS TABLE (
  id uuid,
  payment_id uuid,
  amount numeric(18,2),
  status text,
  execution_status text,
  refund_method text,
  refund_reference text,
  reason text,
  requested_at timestamptz,
  execution_date date
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  PERFORM public.assert_org_access(p_org);
  IF NOT (
    public.has_org_permission(p_org, 'treasury.view')
    OR public.has_org_permission(p_org, 'payments.record')
  ) THEN
    RAISE EXCEPTION 'Accès non autorisé à l''historique des remboursements.';
  END IF;

  IF p_payment_ids IS NULL OR cardinality(p_payment_ids) = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT r.id, r.payment_id, r.amount, r.status, r.execution_status,
         r.refund_method, r.refund_reference, r.reason, r.requested_at,
         r.execution_date
  FROM public.customer_payment_refunds r
  WHERE r.organization_id = p_org
    AND r.payment_id = ANY(p_payment_ids)
  ORDER BY r.requested_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_customer_payment_refund_history_v1(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_customer_payment_refund_history_v1(uuid, uuid[]) TO authenticated;
