-- Private, permission-aware foundation for external bank statement imports.
-- CSV import is immutable by content hash; statement lines are reconciled separately
-- from the existing internal balance-control table.

DO $bucket$
BEGIN
  IF EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'financial-bank-statements' AND public = true
  ) THEN
    RAISE EXCEPTION 'financial-bank-statements bucket already exists as public; refusing unsafe reuse';
  END IF;
END;
$bucket$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'financial-bank-statements',
  'financial-bank-statements',
  false,
  10485760,
  ARRAY['text/csv','application/csv','text/plain','application/vnd.ms-excel']::text[]
)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.financial_bank_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  financial_account_id uuid NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  statement_reference text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  currency text NOT NULL CHECK (currency IN ('MGA','EUR','USD')),
  opening_balance numeric(20,2) NOT NULL,
  closing_balance numeric(20,2) NOT NULL,
  file_path text NOT NULL,
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'imported'
    CHECK (status IN ('imported','reconciling','reconciled','cancelled')),
  imported_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_bank_statements_period_check CHECK (period_start <= period_end),
  CONSTRAINT financial_bank_statements_reference_check CHECK (length(btrim(statement_reference)) > 0),
  CONSTRAINT financial_bank_statements_path_check CHECK (
    file_path = organization_id::text || '/' || financial_account_id::text || '/' || file_sha256 || '.csv'
  ),
  CONSTRAINT financial_bank_statements_org_account_hash_key
    UNIQUE (organization_id, financial_account_id, file_sha256),
  CONSTRAINT financial_bank_statements_org_account_reference_key
    UNIQUE (organization_id, financial_account_id, statement_reference),
  CONSTRAINT financial_bank_statements_id_org_key UNIQUE (id, organization_id)
);

CREATE TABLE IF NOT EXISTS public.financial_bank_statement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  statement_id uuid NOT NULL,
  line_number integer NOT NULL CHECK (line_number > 0),
  transaction_date date NOT NULL,
  value_date date,
  description text NOT NULL DEFAULT '',
  reference text,
  amount numeric(20,2) NOT NULL CHECK (amount <> 0),
  running_balance numeric(20,2),
  external_id text,
  raw_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  match_status text NOT NULL DEFAULT 'unmatched'
    CHECK (match_status IN ('unmatched','matched','ignored')),
  matched_transaction_id uuid REFERENCES public.financial_transactions(id) ON DELETE RESTRICT,
  match_method text CHECK (match_method IS NULL OR match_method IN ('automatic','manual')),
  matched_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  matched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_bank_statement_lines_statement_org_fkey
    FOREIGN KEY (statement_id, organization_id)
    REFERENCES public.financial_bank_statements(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT financial_bank_statement_lines_statement_line_key UNIQUE (statement_id, line_number),
  CONSTRAINT financial_bank_statement_lines_match_state_check CHECK (
    (match_status = 'matched' AND matched_transaction_id IS NOT NULL AND matched_at IS NOT NULL)
    OR (match_status <> 'matched' AND matched_transaction_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS financial_bank_statement_lines_external_id_uidx
  ON public.financial_bank_statement_lines(statement_id, external_id)
  WHERE external_id IS NOT NULL AND btrim(external_id) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS financial_bank_statement_lines_transaction_uidx
  ON public.financial_bank_statement_lines(organization_id, matched_transaction_id)
  WHERE matched_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS financial_bank_statements_account_period_idx
  ON public.financial_bank_statements(organization_id, financial_account_id, period_start DESC, period_end DESC);

CREATE INDEX IF NOT EXISTS financial_bank_statement_lines_statement_date_idx
  ON public.financial_bank_statement_lines(organization_id, statement_id, transaction_date DESC);

ALTER TABLE public.financial_bank_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_bank_statement_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS financial_bank_statements_select ON public.financial_bank_statements;
CREATE POLICY financial_bank_statements_select
  ON public.financial_bank_statements FOR SELECT TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.view'));

DROP POLICY IF EXISTS financial_bank_statements_insert ON public.financial_bank_statements;
CREATE POLICY financial_bank_statements_insert
  ON public.financial_bank_statements FOR INSERT TO authenticated
  WITH CHECK (public.has_org_permission(organization_id, 'treasury.reconcile'));

DROP POLICY IF EXISTS financial_bank_statements_update ON public.financial_bank_statements;
CREATE POLICY financial_bank_statements_update
  ON public.financial_bank_statements FOR UPDATE TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.reconcile'))
  WITH CHECK (public.has_org_permission(organization_id, 'treasury.reconcile'));

DROP POLICY IF EXISTS financial_bank_statements_delete ON public.financial_bank_statements;
CREATE POLICY financial_bank_statements_delete
  ON public.financial_bank_statements FOR DELETE TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.reconcile'));

DROP POLICY IF EXISTS financial_bank_statement_lines_select ON public.financial_bank_statement_lines;
CREATE POLICY financial_bank_statement_lines_select
  ON public.financial_bank_statement_lines FOR SELECT TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.view'));

DROP POLICY IF EXISTS financial_bank_statement_lines_insert ON public.financial_bank_statement_lines;
CREATE POLICY financial_bank_statement_lines_insert
  ON public.financial_bank_statement_lines FOR INSERT TO authenticated
  WITH CHECK (public.has_org_permission(organization_id, 'treasury.reconcile'));

DROP POLICY IF EXISTS financial_bank_statement_lines_update ON public.financial_bank_statement_lines;
CREATE POLICY financial_bank_statement_lines_update
  ON public.financial_bank_statement_lines FOR UPDATE TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.reconcile'))
  WITH CHECK (public.has_org_permission(organization_id, 'treasury.reconcile'));

DROP POLICY IF EXISTS financial_bank_statement_lines_delete ON public.financial_bank_statement_lines;
CREATE POLICY financial_bank_statement_lines_delete
  ON public.financial_bank_statement_lines FOR DELETE TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.reconcile'));

DROP POLICY IF EXISTS financial_bank_statements_storage_select ON storage.objects;
CREATE POLICY financial_bank_statements_storage_select
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'financial-bank-statements'
    AND public.has_org_permission((storage.foldername(name))[1]::uuid, 'treasury.view')
  );

DROP POLICY IF EXISTS financial_bank_statements_storage_insert ON storage.objects;
CREATE POLICY financial_bank_statements_storage_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'financial-bank-statements'
    AND public.has_org_permission((storage.foldername(name))[1]::uuid, 'treasury.reconcile')
  );

DROP POLICY IF EXISTS financial_bank_statements_storage_update ON storage.objects;
CREATE POLICY financial_bank_statements_storage_update
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'financial-bank-statements'
    AND public.has_org_permission((storage.foldername(name))[1]::uuid, 'treasury.reconcile')
  )
  WITH CHECK (
    bucket_id = 'financial-bank-statements'
    AND public.has_org_permission((storage.foldername(name))[1]::uuid, 'treasury.reconcile')
  );

