-- Forward-only production compatibility migration.
-- The original 20261206110000 file predates the current remote migration ledger head.
-- Keep that file for clean local replay only; this idempotent version applies the
-- Madagascar-only organization boundary after the verified production ledger head.
-- MAGNISA Madagascar-only organization perimeter.
-- Commercial counterparties and their addresses remain international.
-- This migration changes only organization creation boundaries and the
-- organization's reference currency; it does not rewrite existing records.

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.organizations WHERE currency <> 'MGA'
  ) THEN
    RAISE EXCEPTION
      'Madagascar-only migration stopped: existing organizations use a non-MGA reference currency and require a reviewed conversion plan';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.organizations'::regclass
      AND conname = 'organizations_reference_currency_mga_only'
  ) THEN
    ALTER TABLE public.organizations
      ADD CONSTRAINT organizations_reference_currency_mga_only
      CHECK (currency = 'MGA') NOT VALID;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.company_settings
    WHERE onboarding_profile->>'country' IS NOT NULL
      AND onboarding_profile->>'country' <> 'MG'
  ) THEN
    RAISE EXCEPTION
      'Madagascar-only migration stopped: an existing organization profile contains a foreign establishment country and requires review';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.company_settings'::regclass
      AND conname = 'company_settings_onboarding_country_mg_only'
  ) THEN
    ALTER TABLE public.company_settings
      ADD CONSTRAINT company_settings_onboarding_country_mg_only
      CHECK (
        onboarding_profile->>'country' IS NULL
        OR onboarding_profile->>'country' = 'MG'
      ) NOT VALID;
  END IF;
END;
$migration$;

ALTER TABLE public.organizations
  VALIDATE CONSTRAINT organizations_reference_currency_mga_only;

ALTER TABLE public.company_settings
  VALIDATE CONSTRAINT company_settings_onboarding_country_mg_only;

