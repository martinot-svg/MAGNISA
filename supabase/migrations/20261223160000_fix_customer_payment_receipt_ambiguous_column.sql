-- Forward-only repair for the production payment RPC ambiguity.
-- RETURNS TABLE exposes an OUT variable named payment_id. Qualify the column
-- in customer_payment_receipts to prevent PL/pgSQL from treating it as ambiguous.

CREATE OR REPLACE FUNCTION public.record_customer_payment_with_receipt_v1(
  p_org uuid,
  p_invoice uuid,
  p_account uuid,
  p_amount numeric,
  p_paid_at date,
  p_method text,
  p_reference text,
  p_request_key uuid,
  p_mobile_operator text,
  p_fee_amount numeric,
  p_fee_bearer text,
  p_remitter text,
  p_payment_details jsonb DEFAULT '{}'::jsonb
) RETURNS TABLE(payment_id uuid, receipt_id uuid, receipt_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_payment_id uuid;
  v_payment public.payments%rowtype;
  v_receipt public.customer_payment_receipts%rowtype;
  v_details jsonb := coalesce(p_payment_details, '{}'::jsonb);
  v_year integer;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'payments.record');

  IF p_remitter IS NULL OR char_length(btrim(p_remitter)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Le nom du remettant est obligatoire (120 caractères maximum)';
  END IF;
  IF jsonb_typeof(v_details) <> 'object' THEN
    RAISE EXCEPTION 'Détails du paiement invalides';
  END IF;

  IF p_method = 'mobile_money' THEN
    IF nullif(btrim(v_details->>'mobile_sender'), '') IS NULL
       OR nullif(btrim(v_details->>'mobile_destination'), '') IS NULL THEN
      RAISE EXCEPTION 'Les numéros de l’expéditeur et du destinataire Mobile Money sont obligatoires';
    END IF;
  ELSIF p_method = 'bank_transfer' THEN
    IF nullif(btrim(v_details->>'client_bank_account'), '') IS NULL
       OR nullif(btrim(v_details->>'bank_reference'), '') IS NULL
       OR v_details->>'company_bank_account_id' IS DISTINCT FROM p_account::text
       OR nullif(btrim(v_details->>'company_bank_account'), '') IS NULL THEN
      RAISE EXCEPTION 'Le compte du client, le compte bancaire de l’entreprise et la référence bancaire sont obligatoires';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM public.financial_accounts AS account
      WHERE account.id = p_account
        AND account.organization_id = p_org
        AND account.is_active
        AND account.type = 'bank'
    ) THEN
      RAISE EXCEPTION 'Le compte bancaire de l’entreprise sélectionné est invalide';
    END IF;
  END IF;

  v_payment_id := public.record_customer_payment_with_fee_v3(
    p_org, p_invoice, p_account, p_amount, p_paid_at, p_method,
    p_reference, p_request_key, p_mobile_operator, p_fee_amount, p_fee_bearer
  );

  SELECT *
  INTO STRICT v_payment
  FROM public.payments AS payment
  WHERE payment.id = v_payment_id
    AND payment.organization_id = p_org
  FOR UPDATE;

  IF v_payment.remitter_name IS NOT NULL
     AND v_payment.remitter_name <> btrim(p_remitter) THEN
    RAISE EXCEPTION 'Cette clé de paiement est déjà associée à un autre remettant';
  END IF;
  IF coalesce(v_payment.payment_details, '{}'::jsonb) NOT IN ('{}'::jsonb, v_details) THEN
    RAISE EXCEPTION 'Cette clé de paiement est déjà associée à d’autres détails de règlement';
  END IF;

  UPDATE public.payments AS payment
  SET remitter_name = btrim(p_remitter),
      payment_details = v_details
  WHERE payment.id = v_payment_id
    AND payment.organization_id = p_org;

  SELECT receipt.*
  INTO v_receipt
  FROM public.customer_payment_receipts AS receipt
  WHERE receipt.organization_id = p_org
    AND receipt.payment_id = v_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    v_year := extract(year FROM p_paid_at)::integer;
    INSERT INTO public.customer_payment_receipts(
      organization_id, payment_id, receipt_number, remitter_name, payment_details, created_by
    ) VALUES (
      p_org, v_payment_id,
      private.next_customer_payment_receipt_number(p_org, v_year),
      btrim(p_remitter), v_details, auth.uid()
    )
    RETURNING * INTO v_receipt;
  ELSE
    IF v_receipt.remitter_name IS NOT NULL
       AND v_receipt.remitter_name <> btrim(p_remitter) THEN
      RAISE EXCEPTION 'Le reçu existant est associé à un autre remettant';
    END IF;
    UPDATE public.customer_payment_receipts AS receipt
    SET remitter_name = btrim(p_remitter),
        payment_details = v_details
    WHERE receipt.id = v_receipt.id
    RETURNING receipt.* INTO v_receipt;
  END IF;

  RETURN QUERY SELECT v_payment_id, v_receipt.id, v_receipt.receipt_number;
END;
$$;

ALTER FUNCTION public.record_customer_payment_with_receipt_v1(
  uuid, uuid, uuid, numeric, date, text, text, uuid, text, numeric, text, text, jsonb
) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.record_customer_payment_with_receipt_v1(
  uuid, uuid, uuid, numeric, date, text, text, uuid, text, numeric, text, text, jsonb
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.record_customer_payment_with_receipt_v1(
  uuid, uuid, uuid, numeric, date, text, text, uuid, text, numeric, text, text, jsonb
) TO authenticated;
