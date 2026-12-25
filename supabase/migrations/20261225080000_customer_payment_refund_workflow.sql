-- Customer payment refund workflow: registration is non-financial; execution posts the cash movement.
-- A refund request reserves refundable capacity, but treasury and accounting change only on execution.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS refunded_amount numeric(18,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.payments'::regclass
      AND conname='payments_refunded_amount_bounds_check'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_refunded_amount_bounds_check
      CHECK (refunded_amount >= 0 AND refunded_amount <= amount);
  END IF;
END $$;

-- Composite tenant keys make cross-organization references impossible at the database layer.
CREATE UNIQUE INDEX IF NOT EXISTS payments_id_org_uidx
  ON public.payments(id,organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_id_org_uidx
  ON public.invoices(id,organization_id);

CREATE TABLE IF NOT EXISTS public.customer_payment_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  currency_code text NOT NULL,
  refund_method text NOT NULL CHECK (refund_method IN ('bank_transfer','cash','mobile_money','cheque','card','other')),
  refund_reference text NOT NULL CHECK (char_length(btrim(refund_reference)) BETWEEN 1 AND 120),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
  requested_at timestamptz NOT NULL DEFAULT now(),
  requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered','partially_refunded','refunded','cancelled')),
  execution_status text NOT NULL DEFAULT 'pending'
    CHECK (execution_status IN ('pending','executed','failed')),
  financial_account_id uuid REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  proof_reference text,
  failure_reason text,
  cancellation_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  execution_date date,
  executed_at timestamptz,
  executed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  journal_entry_id uuid REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  request_key uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_payment_refunds_payment_org_fkey
    FOREIGN KEY (payment_id, organization_id)
    REFERENCES public.payments(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT customer_payment_refunds_invoice_org_fkey
    FOREIGN KEY (invoice_id, organization_id)
    REFERENCES public.invoices(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT customer_payment_refunds_execution_consistency_check CHECK (
    (execution_status='pending' AND execution_date IS NULL AND executed_at IS NULL AND executed_by IS NULL AND journal_entry_id IS NULL)
    OR (execution_status='executed' AND execution_date IS NOT NULL AND executed_at IS NOT NULL AND executed_by IS NOT NULL AND journal_entry_id IS NOT NULL)
    OR (execution_status='failed' AND execution_date IS NULL AND executed_at IS NULL AND executed_by IS NULL AND journal_entry_id IS NULL)
  ),
  UNIQUE (organization_id, request_key)
);

CREATE INDEX IF NOT EXISTS customer_payment_refunds_payment_status_idx
  ON public.customer_payment_refunds(organization_id,payment_id,execution_status);
CREATE INDEX IF NOT EXISTS customer_payment_refunds_invoice_idx
  ON public.customer_payment_refunds(organization_id,invoice_id,created_at DESC);

ALTER TABLE public.customer_payment_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_payment_refunds FROM PUBLIC,anon;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON public.customer_payment_refunds FROM authenticated;
DROP POLICY IF EXISTS customer_payment_refunds_select ON public.customer_payment_refunds;
CREATE POLICY customer_payment_refunds_select ON public.customer_payment_refunds
  FOR SELECT TO authenticated
  USING (public.has_org_permission(organization_id,'treasury.view'));
GRANT SELECT ON public.customer_payment_refunds TO authenticated;
GRANT ALL ON public.customer_payment_refunds TO service_role;

-- Customer payment refund settles the customer receivable back to account 411.
INSERT INTO public.accounting_posting_rules(
  operation_type,event_type,operation_key,debit_account_code,credit_account_code,priority,valid_from
)
VALUES ('customer_refund','settlement','customer_receivable','411',NULL,100,current_date)
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.register_customer_payment_refund_v1(
  p_org uuid,
  p_payment_id uuid,
  p_amount numeric,
  p_refund_method text,
  p_refund_reference text,
  p_reason text,
  p_request_key uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,auth
AS $function$
DECLARE
  v_payment public.payments%rowtype;
  v_invoice public.invoices%rowtype;
  v_existing public.customer_payment_refunds%rowtype;
  v_id uuid;
  v_amount numeric(18,2);
  v_reserved numeric(18,2);
  v_invoice_reserved numeric(18,2);
  v_currency text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org,'payments.record');

  IF p_request_key IS NULL OR p_amount IS NULL OR p_amount<=0
     OR p_refund_method NOT IN ('bank_transfer','cash','mobile_money','cheque','card','other')
     OR nullif(btrim(coalesce(p_refund_reference,'')),'') IS NULL
     OR char_length(btrim(p_refund_reference))>120
     OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Paramètres de demande de remboursement invalides.';
  END IF;
  v_amount:=round(p_amount,2);
  IF v_amount<=0 THEN RAISE EXCEPTION 'Le montant du remboursement est inférieur au centime.'; END IF;

  SELECT * INTO v_payment FROM public.payments
  WHERE id=p_payment_id AND organization_id=p_org
  FOR UPDATE;
  IF NOT FOUND OR v_payment.status NOT IN ('confirmed','reconciled') THEN
    RAISE EXCEPTION 'Paiement introuvable ou non remboursable.';
  END IF;

  SELECT * INTO v_existing FROM public.customer_payment_refunds
  WHERE organization_id=p_org AND request_key=p_request_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.payment_id<>p_payment_id
       OR v_existing.amount<>v_amount
       OR v_existing.refund_method<>p_refund_method
       OR v_existing.refund_reference<>btrim(p_refund_reference)
       OR v_existing.reason<>btrim(p_reason) THEN
      RAISE EXCEPTION 'Clé de remboursement réutilisée avec des paramètres différents.';
    END IF;
    RETURN v_existing.id;
  END IF;

  SELECT * INTO v_invoice FROM public.invoices
  WHERE id=v_payment.invoice_id AND organization_id=p_org
  FOR UPDATE;
  IF NOT FOUND OR v_invoice.status='cancelled' THEN
    RAISE EXCEPTION 'Facture associée introuvable ou annulée.';
  END IF;

  SELECT currency INTO v_currency FROM public.organizations WHERE id=p_org;
  SELECT COALESCE(sum(amount),0) INTO v_reserved
  FROM public.customer_payment_refunds
  WHERE organization_id=p_org AND payment_id=p_payment_id
    AND execution_status='pending' AND status='registered';
  IF v_amount>v_payment.amount-v_payment.refunded_amount-v_reserved+0.00000001 THEN
    RAISE EXCEPTION 'Le montant dépasse le solde remboursable du paiement.';
  END IF;
  -- The invoice row is locked above, so pending requests from different
  -- payments on the same invoice are serialized and reserve one shared cap.
  SELECT COALESCE(sum(cnr.amount),0) INTO v_invoice_reserved
  FROM public.credit_note_refunds cnr
  JOIN public.credit_notes cn ON cn.id=cnr.credit_note_id
    AND cn.organization_id=cnr.organization_id
  WHERE cn.organization_id=p_org AND cn.invoice_id=v_invoice.id;
  v_invoice_reserved:=v_invoice_reserved+COALESCE((
    SELECT sum(amount) FROM public.customer_payment_refunds
    WHERE organization_id=p_org AND invoice_id=v_invoice.id
      AND execution_status='pending' AND status='registered'
  ),0);
  IF v_amount>v_invoice.paid_amount-v_invoice_reserved+0.00000001 THEN
    RAISE EXCEPTION 'Le montant dépasse le montant encaissé disponible après les demandes déjà réservées sur la facture.';
  END IF;

  v_id:=gen_random_uuid();
  INSERT INTO public.customer_payment_refunds(
    id,organization_id,payment_id,invoice_id,amount,currency_code,refund_method,
    refund_reference,reason,requested_by,request_key
  ) VALUES (
    v_id,p_org,v_payment.id,v_invoice.id,v_amount,v_currency,p_refund_method,
    btrim(p_refund_reference),btrim(p_reason),auth.uid(),p_request_key
  );

  PERFORM public.audit_event(p_org,'customer_payment_refund.registered',
    'customer_payment_refund',v_id,NULL,
    jsonb_build_object('payment_id',v_payment.id,'amount',v_amount,'currency',v_currency));
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.execute_customer_payment_refund_v1(
  p_org uuid,
  p_refund_id uuid,
  p_financial_account_id uuid,
  p_refund_date date,
  p_proof_reference text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,auth
AS $function$
DECLARE
  v_refund public.customer_payment_refunds%rowtype;
  v_payment public.payments%rowtype;
  v_invoice public.invoices%rowtype;
  v_account public.financial_accounts%rowtype;
  v_account_currency text;
  v_new_paid numeric(18,2);
  v_new_refunded numeric(18,2);
  v_credit_note_refunded numeric(18,2);
  v_balance numeric(18,2);
  v_status text;
  v_journal uuid;
  v_lines jsonb;
  v_receivable text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org,'treasury.transfer');
  IF p_refund_date IS NULL OR p_refund_date>public.magnisa_business_date()
     OR nullif(btrim(coalesce(p_proof_reference,'')),'') IS NULL
     OR char_length(btrim(p_proof_reference))>240 THEN
    RAISE EXCEPTION 'Date réelle (non future) et référence du justificatif de remboursement obligatoires.';
  END IF;

  SELECT * INTO v_refund FROM public.customer_payment_refunds
  WHERE id=p_refund_id AND organization_id=p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande de remboursement introuvable.';
  END IF;
  IF v_refund.execution_status='executed' THEN
    IF v_refund.financial_account_id<>p_financial_account_id
       OR v_refund.execution_date<>p_refund_date
       OR v_refund.proof_reference IS DISTINCT FROM btrim(p_proof_reference) THEN
      RAISE EXCEPTION 'Remboursement déjà exécuté avec des paramètres différents.';
    END IF;
    RETURN v_refund.id;
  END IF;
  IF v_refund.execution_status<>'pending' OR v_refund.status<>'registered' THEN
    RAISE EXCEPTION 'Demande de remboursement absente ou déjà traitée.';
  END IF;

  SELECT * INTO v_payment FROM public.payments
  WHERE id=v_refund.payment_id AND organization_id=p_org
  FOR UPDATE;
  IF NOT FOUND OR v_payment.status NOT IN ('confirmed','reconciled') THEN
    RAISE EXCEPTION 'Le paiement source n''est plus remboursable.';
  END IF;

  SELECT * INTO v_invoice FROM public.invoices
  WHERE id=v_refund.invoice_id AND organization_id=p_org
  FOR UPDATE;
  IF NOT FOUND OR v_invoice.status='cancelled' THEN
    RAISE EXCEPTION 'La facture associée est introuvable ou annulée.';
  END IF;
  -- Include refunds already paid through the legacy credit-note workflow,
  -- as well as other pending requests, so both workflows share one cash cap.
  SELECT COALESCE(sum(cnr.amount),0) INTO v_credit_note_refunded
  FROM public.credit_note_refunds cnr
  JOIN public.credit_notes cn ON cn.id=cnr.credit_note_id
    AND cn.organization_id=cnr.organization_id
  WHERE cn.organization_id=p_org AND cn.invoice_id=v_invoice.id;
  v_balance:=v_credit_note_refunded+COALESCE((
    SELECT sum(amount) FROM public.customer_payment_refunds
    WHERE organization_id=p_org AND invoice_id=v_invoice.id
      AND execution_status='pending' AND status='registered' AND id<>v_refund.id
  ),0);
  IF v_invoice.paid_amount-v_balance<v_refund.amount THEN
    RAISE EXCEPTION 'Le montant encaissé disponible est déjà consommé par des remboursements antérieurs ou en attente.';
  END IF;
  SELECT COALESCE(sum(amount),0) INTO v_new_paid
  FROM public.customer_payment_refunds
  WHERE organization_id=p_org AND payment_id=v_payment.id
    AND execution_status='pending' AND status='registered' AND id<>v_refund.id;
  IF v_payment.amount-v_payment.refunded_amount-v_new_paid<v_refund.amount THEN
    RAISE EXCEPTION 'Le paiement source ne dispose plus du montant remboursable.';
  END IF;

  SELECT * INTO v_account FROM public.financial_accounts
  WHERE id=p_financial_account_id AND organization_id=p_org AND is_active
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Compte financier de remboursement invalide.'; END IF;
  v_account_currency:=coalesce(nullif(upper(btrim(v_account.details->>'currency')),''),'MGA');
  IF v_account_currency<>v_refund.currency_code THEN
    RAISE EXCEPTION 'La devise du compte de décaissement (%) ne correspond pas à celle du remboursement (%).',
      v_account_currency,v_refund.currency_code;
  END IF;
  IF v_account.balance<v_refund.amount THEN
    RAISE EXCEPTION 'Solde du compte financier insuffisant pour ce remboursement.';
  END IF;

  IF v_refund.refund_method='cash' AND v_account.type<>'cash' THEN
    RAISE EXCEPTION 'Un remboursement en espèces doit utiliser un compte Caisse.';
  ELSIF v_refund.refund_method='cheque' AND v_account.type<>'bank' THEN
    RAISE EXCEPTION 'Un chèque émis doit être rattaché au compte bancaire payeur.';
  ELSIF v_refund.refund_method='mobile_money' AND v_account.type<>'mobile_money' THEN
    RAISE EXCEPTION 'Le remboursement Mobile Money exige un compte Mobile Money.';
  ELSIF v_refund.refund_method IN ('bank_transfer','card') AND v_account.type<>'bank' THEN
    RAISE EXCEPTION 'Ce mode de remboursement exige un compte bancaire.';
  END IF;

  PERFORM public.magnisa_assert_accounting_period_open(p_org,p_refund_date);

  v_new_paid:=v_invoice.paid_amount-v_refund.amount;
  -- The legacy credit-note refund flow does not rewrite invoice.paid_amount.
  -- Add those cash refunds back when recomputing the outstanding balance.
  v_balance:=GREATEST(v_invoice.total-v_new_paid-COALESCE(v_invoice.credited_amount,0)+v_credit_note_refunded,0);
  v_status:=CASE
    WHEN v_balance=0 THEN 'paid'
    WHEN v_new_paid>0 THEN 'partially_paid'
    WHEN v_invoice.due_date IS NOT NULL AND v_invoice.due_date<current_date THEN 'overdue'
    ELSE 'issued'
  END;

  UPDATE public.financial_accounts
  SET balance=balance-v_refund.amount,updated_at=now()
  WHERE id=v_account.id AND organization_id=p_org;

  INSERT INTO public.financial_transactions(
    organization_id,financial_account_id,transaction_date,amount,kind,source_type,
    source_id,reference,description
  ) VALUES (
    p_org,v_account.id,p_refund_date,-v_refund.amount,'customer_refund',
    'customer_payment_refund',v_refund.id,v_refund.refund_reference,
    'Remboursement paiement client '||v_payment.reference
  );

  v_receivable:=public.magnisa_resolve_pcg_account(
    p_org,'customer_refund','settlement','customer_receivable','debit'
  );
  v_lines:=jsonb_build_array(
    jsonb_build_object('account_kind','pcg','pcg_code',v_receivable,
      'debit',v_refund.amount,'credit',0),
    jsonb_build_object('account_kind','treasury','financial_account_id',v_account.id::text,
      'account_label',v_account.name,'debit',0,'credit',v_refund.amount)
  );
  v_journal:=public.magnisa_post_journal(
    p_org,p_refund_date,v_refund.refund_reference,
    'Remboursement paiement client '||COALESCE(v_payment.reference,v_payment.id::text),
    'customer_payment_refund',v_refund.id,v_lines
  );

  v_new_refunded:=v_payment.refunded_amount+v_refund.amount;
  UPDATE public.payments SET refunded_amount=v_new_refunded
  WHERE id=v_payment.id AND organization_id=p_org;
  UPDATE public.invoices
  SET paid_amount=v_new_paid,balance_due=v_balance,status=v_status,updated_at=now()
  WHERE id=v_invoice.id AND organization_id=p_org;

  UPDATE public.customer_payment_refunds
  SET status=CASE WHEN v_new_refunded>=v_payment.amount THEN 'refunded' ELSE 'partially_refunded' END,
      execution_status='executed',financial_account_id=v_account.id,execution_date=p_refund_date,
      proof_reference=btrim(p_proof_reference),executed_at=now(),
      executed_by=auth.uid(),journal_entry_id=v_journal,updated_at=now()
  WHERE id=v_refund.id AND organization_id=p_org;

  PERFORM public.audit_event(p_org,'customer_payment_refund.executed',
    'customer_payment_refund',v_refund.id,NULL,
    jsonb_build_object('payment_id',v_payment.id,'amount',v_refund.amount,
      'financial_account_id',v_account.id,'journal_entry_id',v_journal));
  RETURN v_refund.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_customer_payment_refund_v1(
  p_org uuid,p_refund_id uuid,p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,auth
AS $function$
DECLARE v_refund public.customer_payment_refunds%rowtype;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org,'payments.record');
  IF char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Motif d''annulation obligatoire.';
  END IF;
  SELECT * INTO v_refund FROM public.customer_payment_refunds
  WHERE id=p_refund_id AND organization_id=p_org FOR UPDATE;
  IF NOT FOUND OR v_refund.execution_status<>'pending' OR v_refund.status<>'registered' THEN
    RAISE EXCEPTION 'Seule une demande en attente peut être annulée.';
  END IF;
  UPDATE public.customer_payment_refunds
  SET status='cancelled',execution_status='failed',
      cancellation_reason=btrim(p_reason),cancelled_at=now(),cancelled_by=auth.uid(),
      updated_at=now()
  WHERE id=v_refund.id AND organization_id=p_org;
  PERFORM public.audit_event(p_org,'customer_payment_refund.cancelled',
    'customer_payment_refund',v_refund.id,NULL,
    jsonb_build_object('reason',btrim(p_reason)));
  RETURN v_refund.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.register_customer_payment_refund_v1(uuid,uuid,numeric,text,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.register_customer_payment_refund_v1(uuid,uuid,numeric,text,text,text,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.execute_customer_payment_refund_v1(uuid,uuid,uuid,date,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.execute_customer_payment_refund_v1(uuid,uuid,uuid,date,text) TO authenticated;
REVOKE ALL ON FUNCTION public.cancel_customer_payment_refund_v1(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cancel_customer_payment_refund_v1(uuid,uuid,text) TO authenticated; 

-- Keep payment analytics and reconciliation net of executed refunds.
CREATE OR REPLACE VIEW public.magnisa_invoice_reconciliation WITH (security_invoker=true) AS
SELECT i.organization_id,i.id invoice_id,i.number,i.status,i.total,i.paid_amount,i.balance_due,
 COALESCE(p.amount,0)::numeric(20,2) confirmed_payment_sum,
 (i.total-i.paid_amount-i.balance_due)::numeric(20,2) allocation_difference,
 (i.paid_amount-COALESCE(cr.amount,0)-COALESCE(p.amount,0))::numeric(20,2) payment_difference,
 CASE WHEN abs(i.total-i.paid_amount-i.balance_due)>0.01 THEN 'allocation_mismatch'
 WHEN abs(i.paid_amount-COALESCE(cr.amount,0)-COALESCE(p.amount,0))>0.01 THEN 'payment_mismatch' ELSE 'ok' END reconciliation_status
FROM public.invoices i LEFT JOIN LATERAL (
 SELECT sum(cnr.amount) amount FROM public.credit_note_refunds cnr
 JOIN public.credit_notes cn ON cn.id=cnr.credit_note_id
   AND cn.organization_id=cnr.organization_id
 WHERE cn.organization_id=i.organization_id AND cn.invoice_id=i.id
) cr ON true
LEFT JOIN LATERAL (
 SELECT
   COALESCE((SELECT sum(amount-COALESCE(refunded_amount,0)) FROM public.payments
     WHERE organization_id=i.organization_id AND invoice_id=i.id
       AND status IN ('confirmed','reconciled')),0)
   - COALESCE((SELECT sum(cnr.amount) FROM public.credit_note_refunds cnr
     JOIN public.credit_notes cn ON cn.id=cnr.credit_note_id
       AND cn.organization_id=cnr.organization_id
     WHERE cn.organization_id=i.organization_id AND cn.invoice_id=i.id),0)
   amount
) p ON true;
GRANT SELECT ON public.magnisa_invoice_reconciliation TO authenticated;

CREATE OR REPLACE VIEW public.lot1_invoice_payment_reconciliation WITH (security_invoker=true) AS
SELECT i.organization_id,i.id AS invoice_id,i.number,
 i.total,i.paid_amount AS booked_paid,i.balance_due,
 COALESCE(p.confirmed_paid,0) AS recorded_paid,
 (i.paid_amount-COALESCE(cr.credit_note_refunded,0))-COALESCE(p.confirmed_paid,0) AS paid_gap,
 i.balance_due-(i.total-i.paid_amount) AS balance_gap
FROM public.invoices i
LEFT JOIN (
 SELECT organization_id,invoice_id,
   SUM(amount-COALESCE(refunded_amount,0))
     - COALESCE((SELECT sum(cnr.amount) FROM public.credit_note_refunds cnr
       JOIN public.credit_notes cn ON cn.id=cnr.credit_note_id
         AND cn.organization_id=cnr.organization_id
       WHERE cn.organization_id=payments.organization_id AND cn.invoice_id=payments.invoice_id),0)
     confirmed_paid
 FROM public.payments WHERE status IN ('confirmed','reconciled')
 GROUP BY organization_id,invoice_id
) p ON p.organization_id=i.organization_id AND p.invoice_id=i.id
LEFT JOIN LATERAL (
 SELECT sum(cnr.amount) credit_note_refunded
 FROM public.credit_note_refunds cnr
 JOIN public.credit_notes cn ON cn.id=cnr.credit_note_id
   AND cn.organization_id=cnr.organization_id
 WHERE cn.organization_id=i.organization_id AND cn.invoice_id=i.id
) cr ON true
WHERE i.status <> 'cancelled';

CREATE OR REPLACE FUNCTION public.dashboard_metrics(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_billing boolean;
  v_sales boolean;
  v_treasury boolean;
  v_month_start date := (date_trunc('month', public.magnisa_business_date())::date - interval '11 months')::date;
  v_months jsonb;
BEGIN
  PERFORM public.assert_org_access(p_org);
  v_billing := public.has_org_permission(p_org, 'billing.view');
  v_sales := public.has_org_permission(p_org, 'sales.view');
  v_treasury := public.has_org_permission(p_org, 'treasury.view');

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'key',to_char(m.month_start,'YYYY-MM'),
    'revenue',CASE WHEN v_billing THEN coalesce(i.total,0) ELSE 0 END,
    'receipts',CASE WHEN v_treasury THEN coalesce(p.total,0) ELSE 0 END,
    'expenses',CASE WHEN v_treasury THEN coalesce(e.total,0) ELSE 0 END
  ) ORDER BY m.month_start),'[]'::jsonb)
  INTO v_months
  FROM generate_series(v_month_start,date_trunc('month',public.magnisa_business_date())::date,interval '1 month') AS m(month_start)
  LEFT JOIN LATERAL (
    SELECT sum(subtotal) total FROM public.invoices
    WHERE organization_id=p_org AND status NOT IN ('draft','cancelled')
      AND issue_date>=m.month_start AND issue_date<(m.month_start+interval '1 month')::date
  ) i ON true
  LEFT JOIN LATERAL (
    -- Monthly cash receipts follow the actual movement dates: payments in
    -- their paid month, less refunds in their execution month. Do not
    -- retroactively rewrite the month in which the original payment arrived.
    SELECT
      COALESCE((
        SELECT sum(amount) FROM public.payments
        WHERE organization_id=p_org AND status IN ('confirmed','reconciled')
          AND paid_at>=m.month_start AND paid_at<(m.month_start+interval '1 month')::date
      ),0)
      -
      COALESCE((
        SELECT sum(amount) FROM public.customer_payment_refunds
        WHERE organization_id=p_org AND execution_status='executed'
          AND execution_date>=m.month_start AND execution_date<(m.month_start+interval '1 month')::date
      ),0)
      -
      COALESCE((
        SELECT sum(amount) FROM public.credit_note_refunds
        WHERE organization_id=p_org
          AND refund_date>=m.month_start AND refund_date<(m.month_start+interval '1 month')::date
      ),0) total
  ) p ON true
  LEFT JOIN LATERAL (
    SELECT sum(amount) total FROM public.expenses
    WHERE organization_id=p_org AND status IN ('validated','paid')
      AND expense_date>=m.month_start AND expense_date<(m.month_start+interval '1 month')::date
  ) e ON true;

  RETURN jsonb_build_object(
    'revenue',CASE WHEN v_billing THEN coalesce((SELECT sum(subtotal) FROM public.invoices WHERE organization_id=p_org AND status NOT IN ('draft','cancelled')),0) ELSE 0 END,
    'receipts',CASE WHEN v_treasury THEN
      coalesce((SELECT sum(amount-COALESCE(refunded_amount,0)) FROM public.payments
        WHERE organization_id=p_org AND status IN ('confirmed','reconciled')),0)
      - coalesce((SELECT sum(amount) FROM public.credit_note_refunds WHERE organization_id=p_org),0)
      ELSE 0 END,
    'expenses',CASE WHEN v_treasury THEN coalesce((SELECT sum(amount) FROM public.expenses WHERE organization_id=p_org AND status IN ('validated','paid')),0) ELSE 0 END,
    'receivables',CASE WHEN v_billing THEN coalesce((SELECT sum(balance_due) FROM public.invoices WHERE organization_id=p_org AND status NOT IN ('draft','cancelled','paid')),0) ELSE 0 END,
    'cash_available',CASE WHEN v_treasury THEN coalesce((SELECT sum(balance) FROM public.financial_accounts WHERE organization_id=p_org AND is_active AND type IN ('bank','cash','mobile_money')),0) ELSE 0 END,
    'invoice_count',CASE WHEN v_billing THEN (SELECT count(*) FROM public.invoices WHERE organization_id=p_org) ELSE 0 END,
    'payment_count',CASE WHEN v_treasury THEN (SELECT count(*) FROM public.payments WHERE organization_id=p_org) ELSE 0 END,
    'expense_count',CASE WHEN v_treasury THEN (SELECT count(*) FROM public.expenses WHERE organization_id=p_org) ELSE 0 END,
    'overdue_invoice_count',CASE WHEN v_billing THEN (SELECT count(*) FROM public.invoices WHERE organization_id=p_org AND status NOT IN ('draft','cancelled','paid') AND balance_due>0 AND due_date<public.magnisa_business_date()) ELSE 0 END,
    'accepted_quote_count',CASE WHEN v_sales THEN (SELECT count(*) FROM public.quotes WHERE organization_id=p_org AND status IN ('accepted','converted')) ELSE 0 END,
    'months',v_months
  );
END;
$$;
REVOKE ALL ON FUNCTION public.dashboard_metrics(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.dashboard_metrics(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.fail_customer_payment_refund_v1(
  p_org uuid,p_refund_id uuid,p_failure_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,auth
AS $function$
DECLARE v_refund public.customer_payment_refunds%rowtype;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org,'treasury.transfer');
  IF char_length(btrim(coalesce(p_failure_reason,''))) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Le motif de l''échec est obligatoire.';
  END IF;
  SELECT * INTO v_refund FROM public.customer_payment_refunds
  WHERE id=p_refund_id AND organization_id=p_org
  FOR UPDATE;
  IF NOT FOUND OR v_refund.execution_status<>'pending' OR v_refund.status<>'registered' THEN
    RAISE EXCEPTION 'Seule une demande en attente peut être marquée en échec.';
  END IF;
  UPDATE public.customer_payment_refunds
  SET execution_status='failed',failure_reason=btrim(p_failure_reason),updated_at=now()
  WHERE id=v_refund.id AND organization_id=p_org;
  PERFORM public.audit_event(p_org,'customer_payment_refund.failed',
    'customer_payment_refund',v_refund.id,NULL,
    jsonb_build_object('reason',btrim(p_failure_reason)));
  RETURN v_refund.id;
END;
$function$;
REVOKE ALL ON FUNCTION public.fail_customer_payment_refund_v1(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.fail_customer_payment_refund_v1(uuid,uuid,text) TO authenticated;
