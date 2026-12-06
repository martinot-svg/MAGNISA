-- Preserve immutable extracted evidence while recording user corrections separately.
ALTER TABLE public.financial_bank_statement_lines
  ADD COLUMN IF NOT EXISTS correction_metadata jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.financial_bank_statement_lines
  ADD CONSTRAINT financial_bank_statement_lines_correction_metadata_array_check
  CHECK (jsonb_typeof(correction_metadata) = 'array');


-- Move review provenance out of raw_data on import. The parser places a
-- temporary review envelope there so the existing create RPC can carry it;
-- the trigger stores it in the dedicated audit column and strips the envelope,
-- leaving the original extracted source payload unchanged.
CREATE OR REPLACE FUNCTION public.capture_financial_bank_statement_review_metadata()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_review jsonb;
BEGIN
  v_review := NEW.raw_data -> '__magnisa_review';
  IF v_review IS NOT NULL THEN
    IF jsonb_typeof(v_review) IS DISTINCT FROM 'object'
       OR jsonb_typeof(v_review -> 'corrections') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Métadonnées de correction du relevé invalides.';
    END IF;
    NEW.correction_metadata := coalesce(NEW.correction_metadata, '[]'::jsonb)
      || jsonb_build_array(v_review);
    NEW.raw_data := NEW.raw_data - '__magnisa_review';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS financial_bank_statement_review_metadata_capture
  ON public.financial_bank_statement_lines;
CREATE TRIGGER financial_bank_statement_review_metadata_capture
BEFORE INSERT ON public.financial_bank_statement_lines
FOR EACH ROW
EXECUTE FUNCTION public.capture_financial_bank_statement_review_metadata();
REVOKE ALL ON FUNCTION public.capture_financial_bank_statement_review_metadata() FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.capture_financial_bank_statement_review_metadata() OWNER TO postgres;


-- Preserve review history from rows imported before this trigger existed.
UPDATE public.financial_bank_statement_lines
SET correction_metadata = correction_metadata || jsonb_build_array(raw_data -> '__magnisa_review'),
    raw_data = raw_data - '__magnisa_review'
WHERE raw_data ? '__magnisa_review';


