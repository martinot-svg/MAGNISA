-- Security and integrity contract for external bank statement import.
DO $$
DECLARE
  v_rpc_oid oid;
  v_rpc_source text;
  v_security_definer boolean;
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
    WHERE schemaname='public' AND tablename='financial_bank_statements'
      AND policyname='financial_bank_statements_insert' AND cmd='INSERT'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='financial_bank_statement_lines'
      AND policyname='financial_bank_statement_lines_update' AND cmd='UPDATE'
  ) THEN
    RAISE EXCEPTION 'Bank statement RLS policies are incomplete';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname='public' AND tablename='financial_bank_statement_lines'
      AND indexname='financial_bank_statement_lines_transaction_uidx' AND indexdef ILIKE 'CREATE UNIQUE INDEX%'
  ) THEN
    RAISE EXCEPTION 'A financial transaction must not be matched to multiple statement lines';
  END IF;

  SELECT p.oid,p.prosrc,p.prosecdef
    INTO v_rpc_oid,v_rpc_source,v_security_definer
  FROM pg_proc p
  WHERE p.oid=to_regprocedure('public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb)');

  IF v_rpc_oid IS NULL OR NOT v_security_definer THEN
    RAISE EXCEPTION 'Statement import RPC must exist as SECURITY DEFINER';
  END IF;

  IF position('public.assert_org_permission(p_org, ''treasury.reconcile'')' in v_rpc_source)=0
     OR position('v_account_currency <> p_currency' in v_rpc_source)=0
     OR position('p_opening_balance + v_net_amount' in v_rpc_source)=0 THEN
    RAISE EXCEPTION 'Statement import RPC is missing permission, currency or balance validation';
  END IF;

  IF NOT has_function_privilege('authenticated',v_rpc_oid,'EXECUTE')
     OR has_function_privilege('anon',v_rpc_oid,'EXECUTE') THEN
    RAISE EXCEPTION 'Statement import RPC execute grants are not restricted to authenticated users';
  END IF;
END;
$$;
