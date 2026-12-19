-- Organization-level commercial pricing configuration and immutable document snapshots.
-- NULL settings deliberately preserve legacy behavior until an administrator chooses both modes.

BEGIN;

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS price_entry_mode text,
  ADD COLUMN IF NOT EXISTS amount_display_mode text;

ALTER TABLE public.company_settings
  DROP CONSTRAINT IF EXISTS company_settings_price_entry_mode_check,
  ADD CONSTRAINT company_settings_price_entry_mode_check
    CHECK (price_entry_mode IS NULL OR price_entry_mode IN ('ht','ttc')),
  DROP CONSTRAINT IF EXISTS company_settings_amount_display_mode_check,
  ADD CONSTRAINT company_settings_amount_display_mode_check
    CHECK (amount_display_mode IS NULL OR amount_display_mode IN ('ht','ttc','both'));

ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS commercial_pricing_snapshot jsonb;
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS commercial_pricing_snapshot jsonb;

CREATE OR REPLACE FUNCTION public.capture_commercial_pricing_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_currency text;
  v_settings public.company_settings%rowtype;
  v_should_capture boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.commercial_pricing_snapshot IS NOT NULL THEN
    IF NEW.commercial_pricing_snapshot IS DISTINCT FROM OLD.commercial_pricing_snapshot THEN
      RAISE EXCEPTION 'Le snapshot fiscal commercial est immuable';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.commercial_pricing_snapshot IS NOT NULL THEN
    RAISE EXCEPTION 'Le snapshot fiscal commercial est généré exclusivement par la base';
  END IF;

  IF TG_TABLE_NAME = 'invoices' THEN
    v_should_capture := NEW.status = 'issued';
  ELSIF TG_TABLE_NAME = 'quotes' THEN
    v_should_capture := NEW.status IN ('sent','accepted','converted');
  END IF;

  IF NOT v_should_capture THEN
    RETURN NEW;
  END IF;

  SELECT currency INTO v_currency
  FROM public.organizations
  WHERE id = NEW.organization_id;

  SELECT * INTO v_settings
  FROM public.company_settings
  WHERE organization_id = NEW.organization_id;

  NEW.commercial_pricing_snapshot := jsonb_build_object(
    'version', 1,
    'captured_at', statement_timestamp(),
    'captured_by', auth.uid(),
    'currency', v_currency,
    'price_entry_mode', v_settings.price_entry_mode,
    'amount_display_mode', v_settings.amount_display_mode,
    'vat_status', v_settings.vat_status,
    'vat_rate', v_settings.vat_rate
  );

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS invoices_capture_commercial_pricing_snapshot ON public.invoices;
CREATE TRIGGER invoices_capture_commercial_pricing_snapshot
BEFORE INSERT OR UPDATE OF status, commercial_pricing_snapshot
ON public.invoices
FOR EACH ROW
EXECUTE FUNCTION public.capture_commercial_pricing_snapshot();

DROP TRIGGER IF EXISTS quotes_capture_commercial_pricing_snapshot ON public.quotes;
CREATE TRIGGER quotes_capture_commercial_pricing_snapshot
BEFORE INSERT OR UPDATE OF status, commercial_pricing_snapshot
ON public.quotes
FOR EACH ROW
EXECUTE FUNCTION public.capture_commercial_pricing_snapshot();

REVOKE ALL ON FUNCTION public.capture_commercial_pricing_snapshot() FROM PUBLIC, anon, authenticated;


CREATE OR REPLACE FUNCTION public.get_commercial_pricing_settings(p_org uuid)
RETURNS TABLE(price_entry_mode text, amount_display_mode text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  PERFORM public.assert_org_access(p_org);
  IF NOT (
    public.has_org_permission(p_org, 'billing.view')
    OR public.has_org_permission(p_org, 'sales.view')
    OR public.has_org_permission(p_org, 'settings.manage')
  ) THEN
    RAISE EXCEPTION 'Permission de consultation commerciale requise';
  END IF;

  RETURN QUERY
  SELECT cs.price_entry_mode, cs.amount_display_mode
  FROM public.organizations o
  LEFT JOIN public.company_settings cs ON cs.organization_id = o.id
  WHERE o.id = p_org;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_commercial_pricing_settings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_commercial_pricing_settings(uuid) TO authenticated;

COMMIT;
