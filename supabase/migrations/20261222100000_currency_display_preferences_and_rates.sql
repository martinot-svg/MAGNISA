-- MAGNISA display-currency preferences and official reference-rate storage.
-- Display preferences never alter transactional or accounting source amounts.

CREATE TABLE IF NOT EXISTS public.user_display_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_currency text NOT NULL DEFAULT 'MGA'
    CHECK (display_currency IN ('MGA','EUR','USD')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_display_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_display_preferences_select_own ON public.user_display_preferences;
CREATE POLICY user_display_preferences_select_own
  ON public.user_display_preferences FOR SELECT TO authenticated
  USING (user_id = auth.uid());
DROP POLICY IF EXISTS user_display_preferences_insert_own ON public.user_display_preferences;
CREATE POLICY user_display_preferences_insert_own
  ON public.user_display_preferences FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS user_display_preferences_update_own ON public.user_display_preferences;
CREATE POLICY user_display_preferences_update_own
  ON public.user_display_preferences FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE ALL ON public.user_display_preferences FROM anon;
REVOKE DELETE ON public.user_display_preferences FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.user_display_preferences TO authenticated;

CREATE TABLE IF NOT EXISTS public.organization_display_preferences (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  display_currency text
    CHECK (display_currency IS NULL OR display_currency IN ('MGA','EUR','USD')),
  module_settings jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(module_settings) = 'object'),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.organization_display_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS organization_display_preferences_member_read
  ON public.organization_display_preferences;
CREATE POLICY organization_display_preferences_member_read
  ON public.organization_display_preferences FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));
REVOKE ALL ON public.organization_display_preferences FROM anon, authenticated;
GRANT SELECT ON public.organization_display_preferences TO authenticated;
GRANT ALL ON public.organization_display_preferences TO service_role;

CREATE OR REPLACE FUNCTION public.get_organization_currency_display_preferences(p_org uuid)
RETURNS TABLE(display_currency text, module_settings jsonb)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_org_access(p_org);
  RETURN QUERY
    SELECT p.display_currency, p.module_settings
      FROM public.organization_display_preferences p
     WHERE p.organization_id = p_org;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::text, '{}'::jsonb;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_organization_currency_display_preferences(
  p_org uuid,
  p_display_currency text DEFAULT NULL,
  p_module_settings jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'settings.manage');

  IF p_display_currency IS NOT NULL
     AND p_display_currency NOT IN ('MGA','EUR','USD') THEN
    RAISE EXCEPTION 'Devise d’affichage non prise en charge';
  END IF;
  IF p_module_settings IS NOT NULL
     AND jsonb_typeof(p_module_settings) <> 'object' THEN
    RAISE EXCEPTION 'Les réglages de module doivent être un objet JSON';
  END IF;

  INSERT INTO public.organization_display_preferences(
    organization_id, display_currency, module_settings, updated_by, updated_at
  ) VALUES (
    p_org, p_display_currency, COALESCE(p_module_settings, '{}'::jsonb), auth.uid(), now()
  )
  ON CONFLICT (organization_id) DO UPDATE SET
    display_currency = EXCLUDED.display_currency,
    module_settings = CASE WHEN p_module_settings IS NULL
      THEN organization_display_preferences.module_settings
      ELSE EXCLUDED.module_settings END,
    updated_by = auth.uid(),
    updated_at = now();
END;
$function$;

REVOKE ALL ON FUNCTION public.get_organization_currency_display_preferences(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_organization_currency_display_preferences(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.set_organization_currency_display_preferences(uuid,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_organization_currency_display_preferences(uuid,text,jsonb) TO authenticated;

-- Rates are stored as MGA per one unit of foreign currency. Only trusted
-- server-side ingestion (service_role) can write; clients can only read.
CREATE TABLE IF NOT EXISTS public.currency_exchange_rates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  base_currency text NOT NULL CHECK (base_currency IN ('EUR','USD')),
  quote_currency text NOT NULL DEFAULT 'MGA' CHECK (quote_currency = 'MGA'),
  rate numeric(24,10) NOT NULL CHECK (rate > 0),
  source_code text NOT NULL CHECK (source_code IN ('BFM_REFERENCE','DOUANES_WEEKLY')),
  source_label text NOT NULL,
  source_url text NOT NULL,
  rate_date date NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (base_currency, quote_currency, source_code, rate_date)
);

CREATE INDEX IF NOT EXISTS currency_exchange_rates_latest_idx
  ON public.currency_exchange_rates(base_currency, source_code, rate_date DESC, checked_at DESC);

ALTER TABLE public.currency_exchange_rates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS currency_exchange_rates_authenticated_read
  ON public.currency_exchange_rates;
CREATE POLICY currency_exchange_rates_authenticated_read
  ON public.currency_exchange_rates FOR SELECT TO authenticated
  USING (true);
REVOKE ALL ON public.currency_exchange_rates FROM anon, authenticated;
GRANT SELECT ON public.currency_exchange_rates TO authenticated;
GRANT ALL ON public.currency_exchange_rates TO service_role;
