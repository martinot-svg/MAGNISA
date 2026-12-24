DO $contract$
DECLARE
  v_definition text;
  v_rls boolean;
  v_unique_payment boolean;
  v_unique_number boolean;
  v_snapshot_column boolean;
  v_snapshot_trigger boolean;
BEGIN
  IF to_regclass('public.customer_payment_receipts') IS NULL
     OR to_regclass('private.customer_payment_receipt_sequences') IS NULL THEN
    RAISE EXCEPTION 'Independent customer receipt entity and sequence must exist';
  END IF;

  SELECT relrowsecurity INTO v_rls
  FROM pg_class WHERE oid = 'public.customer_payment_receipts'::regclass;
  IF NOT coalesce(v_rls, false) THEN
    RAISE EXCEPTION 'Customer receipts must have row-level security enabled';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.customer_payment_receipts'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%organization_id, payment_id%'
  ) INTO v_unique_payment;
  SELECT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.customer_payment_receipts'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%organization_id, receipt_number%'
  ) INTO v_unique_number;
  IF NOT v_unique_payment OR NOT v_unique_number THEN
    RAISE EXCEPTION 'Receipt uniqueness must be enforced per organization and per payment';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'customer_payment_receipts'
      AND column_name = 'remaining_balance_at_issue' AND is_nullable = 'NO'
  ) INTO v_snapshot_column;
  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.customer_payment_receipts'::regclass
      AND tgname = 'customer_payment_receipt_balance_snapshot'
      AND NOT tgisinternal
  ) INTO v_snapshot_trigger;
  IF NOT v_snapshot_column OR NOT v_snapshot_trigger THEN
    RAISE EXCEPTION 'Official receipts must preserve an immutable balance snapshot at issuance';
  END IF;


  SELECT pg_get_functiondef(
    'public.record_invoice_payment(uuid,uuid,uuid,numeric,date,text,text)'::regprocedure
  ) INTO v_definition;
  IF v_definition NOT LIKE '%p_method = ''cash'' THEN v_number%'
     OR v_definition LIKE '%cash_receipt_sequences%' THEN
    RAISE EXCEPTION 'Cash payment references must use the payment sequence; REC is reserved for official receipts';
  END IF;

  SELECT pg_get_functiondef(
    'public.record_customer_payment_with_receipt_v1(uuid,uuid,uuid,numeric,date,text,text,uuid,text,numeric,text,text,jsonb)'::regprocedure
  ) INTO v_definition;
  IF v_definition NOT LIKE '%record_customer_payment_with_fee_v3%'
     OR v_definition NOT LIKE '%remitter_name%'
     OR v_definition NOT LIKE '%customer_payment_receipts%'
     OR v_definition NOT LIKE '%FOR UPDATE%'
     OR v_definition NOT LIKE '%next_customer_payment_receipt_number%' THEN
    RAISE EXCEPTION 'Payment, remitter and permanent receipt must be written in one transaction';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.record_customer_payment_with_receipt_v1(uuid,uuid,uuid,numeric,date,text,text,uuid,text,numeric,text,text,jsonb)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Anonymous users must not execute the customer payment receipt RPC';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.record_customer_payment_with_receipt_v1(uuid,uuid,uuid,numeric,date,text,text,uuid,text,numeric,text,text,jsonb)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Authenticated users must execute the guarded customer payment receipt RPC';
  END IF;
END;
$contract$;
