-- Contract for the P0 journal write-boundary accounting-period guard.
-- This verifies the trigger is installed by the migration replay and delegates
-- posted journal writes to the canonical open-period assertion.
DO $contract$
DECLARE
  v_trigger record;
  v_trigger_function text;
  v_guard oid;
BEGIN
  SELECT t.oid, t.tgfoid, t.tgenabled, pg_get_triggerdef(t.oid) AS definition
  INTO v_trigger
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'journal_entries'
    AND t.tgname = 'journal_entries_open_period_guard'
    AND NOT t.tgisinternal;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Posted journal accounting-period trigger is missing';
  END IF;

  IF v_trigger.tgenabled = 'D' THEN
    RAISE EXCEPTION 'Posted journal accounting-period trigger is disabled';
  END IF;

  IF v_trigger.definition NOT ILIKE '%BEFORE INSERT OR UPDATE%'
     OR v_trigger.definition NOT ILIKE '%status%'
     OR v_trigger.definition NOT ILIKE '%entry_date%'
     OR v_trigger.definition NOT ILIKE '%organization_id%' THEN
    RAISE EXCEPTION 'Journal period trigger must cover inserts and relevant posted-journal updates';
  END IF;

  SELECT pg_get_functiondef(v_trigger.tgfoid)
  INTO v_trigger_function;

  IF v_trigger_function NOT ILIKE '%magnisa_assert_accounting_period_open%'
     OR v_trigger_function NOT ILIKE '%NEW.status = ''posted''%'
     OR v_trigger_function NOT ILIKE '%NEW.entry_date%' THEN
    RAISE EXCEPTION 'Journal period trigger must delegate posted writes to the canonical period guard';
  END IF;

  SELECT p.oid INTO v_guard
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'magnisa_assert_accounting_period_open'
  LIMIT 1;

  IF v_guard IS NULL THEN
    RAISE EXCEPTION 'Canonical accounting-period assertion is missing';
  END IF;

  IF NOT has_function_privilege('authenticated', v_guard, 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated posting path cannot execute the accounting-period assertion';
  END IF;

  RAISE NOTICE 'PASS: posted journal inserts and relevant updates are guarded by the canonical accounting-period assertion';
END;
$contract$;
