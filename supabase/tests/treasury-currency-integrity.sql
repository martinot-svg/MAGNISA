-- Currency safety contract for Malagasy Mobile Money and internal transfers.
DO $$
DECLARE
  v_transfer_oid oid;
  v_transfer_source text;
  v_confirm_oid oid;
  v_confirm_source text;
  v_account_oid oid;
  v_account_source text;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_supported_currency_check'
      AND convalidated
      AND pg_get_constraintdef(oid) ILIKE '%A-Z%'
      AND pg_get_constraintdef(oid) ILIKE '%{3}%'
  ) THEN
    RAISE EXCEPTION 'Financial accounts must retain any three-letter ISO currency code';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.financial_accounts'::regclass
      AND conname = 'financial_accounts_mobile_money_mga_only'
      AND convalidated
      AND pg_get_constraintdef(oid) ILIKE '%mobile_money%'
      AND pg_get_constraintdef(oid) ILIKE '%MGA%'
  ) THEN
    RAISE EXCEPTION 'Mobile Money financial accounts must have a validated MGA-only currency constraint';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='magnisa_internal_transfers'
      AND column_name='source_currency'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='magnisa_internal_transfers'
      AND column_name='destination_currency'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.magnisa_internal_transfers'::regclass
      AND conname='magnisa_internal_transfers_currency_snapshot_check'
      AND convalidated
  ) THEN
    RAISE EXCEPTION 'Pending internal transfers must retain validated matching currency snapshots';
  END IF;

  SELECT p.oid, p.prosrc
    INTO v_transfer_oid, v_transfer_source
  FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.magnisa_record_transfer_debit(uuid,uuid,uuid,date,numeric,numeric,numeric,text,uuid)');

  IF v_transfer_oid IS NULL THEN
    RAISE EXCEPTION 'magnisa_record_transfer_debit is missing';
  END IF;

  IF position('v_source_currency' in v_transfer_source) = 0
     OR position('v_destination_currency' in v_transfer_source) = 0
     OR position('v_source_currency <> v_destination_currency' in v_transfer_source) = 0
     OR position('source_currency, destination_currency' in v_transfer_source) = 0
     OR position('ORDER BY id' in v_transfer_source) = 0
     OR position('FOR UPDATE' in v_transfer_source) = 0
     OR position('Transfert entre devises differentes non pris en charge' in v_transfer_source) = 0 THEN
    RAISE EXCEPTION 'Internal transfer RPC must reject different currencies and persist both currency snapshots';
  END IF;

  IF NOT has_function_privilege('authenticated', v_transfer_oid, 'EXECUTE')
     OR has_function_privilege('anon', v_transfer_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role lost least-privilege access to the protected internal transfer RPC';
  END IF;

  SELECT p.oid,p.prosrc INTO v_confirm_oid,v_confirm_source
  FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.magnisa_confirm_transfer_credit(uuid,uuid,date,text)');

  IF v_confirm_oid IS NULL
     OR position('v_t.source_currency' in v_confirm_source)=0
     OR position('v_t.destination_currency' in v_confirm_source)=0
     OR position('v_source_currency<>v_t.source_currency' in v_confirm_source)=0
     OR position('v_destination_currency<>v_t.destination_currency' in v_confirm_source)=0 THEN
    RAISE EXCEPTION 'Transfer confirmation must reject currency changes after the source debit';
  END IF;


  SELECT p.oid,p.prosrc INTO v_account_oid,v_account_source
  FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.create_financial_account_detailed(uuid,text,text,jsonb)');

  IF v_account_oid IS NULL
     OR position('v_currency !~' in v_account_source)=0
     OR position('v_currency<>' || chr(39) || 'MGA' || chr(39) in v_account_source)=0 THEN
    RAISE EXCEPTION 'Account creation must accept ISO currency codes and restrict Malagasy Mobile Money to MGA';
  END IF;

  IF NOT has_function_privilege('authenticated',v_account_oid,'EXECUTE')
     OR has_function_privilege('anon',v_account_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'Financial account creation RPC grants violate least privilege';
  END IF;

  IF NOT has_function_privilege('authenticated',v_confirm_oid,'EXECUTE')
     OR has_function_privilege('anon',v_confirm_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'Transfer confirmation RPC grants violate least privilege';
  END IF;
END;
$$;
