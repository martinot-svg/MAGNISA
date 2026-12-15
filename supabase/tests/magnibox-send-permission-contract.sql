DO $contract$
DECLARE
  v_definition text;
  v_normalized text;
  v_cashier text;
BEGIN
  SELECT pg_get_functiondef('public.has_org_permission(uuid,text)'::regprocedure)
    INTO v_definition;
  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'has_org_permission(uuid,text) is missing';
  END IF;
  v_normalized := regexp_replace(v_definition, E'\\s+', '', 'g');

  IF position('''email.send''' in v_definition) = 0 THEN
    RAISE EXCEPTION 'NEXUS SQL permission map is missing email.send';
  END IF;

  IF position('WHEN''admin''THENp_permission=ANY(ARRAY[' in v_normalized) = 0
    OR position('WHEN''director''THENp_permission=ANY(ARRAY[' in v_normalized) = 0
    OR position('WHEN''finance_manager''THENp_permission=ANY(ARRAY[' in v_normalized) = 0
    OR position('WHEN''accountant''THENp_permission=ANY(ARRAY[' in v_normalized) = 0
    OR position('WHEN''sales''THENp_permission=ANY(ARRAY[' in v_normalized) = 0 THEN
    RAISE EXCEPTION 'MAGNIBOX email.send role defaults are incomplete';
  END IF;

  v_cashier := substring(v_normalized from position('WHEN''cashier''THEN' in v_normalized));
  IF position('WHEN''cashier''THENp_permission=ANY(ARRAY[' in v_normalized) = 0
    OR position('''email.send''' in v_cashier) > 0 THEN
    RAISE EXCEPTION 'Cashier must not receive MAGNIBOX email.send by default';
  END IF;

  IF position('''projects.manage''' in v_definition) = 0
    OR position('''budget.manage''' in v_definition) = 0 THEN
    RAISE EXCEPTION 'Project/budget permission defaults were lost while restoring email.send';
  END IF;
END;
$contract$;
