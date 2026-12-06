-- Fix storage policy column shadowing for private bank statement objects.
-- The previous policy used unqualified "name" inside a subquery that also
-- referenced financial_accounts; PostgreSQL resolved it to a.name, not
-- storage.objects.name. This made the folder-scope predicate incorrect.
DROP POLICY IF EXISTS financial_bank_statements_storage_select ON storage.objects;
CREATE POLICY financial_bank_statements_storage_select
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'financial-bank-statements'
    AND EXISTS (
      SELECT 1
      FROM public.financial_accounts AS a
      WHERE a.id::text = (storage.foldername(storage.objects.name))[2]
        AND a.organization_id::text = (storage.foldername(storage.objects.name))[1]
        AND public.has_org_permission(a.organization_id, 'treasury.view')
    )
  );

DROP POLICY IF EXISTS financial_bank_statements_storage_insert ON storage.objects;
CREATE POLICY financial_bank_statements_storage_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'financial-bank-statements'
    AND EXISTS (
      SELECT 1
      FROM public.financial_accounts AS a
      WHERE a.id::text = (storage.foldername(storage.objects.name))[2]
        AND a.organization_id::text = (storage.foldername(storage.objects.name))[1]
        AND a.is_active
        AND public.has_org_permission(a.organization_id, 'treasury.reconcile')
    )
  );

-- Keep uploaded evidence immutable from authenticated clients.
DROP POLICY IF EXISTS financial_bank_statements_storage_update ON storage.objects;
DROP POLICY IF EXISTS financial_bank_statements_storage_delete ON storage.objects;
