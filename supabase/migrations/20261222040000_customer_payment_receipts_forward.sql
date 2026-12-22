-- Forward-only production migration for required payment remitter and atomic REC receipts.
-- Supersedes local replay timestamps 20261221210000 and 20261221223000,
-- which are older than the verified production ledger head 20261222033324.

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


-- MAGNISA customer receipts: independent entity, REC numbering and atomic payment capture.
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.customer_payment_receipt_sequences (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  receipt_year integer NOT NULL CHECK (receipt_year BETWEEN 2000 AND 9999),
  next_value bigint NOT NULL DEFAULT 1 CHECK (next_value > 0),
  PRIMARY KEY (organization_id, receipt_year)
);
REVOKE ALL ON private.customer_payment_receipt_sequences FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS payment_details jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Cash payments keep a payment reference from the payment sequence. REC is reserved
-- exclusively for the independent official customer-payment receipt entity below.
CREATE OR REPLACE FUNCTION public.record_invoice_payment(
  p_org uuid, p_invoice uuid, p_account uuid, p_amount numeric, p_paid_at date,
  p_method text, p_reference text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  i public.invoices%rowtype;
  a public.financial_accounts%rowtype;
  v_payment uuid;
  v_entry uuid;
  v_new_paid numeric;
  v_balance numeric;
  v_status text;
  v_number text;
  v_reference text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'payments.record');
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Montant invalide'; END IF;
  IF p_paid_at IS NULL THEN RAISE EXCEPTION 'Date de paiement obligatoire'; END IF;
  IF p_method NOT IN ('bank_transfer','cash','mobile_money','cheque','card','other') THEN
    RAISE EXCEPTION 'Mode de paiement invalide';
  END IF;

  SELECT * INTO i FROM public.invoices
  WHERE id = p_invoice AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Facture introuvable'; END IF;
  IF i.status IN ('draft','cancelled') THEN RAISE EXCEPTION 'Paiement impossible sur cette facture'; END IF;
  IF p_amount > i.balance_due THEN RAISE EXCEPTION 'Le paiement dépasse le solde restant'; END IF;

  SELECT * INTO a FROM public.financial_accounts
  WHERE id = p_account AND organization_id = p_org AND is_active
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Compte financier invalide'; END IF;
  IF p_method = 'cheque' AND a.type <> 'cheque_clearing' THEN
    RAISE EXCEPTION 'Un chèque reçu doit aller dans Chèques à encaisser';
  END IF;
  IF p_method = 'cash' AND a.type <> 'cash' THEN
    RAISE EXCEPTION 'Un paiement en espèces doit aller dans un compte Caisse';
  END IF;

  v_number := public.next_document_number(p_org, 'payment');
  v_reference := CASE
    WHEN p_method = 'cash' THEN v_number
    ELSE coalesce(nullif(trim(p_reference), ''), v_number)
  END;

  INSERT INTO public.payments(
    organization_id, invoice_id, customer_id, financial_account_id,
    reference, amount, method, status, paid_at, created_by
  )
  VALUES (
    p_org, i.id, i.customer_id, a.id, v_reference,
    p_amount, p_method, 'confirmed', p_paid_at, auth.uid()
  )
  RETURNING id INTO v_payment;

  UPDATE public.financial_accounts
  SET balance = balance + p_amount, updated_at = now()
  WHERE id = a.id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount,
    kind, source_type, source_id, reference, description
  )
  VALUES (
    p_org, a.id, p_paid_at, p_amount, 'customer_payment',
    'payment', v_payment, v_reference, 'Paiement facture ' || i.number
  );

  v_new_paid := i.paid_amount + p_amount;
  v_balance := i.total - v_new_paid;
  v_status := CASE
    WHEN v_balance = 0 THEN 'paid'
    WHEN i.due_date IS NOT NULL AND i.due_date < public.magnisa_business_date() THEN 'overdue'
    ELSE 'partially_paid'
  END;
  UPDATE public.invoices
  SET paid_amount = v_new_paid, balance_due = v_balance, status = v_status, updated_at = now()
  WHERE id = i.id AND organization_id = p_org;

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type,
    source_id, total_debit, total_credit
  )
  VALUES (
    p_org, p_paid_at, v_reference, 'Encaissement ' || i.number,
    'payment', v_payment, p_amount, p_amount
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label,
    debit, credit, financial_account_id, customer_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || a.id::text, a.name, p_amount, 0, a.id, i.customer_id),
    (p_org, v_entry, 'AR', 'Créances clients', 0, p_amount, NULL, i.customer_id);

  PERFORM public.audit_event(
    p_org, 'payment.recorded', 'payment', v_payment, NULL,
    jsonb_build_object('invoice_id', i.id, 'amount', p_amount, 'account_id', a.id, 'reference', v_reference)
  );
  RETURN v_payment;
