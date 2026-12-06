-- Currency safety contract for Malagasy Mobile Money and internal transfers.
DO $$
DECLARE
  v_transfer_oid oid;
  v_transfer_source text;
BEGIN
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
     OR position('Transfert entre devises differentes non pris en charge' in v_transfer_source) = 0 THEN
    RAISE EXCEPTION 'Internal transfer RPC must reject transfers between different currencies';
  END IF;

  IF NOT has_function_privilege('authenticated', v_transfer_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role lost access to the protected internal transfer RPC';
  END IF;
END;
$$;