CREATE OR REPLACE FUNCTION public.correct_financial_bank_statement_line(
  p_org uuid,
  p_line uuid,
  p_expected jsonb,
  p_corrected jsonb,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_line public.financial_bank_statement_lines%rowtype;
  v_statement public.financial_bank_statements%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_allowed text[] := ARRAY['transaction_date','value_date','description','reference','amount','running_balance','external_id'];
  v_key text;
  v_date date;
  v_value_date date;
  v_amount numeric;
  v_running numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentification requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.reconcile');

  IF jsonb_typeof(p_expected) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_corrected) IS DISTINCT FROM 'object'
     OR p_corrected = '{}'::jsonb THEN
    RAISE EXCEPTION 'Données de correction invalides.';
  END IF;
  FOR v_key IN SELECT jsonb_object_keys(p_corrected) LOOP
    IF NOT v_key = ANY(v_allowed) THEN
      RAISE EXCEPTION 'Champ de correction non autorisé : %.', v_key;
    END IF;
  END LOOP;
  IF length(coalesce(p_reason,'')) > 500 THEN
    RAISE EXCEPTION 'Le motif de correction dépasse 500 caractères.';
  END IF;

  SELECT * INTO v_line
  FROM public.financial_bank_statement_lines
  WHERE id=p_line AND organization_id=p_org
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ligne de relevé introuvable.'; END IF;

  SELECT * INTO v_statement
  FROM public.financial_bank_statements
  WHERE id=v_line.statement_id AND organization_id=p_org
  FOR UPDATE;
  IF NOT FOUND OR v_statement.status IN ('cancelled','reconciled') THEN
    RAISE EXCEPTION 'Ce relevé est verrouillé et ne peut plus être corrigé.';
  END IF;
  IF v_line.match_status <> 'unmatched' THEN
    RAISE EXCEPTION 'Seules les lignes non rapprochées peuvent être corrigées.';
  END IF;

  v_before := jsonb_build_object(
    'transaction_date',v_line.transaction_date,
    'value_date',v_line.value_date,
    'description',v_line.description,
    'reference',v_line.reference,
    'amount',v_line.amount,
    'running_balance',v_line.running_balance,
    'external_id',v_line.external_id
  );
  IF p_expected IS DISTINCT FROM v_before THEN
    RAISE EXCEPTION 'La ligne a changé depuis son affichage. Recharge le relevé avant de corriger.';
  END IF;

  IF p_corrected ? 'transaction_date'
     AND coalesce(p_corrected->>'transaction_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Format de date de transaction invalide (AAAA-MM-JJ attendu).';
  END IF;
  IF p_corrected ? 'value_date'
     AND coalesce(p_corrected->>'value_date','') <> ''
     AND (p_corrected->>'value_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Format de date de valeur invalide (AAAA-MM-JJ attendu).';
  END IF;
  IF p_corrected ? 'amount'
     AND coalesce(p_corrected->>'amount','') !~ '^-?[0-9]+([.][0-9]{1,2})?$' THEN
    RAISE EXCEPTION 'Le montant doit comporter au maximum deux décimales.';
  END IF;
  IF p_corrected ? 'running_balance'
     AND coalesce(p_corrected->>'running_balance','') <> ''
     AND (p_corrected->>'running_balance') !~ '^-?[0-9]+([.][0-9]{1,2})?$' THEN
    RAISE EXCEPTION 'Le solde doit comporter au maximum deux décimales.';
  END IF;

  BEGIN
    v_date := CASE WHEN p_corrected ? 'transaction_date' THEN (p_corrected->>'transaction_date')::date ELSE v_line.transaction_date END;
    v_value_date := CASE WHEN p_corrected ? 'value_date' THEN nullif(p_corrected->>'value_date','')::date ELSE v_line.value_date END;
    v_amount := CASE WHEN p_corrected ? 'amount' THEN (p_corrected->>'amount')::numeric ELSE v_line.amount END;
    v_running := CASE WHEN p_corrected ? 'running_balance' THEN nullif(p_corrected->>'running_balance','')::numeric ELSE v_line.running_balance END;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Date ou montant de correction invalide.';
  END;

  IF v_date < v_statement.period_start OR v_date > v_statement.period_end
     OR v_amount IS NULL OR v_amount = 0
     OR (p_corrected ? 'description' AND (p_corrected->>'description' IS NULL OR length(p_corrected->>'description') > 2000))
     OR (p_corrected ? 'reference' AND length(coalesce(p_corrected->>'reference','')) > 500)
     OR (p_corrected ? 'external_id' AND length(coalesce(p_corrected->>'external_id','')) > 255)
     OR (p_corrected ? 'amount' AND round(v_amount,2) <> v_amount)
     OR (p_corrected ? 'running_balance' AND v_running IS NOT NULL AND round(v_running,2) <> v_running) THEN
    RAISE EXCEPTION 'La correction dépasse les limites autorisées ou sort de la période du relevé.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET transaction_date=v_date,
      value_date=v_value_date,
      description=CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE description END,
      reference=CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE reference END,
      amount=v_amount,
      running_balance=v_running,
      external_id=CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE external_id END,
      correction_metadata=correction_metadata || jsonb_build_array(jsonb_build_object(
        'corrected_by',auth.uid(),
        'corrected_at',now(),
        'reason',nullif(btrim(p_reason),''),
        'before',v_before,
        'after',jsonb_build_object(
          'transaction_date',v_date,
          'value_date',v_value_date,
          'description',CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE v_line.description END,
          'reference',CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE v_line.reference END,
          'amount',v_amount,
          'running_balance',v_running,
          'external_id',CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE v_line.external_id END
        )
      ))
  WHERE id=v_line.id AND organization_id=p_org;

  SELECT jsonb_build_object(
    'transaction_date',transaction_date,'value_date',value_date,'description',description,
    'reference',reference,'amount',amount,'running_balance',running_balance,'external_id',external_id
  ) INTO v_after
  FROM public.financial_bank_statement_lines WHERE id=v_line.id;

  PERFORM public.audit_event(
    p_org,'treasury.bank_statement.line_corrected',
    'financial_bank_statement_line',v_line.id,v_before,v_after
  );
  RETURN v_line.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) TO authenticated;
ALTER FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) OWNER TO postgres;
 THEN
    RAISE EXCEPTION 'Format de date de transaction invalide (AAAA-MM-JJ attendu).';
  END IF;
  IF p_corrected ? 'value_date'
     AND coalesce(p_corrected->>'value_date','') <> ''
     AND (p_corrected->>'value_date') !~ '^\\d{4}-\\d{2}-\\d{2} WHEN p_corrected ? 'transaction_date' THEN (p_corrected->>'transaction_date')::date ELSE v_line.transaction_date END;
    v_value_date := CASE WHEN p_corrected ? 'value_date' THEN nullif(p_corrected->>'value_date','')::date ELSE v_line.value_date END;
    v_amount := CASE WHEN p_corrected ? 'amount' THEN (p_corrected->>'amount')::numeric(20,2) ELSE v_line.amount END;
    v_running := CASE WHEN p_corrected ? 'running_balance' THEN nullif(p_corrected->>'running_balance','')::numeric(20,2) ELSE v_line.running_balance END;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Date ou montant de correction invalide.';
  END;

  IF v_date < v_statement.period_start OR v_date > v_statement.period_end
     OR v_amount IS NULL OR v_amount = 0
     OR (p_corrected ? 'description' AND (p_corrected->>'description' IS NULL OR length(p_corrected->>'description') > 1000))
     OR (p_corrected ? 'reference' AND length(coalesce(p_corrected->>'reference','')) > 250)
     OR (p_corrected ? 'external_id' AND length(coalesce(p_corrected->>'external_id','')) > 250)
     OR (p_corrected ? 'amount' AND round(v_amount,2) <> v_amount)
     OR (p_corrected ? 'running_balance' AND v_running IS NOT NULL AND round(v_running,2) <> v_running) THEN
    RAISE EXCEPTION 'La correction dépasse les limites autorisées ou sort de la période du relevé.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET transaction_date=v_date,
      value_date=v_value_date,
      description=CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE description END,
      reference=CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE reference END,
      amount=v_amount,
      running_balance=v_running,
      external_id=CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE external_id END,
      correction_metadata=correction_metadata || jsonb_build_array(jsonb_build_object(
        'corrected_by',auth.uid(),
        'corrected_at',now(),
        'reason',nullif(btrim(p_reason),''),
        'before',v_before,
        'after',jsonb_build_object(
          'transaction_date',v_date,
          'value_date',v_value_date,
          'description',CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE v_line.description END,
          'reference',CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE v_line.reference END,
          'amount',v_amount,
          'running_balance',v_running,
          'external_id',CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE v_line.external_id END
        )
      ))
  WHERE id=v_line.id AND organization_id=p_org;

  SELECT jsonb_build_object(
    'transaction_date',transaction_date,'value_date',value_date,'description',description,
    'reference',reference,'amount',amount,'running_balance',running_balance,'external_id',external_id
  ) INTO v_after
  FROM public.financial_bank_statement_lines WHERE id=v_line.id;

  PERFORM public.audit_event(
    p_org,'treasury.bank_statement.line_corrected',
    'financial_bank_statement_line',v_line.id,v_before,v_after
  );
  RETURN v_line.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) TO authenticated;
 THEN
    RAISE EXCEPTION 'Format de date de valeur invalide (AAAA-MM-JJ attendu).';
  END IF;
  IF p_corrected ? 'amount'
     AND coalesce(p_corrected->>'amount','') !~ '^-?[0-9]+([.][0-9]{1,2})? WHEN p_corrected ? 'transaction_date' THEN (p_corrected->>'transaction_date')::date ELSE v_line.transaction_date END;
    v_value_date := CASE WHEN p_corrected ? 'value_date' THEN nullif(p_corrected->>'value_date','')::date ELSE v_line.value_date END;
    v_amount := CASE WHEN p_corrected ? 'amount' THEN (p_corrected->>'amount')::numeric(20,2) ELSE v_line.amount END;
    v_running := CASE WHEN p_corrected ? 'running_balance' THEN nullif(p_corrected->>'running_balance','')::numeric(20,2) ELSE v_line.running_balance END;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Date ou montant de correction invalide.';
  END;

  IF v_date < v_statement.period_start OR v_date > v_statement.period_end
     OR v_amount IS NULL OR v_amount = 0
     OR (p_corrected ? 'description' AND (p_corrected->>'description' IS NULL OR length(p_corrected->>'description') > 1000))
     OR (p_corrected ? 'reference' AND length(coalesce(p_corrected->>'reference','')) > 250)
     OR (p_corrected ? 'external_id' AND length(coalesce(p_corrected->>'external_id','')) > 250)
     OR (p_corrected ? 'amount' AND round(v_amount,2) <> v_amount)
     OR (p_corrected ? 'running_balance' AND v_running IS NOT NULL AND round(v_running,2) <> v_running) THEN
    RAISE EXCEPTION 'La correction dépasse les limites autorisées ou sort de la période du relevé.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET transaction_date=v_date,
      value_date=v_value_date,
      description=CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE description END,
      reference=CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE reference END,
      amount=v_amount,
      running_balance=v_running,
      external_id=CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE external_id END,
      correction_metadata=correction_metadata || jsonb_build_array(jsonb_build_object(
        'corrected_by',auth.uid(),
        'corrected_at',now(),
        'reason',nullif(btrim(p_reason),''),
        'before',v_before,
        'after',jsonb_build_object(
          'transaction_date',v_date,
          'value_date',v_value_date,
          'description',CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE v_line.description END,
          'reference',CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE v_line.reference END,
          'amount',v_amount,
          'running_balance',v_running,
          'external_id',CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE v_line.external_id END
        )
      ))
  WHERE id=v_line.id AND organization_id=p_org;

  SELECT jsonb_build_object(
    'transaction_date',transaction_date,'value_date',value_date,'description',description,
    'reference',reference,'amount',amount,'running_balance',running_balance,'external_id',external_id
  ) INTO v_after
  FROM public.financial_bank_statement_lines WHERE id=v_line.id;

  PERFORM public.audit_event(
    p_org,'treasury.bank_statement.line_corrected',
    'financial_bank_statement_line',v_line.id,v_before,v_after
  );
  RETURN v_line.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) TO authenticated;
 THEN
    RAISE EXCEPTION 'Le montant doit comporter au maximum deux décimales.';
  END IF;
  IF p_corrected ? 'running_balance'
     AND coalesce(p_corrected->>'running_balance','') <> ''
     AND (p_corrected->>'running_balance') !~ '^-?[0-9]+([.][0-9]{1,2})? WHEN p_corrected ? 'transaction_date' THEN (p_corrected->>'transaction_date')::date ELSE v_line.transaction_date END;
    v_value_date := CASE WHEN p_corrected ? 'value_date' THEN nullif(p_corrected->>'value_date','')::date ELSE v_line.value_date END;
    v_amount := CASE WHEN p_corrected ? 'amount' THEN (p_corrected->>'amount')::numeric(20,2) ELSE v_line.amount END;
    v_running := CASE WHEN p_corrected ? 'running_balance' THEN nullif(p_corrected->>'running_balance','')::numeric(20,2) ELSE v_line.running_balance END;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Date ou montant de correction invalide.';
  END;

  IF v_date < v_statement.period_start OR v_date > v_statement.period_end
     OR v_amount IS NULL OR v_amount = 0
     OR (p_corrected ? 'description' AND (p_corrected->>'description' IS NULL OR length(p_corrected->>'description') > 1000))
     OR (p_corrected ? 'reference' AND length(coalesce(p_corrected->>'reference','')) > 250)
     OR (p_corrected ? 'external_id' AND length(coalesce(p_corrected->>'external_id','')) > 250)
     OR (p_corrected ? 'amount' AND round(v_amount,2) <> v_amount)
     OR (p_corrected ? 'running_balance' AND v_running IS NOT NULL AND round(v_running,2) <> v_running) THEN
    RAISE EXCEPTION 'La correction dépasse les limites autorisées ou sort de la période du relevé.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET transaction_date=v_date,
      value_date=v_value_date,
      description=CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE description END,
      reference=CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE reference END,
      amount=v_amount,
      running_balance=v_running,
      external_id=CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE external_id END,
      correction_metadata=correction_metadata || jsonb_build_array(jsonb_build_object(
        'corrected_by',auth.uid(),
        'corrected_at',now(),
        'reason',nullif(btrim(p_reason),''),
        'before',v_before,
        'after',jsonb_build_object(
          'transaction_date',v_date,
          'value_date',v_value_date,
          'description',CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE v_line.description END,
          'reference',CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE v_line.reference END,
          'amount',v_amount,
          'running_balance',v_running,
          'external_id',CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE v_line.external_id END
        )
      ))
  WHERE id=v_line.id AND organization_id=p_org;

  SELECT jsonb_build_object(
    'transaction_date',transaction_date,'value_date',value_date,'description',description,
    'reference',reference,'amount',amount,'running_balance',running_balance,'external_id',external_id
  ) INTO v_after
  FROM public.financial_bank_statement_lines WHERE id=v_line.id;

  PERFORM public.audit_event(
    p_org,'treasury.bank_statement.line_corrected',
    'financial_bank_statement_line',v_line.id,v_before,v_after
  );
  RETURN v_line.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) TO authenticated;
 THEN
    RAISE EXCEPTION 'Le solde doit comporter au maximum deux décimales.';
  END IF;

  BEGIN
    v_date := CASE WHEN p_corrected ? 'transaction_date' THEN (p_corrected->>'transaction_date')::date ELSE v_line.transaction_date END;
    v_value_date := CASE WHEN p_corrected ? 'value_date' THEN nullif(p_corrected->>'value_date','')::date ELSE v_line.value_date END;
    v_amount := CASE WHEN p_corrected ? 'amount' THEN (p_corrected->>'amount')::numeric(20,2) ELSE v_line.amount END;
    v_running := CASE WHEN p_corrected ? 'running_balance' THEN nullif(p_corrected->>'running_balance','')::numeric(20,2) ELSE v_line.running_balance END;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Date ou montant de correction invalide.';
  END;

  IF v_date < v_statement.period_start OR v_date > v_statement.period_end
     OR v_amount IS NULL OR v_amount = 0
     OR (p_corrected ? 'description' AND (p_corrected->>'description' IS NULL OR length(p_corrected->>'description') > 1000))
     OR (p_corrected ? 'reference' AND length(coalesce(p_corrected->>'reference','')) > 250)
     OR (p_corrected ? 'external_id' AND length(coalesce(p_corrected->>'external_id','')) > 250)
     OR (p_corrected ? 'amount' AND round(v_amount,2) <> v_amount)
     OR (p_corrected ? 'running_balance' AND v_running IS NOT NULL AND round(v_running,2) <> v_running) THEN
    RAISE EXCEPTION 'La correction dépasse les limites autorisées ou sort de la période du relevé.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET transaction_date=v_date,
      value_date=v_value_date,
      description=CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE description END,
      reference=CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE reference END,
      amount=v_amount,
      running_balance=v_running,
      external_id=CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE external_id END,
      correction_metadata=correction_metadata || jsonb_build_array(jsonb_build_object(
        'corrected_by',auth.uid(),
        'corrected_at',now(),
        'reason',nullif(btrim(p_reason),''),
        'before',v_before,
        'after',jsonb_build_object(
          'transaction_date',v_date,
          'value_date',v_value_date,
          'description',CASE WHEN p_corrected ? 'description' THEN p_corrected->>'description' ELSE v_line.description END,
          'reference',CASE WHEN p_corrected ? 'reference' THEN nullif(btrim(p_corrected->>'reference'),'') ELSE v_line.reference END,
          'amount',v_amount,
          'running_balance',v_running,
          'external_id',CASE WHEN p_corrected ? 'external_id' THEN nullif(btrim(p_corrected->>'external_id'),'') ELSE v_line.external_id END
        )
      ))
  WHERE id=v_line.id AND organization_id=p_org;

  SELECT jsonb_build_object(
    'transaction_date',transaction_date,'value_date',value_date,'description',description,
    'reference',reference,'amount',amount,'running_balance',running_balance,'external_id',external_id
  ) INTO v_after
  FROM public.financial_bank_statement_lines WHERE id=v_line.id;

  PERFORM public.audit_event(
    p_org,'treasury.bank_statement.line_corrected',
    'financial_bank_statement_line',v_line.id,v_before,v_after
  );
  RETURN v_line.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_financial_bank_statement_line(uuid,uuid,jsonb,jsonb,text) TO authenticated;