END;
$function$;

ALTER FUNCTION public.record_invoice_payment(uuid,uuid,uuid,numeric,date,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_invoice_payment(uuid,uuid,uuid,numeric,date,text,text) FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.customer_payment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  receipt_number text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  remitter_name text,
  payment_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  CONSTRAINT customer_payment_receipts_number_format CHECK (receipt_number ~ '^REC-[0-9]{4}-[0-9]{5,}$'),
  CONSTRAINT customer_payment_receipts_remitter_check CHECK (remitter_name IS NULL OR char_length(btrim(remitter_name)) BETWEEN 1 AND 120),
  CONSTRAINT customer_payment_receipts_org_number_unique UNIQUE (organization_id, receipt_number),
  CONSTRAINT customer_payment_receipts_payment_unique UNIQUE (organization_id, payment_id)
);
CREATE INDEX IF NOT EXISTS customer_payment_receipts_org_issued_idx
  ON public.customer_payment_receipts (organization_id, issued_at DESC, id DESC);
ALTER TABLE public.customer_payment_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_payment_receipts FROM PUBLIC, anon;
GRANT SELECT ON public.customer_payment_receipts TO authenticated;
DROP POLICY IF EXISTS customer_payment_receipts_select ON public.customer_payment_receipts;
CREATE POLICY customer_payment_receipts_select ON public.customer_payment_receipts
  FOR SELECT TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.view'));

CREATE OR REPLACE FUNCTION private.next_customer_payment_receipt_number(p_org uuid, p_year integer)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE v_sequence bigint;
BEGIN
  IF p_year < 2000 OR p_year > 9999 THEN RAISE EXCEPTION 'Année de reçu invalide'; END IF;
  INSERT INTO private.customer_payment_receipt_sequences(organization_id, receipt_year, next_value)
  VALUES (p_org, p_year, 2)
  ON CONFLICT (organization_id, receipt_year)
  DO UPDATE SET next_value = private.customer_payment_receipt_sequences.next_value + 1
  RETURNING next_value - 1 INTO v_sequence;
  RETURN 'REC-' || p_year::text || '-' || lpad(v_sequence::text, 5, '0');
END;
$$;
ALTER FUNCTION private.next_customer_payment_receipt_number(uuid, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.next_customer_payment_receipt_number(uuid, integer) FROM PUBLIC, anon, authenticated;

-- Preserve legacy cash receipt numbers by starting the new sequence after every REC reference already in payments.
INSERT INTO private.customer_payment_receipt_sequences(organization_id, receipt_year, next_value)
SELECT p.organization_id,
       (regexp_match(p.reference, '^REC-([0-9]{4})-[0-9]{5,}$'))[1]::integer,
       max((regexp_match(p.reference, '^REC-[0-9]{4}-([0-9]{5,})$'))[1]::bigint) + 1
FROM public.payments p
WHERE p.reference ~ '^REC-[0-9]{4}-[0-9]{5,}$'
GROUP BY p.organization_id, (regexp_match(p.reference, '^REC-([0-9]{4})-[0-9]{5,}$'))[1]::integer
ON CONFLICT (organization_id, receipt_year)
DO UPDATE SET next_value = greatest(
  private.customer_payment_receipt_sequences.next_value,
  EXCLUDED.next_value
);

-- Backfill a permanent receipt entity for all historical non-reversed payments.
DO $$
DECLARE v_payment record; v_number text; v_year integer;
BEGIN
  FOR v_payment IN
    SELECT p.id, p.organization_id, p.paid_at, p.remitter_name, p.payment_details
    FROM public.payments p
    WHERE lower(coalesce(p.status, 'confirmed')) NOT IN ('cancelled','canceled','reversed','void')
      AND NOT EXISTS (
        SELECT 1 FROM public.customer_payment_receipts r
        WHERE r.organization_id = p.organization_id AND r.payment_id = p.id
      )
    ORDER BY p.organization_id, p.paid_at, p.id
  LOOP
    v_year := extract(year FROM v_payment.paid_at)::integer;
    v_number := private.next_customer_payment_receipt_number(v_payment.organization_id, v_year);
    INSERT INTO public.customer_payment_receipts(
      organization_id, payment_id, receipt_number, remitter_name, payment_details
    ) VALUES (
      v_payment.organization_id, v_payment.id, v_number,
      v_payment.remitter_name, coalesce(v_payment.payment_details, '{}'::jsonb)
    ) ON CONFLICT (organization_id, payment_id) DO NOTHING;
  END LOOP;
END;
$$;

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
  IF jsonb_typeof(v_details) <> 'object' THEN RAISE EXCEPTION 'Détails du paiement invalides'; END IF;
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
      SELECT 1 FROM public.financial_accounts a
      WHERE a.id = p_account AND a.organization_id = p_org AND a.is_active AND a.type = 'bank'
    ) THEN RAISE EXCEPTION 'Le compte bancaire de l’entreprise sélectionné est invalide'; END IF;
  END IF;

  v_payment_id := public.record_customer_payment_with_fee_v3(
    p_org, p_invoice, p_account, p_amount, p_paid_at, p_method,
    p_reference, p_request_key, p_mobile_operator, p_fee_amount, p_fee_bearer
  );

  SELECT * INTO STRICT v_payment
  FROM public.payments
  WHERE id = v_payment_id AND organization_id = p_org
  FOR UPDATE;

  IF v_payment.remitter_name IS NOT NULL AND v_payment.remitter_name <> btrim(p_remitter) THEN
    RAISE EXCEPTION 'Cette clé de paiement est déjà associée à un autre remettant';
  END IF;
  IF coalesce(v_payment.payment_details, '{}'::jsonb) NOT IN ('{}'::jsonb, v_details) THEN
    RAISE EXCEPTION 'Cette clé de paiement est déjà associée à d’autres détails de règlement';
  END IF;

  UPDATE public.payments
  SET remitter_name = btrim(p_remitter), payment_details = v_details
  WHERE id = v_payment_id AND organization_id = p_org;

  SELECT * INTO v_receipt
  FROM public.customer_payment_receipts
  WHERE organization_id = p_org AND payment_id = v_payment_id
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
    IF v_receipt.remitter_name IS NOT NULL AND v_receipt.remitter_name <> btrim(p_remitter) THEN
      RAISE EXCEPTION 'Le reçu existant est associé à un autre remettant';
    END IF;
    UPDATE public.customer_payment_receipts
    SET remitter_name = btrim(p_remitter), payment_details = v_details
    WHERE id = v_receipt.id
    RETURNING * INTO v_receipt;
  END IF;

  RETURN QUERY SELECT v_payment_id, v_receipt.id, v_receipt.receipt_number;
