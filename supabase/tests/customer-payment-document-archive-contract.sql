-- Contract for immutable customer payment document archives.
\set ON_ERROR_STOP on
BEGIN;
DO $document_archive_contract$
DECLARE v_receipt text; v_evidence text; v_refund_guard text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='customer-payment-documents' AND public=false
    AND file_size_limit=10485760) THEN
    RAISE EXCEPTION 'Private customer payment documents bucket is missing or misconfigured';
  END IF;
  IF to_regclass('public.customer_payment_receipt_versions') IS NULL
     OR to_regclass('public.customer_payment_refund_evidence_versions') IS NULL THEN
    RAISE EXCEPTION 'Receipt/evidence version tables are missing';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.customer_payment_receipt_versions'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.customer_payment_refund_evidence_versions'::regclass) THEN
    RAISE EXCEPTION 'Document version tables must have RLS enabled';
  END IF;
  IF has_table_privilege('authenticated','public.customer_payment_receipt_versions','INSERT')
     OR has_table_privilege('authenticated','public.customer_payment_receipt_versions','UPDATE')
     OR has_table_privilege('authenticated','public.customer_payment_receipt_versions','DELETE')
     OR has_table_privilege('authenticated','public.customer_payment_refund_evidence_versions','INSERT')
     OR has_table_privilege('authenticated','public.customer_payment_refund_evidence_versions','UPDATE')
     OR has_table_privilege('authenticated','public.customer_payment_refund_evidence_versions','DELETE') THEN
    RAISE EXCEPTION 'Authenticated users must not mutate immutable document versions';
  END IF;
  IF has_table_privilege('service_role','public.customer_payment_receipt_versions','UPDATE')
     OR has_table_privilege('service_role','public.customer_payment_receipt_versions','DELETE')
     OR has_table_privilege('service_role','public.customer_payment_refund_evidence_versions','UPDATE')
     OR has_table_privilege('service_role','public.customer_payment_refund_evidence_versions','DELETE')
     OR NOT has_table_privilege('service_role','public.customer_payment_receipt_versions','INSERT')
     OR NOT has_table_privilege('service_role','public.customer_payment_refund_evidence_versions','INSERT') THEN
    RAISE EXCEPTION 'Trusted archive writers must append versions without updating or deleting history';
  END IF;
  IF has_function_privilege('authenticated',
      'public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text,uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role',
      'public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text,uuid)','EXECUTE')
     OR has_function_privilege('authenticated',
      'public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text,uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role',
      'public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Only trusted server-side code may register immutable document versions';
  END IF;
  SELECT pg_get_functiondef('public.register_customer_payment_receipt_version_v1(uuid,uuid,text,text,bigint,jsonb,text,uuid)'::regprocedure)
    INTO v_receipt;
  SELECT pg_get_functiondef('public.register_customer_payment_refund_evidence_version_v1(uuid,uuid,text,text,text,text,bigint,text,uuid)'::regprocedure)
    INTO v_evidence;
  IF position('FOR UPDATE' in v_receipt)=0 OR position('sha256' in v_receipt)=0
     OR position('service_role' in v_receipt)=0
     OR position('p_created_by' in v_receipt)=0
     OR position('v-upload-' in v_receipt)=0
     OR position('FOR UPDATE' in v_evidence)=0 OR position('sha256' in v_evidence)=0
     OR position('service_role' in v_evidence)=0
     OR position('p_created_by' in v_evidence)=0
     OR position('v-upload-' in v_evidence)=0 THEN
    RAISE EXCEPTION 'Version registration must lock parent records and enforce server-only integrity';
  END IF;
  SELECT pg_get_functiondef('public.assert_customer_payment_refund_has_archived_evidence_v1()'::regprocedure)
    INTO v_refund_guard;
  IF position('storage.objects' in v_refund_guard)=0
     OR position('customer-payment-documents' in v_refund_guard)=0
     OR position('archived_object.name = evidence.object_path' in v_refund_guard)=0 THEN
    RAISE EXCEPTION 'Refund execution must require a matching object in the private evidence bucket';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
      AND policyname='customer_payment_documents_insert') THEN
    RAISE EXCEPTION 'Authenticated direct uploads must not be enabled for immutable documents';
  END IF;
END $document_archive_contract$;
ROLLBACK;
