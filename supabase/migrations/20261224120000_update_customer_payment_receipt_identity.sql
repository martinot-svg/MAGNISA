-- Keep remitter identity corrections in the customer-payments workflow.
-- CIN is optional; update the linked payment and existing receipt atomically.
CREATE OR REPLACE FUNCTION public.update_customer_payment_receipt_identity_v1(
  p_org uuid, p_receipt uuid, p_remitter text, p_remitter_cin text DEFAULT NULL
) RETURNS TABLE(receipt_id uuid, receipt_number text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_receipt public.customer_payment_receipts%rowtype;
  v_payment public.payments%rowtype;
  v_details jsonb;
  v_cin text := nullif(btrim(p_remitter_cin), '');
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'payments.record');
  IF p_remitter IS NULL OR char_length(btrim(p_remitter)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Le nom du remettant est obligatoire (120 caractères maximum)';
  END IF;
  IF v_cin IS NOT NULL AND char_length(v_cin) > 40 THEN
    RAISE EXCEPTION 'Le numéro CIN ne peut pas dépasser 40 caractères';
  END IF;
  SELECT * INTO v_receipt FROM public.customer_payment_receipts
    WHERE id = p_receipt AND organization_id = p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reçu introuvable dans cette entreprise'; END IF;
  SELECT * INTO v_payment FROM public.payments
    WHERE id = v_receipt.payment_id AND organization_id = p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paiement associé introuvable'; END IF;
  IF lower(coalesce(v_payment.status, 'confirmed')) IN ('cancelled','canceled','reversed','void') THEN
    RAISE EXCEPTION 'Impossible de modifier l’identité du remettant d’un paiement annulé ou contrepassé';
  END IF;
  v_details := coalesce(v_payment.payment_details, '{}'::jsonb);
  IF v_cin IS NULL THEN
    v_details := v_details - 'remitter_cin';
  ELSE
    v_details := jsonb_set(v_details, '{remitter_cin}', to_jsonb(v_cin), true);
  END IF;
  UPDATE public.payments SET remitter_name = btrim(p_remitter), payment_details = v_details
    WHERE id = v_payment.id AND organization_id = p_org;
  UPDATE public.customer_payment_receipts SET remitter_name = btrim(p_remitter), payment_details = v_details
    WHERE id = v_receipt.id AND organization_id = p_org RETURNING * INTO v_receipt;
  RETURN QUERY SELECT v_receipt.id, v_receipt.receipt_number;
END;
$$;
ALTER FUNCTION public.update_customer_payment_receipt_identity_v1(uuid,uuid,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_customer_payment_receipt_identity_v1(uuid,uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_customer_payment_receipt_identity_v1(uuid,uuid,text,text) TO authenticated;
