-- Forward-only reconciliation of signup majority and onboarding functions.
-- The earlier source migrations were not recorded in the production migration ledger.
-- This migration installs their verified intended behavior without rewriting history.

CREATE OR REPLACE FUNCTION public.has_magnisa_signup_age_check()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM private.magnisa_signup_age_checks AS a
      WHERE a.user_id = auth.uid()
    );
$function$;

REVOKE ALL ON FUNCTION public.has_magnisa_signup_age_check() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_magnisa_signup_age_check() TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_to_organization_invitation(
  p_organization_id uuid,
  p_accept boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user uuid;
  v_email_confirmed_at timestamptz;
  v_status text;
BEGIN
  v_user := auth.uid();
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Connexion requise' USING errcode = '28000';
  END IF;
  IF p_organization_id IS NULL OR p_accept IS NULL THEN
    RAISE EXCEPTION 'Réponse à l’invitation invalide' USING errcode = '22023';
  END IF;

  SELECT u.email_confirmed_at
    INTO v_email_confirmed_at
  FROM auth.users AS u
  WHERE u.id = v_user;

  IF v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Confirmez votre adresse e-mail avant de répondre à cette invitation'
      USING errcode = '28000';
  END IF;

  IF p_accept AND NOT EXISTS (
    SELECT 1
    FROM private.magnisa_signup_age_checks AS a
    WHERE a.user_id = v_user
  ) THEN
    RAISE EXCEPTION 'Enregistre ta date de naissance et confirme ta majorité avant de rejoindre une équipe'
      USING errcode = '28000';
  END IF;

  SELECT om.status
    INTO v_status
  FROM public.organization_members AS om
  WHERE om.organization_id = p_organization_id
    AND om.user_id = v_user
  FOR UPDATE;

  IF NOT FOUND OR v_status <> 'invited' THEN
    RAISE EXCEPTION 'Invitation indisponible ou déjà traitée'
      USING errcode = 'P0002';
  END IF;

  UPDATE public.organization_members
  SET status = CASE WHEN p_accept THEN 'active' ELSE 'declined' END
  WHERE organization_id = p_organization_id
    AND user_id = v_user
    AND status = 'invited';

  UPDATE public.notifications
  SET read_at = COALESCE(read_at, now()),
      archived_at = COALESCE(archived_at, now())
  WHERE organization_id = p_organization_id
    AND recipient_user_id = v_user
    AND entity_type = 'organization_invitation'
    AND entity_id = p_organization_id
    AND archived_at IS NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.respond_to_organization_invitation(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_organization_invitation(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_organization(
  p_name text,
  p_currency text DEFAULT 'MGA'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise' USING errcode = '28000';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM private.magnisa_signup_age_checks
    WHERE user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Enregistre ta date de naissance et confirme ta majorité avant de créer une organisation'
      USING errcode = '28000';
  END IF;

  IF length(trim(p_name)) < 2 THEN
    RAISE EXCEPTION 'Nom d''entreprise invalide';
  END IF;

  INSERT INTO public.organizations(name, currency)
  VALUES (trim(p_name), upper(trim(p_currency)))
  RETURNING id INTO v_org;

  INSERT INTO public.organization_members(organization_id, user_id, role, status)
  VALUES (v_org, auth.uid(), 'owner', 'active');

  INSERT INTO public.company_settings(organization_id, legal_name)
  VALUES (v_org, trim(p_name));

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
    jsonb_build_object('name', p_name, 'currency', p_currency)
  );

  RETURN v_org;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_organization(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_organization(text, text) TO authenticated;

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
  v_currency := coalesce(p_payload->>'currency', 'MGA');
  v_sector := coalesce(p_payload->>'sectorCode', '');
  v_region := coalesce(p_payload->>'regionCode', '');
  v_status := coalesce(p_payload->>'registrationStatus', '');
  v_regime := coalesce(p_payload->>'taxRegime', '');
  v_vat := coalesce(p_payload->>'vatStatus', '');

  IF length(v_name) NOT BETWEEN 2 AND 160
    OR v_currency NOT IN ('MGA', 'EUR', 'USD')
    OR v_sector !~ '^[A-U]$'
    OR v_region !~ '^9(0[1-9]|1[0-9]|2[0-4])$'
    OR coalesce(p_payload->>'country', '') <> 'MG'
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
