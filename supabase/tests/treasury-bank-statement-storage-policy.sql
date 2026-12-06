-- Contract test: bank statement storage policies must scope paths using
-- storage.objects.name, never financial_accounts.name.
DO $$
DECLARE
  v_select text;
  v_insert text;
BEGIN
  SELECT qual INTO v_select
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND policyname = 'financial_bank_statements_storage_select';

  SELECT with_check INTO v_insert
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND policyname = 'financial_bank_statements_storage_insert';

  IF v_select IS NULL OR position('storage.objects.name' in v_select) = 0 THEN
    RAISE EXCEPTION 'Bank statement SELECT policy must scope the actual storage object name';
  END IF;
  IF v_insert IS NULL OR position('storage.objects.name' in v_insert) = 0 THEN
    RAISE EXCEPTION 'Bank statement INSERT policy must scope the actual storage object name';
  END IF;
  IF position('a.name' in v_select) > 0 OR position('a.name' in v_insert) > 0 THEN
    RAISE EXCEPTION 'Bank statement storage policies must not resolve the account name column';
  END IF;
END;
$$;