END;
$$;
ALTER FUNCTION public.record_customer_payment_with_receipt_v1(uuid,uuid,uuid,numeric,date,text,text,uuid,text,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_customer_payment_with_receipt_v1(uuid,uuid,uuid,numeric,date,text,text,uuid,text,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_customer_payment_with_receipt_v1(uuid,uuid,uuid,numeric,date,text,text,uuid,text,numeric,text,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.ensure_customer_payment_receipt_v1(
  p_org uuid, p_payment uuid, p_remitter text
) RETURNS TABLE(receipt_id uuid, receipt_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE v_payment public.payments%rowtype; v_receipt public.customer_payment_receipts%rowtype;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'payments.record');
  IF p_remitter IS NULL OR char_length(btrim(p_remitter)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Le nom du remettant est obligatoire (120 caractères maximum)';
  END IF;
  SELECT * INTO v_payment FROM public.payments
  WHERE id = p_payment AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paiement introuvable dans cette entreprise'; END IF;
  IF lower(coalesce(v_payment.status, 'confirmed')) IN ('cancelled','canceled','reversed','void') THEN
    RAISE EXCEPTION 'Un paiement annulé ou contrepassé ne peut pas produire un reçu';
  END IF;
  IF v_payment.remitter_name IS NOT NULL AND v_payment.remitter_name <> btrim(p_remitter) THEN
    RAISE EXCEPTION 'Ce paiement est déjà associé à un autre remettant';
  END IF;
  UPDATE public.payments SET remitter_name = btrim(p_remitter)
  WHERE id = p_payment AND organization_id = p_org;
  SELECT * INTO v_receipt FROM public.customer_payment_receipts
  WHERE organization_id = p_org AND payment_id = p_payment FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.customer_payment_receipts(
      organization_id, payment_id, receipt_number, remitter_name, payment_details, created_by
    ) VALUES (
      p_org, p_payment,
      private.next_customer_payment_receipt_number(p_org, extract(year FROM v_payment.paid_at)::integer),
      btrim(p_remitter), coalesce(v_payment.payment_details, '{}'::jsonb), auth.uid()
    ) RETURNING * INTO v_receipt;
  ELSE
    IF v_receipt.remitter_name IS NOT NULL AND v_receipt.remitter_name <> btrim(p_remitter) THEN
      RAISE EXCEPTION 'Le reçu officiel est déjà associé à un autre remettant';
    END IF;
    UPDATE public.customer_payment_receipts SET remitter_name = btrim(p_remitter)
    WHERE id = v_receipt.id RETURNING * INTO v_receipt;
  END IF;
  RETURN QUERY SELECT v_receipt.id, v_receipt.receipt_number;
END;
$$;
ALTER FUNCTION public.ensure_customer_payment_receipt_v1(uuid,uuid,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.ensure_customer_payment_receipt_v1(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_customer_payment_receipt_v1(uuid,uuid,text) TO authenticated;
