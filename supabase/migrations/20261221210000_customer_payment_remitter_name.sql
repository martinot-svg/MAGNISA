-- Store the person who physically remitted a confirmed customer payment.
-- Nullable for historical payments; new payment entry validates and writes it.
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS remitter_name text
  CHECK (remitter_name IS NULL OR char_length(btrim(remitter_name)) BETWEEN 1 AND 120);

CREATE OR REPLACE FUNCTION public.set_customer_payment_remitter(
  p_org uuid,
  p_payment uuid,
  p_remitter text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_existing text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'payments.record');
  IF p_remitter IS NULL OR char_length(btrim(p_remitter)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Nom du remettant invalide';
  END IF;
  SELECT remitter_name INTO v_existing
  FROM public.payments
  WHERE id = p_payment AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paiement introuvable';
  END IF;
  IF v_existing IS NOT NULL AND v_existing <> btrim(p_remitter) THEN
    RAISE EXCEPTION 'Ce paiement est déjà associé à un autre remettant';
  END IF;
  UPDATE public.payments
  SET remitter_name = btrim(p_remitter)
  WHERE id = p_payment AND organization_id = p_org AND remitter_name IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.set_customer_payment_remitter(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_customer_payment_remitter(uuid, uuid, text) TO authenticated;
