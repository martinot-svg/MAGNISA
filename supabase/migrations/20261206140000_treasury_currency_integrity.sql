-- Preserve MGA as the only currency for Malagasy Mobile Money wallets.
-- Internal account-to-account transfers are limited to matching currencies until
-- a documented FX rate, conversion fee and currency audit trail are available.

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.financial_accounts
    WHERE type = 'mobile_money'
      AND coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA') <> 'MGA'
  ) THEN
    RAISE EXCEPTION
      'Treasury currency migration stopped: a Mobile Money account is not denominated in MGA and requires manual review';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_mobile_money_mga_only'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_mobile_money_mga_only
      CHECK (
        type <> 'mobile_money'
        OR coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA') = 'MGA'
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

CREATE OR REPLACE FUNCTION public.magnisa_record_transfer_debit(
  p_org uuid,
  p_source uuid,
  p_destination uuid,
  p_date date,
  p_source_debit numeric,
  p_destination_credit numeric,
  p_fee numeric,
  p_reference text,
  p_request_key uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  IF p_source = p_destination OR p_source IS NULL OR p_destination IS NULL THEN
    RAISE EXCEPTION 'Comptes source et destination distincts requis';
  END IF;

  IF p_date IS NULL OR p_date > public.magnisa_business_date() THEN
    RAISE EXCEPTION 'Date de debit invalide';
  END IF;

  IF p_source_debit IS NULL OR p_destination_credit IS NULL OR p_fee IS NULL
     OR p_source_debit <= 0 OR p_destination_credit <= 0 OR p_fee < 0
     OR round(p_source_debit, 2) <> p_source_debit
     OR round(p_destination_credit, 2) <> p_destination_credit
     OR round(p_fee, 2) <> p_fee
     OR p_source_debit <> p_destination_credit + p_fee THEN
    RAISE EXCEPTION 'Montants incoherents : debit = credit attendu + frais';
  END IF;

  IF nullif(btrim(p_reference), '') IS NULL OR p_request_key IS NULL THEN
    RAISE EXCEPTION 'Reference reelle et identifiant requis';
  END IF;

  SELECT id INTO v_id
  FROM public.magnisa_internal_transfers
  WHERE organization_id = p_org
    AND request_key = p_request_key;

  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.magnisa_internal_transfers
      WHERE id = v_id
        AND source_account_id = p_source
        AND destination_account_id = p_destination
        AND source_debit = p_source_debit
        AND destination_credit = p_destination_credit
        AND operator_fee = p_fee
        AND source_reference = btrim(p_reference)
    ) THEN
      RAISE EXCEPTION 'Cle de repetition deja utilisee pour une autre transaction';
    END IF;
    RETURN v_id;
  END IF;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source
    AND organization_id = p_org
  FOR UPDATE;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination
    AND organization_id = p_org;

  IF NOT FOUND OR NOT v_dest.is_active THEN
    RAISE EXCEPTION 'Compte destinataire introuvable ou inactif';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'Transfert entre devises differentes non pris en charge. Une operation de change documentee est necessaire.';
  END IF;

  IF v_source.balance < p_source_debit THEN
    RAISE EXCEPTION 'Solde insuffisant';
  END IF;

  INSERT INTO public.magnisa_internal_transfers(
    organization_id, source_account_id, destination_account_id, request_key,
    transfer_date, source_debit, destination_credit, operator_fee, source_reference
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference)
  )
  RETURNING id INTO v_id;

  UPDATE public.financial_accounts
  SET balance = balance - p_source_debit, updated_at = now()
  WHERE id = p_source AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, p_source, p_date, -p_destination_credit, 'transfer_out',
    'internal_transfer', v_id, btrim(p_reference), 'Transfert en transit vers ' || v_dest.name
  );

  IF p_fee > 0 THEN
    INSERT INTO public.financial_transactions(
      organization_id, financial_account_id, transaction_date, amount, kind,
      source_type, source_id, reference, description
    )
    VALUES (
      p_org, p_source, p_date, -p_fee, 'expense',
      'operator_fee', v_id, btrim(p_reference), 'Frais reels de transfert vers ' || v_dest.name
    );
  END IF;

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Debit source confirme - fonds en transit',
    'internal_transfer_debit', v_id, p_source_debit, p_source_debit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TRANSIT:' || v_id::text, 'Fonds en transit', p_destination_credit, 0, null),
    (p_org, v_entry, 'TREASURY:' || p_source::text, v_source.name, 0, p_source_debit, p_source);

  IF p_fee > 0 THEN
    INSERT INTO public.journal_entry_lines(
      organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
    )
    VALUES (p_org, v_entry, 'TRANSFER_FEES', 'Frais de transfert reels', p_fee, 0, null);
  END IF;

  RETURN v_id;
END;
$function$;
