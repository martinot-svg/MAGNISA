-- Security and integrity contract for external bank statement import and reconciliation.
DO $$
DECLARE
  v_rpc_oid oid;
  v_rpc_source text;
  v_security_definer boolean;
  v_match_oid oid;
  v_match_source text;
  v_ignore_oid oid;
  v_finalize_oid oid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'financial-bank-statements' AND public = false
  ) THEN
    RAISE EXCEPTION 'Bank statement storage bucket must remain private';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.financial_bank_statements'::regclass AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.financial_bank_statement_lines'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Bank statement tables must have RLS enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='financial_bank_statements'
      AND policyname='financial_bank_statements_select' AND cmd='SELECT'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='financial_bank_statement_lines'
      AND policyname='financial_bank_statement_lines_select' AND cmd='SELECT'
  ) THEN
    RAISE EXCEPTION 'Bank statement read policies are missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename IN ('financial_bank_statements','financial_bank_statement_lines')
      AND cmd IN ('INSERT','UPDATE','DELETE','ALL')
  ) THEN
    RAISE EXCEPTION 'Bank statement tables must not expose direct write policies';
  END IF;

  IF has_table_privilege('authenticated','public.financial_bank_statements','INSERT')
     OR has_table_privilege('authenticated','public.financial_bank_statements','UPDATE')
     OR has_table_privilege('authenticated','public.financial_bank_statements','DELETE')
     OR has_table_privilege('authenticated','public.financial_bank_statement_lines','INSERT')
     OR has_table_privilege('authenticated','public.financial_bank_statement_lines','UPDATE')
     OR has_table_privilege('authenticated','public.financial_bank_statement_lines','DELETE') THEN
    RAISE EXCEPTION 'Authenticated clients must write bank statement data only through validated RPCs';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.financial_bank_statements'::regclass
      AND conname='financial_bank_statements_account_org_fkey'
      AND contype='f'
      AND position('financial_account_id, organization_id' in pg_get_constraintdef(oid)) > 0
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.financial_bank_statement_lines'::regclass
      AND conname='financial_bank_statement_lines_transaction_org_fkey'
      AND contype='f'
      AND position('matched_transaction_id, organization_id' in pg_get_constraintdef(oid)) > 0
  ) THEN
    RAISE EXCEPTION 'Bank statement account and matched transaction references must be tenant-scoped composite foreign keys';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.financial_bank_statements'::regclass
      AND conname='financial_bank_statements_currency_check'
      AND pg_get_constraintdef(oid) ILIKE '%A-Z%'
      AND pg_get_constraintdef(oid) ILIKE '%{3}%'
  ) THEN
    RAISE EXCEPTION 'Bank statements must support three-letter international currency codes';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname='public' AND tablename='financial_bank_statement_lines'
      AND indexname='financial_bank_statement_lines_transaction_uidx'
      AND indexdef ILIKE 'CREATE UNIQUE INDEX%'
  ) THEN
    RAISE EXCEPTION 'A financial transaction must not be matched to multiple statement lines';
  END IF;

  SELECT p.oid,p.prosrc,p.prosecdef
    INTO v_rpc_oid,v_rpc_source,v_security_definer
  FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.create_financial_bank_statement(uuid,uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb)');

  IF v_rpc_oid IS NULL OR NOT v_security_definer THEN
    RAISE EXCEPTION 'Statement import RPC must exist as SECURITY DEFINER';
  END IF;

  IF position('auth.role() IS DISTINCT FROM ''service_role''' in v_rpc_source)=0
     OR position('p_actor_id' in v_rpc_source)=0
     OR position('public.organization_members' in v_rpc_source)=0
     OR position('treasury.reconcile' in v_rpc_source)=0
     OR position('v_account_currency <> p_currency' in v_rpc_source)=0
     OR position('p_opening_balance + v_net_amount' in v_rpc_source)=0
     OR position('storage.objects' in v_rpc_source)=0
     OR position('ON CONFLICT (organization_id,financial_account_id,file_sha256) DO NOTHING' in v_rpc_source)=0
     OR position('jsonb_typeof(p_lines) IS DISTINCT FROM ''array''' in v_rpc_source)=0
     OR position('round(line.amount,2) <> line.amount' in v_rpc_source)=0
     OR position('upper(btrim(p_currency))' in v_rpc_source)=0
     OR position('actor_user_id' in v_rpc_source)=0
     OR position('p_file_path, p_file_sha256, p_actor_id' in v_rpc_source)=0
     OR position('p_actor_id' in v_rpc_source)=0
     OR position('treasury.bank_statement.imported' in v_rpc_source)=0 THEN
    RAISE EXCEPTION 'Statement import RPC is missing permission, currency, balance or stored-file validation';
  END IF;

  IF has_function_privilege('authenticated',v_rpc_oid,'EXECUTE')
     OR has_function_privilege('anon',v_rpc_oid,'EXECUTE')
     OR NOT has_function_privilege('service_role',v_rpc_oid,'EXECUTE')
     OR to_regprocedure('public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'Statement import RPC must be callable only by the trusted service role';
  END IF;

  SELECT p.oid,p.prosrc INTO v_match_oid,v_match_source
  FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.match_financial_bank_statement_line(uuid,uuid,uuid)');
  SELECT p.oid INTO v_ignore_oid
  FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.ignore_financial_bank_statement_line(uuid,uuid,text)');
  SELECT p.oid INTO v_finalize_oid
  FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.finalize_financial_bank_statement(uuid,uuid)');

  IF v_match_oid IS NULL OR v_ignore_oid IS NULL OR v_finalize_oid IS NULL THEN
    RAISE EXCEPTION 'Validated match, ignore and finalization RPCs are required';
  END IF;

  IF position('public.assert_org_permission(p_org,''treasury.reconcile'')' in v_match_source)=0
     OR position('financial_account_id=v_statement.financial_account_id' in v_match_source)=0
     OR position('v_transaction.amount<>v_line.amount' in v_match_source)=0 THEN
    RAISE EXCEPTION 'Statement matching RPC must enforce permission, tenant/account scope and exact amount';
  END IF;

  IF position('treasury.bank_statement.line_matched' in v_match_source)=0 THEN
    RAISE EXCEPTION 'Statement matching RPC must emit an audit event';
  END IF;

  IF NOT has_function_privilege('authenticated',v_match_oid,'EXECUTE')
     OR has_function_privilege('anon',v_match_oid,'EXECUTE')
     OR NOT has_function_privilege('authenticated',v_ignore_oid,'EXECUTE')
     OR has_function_privilege('anon',v_ignore_oid,'EXECUTE')
     OR NOT has_function_privilege('authenticated',v_finalize_oid,'EXECUTE')
     OR has_function_privilege('anon',v_finalize_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'Statement reconciliation RPC grants violate least privilege';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='storage' AND tablename='objects'
      AND policyname IN ('financial_bank_statements_storage_update','financial_bank_statements_storage_delete')
  ) THEN
    RAISE EXCEPTION 'Imported statement files must not be directly overwritten or deleted';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='storage' AND tablename='objects'
      AND policyname='financial_bank_statements_storage_insert' AND cmd='INSERT'
  ) THEN
    RAISE EXCEPTION 'Private statement upload policy is missing';
  END IF;
END;
$$;
