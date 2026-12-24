-- Allow authorized users to edit the remitter on an existing receipt.
-- This updates only remitter_name on the linked payment and receipt; amount,
-- payment method, receipt number, and receipt identity remain unchanged.
CREATE OR REPLACE FUNCTION public.update_customer_payment_receipt_remitter_v1(
  p_org uuid,
  p_receipt uuid,
  p_remitter text
) RETURNS TABLE(receipt_id uuid, receipt_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_receipt public.customer_payment_receipts%rowtype;
  v_payment public.payments%rowtype;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'payments.record');
  IF p_remitter IS NULL OR char_length(btrim(p_remitter)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Le nom du remettant est obligatoire (120 caractères maximum)';
  END IF;

  SELECT * INTO v_receipt
  FROM public.customer_payment_receipts
  WHERE id = p_receipt AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reçu introuvable dans cette entreprise'; END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = v_receipt.payment_id AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paiement associé introuvable'; END IF;
  IF lower(coalesce(v_payment.status, 'confirmed')) IN ('cancelled','canceled','reversed','void') THEN
    RAISE EXCEPTION 'Impossible de modifier le remettant d’un paiement annulé ou contrepassé';
  END IF;

  UPDATE public.payments SET remitter_name = btrim(p_remitter)
  WHERE id = v_payment.id AND organization_id = p_org;
  UPDATE public.customer_payment_receipts
  SET remitter_name = btrim(p_remitter)
  WHERE id = v_receipt.id AND organization_id = p_org
  RETURNING * INTO v_receipt;

  RETURN QUERY SELECT v_receipt.id, v_receipt.receipt_number;
END;
$$;

ALTER FUNCTION public.update_customer_payment_receipt_remitter_v1(uuid,uuid,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_customer_payment_receipt_remitter_v1(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_customer_payment_receipt_remitter_v1(uuid,uuid,text) TO authenticated;
