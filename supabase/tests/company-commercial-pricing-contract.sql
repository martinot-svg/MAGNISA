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


-- Runtime contracts: HT/TTC conversion is server-side and order-derived invoice
-- lines cannot be repriced by a client-controlled payload.
DO $$
DECLARE
  v_quote_definition text;
  v_invoice_definition text;
  v_snapshot_definition text;
  v_order_item_definition text;
  v_quote_appearance_trigger text;
BEGIN
  IF to_regprocedure('private.commercial_price_to_ht(text,numeric,numeric)') IS NULL THEN
    RAISE EXCEPTION 'Private HT/TTC normalization helper is missing';
  END IF;

  IF private.commercial_price_to_ht('ht', 120, 20) <> 120
     OR private.commercial_price_to_ht('ttc', 120, 20) <> 100
     OR private.commercial_price_to_ht('ttc', 120, 0) <> 120 THEN
    RAISE EXCEPTION 'HT/TTC conversion or zero-tax behavior is incorrect';
  END IF;

  IF has_function_privilege('anon','private.commercial_price_to_ht(text,numeric,numeric)','EXECUTE')
     OR has_function_privilege('authenticated','private.commercial_price_to_ht(text,numeric,numeric)','EXECUTE') THEN
    RAISE EXCEPTION 'Private price normalization helper must not be directly callable by API roles';
  END IF;

  SELECT pg_get_functiondef('public.create_quote_draft(uuid,uuid,date,jsonb)'::regprocedure)
    INTO v_quote_definition;
  SELECT pg_get_functiondef('public.create_invoice_draft(uuid,uuid,date,jsonb,uuid)'::regprocedure)
    INTO v_invoice_definition;
  SELECT pg_get_functiondef('public.capture_commercial_pricing_snapshot()'::regprocedure)
    INTO v_snapshot_definition;
  SELECT pg_get_functiondef('private.add_catalog_item_to_order(uuid,uuid,uuid,numeric,numeric,numeric,numeric)'::regprocedure)
    INTO v_order_item_definition;
  SELECT pg_get_triggerdef(oid) INTO v_quote_appearance_trigger
  FROM pg_trigger WHERE tgrelid='public.quotes'::regclass AND tgname='capture_quote_appearance' AND NOT tgisinternal;

  IF position('commercial_price_to_ht' IN v_quote_definition) = 0 THEN
    RAISE EXCEPTION 'Quote draft RPC does not normalize the configured input price mode';
  END IF;
  IF position('commercial_price_to_ht' IN v_invoice_definition) = 0 THEN
    RAISE EXCEPTION 'Direct invoice RPC does not normalize the configured input price mode';
  END IF;
  IF position('unit_price:=ol.unit_price' IN v_invoice_definition) = 0
     OR position('d:=ol.discount_pct' IN v_invoice_definition) = 0
     OR position('source_line.unit_price,source_line.discount_pct' IN v_invoice_definition) = 0 THEN
    RAISE EXCEPTION 'Order-derived invoice lines must use the source order price and discount';
  END IF;
  IF position('commercial_price_to_ht' IN v_order_item_definition) = 0
     OR position('v_unit_price_ht' IN v_order_item_definition) = 0 THEN
    RAISE EXCEPTION 'Additional order item pricing must use the company HT/TTC mode';
  END IF;
  IF position('sent,accepted,converted' IN v_quote_appearance_trigger) = 0 THEN
    RAISE EXCEPTION 'A sent quote must capture its appearance snapshot before delivery';
  END IF;
  IF position('line_items' IN v_snapshot_definition) = 0
     OR position('document_totals' IN v_snapshot_definition) = 0
     OR position('OLD.status <> ''draft''' IN v_snapshot_definition) = 0 THEN
    RAISE EXCEPTION 'Finalized fiscal snapshots must include line/totals and must not be reconstructed for legacy documents';
  END IF;
END;
$$;
