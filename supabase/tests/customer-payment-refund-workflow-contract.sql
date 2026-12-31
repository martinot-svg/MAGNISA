-- Customer payment refund workflow contract.
\set ON_ERROR_STOP on
BEGIN;
DO $refund_contract$
DECLARE v_register text; v_execute text; v_cancel text; v_fail text; v_dashboard text;
  v_history text; v_history_result text; v_history_policy text;
BEGIN
  IF to_regclass('public.customer_payment_refunds') IS NULL THEN
    RAISE EXCEPTION 'customer_payment_refunds table is missing';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.customer_payment_refunds'::regclass) THEN
    RAISE EXCEPTION 'RLS must be enabled on customer_payment_refunds';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='customer_payment_refunds' AND column_name='failure_reason')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='customer_payment_refunds' AND column_name='cancellation_reason') THEN
    RAISE EXCEPTION 'Refund failure and cancellation reasons must be persisted for audit';
  END IF;
  IF has_table_privilege('anon','public.customer_payment_refunds','SELECT')
     OR has_table_privilege('anon','public.customer_payment_refunds','INSERT')
     OR has_table_privilege('authenticated','public.customer_payment_refunds','INSERT')
     OR has_table_privilege('authenticated','public.customer_payment_refunds','UPDATE')
     OR has_table_privilege('authenticated','public.customer_payment_refunds','DELETE') THEN
    RAISE EXCEPTION 'Refund table direct write or anonymous access is exposed';
  END IF;
  IF NOT has_table_privilege('authenticated','public.customer_payment_refunds','SELECT') THEN
    RAISE EXCEPTION 'Authenticated refund read access is missing';
  END IF;

  -- Payment operators use a narrow SECURITY DEFINER read model; direct table reads
  -- remain treasury-only so proof and failure evidence cannot leak by column.
  IF to_regprocedure('public.list_customer_payment_refund_history_v1(uuid,uuid[])') IS NULL
     OR NOT has_function_privilege('authenticated',
       'public.list_customer_payment_refund_history_v1(uuid,uuid[])','EXECUTE')
     OR has_function_privilege('anon',
       'public.list_customer_payment_refund_history_v1(uuid,uuid[])','EXECUTE') THEN
    RAISE EXCEPTION 'Safe refund-history RPC grants are incorrect';
  END IF;
  SELECT pg_get_functiondef(
    'public.list_customer_payment_refund_history_v1(uuid,uuid[])'::regprocedure
  ) INTO v_history;
  SELECT pg_get_function_result(
    'public.list_customer_payment_refund_history_v1(uuid,uuid[])'::regprocedure
  ) INTO v_history_result;
  IF position('SECURITY DEFINER' in upper(v_history))=0
     OR position('assert_org_access' in v_history)=0
     OR position('has_org_permission' in v_history)=0
     OR position('payments.record' in v_history)=0
     OR position('treasury.view' in v_history)=0
     OR position('r.organization_id = p_org' in v_history)=0
     OR position('r.payment_id = ANY(p_payment_ids)' in v_history)=0
     OR v_history_result ILIKE '%proof_reference%'
     OR v_history_result ILIKE '%failure_reason%'
     OR v_history_result ILIKE '%cancellation_reason%'
     OR v_history_result ILIKE '%cancelled_at%' THEN
    RAISE EXCEPTION 'Refund history RPC must enforce tenant/permission checks and return only operational fields';
  END IF;
  SELECT qual INTO v_history_policy
    FROM pg_policies
   WHERE schemaname='public' AND tablename='customer_payment_refunds'
     AND policyname='customer_payment_refunds_select';
  IF v_history_policy IS NULL
     OR v_history_policy NOT ILIKE '%treasury.view%'
     OR v_history_policy ILIKE '%payments.record%' THEN
    RAISE EXCEPTION 'Direct refund table reads must remain treasury-only';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='public.payments'::regclass
      AND conname='payments_refunded_amount_bounds_check') THEN
    RAISE EXCEPTION 'Payment refunded amount bounds are missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='public.financial_transactions'::regclass
      AND conname='financial_transactions_kind_check'
      AND pg_get_constraintdef(oid) ILIKE '%customer_refund%') THEN
    RAISE EXCEPTION 'Customer refund treasury transaction kind is not allowed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accounting_posting_rules
    WHERE operation_type='customer_refund'
      AND event_type='settlement'
      AND operation_key='customer_receivable'
      AND debit_account_code='411'
      AND active) THEN
    RAISE EXCEPTION 'Customer refund receivable posting rule is missing';
  END IF;
  IF position('credit_note_refunds' in pg_get_functiondef('public.register_customer_payment_refund_v1(uuid,uuid,numeric,text,text,text,uuid)'::regprocedure))=0
     OR position('v_credit_note_refunded' in pg_get_functiondef('public.execute_customer_payment_refund_v1(uuid,uuid,uuid,date,text)'::regprocedure))=0 THEN
    RAISE EXCEPTION 'Direct and credit-note refunds must share the invoice refund cap';
  END IF;
  IF position('credit_note_refunds' in pg_get_functiondef('public.dashboard_metrics(uuid)'::regprocedure))=0 THEN
    RAISE EXCEPTION 'Dashboard receipts must include legacy credit-note cash refunds';
  END IF;
  IF position('credit_note_refunds' in pg_get_viewdef('public.magnisa_invoice_reconciliation'::regclass))=0
     OR position('credit_note_refunds' in pg_get_viewdef('public.lot1_invoice_payment_reconciliation'::regclass))=0 THEN
    RAISE EXCEPTION 'Invoice reconciliation views must include legacy credit-note cash refunds';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='public.customer_payment_refunds'::regclass
      AND conname='customer_payment_refunds_payment_org_fkey')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='public.customer_payment_refunds'::regclass
      AND conname='customer_payment_refunds_invoice_org_fkey') THEN
    RAISE EXCEPTION 'Refund payment/invoice tenant-scoped foreign keys are missing';
  END IF;

  IF NOT has_function_privilege('authenticated',
      'public.register_customer_payment_refund_v1(uuid,uuid,numeric,text,text,text,uuid)','EXECUTE')
     OR has_function_privilege('anon',
      'public.register_customer_payment_refund_v1(uuid,uuid,numeric,text,text,text,uuid)','EXECUTE')
     OR NOT has_function_privilege('authenticated',
      'public.execute_customer_payment_refund_v1(uuid,uuid,uuid,date,text)','EXECUTE')
     OR has_function_privilege('anon',
      'public.execute_customer_payment_refund_v1(uuid,uuid,uuid,date,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated',
      'public.cancel_customer_payment_refund_v1(uuid,uuid,text)','EXECUTE')
     OR has_function_privilege('anon',
      'public.cancel_customer_payment_refund_v1(uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Customer payment refund RPC grants are incorrect';
  END IF;

  IF NOT has_function_privilege('authenticated',
      'public.fail_customer_payment_refund_v1(uuid,uuid,text)','EXECUTE')
     OR has_function_privilege('anon',
      'public.fail_customer_payment_refund_v1(uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Refund failure RPC grants are incorrect';
  END IF;

  SELECT pg_get_functiondef(
    'public.register_customer_payment_refund_v1(uuid,uuid,numeric,text,text,text,uuid)'::regprocedure
  ) INTO v_register;
  SELECT pg_get_functiondef(
    'public.execute_customer_payment_refund_v1(uuid,uuid,uuid,date,text)'::regprocedure
  ) INTO v_execute;
  SELECT pg_get_functiondef(
    'public.cancel_customer_payment_refund_v1(uuid,uuid,text)'::regprocedure
  ) INTO v_cancel;
  SELECT pg_get_functiondef(
    'public.fail_customer_payment_refund_v1(uuid,uuid,text)'::regprocedure
  ) INTO v_fail;
  SELECT pg_get_functiondef(
    'public.dashboard_metrics(uuid)'::regprocedure
  ) INTO v_dashboard;

  IF position('FOR UPDATE' in v_register)=0
     OR position('refunded_amount' in v_register)=0
     OR position('execution_status' in v_register)=0
     OR position('v_invoice_reserved' in v_register)=0
     OR position('invoice_id=v_invoice.id' in v_register)=0
     OR position('financial_transactions' in v_register)>0
     OR position('financial_accounts' in v_register)>0 THEN
    RAISE EXCEPTION 'Refund registration must lock payment/invoice and reserve all pending capacity without posting treasury';
  END IF;
  IF position('treasury.transfer' in v_execute)=0
     OR position('financial_accounts' in v_execute)=0
     OR position('v_account_currency' in v_execute)=0
     OR position('currency_code' in v_execute)=0
     OR position('financial_transactions' in v_execute)=0
     OR position('magnisa_post_journal' in v_execute)=0
     OR position('magnisa_assert_accounting_period_open' in v_execute)=0
     OR position('proof_reference' in v_execute)=0
     OR position('execution_date' in v_execute)=0
     OR position('magnisa_business_date' in v_execute)=0
     OR position('IS DISTINCT FROM' in v_execute)=0
     OR position('refunded_amount' in v_execute)=0 THEN
    RAISE EXCEPTION 'Refund execution is missing permission, proof, treasury, accounting or balance controls';
  END IF;
  IF position('execution_date' in v_dashboard)=0
     OR position('customer_payment_refunds' in v_dashboard)=0 THEN
    RAISE EXCEPTION 'Monthly dashboard receipts must include refunds in their actual execution month';
  END IF;
  IF position('financial_transactions' in v_cancel)>0
     OR position('financial_accounts' in v_cancel)>0
     OR position('execution_status' in v_cancel)=0 THEN
    RAISE EXCEPTION 'Refund cancellation must release a pending request without a cash movement';
  END IF;
  IF position('financial_transactions' in v_fail)>0
     OR position('financial_accounts' in v_fail)>0
     OR position('execution_status' in v_fail)=0 THEN
    RAISE EXCEPTION 'Refund failure must be recorded without a cash movement';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='public.financial_transactions'::regclass
      AND conname='financial_transactions_kind_check'
      AND position('customer_refund' in pg_get_constraintdef(oid))>0) THEN
    RAISE EXCEPTION 'Customer refund financial transaction kind is not supported';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accounting_posting_rules
    WHERE operation_type='customer_refund' AND event_type='settlement'
      AND operation_key='customer_receivable' AND debit_account_code='411' AND active) THEN
    RAISE EXCEPTION 'Customer payment refund receivable posting rule is missing';
  END IF;

  SELECT pg_get_functiondef('public.dashboard_metrics(uuid)'::regprocedure) INTO v_execute;
  IF position('refunded_amount' in v_execute)=0 THEN
    RAISE EXCEPTION 'Dashboard receipts must be net of executed customer refunds';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_views
    WHERE schemaname='public' AND viewname='magnisa_invoice_reconciliation'
      AND definition LIKE '%refunded_amount%') THEN
    RAISE EXCEPTION 'Invoice reconciliation must compare paid totals net of refunds';
  END IF;
END $refund_contract$;
ROLLBACK;