-- Preserve provisioning side effects, restore the intended majority gate,
-- and fix the organization country and reference currency.
-- Keep the current provisioning side effects, enforce MGA, and restore
-- the authenticated majority check that the direct RPC must not bypass.
CREATE OR REPLACE FUNCTION public.create_organization(
  p_name text,
  p_currency text DEFAULT 'MGA'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_org uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise' USING errcode = '28000';
  END IF;

  IF NOT public.has_magnisa_signup_age_check() THEN
    RAISE EXCEPTION 'Enregistre ta date de naissance et confirme ta majorité avant de créer une organisation'
      USING errcode = '28000';
  END IF;

  IF length(trim(p_name)) < 2 THEN
    RAISE EXCEPTION 'Nom d''entreprise invalide';
  END IF;

  IF upper(trim(coalesce(p_currency, ''))) <> 'MGA' THEN
    RAISE EXCEPTION 'La devise de référence des organisations MAGNISA doit être MGA'
      USING errcode = '22023';
  END IF;

  INSERT INTO public.organizations(name, currency)
  VALUES (trim(p_name), upper(trim(p_currency)))
  RETURNING id INTO v_org;

  INSERT INTO public.organization_members(organization_id, user_id, role, status)
  VALUES (v_org, auth.uid(), 'owner', 'active');

  INSERT INTO public.company_settings(organization_id, legal_name, onboarding_profile)
  VALUES (
    v_org,
    trim(p_name),
    jsonb_build_object('country', 'MG', 'currency', 'MGA')
  );

  INSERT INTO public.number_sequences(organization_id, document_type, prefix, next_value, padding)
  VALUES
    (v_org, 'quote', 'DEV-', 1, 5),
    (v_org, 'order', 'CMD-', 1, 5),
    (v_org, 'invoice', 'FAC-', 1, 5),
    (v_org, 'credit_note', 'AV-', 1, 5),
    (v_org, 'payment', 'PAY-', 1, 5),
    (v_org, 'expense', 'DEP-', 1, 5);

  PERFORM public.audit_event(
    v_org,
    'organization.created',
    'organization',
    v_org,
    NULL,
    jsonb_build_object('name', p_name, 'currency', 'MGA', 'country', 'MG')
  );

  RETURN v_org;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_organization(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_organization(text, text) TO authenticated;

-- The server-side onboarding RPC is an independent security boundary.
-- It rejects a forged country or currency even if the browser is bypassed.
CREATE OR REPLACE FUNCTION public.magnisa_create_onboarded_company(p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_org uuid;
  v_name text;
  v_currency text;
  v_sector text;
  v_country text;
  v_region text;
  v_status text;
  v_regime text;
  v_vat text;
  v_start date;
  v_end date;
  v_updated integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Connexion requise' USING errcode = '28000';
  END IF;

  IF jsonb_typeof(p_payload) <> 'object' OR pg_column_size(p_payload) > 32768 THEN
    RAISE EXCEPTION 'Formulaire d’entreprise invalide' USING errcode = '22023';
  END IF;

  v_name := btrim(coalesce(p_payload->>'legalName', ''));
  v_currency := coalesce(p_payload->>'currency', '');
  v_sector := coalesce(p_payload->>'sectorCode', '');
  v_country := coalesce(p_payload->>'country', '');
  v_region := btrim(coalesce(p_payload->>'regionCode', ''));
  v_status := coalesce(p_payload->>'registrationStatus', '');
  v_regime := coalesce(p_payload->>'taxRegime', '');
  v_vat := coalesce(p_payload->>'vatStatus', '');

  IF length(v_name) NOT BETWEEN 2 AND 160
    OR v_currency <> 'MGA'
    OR v_country <> 'MG'
    OR v_sector !~ '^[A-U]$'
    OR length(v_region) NOT BETWEEN 1 AND 120
    OR length(btrim(coalesce(p_payload->>'localityName', ''))) NOT BETWEEN 2 AND 160
    OR length(btrim(coalesce(p_payload->>'primaryActivity', ''))) NOT BETWEEN 2 AND 160
    OR coalesce(p_payload->>'legalForm', '') NOT IN
      ('EI', 'SARL', 'SARLU', 'SA', 'SAU', 'SNC', 'SCS', 'COOPERATIVE', 'ASSOCIATION', 'AUTRE')
    OR v_status NOT IN ('registered', 'pending')
    OR v_regime NOT IN ('', 'IR', 'IS', 'A_VERIFIER')
    OR v_vat NOT IN ('ASSUJETTIE', 'NON_ASSUJETTIE', 'A_VERIFIER')
    OR jsonb_typeof(p_payload->'secondaryActivities') <> 'array'
    OR jsonb_array_length(p_payload->'secondaryActivities') > 100
  THEN
    RAISE EXCEPTION 'Paramètres de création invalides' USING errcode = '22023';
  END IF;

  BEGIN
    v_start := (p_payload->>'fiscalStart')::date;
    v_end := (p_payload->>'fiscalEnd')::date;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Dates d’exercice invalides' USING errcode = '22023';
  END;

  IF v_start IS NULL OR v_end IS NULL OR v_start >= v_end THEN
    RAISE EXCEPTION 'L’exercice comptable doit avoir une date de fin postérieure au début'
      USING errcode = '22023';
  END IF;

  v_org := public.create_organization(v_name, v_currency);

  UPDATE public.company_settings
  SET
    legal_name = v_name,
    trade_name = nullif(btrim(coalesce(p_payload->>'tradeName', '')), ''),
    slogan = nullif(btrim(coalesce(p_payload->>'slogan', '')), ''),
    activity_sector = v_sector,
    address = nullif(btrim(coalesce(p_payload->>'address', '')), ''),
    phone = nullif(btrim(coalesce(p_payload->>'phone', '')), ''),
    email = nullif(btrim(coalesce(p_payload->>'email', '')), ''),
    tax_id = nullif(btrim(coalesce(p_payload->>'nif', '')), ''),
    stat_id = nullif(btrim(coalesce(p_payload->>'stat', '')), ''),
    registry_id = nullif(btrim(coalesce(p_payload->>'rcs', '')), ''),
    income_tax_regime = nullif(v_regime, ''),
    vat_status = v_vat,
    fiscal_profile_confirmed = false,
    fiscal_profile_source = 'DÉCLARATION À CONFIRMER',
    onboarding_profile = p_payload,
    updated_at = now()
  WHERE organization_id = v_org;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'Enregistrement des paramètres de l’entreprise impossible';
  END IF;

  RETURN v_org;
END;
$function$;

REVOKE ALL ON FUNCTION public.magnisa_create_onboarded_company(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnisa_create_onboarded_company(jsonb) TO authenticated;
