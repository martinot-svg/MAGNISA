-- Contract tests for organization-level commercial pricing configuration.
DO $$
DECLARE
  v_entry_default text;
  v_display_default text;
  v_snapshot_function text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='company_settings' AND column_name='price_entry_mode'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='company_settings' AND column_name='amount_display_mode'
  ) THEN
    RAISE EXCEPTION 'Organization-level commercial pricing columns are missing';
  END IF;

  SELECT column_default INTO v_entry_default
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='company_settings' AND column_name='price_entry_mode';
  SELECT column_default INTO v_display_default
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='company_settings' AND column_name='amount_display_mode';

  IF v_entry_default IS NOT NULL OR v_display_default IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy organizations must not receive an invented pricing default';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='quotes' AND column_name='commercial_pricing_snapshot'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='invoices' AND column_name='commercial_pricing_snapshot'
  ) THEN
    RAISE EXCEPTION 'Commercial document snapshots are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname='invoices_capture_commercial_pricing_snapshot' AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname='quotes_capture_commercial_pricing_snapshot' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Commercial snapshot triggers are missing';
  END IF;
  SELECT pg_get_functiondef('public.capture_commercial_pricing_snapshot()'::regprocedure) INTO v_snapshot_function;
  IF v_snapshot_function NOT LIKE '%généré exclusivement par la base%'
     OR v_snapshot_function NOT LIKE '%snapshot fiscal commercial est immuable%' THEN
    RAISE EXCEPTION 'Commercial pricing snapshots must be database-generated and immutable';
  END IF;

  IF to_regprocedure('public.get_commercial_pricing_settings(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Tenant-scoped commercial pricing read RPC is missing';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.get_commercial_pricing_settings(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_commercial_pricing_settings(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Commercial pricing RPC grants are not restricted to authenticated users';
  END IF;
END;
$$;
