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

-- Composite unique keys let child rows prove tenant ownership at the FK layer.
CREATE UNIQUE INDEX IF NOT EXISTS financial_accounts_id_organization_uidx
  ON public.financial_accounts(id, organization_id);

CREATE UNIQUE INDEX IF NOT EXISTS financial_transactions_id_organization_uidx
  ON public.financial_transactions(id, organization_id);

CREATE TABLE IF NOT EXISTS public.financial_bank_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  financial_account_id uuid NOT NULL,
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
  CONSTRAINT financial_bank_statements_account_org_fkey
    FOREIGN KEY (financial_account_id, organization_id)
    REFERENCES public.financial_accounts(id, organization_id) ON DELETE RESTRICT,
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
  matched_transaction_id uuid,
  match_method text CHECK (match_method IS NULL OR match_method IN ('automatic','manual')),
  matched_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  matched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_bank_statement_lines_statement_org_fkey
    FOREIGN KEY (statement_id, organization_id)
    REFERENCES public.financial_bank_statements(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT financial_bank_statement_lines_statement_line_key UNIQUE (statement_id, line_number),
  CONSTRAINT financial_bank_statement_lines_transaction_org_fkey
    FOREIGN KEY (matched_transaction_id, organization_id)
    REFERENCES public.financial_transactions(id, organization_id) ON DELETE RESTRICT,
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
DROP POLICY IF EXISTS financial_bank_statements_update ON public.financial_bank_statements;
DROP POLICY IF EXISTS financial_bank_statements_delete ON public.financial_bank_statements;

DROP POLICY IF EXISTS financial_bank_statement_lines_select ON public.financial_bank_statement_lines;
CREATE POLICY financial_bank_statement_lines_select
  ON public.financial_bank_statement_lines FOR SELECT TO authenticated
  USING (public.has_org_permission(organization_id, 'treasury.view'));

DROP POLICY IF EXISTS financial_bank_statement_lines_insert ON public.financial_bank_statement_lines;
DROP POLICY IF EXISTS financial_bank_statement_lines_update ON public.financial_bank_statement_lines;
DROP POLICY IF EXISTS financial_bank_statement_lines_delete ON public.financial_bank_statement_lines;

-- Imported statements and raw lines are append-only through the validated RPCs.
-- Authenticated clients can read them, but cannot bypass import/matching invariants.
REVOKE ALL ON TABLE public.financial_bank_statements, public.financial_bank_statement_lines
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.financial_bank_statements, public.financial_bank_statement_lines
  TO authenticated;
GRANT ALL ON TABLE public.financial_bank_statements, public.financial_bank_statement_lines
  TO service_role;

DROP POLICY IF EXISTS financial_bank_statements_storage_select ON storage.objects;
CREATE POLICY financial_bank_statements_storage_select
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'financial-bank-statements'
    AND EXISTS (
      SELECT 1 FROM public.financial_accounts AS account
      WHERE account.id::text = (storage.foldername(name))[2]
        AND account.organization_id::text = (storage.foldername(name))[1]
        AND public.has_org_permission(account.organization_id, 'treasury.view')
    )
  );

DROP POLICY IF EXISTS financial_bank_statements_storage_insert ON storage.objects;
CREATE POLICY financial_bank_statements_storage_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'financial-bank-statements'
    AND EXISTS (
      SELECT 1 FROM public.financial_accounts AS account
      WHERE account.id::text = (storage.foldername(name))[2]
        AND account.organization_id::text = (storage.foldername(name))[1]
        AND account.is_active
        AND public.has_org_permission(account.organization_id, 'treasury.reconcile')
    )
  );

