-- Only confirmed or reconciled payments may have a publicly verifiable receipt.
-- Pending verification payments are not recognized as collected funds.
CREATE OR REPLACE FUNCTION public.create_customer_payment_receipt_share_v1(
  p_org uuid, p_receipt uuid, p_token_hash text, p_expires_at timestamptz, p_created_by uuid
) RETURNS TABLE(share_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_receipt public.customer_payment_receipts%rowtype;
  v_payment public.payments%rowtype;
BEGIN
  IF p_created_by IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.organization_id = p_org AND m.user_id = p_created_by AND m.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Utilisateur non membre de cette entreprise';
  END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Jeton de partage invalide';
  END IF;
  IF p_expires_at <= now() OR p_expires_at > now() + interval '30 days' THEN
    RAISE EXCEPTION 'La durée du lien doit être comprise entre maintenant et 30 jours';
  END IF;
  SELECT * INTO v_receipt FROM public.customer_payment_receipts
  WHERE id = p_receipt AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reçu introuvable dans cette entreprise';
  END IF;
  SELECT * INTO v_payment FROM public.payments
  WHERE id = v_receipt.payment_id AND organization_id = p_org;
  IF NOT FOUND OR v_payment.status NOT IN ('confirmed', 'reconciled') THEN
    RAISE EXCEPTION 'Seuls les paiements confirmés ou rapprochés peuvent être partagés';
  END IF;
  INSERT INTO public.customer_payment_receipt_shares(
    organization_id, receipt_id, token_hash, expires_at, created_by
  )
  VALUES (p_org, p_receipt, p_token_hash, p_expires_at, p_created_by)
  RETURNING id, customer_payment_receipt_shares.expires_at INTO share_id, expires_at;
  RETURN NEXT;
END;
$$;
ALTER FUNCTION public.create_customer_payment_receipt_share_v1(uuid,uuid,text,timestamptz,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_customer_payment_receipt_share_v1(uuid,uuid,text,timestamptz,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_payment_receipt_share_v1(uuid,uuid,text,timestamptz,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.resolve_customer_payment_receipt_share_v1(p_token_hash text)
RETURNS TABLE(receipt_id uuid, organization_id uuid, payment_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT r.id, s.organization_id, r.payment_id
  FROM public.customer_payment_receipt_shares s
  JOIN public.customer_payment_receipts r
    ON r.id = s.receipt_id AND r.organization_id = s.organization_id
  JOIN public.payments p
    ON p.id = r.payment_id AND p.organization_id = s.organization_id
  WHERE s.token_hash = p_token_hash
    AND s.revoked_at IS NULL
    AND s.expires_at > now()
    AND p.status IN ('confirmed', 'reconciled')
  LIMIT 1;
$$;
ALTER FUNCTION public.resolve_customer_payment_receipt_share_v1(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.resolve_customer_payment_receipt_share_v1(text) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_customer_payment_receipt_share_v1(text) TO anon;
