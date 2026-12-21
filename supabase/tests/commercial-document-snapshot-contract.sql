-- Contract tests for immutable commercial document snapshots.
DO $$
DECLARE
  v_capture text;
  v_quote_trigger text;
  v_invoice_trigger text;
  v_policy text;
BEGIN
  IF to_regclass('public.commercial_document_snapshots') IS NULL THEN
    RAISE EXCEPTION 'Immutable commercial snapshot table is missing';
  END IF;

  SELECT pg_get_functiondef('public.capture_commercial_document_snapshot()'::regprocedure)
    INTO v_capture;

  SELECT pg_get_triggerdef(oid) INTO v_quote_trigger
    FROM pg_trigger
   WHERE tgrelid = 'public.quotes'::regclass
     AND tgname = 'quotes_capture_commercial_snapshot'
     AND NOT tgisinternal;

  SELECT pg_get_triggerdef(oid) INTO v_invoice_trigger
    FROM pg_trigger
   WHERE tgrelid = 'public.invoices'::regclass
     AND tgname = 'invoices_capture_commercial_snapshot'
     AND NOT tgisinternal;

  IF v_quote_trigger IS NULL OR position('AFTER UPDATE' IN v_quote_trigger) = 0
     OR position('quote' IN v_quote_trigger) = 0 THEN
    RAISE EXCEPTION 'Quote snapshot must be captured by its status transition trigger';
  END IF;

  IF v_invoice_trigger IS NULL OR position('AFTER UPDATE' IN v_invoice_trigger) = 0
     OR position('invoice' IN v_invoice_trigger) = 0 THEN
    RAISE EXCEPTION 'Invoice snapshot must be captured by its status transition trigger';
  END IF;

  IF position('OLD.status NOT IN' IN v_capture) = 0
     OR position('NEW.status <> ''sent''' IN v_capture) = 0
     OR position('NEW.status <> ''issued''' IN v_capture) = 0 THEN
    RAISE EXCEPTION 'Snapshot capture must be restricted to official quote/invoice transitions';
  END IF;

  IF position('ON CONFLICT (organization_id, document_type, document_id) DO NOTHING' IN v_capture) = 0 THEN
    RAISE EXCEPTION 'Existing snapshots must never be overwritten';
  END IF;

  IF position('md5(v_payload::text)' IN v_capture) = 0
     OR position('quote_lines' IN v_capture) = 0
     OR position('invoice_lines' IN v_capture) = 0
     OR position('company_settings' IN v_capture) = 0
     OR position('document_templates' IN v_capture) = 0 THEN
    RAISE EXCEPTION 'Snapshot must fingerprint the full commercial document and appearance payload';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.commercial_document_snapshots', 'SELECT')
     OR has_table_privilege('authenticated', 'public.commercial_document_snapshots', 'INSERT')
     OR has_table_privilege('authenticated', 'public.commercial_document_snapshots', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.commercial_document_snapshots', 'DELETE')
     OR has_table_privilege('anon', 'public.commercial_document_snapshots', 'SELECT') THEN
    RAISE EXCEPTION 'Snapshot table grants must be read-only for authenticated users and unavailable to anon';
  END IF;

  SELECT qual INTO v_policy
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename = 'commercial_document_snapshots'
     AND policyname = 'commercial_document_snapshots_member_read';

  IF v_policy IS NULL OR position('is_org_member' IN v_policy) = 0 THEN
    RAISE EXCEPTION 'Snapshot read policy must enforce organization membership';
  END IF;
END;
$$;
