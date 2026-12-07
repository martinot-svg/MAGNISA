-- Contract test for reviewed statement-line corrections and immutable source evidence.
DO $$
DECLARE
  v_correct_oid oid;
  v_correct_source text;
  v_capture_oid oid;
  v_capture_source text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='financial_bank_statement_lines'
      AND column_name='correction_metadata' AND is_nullable='NO'
  ) THEN
    RAISE EXCEPTION 'Statement lines must persist correction metadata separately from raw_data';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.financial_bank_statement_lines'::regclass
      AND conname='financial_bank_statement_lines_correction_metadata_array_check'
  ) THEN
    RAISE EXCEPTION 'Correction metadata must be constrained to a JSON array';
  END IF;

  SELECT p.oid,p.prosrc INTO v_capture_oid,v_capture_source
  FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.capture_financial_bank_statement_review_metadata()');

  IF v_capture_oid IS NULL
     OR position('NEW.correction_metadata' in v_capture_source)=0
     OR position('NEW.raw_data := NEW.raw_data -' in v_capture_source)=0
     OR position('reviewed_by' in v_capture_source)=0
     OR position('auth.uid()' in v_capture_source)=0 THEN
    RAISE EXCEPTION 'Import must move review provenance to correction_metadata and preserve raw_data';
  END IF;

  IF has_function_privilege('anon',v_capture_oid,'EXECUTE')
     OR has_function_privilege('authenticated',v_capture_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'Internal review metadata trigger function must not be directly executable by API roles';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.financial_bank_statement_lines'::regclass
      AND tgname='financial_bank_statement_review_metadata_capture'
      AND NOT tgisinternal AND tgenabled <> 'D'
  ) THEN
    RAISE EXCEPTION 'Review metadata capture trigger is missing or disabled';
  END IF;

  SELECT p.oid,p.prosrc INTO v_correct_oid,v_correct_source
  FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text)');

  IF v_correct_oid IS NULL
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid=v_correct_oid) THEN
    RAISE EXCEPTION 'Audited correction RPC must exist as SECURITY DEFINER';
  END IF;

  IF position('auth.uid() IS NULL' in v_correct_source)=0
     OR position('assert_org_access(p_org)' in v_correct_source)=0
     OR position('assert_org_permission(p_org' in v_correct_source)=0
     OR position('FOR UPDATE' in v_correct_source)=0
     OR position('p_expected IS DISTINCT FROM v_before' in v_correct_source)=0
     OR position('round(v_amount,2) <> v_amount' in v_correct_source)=0
     OR position('v_statement.opening_balance + v_net_amount' in v_correct_source)=0
     OR position('v_ascending_balances_valid' in v_correct_source)=0
     OR position('v_descending_balances_valid' in v_correct_source)=0
     OR position('v_all_running_balances' in v_correct_source)=0
     OR position('correction_metadata=correction_metadata || jsonb_build_array' in v_correct_source)=0
     OR position('treasury.bank_statement.line_corrected' in v_correct_source)=0 THEN
    RAISE EXCEPTION 'Correction RPC is missing tenant, permission, concurrency, balance-integrity, precision or audit safeguards';
  END IF;

  IF position('::numeric(20,2)' in v_correct_source)>0 THEN
    RAISE EXCEPTION 'Correction RPC must validate precision before any scale-constrained cast';
  END IF;

  IF NOT has_function_privilege('authenticated',v_correct_oid,'EXECUTE')
     OR has_function_privilege('anon',v_correct_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'Correction RPC execution grants must be authenticated-only';
  END IF;
END;
$$;