DROP POLICY IF EXISTS financial_bank_statements_storage_delete ON storage.objects;
CREATE POLICY financial_bank_statements_storage_delete
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'financial-bank-statements'
    AND public.has_org_permission((storage.foldername(name))[1]::uuid, 'treasury.reconcile')
  );

CREATE OR REPLACE FUNCTION public.create_financial_bank_statement(
  p_org uuid,
  p_account uuid,
  p_reference text,
  p_period_start date,
  p_period_end date,
  p_currency text,
  p_opening_balance numeric,
  p_closing_balance numeric,
  p_file_path text,
  p_file_sha256 text,
  p_lines jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_account public.financial_accounts%rowtype;
  v_statement_id uuid;
  v_line_count integer;
  v_net_amount numeric(20,2);
  v_last_running_balance numeric(20,2);
  v_account_currency text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.reconcile');

  IF p_period_start IS NULL OR p_period_end IS NULL OR p_period_start > p_period_end THEN
    RAISE EXCEPTION 'Période de relevé invalide.';
  END IF;

  IF nullif(btrim(p_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Référence de relevé obligatoire.';
  END IF;

  IF p_currency NOT IN ('MGA','EUR','USD') THEN
    RAISE EXCEPTION 'Devise de relevé non prise en charge.';
  END IF;

  IF p_opening_balance IS NULL OR p_closing_balance IS NULL
     OR round(p_opening_balance,2) <> p_opening_balance
     OR round(p_closing_balance,2) <> p_closing_balance THEN
    RAISE EXCEPTION 'Soldes d’ouverture ou de clôture invalides.';
  END IF;

  IF p_file_sha256 IS NULL OR p_file_sha256 !~ '^[a-f0-9]{64}$'
     OR p_file_path <> p_org::text || '/' || p_account::text || '/' || p_file_sha256 || '.csv' THEN
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
  END IF;

  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes.';
  END IF;

  SELECT * INTO v_account
  FROM public.financial_accounts
  WHERE id = p_account
    AND organization_id = p_org
    AND is_active = true
  FOR UPDATE;

  IF NOT FOUND OR v_account.type NOT IN ('bank','mobile_money') THEN
    RAISE EXCEPTION 'Compte bancaire ou Mobile Money actif introuvable.';
  END IF;

  v_account_currency := coalesce(nullif(upper(btrim(v_account.details->>'currency')), ''), 'MGA');
  IF v_account_currency <> p_currency THEN
    RAISE EXCEPTION 'La devise du relevé doit correspondre à celle du compte.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_lines) AS line(
      line_number integer,
      transaction_date date,
      value_date date,
      amount numeric,
      external_id text
    )
    WHERE line.line_number IS NULL
       OR line.line_number <= 0
       OR line.transaction_date IS NULL
       OR line.transaction_date < p_period_start
       OR line.transaction_date > p_period_end
       OR line.amount IS NULL
       OR line.amount = 0
  ) THEN
    RAISE EXCEPTION 'Une ou plusieurs lignes du relevé sont invalides.';
  END IF;

  IF EXISTS (
    SELECT line.line_number
    FROM jsonb_to_recordset(p_lines) AS line(line_number integer)
    GROUP BY line.line_number
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Le relevé contient des numéros de ligne en doublon.';
  END IF;

  IF EXISTS (
    SELECT line.external_id
    FROM jsonb_to_recordset(p_lines) AS line(external_id text)
    WHERE nullif(btrim(line.external_id), '') IS NOT NULL
    GROUP BY line.external_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Le relevé contient des identifiants bancaires en doublon.';
  END IF;

  SELECT count(*), coalesce(sum(line.amount), 0)
    INTO v_line_count, v_net_amount
  FROM jsonb_to_recordset(p_lines) AS line(amount numeric);

  IF v_line_count < 1 OR abs((p_opening_balance + v_net_amount) - p_closing_balance) > 0.01 THEN
    RAISE EXCEPTION 'Le solde de clôture ne correspond pas au solde initial et aux mouvements importés.';
  END IF;

  SELECT line.running_balance
    INTO v_last_running_balance
  FROM jsonb_to_recordset(p_lines) AS line(line_number integer, running_balance numeric)
  WHERE line.running_balance IS NOT NULL
  ORDER BY line.line_number DESC
  LIMIT 1;

  IF v_last_running_balance IS NOT NULL
     AND abs(v_last_running_balance - p_closing_balance) > 0.01 THEN
    RAISE EXCEPTION 'Le dernier solde courant du relevé ne correspond pas au solde de clôture.';
  END IF;

  SELECT id INTO v_statement_id
  FROM public.financial_bank_statements
  WHERE organization_id = p_org
    AND financial_account_id = p_account
    AND file_sha256 = p_file_sha256;

  IF FOUND THEN
    RETURN v_statement_id;
  END IF;

  INSERT INTO public.financial_bank_statements(
    organization_id, financial_account_id, statement_reference,
    period_start, period_end, currency, opening_balance, closing_balance,
    file_path, file_sha256, imported_by
  )
  VALUES (
    p_org, p_account, btrim(p_reference),
    p_period_start, p_period_end, p_currency, p_opening_balance, p_closing_balance,
    p_file_path, p_file_sha256, auth.uid()
  )
  RETURNING id INTO v_statement_id;

  INSERT INTO public.financial_bank_statement_lines(
    organization_id, statement_id, line_number, transaction_date, value_date,
    description, reference, amount, running_balance, external_id, raw_data
  )
  SELECT
    p_org,
    v_statement_id,
    line.line_number,
    line.transaction_date,
    line.value_date,
    coalesce(line.description, ''),
    nullif(btrim(line.reference), ''),
    line.amount,
    line.running_balance,
    nullif(btrim(line.external_id), ''),
    coalesce(line.raw_data, '{}'::jsonb)
  FROM jsonb_to_recordset(p_lines) AS line(
    line_number integer,
    transaction_date date,
    value_date date,
    description text,
    reference text,
    amount numeric,
    running_balance numeric,
    external_id text,
    raw_data jsonb
  )
  ORDER BY line.line_number;

  RETURN v_statement_id;
END;
$function$;

ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;