DROP POLICY IF EXISTS financial_bank_statements_storage_update ON storage.objects;
DROP POLICY IF EXISTS financial_bank_statements_storage_delete ON storage.objects;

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

  IF p_currency IS NULL OR upper(btrim(p_currency)) !~ '^[A-Z]{3} THEN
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

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Les lignes du relevé doivent être transmises sous forme de tableau JSON.';
  END IF;

  IF jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo de données structurées.';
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
      running_balance numeric,
      external_id text
    )
    WHERE line.line_number IS NULL
       OR line.line_number <= 0
       OR line.transaction_date IS NULL
       OR line.transaction_date < p_period_start
       OR line.transaction_date > p_period_end
       OR line.amount IS NULL
       OR line.amount = 0
       OR round(line.amount, 2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance, 2) <> line.running_balance)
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

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id = 'financial-bank-statements'
      AND name = p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
  END IF;

  -- The unique content key and ON CONFLICT make retries safe under concurrency.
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
  ON CONFLICT (organization_id, financial_account_id, file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id
    FROM public.financial_bank_statements
    WHERE organization_id = p_org
      AND financial_account_id = p_account
      AND file_sha256 = p_file_sha256
    FOR UPDATE;

    IF NOT FOUND OR NOT EXISTS (
      SELECT 1
      FROM public.financial_bank_statements AS existing
      WHERE existing.id = v_statement_id
        AND existing.statement_reference = btrim(p_reference)
        AND existing.period_start = p_period_start
        AND existing.period_end = p_period_end
        AND existing.currency = p_currency
        AND existing.opening_balance = p_opening_balance
        AND existing.closing_balance = p_closing_balance
        AND existing.file_path = p_file_path
    ) THEN
      RAISE EXCEPTION 'Cette empreinte de relevé est déjà utilisée avec des métadonnées différentes.';
    END IF;
    RETURN v_statement_id;
  END IF;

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

  PERFORM public.audit_event(
    p_org,
    'treasury.bank_statement.imported',
    'financial_bank_statement',
    v_statement_id,
    NULL,
    jsonb_build_object(
      'financial_account_id', p_account,
      'statement_reference', btrim(p_reference),
      'file_sha256', p_file_sha256,
      'line_count', v_line_count,
      'period_start', p_period_start,
      'period_end', p_period_end
    )
  );

  RETURN v_statement_id;
END;
$function$;

ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;


-- Matching is performed only through validated, tenant-scoped RPCs.
CREATE OR REPLACE FUNCTION public.match_financial_bank_statement_line(
  p_org uuid,
  p_line uuid,
  p_transaction uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_line public.financial_bank_statement_lines%rowtype;
  v_statement public.financial_bank_statements%rowtype;
  v_transaction public.financial_transactions%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.reconcile');

  SELECT * INTO v_line
  FROM public.financial_bank_statement_lines
  WHERE id = p_line AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ligne de relevé introuvable.';
  END IF;

  SELECT * INTO v_statement
  FROM public.financial_bank_statements
  WHERE id = v_line.statement_id AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Relevé bancaire introuvable.';
  END IF;

  IF v_line.match_status = 'matched' THEN
    IF v_line.matched_transaction_id = p_transaction THEN
      RETURN v_line.id;
    END IF;
    RAISE EXCEPTION 'Cette ligne est déjà rapprochée avec un autre mouvement.';
  END IF;

  IF v_statement.status IN ('cancelled', 'reconciled') THEN
    RAISE EXCEPTION 'Ce relevé ne peut plus être modifié.';
  END IF;

  SELECT * INTO v_transaction
  FROM public.financial_transactions
  WHERE id = p_transaction
    AND organization_id = p_org
    AND financial_account_id = v_statement.financial_account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Le mouvement doit appartenir au même compte et à la même organisation.';
  END IF;

  IF v_transaction.amount <> v_line.amount THEN
    RAISE EXCEPTION 'Le montant du mouvement ne correspond pas à celui du relevé.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET match_status = 'matched',
      matched_transaction_id = v_transaction.id,
      match_method = 'manual',
      matched_by = auth.uid(),
      matched_at = now()
  WHERE id = v_line.id AND organization_id = p_org;

  UPDATE public.financial_bank_statements
  SET status = 'reconciling', updated_at = now()
  WHERE id = v_statement.id AND organization_id = p_org AND status = 'imported';

  PERFORM public.audit_event(
    p_org,
    'treasury.bank_statement.line_matched',
    'financial_bank_statement_line',
    v_line.id,
    NULL,
    jsonb_build_object(
      'transaction_id', v_transaction.id,
      'amount', v_line.amount,
      'match_method', 'manual'
    )
  );

  RETURN v_line.id;
END;
$function$;

ALTER FUNCTION public.match_financial_bank_statement_line(uuid, uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.match_financial_bank_statement_line(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_financial_bank_statement_line(uuid, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.ignore_financial_bank_statement_line(
  p_org uuid,
  p_line uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_line public.financial_bank_statement_lines%rowtype;
  v_statement public.financial_bank_statements%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.reconcile');

  SELECT * INTO v_line
  FROM public.financial_bank_statement_lines
  WHERE id = p_line AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ligne de relevé introuvable.';
  END IF;

  IF v_line.match_status = 'ignored' THEN
    RETURN v_line.id;
  END IF;
  IF v_line.match_status = 'matched' THEN
    RAISE EXCEPTION 'Une ligne déjà rapprochée ne peut pas être ignorée.';
  END IF;

  SELECT * INTO v_statement
  FROM public.financial_bank_statements
  WHERE id = v_line.statement_id AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND OR v_statement.status IN ('cancelled', 'reconciled') THEN
    RAISE EXCEPTION 'Ce relevé ne peut plus être modifié.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET match_status = 'ignored',
      matched_transaction_id = NULL,
      match_method = NULL,
      matched_by = auth.uid(),
      matched_at = now()
  WHERE id = v_line.id AND organization_id = p_org;

  UPDATE public.financial_bank_statements
  SET status = 'reconciling', updated_at = now()
  WHERE id = v_statement.id AND organization_id = p_org AND status = 'imported';

  PERFORM public.audit_event(
    p_org,
    'treasury.bank_statement.line_ignored',
    'financial_bank_statement_line',
    v_line.id,
    NULL,
    jsonb_build_object('line_number', v_line.line_number, 'amount', v_line.amount)
  );

  RETURN v_line.id;
END;
$function$;

ALTER FUNCTION public.ignore_financial_bank_statement_line(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.ignore_financial_bank_statement_line(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ignore_financial_bank_statement_line(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.finalize_financial_bank_statement(
  p_org uuid,
  p_statement uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_statement public.financial_bank_statements%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.reconcile');

  SELECT * INTO v_statement
  FROM public.financial_bank_statements
  WHERE id = p_statement AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Relevé bancaire introuvable.';
  END IF;
  IF v_statement.status = 'reconciled' THEN
    RETURN v_statement.id;
  END IF;
  IF v_statement.status = 'cancelled' THEN
    RAISE EXCEPTION 'Un relevé annulé ne peut pas être finalisé.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.financial_bank_statement_lines
    WHERE statement_id = v_statement.id
      AND organization_id = p_org
      AND match_status = 'unmatched'
  ) THEN
    RAISE EXCEPTION 'Toutes les lignes doivent être rapprochées ou ignorées avant la finalisation.';
  END IF;

  UPDATE public.financial_bank_statements
  SET status = 'reconciled', updated_at = now()
  WHERE id = v_statement.id AND organization_id = p_org;

  PERFORM public.audit_event(
    p_org,
    'treasury.bank_statement.reconciled',
    'financial_bank_statement',
    v_statement.id,
    jsonb_build_object('status', v_statement.status),
    jsonb_build_object('status', 'reconciled')
  );

  RETURN v_statement.id;
END;
$function$;

ALTER FUNCTION public.finalize_financial_bank_statement(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.finalize_financial_bank_statement(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_financial_bank_statement(uuid, uuid) TO authenticated;
 THEN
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

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Les lignes du relevé doivent être transmises sous forme de tableau JSON.';
  END IF;

  IF jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo de données structurées.';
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
      running_balance numeric,
      external_id text
    )
    WHERE line.line_number IS NULL
       OR line.line_number <= 0
       OR line.transaction_date IS NULL
       OR line.transaction_date < p_period_start
       OR line.transaction_date > p_period_end
       OR line.amount IS NULL
       OR line.amount = 0
       OR round(line.amount, 2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance, 2) <> line.running_balance)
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

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id = 'financial-bank-statements'
      AND name = p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
  END IF;

  -- The unique content key and ON CONFLICT make retries safe under concurrency.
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
  ON CONFLICT (organization_id, financial_account_id, file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id
    FROM public.financial_bank_statements
    WHERE organization_id = p_org
      AND financial_account_id = p_account
      AND file_sha256 = p_file_sha256
    FOR UPDATE;

    IF NOT FOUND OR NOT EXISTS (
      SELECT 1
      FROM public.financial_bank_statements AS existing
      WHERE existing.id = v_statement_id
        AND existing.statement_reference = btrim(p_reference)
        AND existing.period_start = p_period_start
        AND existing.period_end = p_period_end
        AND existing.currency = p_currency
        AND existing.opening_balance = p_opening_balance
        AND existing.closing_balance = p_closing_balance
        AND existing.file_path = p_file_path
    ) THEN
      RAISE EXCEPTION 'Cette empreinte de relevé est déjà utilisée avec des métadonnées différentes.';
    END IF;
    RETURN v_statement_id;
  END IF;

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

  PERFORM public.audit_event(
    p_org,
    'treasury.bank_statement.imported',
    'financial_bank_statement',
    v_statement_id,
    NULL,
    jsonb_build_object(
      'financial_account_id', p_account,
      'statement_reference', btrim(p_reference),
      'file_sha256', p_file_sha256,
      'line_count', v_line_count,
      'period_start', p_period_start,
      'period_end', p_period_end
    )
  );

  RETURN v_statement_id;
END;
$function$;

ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;


-- Matching is performed only through validated, tenant-scoped RPCs.
CREATE OR REPLACE FUNCTION public.match_financial_bank_statement_line(
  p_org uuid,
  p_line uuid,
  p_transaction uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_line public.financial_bank_statement_lines%rowtype;
  v_statement public.financial_bank_statements%rowtype;
  v_transaction public.financial_transactions%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.reconcile');

  SELECT * INTO v_line
  FROM public.financial_bank_statement_lines
  WHERE id = p_line AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ligne de relevé introuvable.';
  END IF;

  SELECT * INTO v_statement
  FROM public.financial_bank_statements
  WHERE id = v_line.statement_id AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Relevé bancaire introuvable.';
  END IF;

  IF v_line.match_status = 'matched' THEN
    IF v_line.matched_transaction_id = p_transaction THEN
      RETURN v_line.id;
    END IF;
    RAISE EXCEPTION 'Cette ligne est déjà rapprochée avec un autre mouvement.';
  END IF;

  IF v_statement.status IN ('cancelled', 'reconciled') THEN
    RAISE EXCEPTION 'Ce relevé ne peut plus être modifié.';
  END IF;

  SELECT * INTO v_transaction
  FROM public.financial_transactions
  WHERE id = p_transaction
    AND organization_id = p_org
    AND financial_account_id = v_statement.financial_account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Le mouvement doit appartenir au même compte et à la même organisation.';
  END IF;

  IF v_transaction.amount <> v_line.amount THEN
    RAISE EXCEPTION 'Le montant du mouvement ne correspond pas à celui du relevé.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET match_status = 'matched',
      matched_transaction_id = v_transaction.id,
      match_method = 'manual',
      matched_by = auth.uid(),
      matched_at = now()
  WHERE id = v_line.id AND organization_id = p_org;

  UPDATE public.financial_bank_statements
  SET status = 'reconciling', updated_at = now()
  WHERE id = v_statement.id AND organization_id = p_org AND status = 'imported';

  PERFORM public.audit_event(
    p_org,
    'treasury.bank_statement.line_matched',
    'financial_bank_statement_line',
    v_line.id,
    NULL,
    jsonb_build_object(
      'transaction_id', v_transaction.id,
      'amount', v_line.amount,
      'match_method', 'manual'
    )
  );

  RETURN v_line.id;
END;
$function$;

ALTER FUNCTION public.match_financial_bank_statement_line(uuid, uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.match_financial_bank_statement_line(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_financial_bank_statement_line(uuid, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.ignore_financial_bank_statement_line(
  p_org uuid,
  p_line uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_line public.financial_bank_statement_lines%rowtype;
  v_statement public.financial_bank_statements%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.reconcile');

  SELECT * INTO v_line
  FROM public.financial_bank_statement_lines
  WHERE id = p_line AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ligne de relevé introuvable.';
  END IF;

  IF v_line.match_status = 'ignored' THEN
    RETURN v_line.id;
  END IF;
  IF v_line.match_status = 'matched' THEN
    RAISE EXCEPTION 'Une ligne déjà rapprochée ne peut pas être ignorée.';
  END IF;

  SELECT * INTO v_statement
  FROM public.financial_bank_statements
  WHERE id = v_line.statement_id AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND OR v_statement.status IN ('cancelled', 'reconciled') THEN
    RAISE EXCEPTION 'Ce relevé ne peut plus être modifié.';
  END IF;

  UPDATE public.financial_bank_statement_lines
  SET match_status = 'ignored',
      matched_transaction_id = NULL,
      match_method = NULL,
      matched_by = auth.uid(),
      matched_at = now()
  WHERE id = v_line.id AND organization_id = p_org;

  UPDATE public.financial_bank_statements
  SET status = 'reconciling', updated_at = now()
  WHERE id = v_statement.id AND organization_id = p_org AND status = 'imported';

  PERFORM public.audit_event(
    p_org,
    'treasury.bank_statement.line_ignored',
    'financial_bank_statement_line',
    v_line.id,
    NULL,
    jsonb_build_object('line_number', v_line.line_number, 'amount', v_line.amount)
  );

  RETURN v_line.id;
END;
$function$;

ALTER FUNCTION public.ignore_financial_bank_statement_line(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.ignore_financial_bank_statement_line(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ignore_financial_bank_statement_line(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.finalize_financial_bank_statement(
  p_org uuid,
  p_statement uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_statement public.financial_bank_statements%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'treasury.reconcile');

  SELECT * INTO v_statement
  FROM public.financial_bank_statements
  WHERE id = p_statement AND organization_id = p_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Relevé bancaire introuvable.';
  END IF;
  IF v_statement.status = 'reconciled' THEN
    RETURN v_statement.id;
  END IF;
  IF v_statement.status = 'cancelled' THEN
    RAISE EXCEPTION 'Un relevé annulé ne peut pas être finalisé.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.financial_bank_statement_lines
    WHERE statement_id = v_statement.id
      AND organization_id = p_org
      AND match_status = 'unmatched'
  ) THEN
    RAISE EXCEPTION 'Toutes les lignes doivent être rapprochées ou ignorées avant la finalisation.';
  END IF;

  UPDATE public.financial_bank_statements
  SET status = 'reconciled', updated_at = now()
  WHERE id = v_statement.id AND organization_id = p_org;

  PERFORM public.audit_event(
    p_org,
    'treasury.bank_statement.reconciled',
    'financial_bank_statement',
    v_statement.id,
    jsonb_build_object('status', v_statement.status),
    jsonb_build_object('status', 'reconciled')
  );

  RETURN v_statement.id;
END;
$function$;

ALTER FUNCTION public.finalize_financial_bank_statement(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.finalize_financial_bank_statement(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_financial_bank_statement(uuid, uuid) TO authenticated;
