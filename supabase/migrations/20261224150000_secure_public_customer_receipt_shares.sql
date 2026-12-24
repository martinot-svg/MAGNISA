-- Public receipt sharing is token-scoped, read-only, expiring and revocable.
CREATE TABLE IF NOT EXISTS public.customer_payment_receipt_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  receipt_id uuid NOT NULL REFERENCES public.customer_payment_receipts(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_payment_receipt_shares_receipt_idx
  ON public.customer_payment_receipt_shares (organization_id, receipt_id, created_at DESC);
ALTER TABLE public.customer_payment_receipt_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_payment_receipt_shares FROM PUBLIC, anon, authenticated;

-- Only the server-side route may create a link, after checking the user's
-- treasury and document-export permissions (including individual overrides).
CREATE OR REPLACE FUNCTION public.create_customer_payment_receipt_share_v1(
  p_org uuid, p_receipt uuid, p_token_hash text, p_expires_at timestamptz, p_created_by uuid
) RETURNS TABLE(share_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE v_receipt public.customer_payment_receipts%rowtype; v_payment public.payments%rowtype;
BEGIN
  IF p_created_by IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.organization_id = p_org AND m.user_id = p_created_by AND m.status = 'active'
  ) THEN RAISE EXCEPTION 'Utilisateur non membre de cette entreprise'; END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Jeton de partage invalide';
  END IF;
  IF p_expires_at <= now() OR p_expires_at > now() + interval '30 days' THEN
    RAISE EXCEPTION 'La durée du lien doit être comprise entre maintenant et 30 jours';
  END IF;
  SELECT * INTO v_receipt FROM public.customer_payment_receipts
    WHERE id = p_receipt AND organization_id = p_org;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reçu introuvable dans cette entreprise'; END IF;
  SELECT * INTO v_payment FROM public.payments
    WHERE id = v_receipt.payment_id AND organization_id = p_org;
  IF NOT FOUND OR lower(coalesce(v_payment.status, 'confirmed')) IN ('cancelled','canceled','reversed','void') THEN
    RAISE EXCEPTION 'Ce paiement ne peut pas être partagé';
  END IF;
  INSERT INTO public.customer_payment_receipt_shares(organization_id, receipt_id, token_hash, expires_at, created_by)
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
    AND lower(coalesce(p.status, 'confirmed')) NOT IN ('cancelled','canceled','reversed','void')
  LIMIT 1;
$$;
ALTER FUNCTION public.resolve_customer_payment_receipt_share_v1(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.resolve_customer_payment_receipt_share_v1(text) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_customer_payment_receipt_share_v1(text) TO anon;

CREATE OR REPLACE FUNCTION public.revoke_customer_payment_receipt_share_v1(p_org uuid, p_share uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.view');
  UPDATE public.customer_payment_receipt_shares
    SET revoked_at = coalesce(revoked_at, now())
    WHERE id = p_share AND organization_id = p_org;
  RETURN FOUND;
END;
$$;
ALTER FUNCTION public.revoke_customer_payment_receipt_share_v1(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.revoke_customer_payment_receipt_share_v1(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_customer_payment_receipt_share_v1(uuid,uuid) TO authenticated;
