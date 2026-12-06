-- Enforce statement date during server-side manual matching.
CREATE OR REPLACE FUNCTION public.match_financial_bank_statement_line(
  p_org uuid,p_line uuid,p_transaction uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp
AS $function$
DECLARE
  v_line public.financial_bank_statement_lines%rowtype;
  v_statement public.financial_bank_statements%rowtype;
  v_transaction public.financial_transactions%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentification requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org,'treasury.reconcile');

  SELECT * INTO v_line FROM public.financial_bank_statement_lines
  WHERE id=p_line AND organization_id=p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ligne de relevé introuvable.'; END IF;
  SELECT * INTO v_statement FROM public.financial_bank_statements
  WHERE id=v_line.statement_id AND organization_id=p_org FOR UPDATE;
  IF NOT FOUND OR v_statement.status IN ('cancelled','reconciled') THEN
    RAISE EXCEPTION 'Ce relevé ne peut plus être modifié.';
  END IF;
  IF v_line.match_status='matched' THEN
    IF v_line.matched_transaction_id=p_transaction THEN RETURN v_line.id; END IF;
    RAISE EXCEPTION 'Cette ligne est déjà rapprochée avec un autre mouvement.';
  END IF;

  SELECT * INTO v_transaction FROM public.financial_transactions
  WHERE id=p_transaction AND organization_id=p_org
    AND financial_account_id=v_statement.financial_account_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Le mouvement doit appartenir au même compte et à la même organisation.';
  END IF;
  IF v_transaction.amount<>v_line.amount THEN
    RAISE EXCEPTION 'Le montant du mouvement ne correspond pas au relevé.';
  END IF;
  IF v_transaction.transaction_date<>v_line.transaction_date THEN
    RAISE EXCEPTION 'La date du mouvement ne correspond pas à la date du relevé.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET match_status='matched',matched_transaction_id=v_transaction.id,match_method='manual',
      matched_by=auth.uid(),matched_at=now()
  WHERE id=v_line.id AND organization_id=p_org;
  UPDATE public.financial_bank_statements
  SET status='reconciling',updated_at=now()
  WHERE id=v_statement.id AND organization_id=p_org AND status='imported';
  PERFORM public.audit_event(p_org,'treasury.bank_statement.line_matched',
    'financial_bank_statement_line',v_line.id,NULL,
    jsonb_build_object('statement_id',v_statement.id,'transaction_id',v_transaction.id,'amount',v_line.amount));
  RETURN v_line.id;
END;
$function$;

ALTER FUNCTION public.match_financial_bank_statement_line(uuid,uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.match_financial_bank_statement_line(uuid,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.match_financial_bank_statement_line(uuid,uuid,uuid) TO authenticated;
