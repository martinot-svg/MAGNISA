-- Dedicated reconciliation permission is limited to finance and management roles.
DO $$
DECLARE
  v_source text;
  v_normalized_source text;
BEGIN
  SELECT p.prosrc INTO v_source
  FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.has_org_permission(uuid,text)');

  IF v_source IS NULL THEN
    RAISE EXCEPTION 'has_org_permission(uuid, text) is missing';
  END IF;

  v_normalized_source := regexp_replace(v_source, '\s+', '', 'g');

  IF position('treasury.reconcile' in v_source) = 0 THEN
    RAISE EXCEPTION 'Default SQL permission map is missing treasury.reconcile';
  END IF;

  -- Ignore formatting and line breaks: assert the actual cashier allowlist.
  IF position(
    'WHEN''cashier''THENp_permission=ANY(ARRAY[''payments.record'',''expenses.record'',''treasury.view'',''billing.view''])'
    in v_normalized_source
  ) = 0 THEN
    RAISE EXCEPTION 'Cashier role must remain read-only for bank reconciliation';
  END IF;
END;
$$;
