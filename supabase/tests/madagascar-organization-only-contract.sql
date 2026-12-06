-- Read-only contract checks for the Madagascar-only organization boundary.
DO $test$
DECLARE
  v_create_org text;
  v_onboarding text;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.organizations'::regclass
      AND conname = 'organizations_reference_currency_mga_only'
      AND convalidated
  ) THEN
    RAISE EXCEPTION 'Organizations must have a validated MGA-only reference currency constraint';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.company_settings'::regclass
      AND conname = 'company_settings_onboarding_country_mg_only'
      AND convalidated
      AND pg_get_constraintdef(oid) ILIKE '%onboarding_profile%country%MG%'
  ) THEN
    RAISE EXCEPTION 'Organization onboarding profiles must reject a foreign establishment country';
  END IF;

  SELECT pg_get_functiondef('public.create_organization(text,text)'::regprocedure)
    INTO v_create_org;
  IF position('must be mga' IN lower(v_create_org)) = 0
     AND position('doit être mga' IN lower(v_create_org)) = 0 THEN
    RAISE EXCEPTION 'Direct organization creation must reject non-MGA reference currencies';
  END IF;

  SELECT pg_get_functiondef('public.magnisa_create_onboarded_company(jsonb)'::regprocedure)
    INTO v_onboarding;
  IF position('v_country <> ''MG''' IN v_onboarding) = 0
     OR position('v_currency <> ''MGA''' IN v_onboarding) = 0 THEN
    RAISE EXCEPTION 'Onboarding RPC must independently reject non-Madagascar organizations and non-MGA base currencies';
  END IF;

  IF has_function_privilege('anon', 'public.create_organization(text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.magnisa_create_onboarded_company(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous users must not execute organization creation RPCs';
  END IF;
END;
$test$;
