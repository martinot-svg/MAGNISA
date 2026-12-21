-- Immutable commercial document payload captured at the official transition.
-- Both PDF download and Gmail attachment read this exact payload afterwards.
CREATE TABLE IF NOT EXISTS public.commercial_document_snapshots (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  document_type text NOT NULL CHECK (document_type IN ('quote','invoice')),
  document_id uuid NOT NULL,
  payload jsonb NOT NULL,
  payload_md5 text NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, document_type, document_id),
  CHECK (payload_md5 ~ '^[0-9a-f]{32}$')
);

ALTER TABLE public.commercial_document_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS commercial_document_snapshots_member_read
  ON public.commercial_document_snapshots;
CREATE POLICY commercial_document_snapshots_member_read
  ON public.commercial_document_snapshots
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

REVOKE ALL ON public.commercial_document_snapshots FROM anon, authenticated;
GRANT SELECT ON public.commercial_document_snapshots TO authenticated;

CREATE OR REPLACE FUNCTION public.capture_commercial_document_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_type text := TG_ARGV[0];
  v_lines jsonb;
  v_customer jsonb;
  v_company jsonb;
  v_template jsonb;
  v_org jsonb;
  v_payload jsonb;
  v_table text;
  v_line_table text;
  v_fk text;
BEGIN
  IF TG_OP <> 'UPDATE' OR OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  IF v_type = 'quote' THEN
    IF NEW.status <> 'sent' OR OLD.status NOT IN ('draft','negotiating') THEN
      RETURN NEW;
    END IF;
    v_line_table := 'quote_lines';
    v_fk := 'quote_id';
  ELSIF v_type = 'invoice' THEN
    IF NEW.status <> 'issued' OR OLD.status <> 'draft' THEN
      RETURN NEW;
    END IF;
    v_line_table := 'invoice_lines';
    v_fk := 'invoice_id';
  ELSE
    RAISE EXCEPTION 'Unsupported commercial document type';
  END IF;

  EXECUTE format(
    'SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.sort_order, l.id), ''[]''::jsonb)
       FROM public.%I l WHERE l.organization_id = $1 AND l.%I = $2',
    v_line_table, v_fk
  ) INTO v_lines USING NEW.organization_id, NEW.id;

  SELECT to_jsonb(c) INTO v_customer
    FROM public.customers c
   WHERE c.organization_id = NEW.organization_id AND c.id = NEW.customer_id;

  SELECT to_jsonb(s) INTO v_company
    FROM public.company_settings s
   WHERE s.organization_id = NEW.organization_id;

  SELECT to_jsonb(o) INTO v_org
    FROM public.organizations o WHERE o.id = NEW.organization_id;

  SELECT t.configuration INTO v_template
    FROM public.document_templates t
   WHERE t.organization_id = NEW.organization_id
     AND t.document_type = v_type AND t.is_default = true
   ORDER BY t.updated_at DESC LIMIT 1;

  v_payload := jsonb_build_object(
    'document', to_jsonb(NEW),
    'customer', v_customer,
    'lines', COALESCE(v_lines, '[]'::jsonb),
    'company', v_company,
    'organization', v_org,
    'template', COALESCE(v_template, '{}'::jsonb),
    'schema_version', 1
  );

  INSERT INTO public.commercial_document_snapshots(
    organization_id, document_type, document_id, payload, payload_md5
  ) VALUES (
    NEW.organization_id, v_type, NEW.id, v_payload, md5(v_payload::text)
  )
  ON CONFLICT (organization_id, document_type, document_id) DO NOTHING;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS quotes_capture_commercial_snapshot ON public.quotes;
CREATE TRIGGER quotes_capture_commercial_snapshot
AFTER UPDATE OF status ON public.quotes
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.capture_commercial_document_snapshot('quote');

DROP TRIGGER IF EXISTS invoices_capture_commercial_snapshot ON public.invoices;
CREATE TRIGGER invoices_capture_commercial_snapshot
AFTER UPDATE OF status ON public.invoices
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.capture_commercial_document_snapshot('invoice');

REVOKE ALL ON FUNCTION public.capture_commercial_document_snapshot() FROM PUBLIC, anon, authenticated;

-- Snapshot rows are immutable. No UPDATE or DELETE policy/privilege is granted.
