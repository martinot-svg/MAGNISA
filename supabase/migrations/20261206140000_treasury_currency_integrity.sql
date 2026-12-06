-- MGA remains the organization's base currency and the only currency for
-- Malagasy Mobile Money wallets. Other ISO-4217 currencies remain supported.
-- Internal transfers require matching currencies until an audited FX workflow exists.

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.financial_accounts
    WHERE coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA') !~ '^[A-Z]{3}

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_supported_currency_check
      CHECK (
        coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA')
        ~ '^[A-Z]{3}
      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency ~ '^[A-Z]{3});
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency ~ '^[A-Z]{3});
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

  ) THEN
    RAISE EXCEPTION
      'Treasury currency migration stopped: an account has an invalid three-letter currency code';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_supported_currency_check
      CHECK (
        coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA')
        IN ('MGA', 'EUR', 'USD')
      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

  ) THEN
    RAISE EXCEPTION
      'Treasury currency migration stopped: an account has an invalid three-letter currency code';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_supported_currency_check
      CHECK (
        coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA')
        IN ('MGA', 'EUR', 'USD')
      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;
);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

  ) THEN
    RAISE EXCEPTION
      'Treasury currency migration stopped: an account has an invalid three-letter currency code';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_supported_currency_check
      CHECK (
        coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA')
        IN ('MGA', 'EUR', 'USD')
      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

  ) THEN
    RAISE EXCEPTION
      'Treasury currency migration stopped: an account has an invalid three-letter currency code';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_supported_currency_check
      CHECK (
        coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA')
        IN ('MGA', 'EUR', 'USD')
      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;
);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

  ) THEN
    RAISE EXCEPTION
      'Treasury currency migration stopped: an account has an invalid three-letter currency code';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_supported_currency_check
      CHECK (
        coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA')
        IN ('MGA', 'EUR', 'USD')
      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

  ) THEN
    RAISE EXCEPTION
      'Treasury currency migration stopped: an account has an invalid three-letter currency code';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_supported_currency_check
      CHECK (
        coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA')
        IN ('MGA', 'EUR', 'USD')
      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;
);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

  ) THEN
    RAISE EXCEPTION
      'Treasury currency migration stopped: an account has an invalid three-letter currency code';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_supported_currency_check
      CHECK (
        coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA')
        IN ('MGA', 'EUR', 'USD')
      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;

  ) THEN
    RAISE EXCEPTION
      'Treasury currency migration stopped: an account has an invalid three-letter currency code';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
  ) THEN
    ALTER TABLE public.financial_accounts
      ADD CONSTRAINT financial_accounts_supported_currency_check
      CHECK (
        coalesce(nullif(upper(btrim(details->>'currency')), ''), 'MGA')
        IN ('MGA', 'EUR', 'USD')
      ) NOT VALID;
  END IF;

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
  VALIDATE CONSTRAINT financial_accounts_supported_currency_check;

ALTER TABLE public.financial_accounts
  VALIDATE CONSTRAINT financial_accounts_mobile_money_mga_only;

-- A pending transfer cannot be safely backfilled because the account currency
-- may have changed since its debit. Stop rather than invent a historical currency.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.magnisa_internal_transfers WHERE status = 'in_transit'
  ) THEN
    RAISE EXCEPTION
      'Currency snapshot migration stopped: pending transfers require manual completion or review before deployment';
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  ADD COLUMN IF NOT EXISTS source_currency text,
  ADD COLUMN IF NOT EXISTS destination_currency text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_source_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_source_currency_check
      CHECK (source_currency IS NULL OR source_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_destination_currency_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_destination_currency_check
      CHECK (destination_currency IS NULL OR destination_currency IN ('MGA','EUR','USD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.magnisa_internal_transfers'::regclass
      AND conname = 'magnisa_internal_transfers_currency_snapshot_check'
  ) THEN
    ALTER TABLE public.magnisa_internal_transfers
      ADD CONSTRAINT magnisa_internal_transfers_currency_snapshot_check
      CHECK (
        status <> 'in_transit'
        OR (
          source_currency IS NOT NULL
          AND destination_currency IS NOT NULL
          AND source_currency = destination_currency
        )
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.magnisa_internal_transfers
  VALIDATE CONSTRAINT magnisa_internal_transfers_currency_snapshot_check;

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

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks
  -- and prevent either currency from changing between validation and debit.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (p_source, p_destination)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = p_source AND organization_id = p_org;

  IF NOT FOUND OR NOT v_source.is_active THEN
    RAISE EXCEPTION 'Compte source introuvable ou inactif';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = p_destination AND organization_id = p_org;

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
    transfer_date, source_debit, destination_credit, operator_fee, source_reference,
    source_currency, destination_currency
  )
  VALUES (
    p_org, p_source, p_destination, p_request_key,
    p_date, p_source_debit, p_destination_credit, p_fee, btrim(p_reference),
    v_source_currency, v_destination_currency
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

-- A transfer is credited only in the exact currencies recorded at debit time.
CREATE OR REPLACE FUNCTION public.magnisa_confirm_transfer_credit(
  p_org uuid,
  p_transfer uuid,
  p_date date,
  p_reference text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_t public.magnisa_internal_transfers%rowtype;
  v_source public.financial_accounts%rowtype;
  v_dest public.financial_accounts%rowtype;
  v_entry uuid;
  v_source_currency text;
  v_destination_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.transfer');

  SELECT * INTO v_t
  FROM public.magnisa_internal_transfers
  WHERE id = p_transfer AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert introuvable';
  END IF;

  IF v_t.status = 'completed' THEN
    IF v_t.destination_reference = btrim(p_reference) THEN
      RETURN v_t.id;
    END IF;
    RAISE EXCEPTION 'Transfert deja confirme avec une autre reference';
  END IF;

  IF p_date IS NULL OR p_date < v_t.transfer_date
     OR p_date > public.magnisa_business_date()
     OR nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Date ou reference de credit invalide';
  END IF;

  IF v_t.source_currency IS NULL OR v_t.destination_currency IS NULL THEN
    RAISE EXCEPTION 'Devise historique absente : ce transfert exige une verification manuelle';
  END IF;

  -- Lock both accounts in stable UUID order to avoid opposite-transfer deadlocks.
  PERFORM 1
  FROM public.financial_accounts
  WHERE organization_id = p_org
    AND id IN (v_t.source_account_id, v_t.destination_account_id)
  ORDER BY id
  FOR UPDATE;

  SELECT * INTO v_source
  FROM public.financial_accounts
  WHERE id = v_t.source_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte source introuvable';
  END IF;

  SELECT * INTO v_dest
  FROM public.financial_accounts
  WHERE id = v_t.destination_account_id AND organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Compte destination introuvable';
  END IF;

  v_source_currency := coalesce(nullif(upper(btrim(v_source.details->>'currency')), ''), 'MGA');
  v_destination_currency := coalesce(nullif(upper(btrim(v_dest.details->>'currency')), ''), 'MGA');

  IF v_source_currency <> v_t.source_currency
     OR v_destination_currency <> v_t.destination_currency
     OR v_source_currency <> v_destination_currency THEN
    RAISE EXCEPTION
      'La devise d’un compte a changé depuis le débit. Le crédit est bloqué pour éviter un transfert incohérent.';
  END IF;

  UPDATE public.financial_accounts
  SET balance = balance + v_t.destination_credit, updated_at = now()
  WHERE id = v_t.destination_account_id AND organization_id = p_org;

  INSERT INTO public.financial_transactions(
    organization_id, financial_account_id, transaction_date, amount, kind,
    source_type, source_id, reference, description
  )
  VALUES (
    p_org, v_t.destination_account_id, p_date, v_t.destination_credit,
    'transfer_in', 'internal_transfer', v_t.id, btrim(p_reference),
    'Credit du transfert interne confirme'
  );

  INSERT INTO public.journal_entries(
    organization_id, entry_date, reference, description, source_type, source_id,
    total_debit, total_credit, status
  )
  VALUES (
    p_org, p_date, btrim(p_reference), 'Credit destinataire confirme - sortie du transit',
    'internal_transfer_credit', v_t.id, v_t.destination_credit, v_t.destination_credit, 'posted'
  )
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_entry_lines(
    organization_id, journal_entry_id, account_key, account_label, debit, credit, financial_account_id
  )
  VALUES
    (p_org, v_entry, 'TREASURY:' || v_t.destination_account_id::text, v_dest.name, v_t.destination_credit, 0, v_t.destination_account_id),
    (p_org, v_entry, 'TRANSIT:' || v_t.id::text, 'Fonds en transit', 0, v_t.destination_credit, null);

  UPDATE public.magnisa_internal_transfers
  SET status = 'completed',
      received_date = p_date,
      destination_reference = btrim(p_reference),
      completed_at = now()
  WHERE id = v_t.id AND organization_id = p_org;

  RETURN v_t.id;
END;
$function$;

ALTER FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid) TO authenticated;

ALTER FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_confirm_transfer_credit(uuid,uuid,date,text) TO authenticated;
