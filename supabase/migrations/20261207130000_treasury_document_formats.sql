-- Extend the private statement evidence bucket to server-validated formats.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'text/csv',
  'application/csv',
  'text/plain',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/pdf',
  'image/png',
  'image/jpeg'
]::text[]
WHERE id = 'financial-bank-statements';

ALTER TABLE public.financial_bank_statements
  DROP CONSTRAINT IF EXISTS financial_bank_statements_path_check;

ALTER TABLE public.financial_bank_statements
  ADD CONSTRAINT financial_bank_statements_path_check
  CHECK (
    file_path ~ (
      '^' || organization_id::text || '/' ||
      financial_account_id::text || '/' ||
      file_sha256 || '[.](csv|xlsx|pdf|png|jpg)$'
    )
  );

-- Accept bank statement CSV exports in chronological or reverse-chronological order.
-- Keep the server-side RPC authoritative and consistent with the shared CSV parser.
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
  v_any_running_balance boolean;
  v_all_running_balances boolean;
  v_ascending_balances_valid boolean;
  v_descending_balances_valid boolean;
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

  IF p_currency IS NULL OR upper(btrim(p_currency)) !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Code devise du relevé invalide.';
  END IF;

  IF p_opening_balance IS NULL OR p_closing_balance IS NULL
     OR round(p_opening_balance,2) <> p_opening_balance
     OR round(p_closing_balance,2) <> p_closing_balance THEN
    RAISE EXCEPTION 'Soldes d’ouverture ou de clôture invalides.';
  END IF;

  IF p_file_sha256 IS NULL OR p_file_sha256 !~ '^[a-f0-9]{64}$'
     OR split_part(p_file_path, '/', 1) <> p_org::text
     OR split_part(p_file_path, '/', 2) <> p_account::text
     OR split_part(p_file_path, '/', 3) <> p_file_sha256 || '.' ||
       CASE WHEN right(p_file_path, 5) = '.xlsx' THEN 'xlsx' ELSE right(p_file_path, 3) END
     OR split_part(p_file_path, '/', 4) <> ''
     OR NOT (right(p_file_path, 4) IN ('.csv', '.pdf', '.png', '.jpg') OR right(p_file_path, 5) = '.xlsx') THEN
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo.';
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
       OR round(line.amount,2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance,2) <> line.running_balance)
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

  SELECT
    coalesce(bool_or(line.running_balance IS NOT NULL), false),
    coalesce(bool_and(line.running_balance IS NOT NULL), false)
  INTO v_any_running_balance, v_all_running_balances
  FROM jsonb_to_recordset(p_lines) AS line(running_balance numeric);

  IF v_any_running_balance AND NOT v_all_running_balances THEN
    RAISE EXCEPTION 'Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.';
  END IF;

  IF v_all_running_balances THEN
    -- Ascending export: opening balance, then each operation in line order.
    SELECT coalesce(bool_and(
      abs((p_opening_balance + line.cumulative_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_ascending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS cumulative_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    -- Descending export: newest operation first; its running balance is the
    -- closing balance, then older operations are reversed in line order.
    SELECT coalesce(bool_and(
      abs((p_closing_balance - line.prior_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_descending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        coalesce(sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ), 0) AS prior_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    IF NOT v_ascending_balances_valid AND NOT v_descending_balances_valid THEN
      RAISE EXCEPTION 'Les soldes courants ne correspondent ni à un relevé croissant ni à un relevé décroissant.';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id='financial-bank-statements' AND name=p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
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
  ON CONFLICT (organization_id,financial_account_id,file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id FROM public.financial_bank_statements
    WHERE organization_id=p_org AND financial_account_id=p_account AND file_sha256=p_file_sha256
    FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.financial_bank_statements s
      WHERE s.id=v_statement_id AND s.statement_reference=btrim(p_reference)
        AND s.period_start=p_period_start AND s.period_end=p_period_end
        AND s.currency=p_currency AND s.opening_balance=p_opening_balance
        AND s.closing_balance=p_closing_balance AND s.file_path=p_file_path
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
    p_org,'treasury.bank_statement.imported','financial_bank_statement',v_statement_id,NULL,
    jsonb_build_object('financial_account_id',p_account,'statement_reference',btrim(p_reference),
      'file_sha256',p_file_sha256,'line_count',v_line_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  RETURN v_statement_id;
END;
$function$;


ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;
) THEN
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo.';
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
       OR round(line.amount,2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance,2) <> line.running_balance)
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

  SELECT
    coalesce(bool_or(line.running_balance IS NOT NULL), false),
    coalesce(bool_and(line.running_balance IS NOT NULL), false)
  INTO v_any_running_balance, v_all_running_balances
  FROM jsonb_to_recordset(p_lines) AS line(running_balance numeric);

  IF v_any_running_balance AND NOT v_all_running_balances THEN
    RAISE EXCEPTION 'Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.';
  END IF;

  IF v_all_running_balances THEN
    -- Ascending export: opening balance, then each operation in line order.
    SELECT coalesce(bool_and(
      abs((p_opening_balance + line.cumulative_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_ascending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS cumulative_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    -- Descending export: newest operation first; its running balance is the
    -- closing balance, then older operations are reversed in line order.
    SELECT coalesce(bool_and(
      abs((p_closing_balance - line.prior_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_descending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        coalesce(sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ), 0) AS prior_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    IF NOT v_ascending_balances_valid AND NOT v_descending_balances_valid THEN
      RAISE EXCEPTION 'Les soldes courants ne correspondent ni à un relevé croissant ni à un relevé décroissant.';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id='financial-bank-statements' AND name=p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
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
  ON CONFLICT (organization_id,financial_account_id,file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id FROM public.financial_bank_statements
    WHERE organization_id=p_org AND financial_account_id=p_account AND file_sha256=p_file_sha256
    FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.financial_bank_statements s
      WHERE s.id=v_statement_id AND s.statement_reference=btrim(p_reference)
        AND s.period_start=p_period_start AND s.period_end=p_period_end
        AND s.currency=p_currency AND s.opening_balance=p_opening_balance
        AND s.closing_balance=p_closing_balance AND s.file_path=p_file_path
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
    p_org,'treasury.bank_statement.imported','financial_bank_statement',v_statement_id,NULL,
    jsonb_build_object('financial_account_id',p_account,'statement_reference',btrim(p_reference),
      'file_sha256',p_file_sha256,'line_count',v_line_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  RETURN v_statement_id;
END;
$function$;


ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;
) THEN
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo.';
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
       OR round(line.amount,2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance,2) <> line.running_balance)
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

  SELECT
    coalesce(bool_or(line.running_balance IS NOT NULL), false),
    coalesce(bool_and(line.running_balance IS NOT NULL), false)
  INTO v_any_running_balance, v_all_running_balances
  FROM jsonb_to_recordset(p_lines) AS line(running_balance numeric);

  IF v_any_running_balance AND NOT v_all_running_balances THEN
    RAISE EXCEPTION 'Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.';
  END IF;

  IF v_all_running_balances THEN
    -- Ascending export: opening balance, then each operation in line order.
    SELECT coalesce(bool_and(
      abs((p_opening_balance + line.cumulative_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_ascending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS cumulative_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    -- Descending export: newest operation first; its running balance is the
    -- closing balance, then older operations are reversed in line order.
    SELECT coalesce(bool_and(
      abs((p_closing_balance - line.prior_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_descending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        coalesce(sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ), 0) AS prior_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    IF NOT v_ascending_balances_valid AND NOT v_descending_balances_valid THEN
      RAISE EXCEPTION 'Les soldes courants ne correspondent ni à un relevé croissant ni à un relevé décroissant.';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id='financial-bank-statements' AND name=p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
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
  ON CONFLICT (organization_id,financial_account_id,file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id FROM public.financial_bank_statements
    WHERE organization_id=p_org AND financial_account_id=p_account AND file_sha256=p_file_sha256
    FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.financial_bank_statements s
      WHERE s.id=v_statement_id AND s.statement_reference=btrim(p_reference)
        AND s.period_start=p_period_start AND s.period_end=p_period_end
        AND s.currency=p_currency AND s.opening_balance=p_opening_balance
        AND s.closing_balance=p_closing_balance AND s.file_path=p_file_path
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
    p_org,'treasury.bank_statement.imported','financial_bank_statement',v_statement_id,NULL,
    jsonb_build_object('financial_account_id',p_account,'statement_reference',btrim(p_reference),
      'file_sha256',p_file_sha256,'line_count',v_line_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  RETURN v_statement_id;
END;
$function$;


ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;
) THEN
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo.';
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
       OR round(line.amount,2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance,2) <> line.running_balance)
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

  SELECT
    coalesce(bool_or(line.running_balance IS NOT NULL), false),
    coalesce(bool_and(line.running_balance IS NOT NULL), false)
  INTO v_any_running_balance, v_all_running_balances
  FROM jsonb_to_recordset(p_lines) AS line(running_balance numeric);

  IF v_any_running_balance AND NOT v_all_running_balances THEN
    RAISE EXCEPTION 'Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.';
  END IF;

  IF v_all_running_balances THEN
    -- Ascending export: opening balance, then each operation in line order.
    SELECT coalesce(bool_and(
      abs((p_opening_balance + line.cumulative_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_ascending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS cumulative_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    -- Descending export: newest operation first; its running balance is the
    -- closing balance, then older operations are reversed in line order.
    SELECT coalesce(bool_and(
      abs((p_closing_balance - line.prior_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_descending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        coalesce(sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ), 0) AS prior_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    IF NOT v_ascending_balances_valid AND NOT v_descending_balances_valid THEN
      RAISE EXCEPTION 'Les soldes courants ne correspondent ni à un relevé croissant ni à un relevé décroissant.';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id='financial-bank-statements' AND name=p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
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
  ON CONFLICT (organization_id,financial_account_id,file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id FROM public.financial_bank_statements
    WHERE organization_id=p_org AND financial_account_id=p_account AND file_sha256=p_file_sha256
    FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.financial_bank_statements s
      WHERE s.id=v_statement_id AND s.statement_reference=btrim(p_reference)
        AND s.period_start=p_period_start AND s.period_end=p_period_end
        AND s.currency=p_currency AND s.opening_balance=p_opening_balance
        AND s.closing_balance=p_closing_balance AND s.file_path=p_file_path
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
    p_org,'treasury.bank_statement.imported','financial_bank_statement',v_statement_id,NULL,
    jsonb_build_object('financial_account_id',p_account,'statement_reference',btrim(p_reference),
      'file_sha256',p_file_sha256,'line_count',v_line_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  RETURN v_statement_id;
END;
$function$;


ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;
) THEN
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo.';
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
       OR round(line.amount,2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance,2) <> line.running_balance)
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

  SELECT
    coalesce(bool_or(line.running_balance IS NOT NULL), false),
    coalesce(bool_and(line.running_balance IS NOT NULL), false)
  INTO v_any_running_balance, v_all_running_balances
  FROM jsonb_to_recordset(p_lines) AS line(running_balance numeric);

  IF v_any_running_balance AND NOT v_all_running_balances THEN
    RAISE EXCEPTION 'Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.';
  END IF;

  IF v_all_running_balances THEN
    -- Ascending export: opening balance, then each operation in line order.
    SELECT coalesce(bool_and(
      abs((p_opening_balance + line.cumulative_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_ascending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS cumulative_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    -- Descending export: newest operation first; its running balance is the
    -- closing balance, then older operations are reversed in line order.
    SELECT coalesce(bool_and(
      abs((p_closing_balance - line.prior_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_descending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        coalesce(sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ), 0) AS prior_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    IF NOT v_ascending_balances_valid AND NOT v_descending_balances_valid THEN
      RAISE EXCEPTION 'Les soldes courants ne correspondent ni à un relevé croissant ni à un relevé décroissant.';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id='financial-bank-statements' AND name=p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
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
  ON CONFLICT (organization_id,financial_account_id,file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id FROM public.financial_bank_statements
    WHERE organization_id=p_org AND financial_account_id=p_account AND file_sha256=p_file_sha256
    FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.financial_bank_statements s
      WHERE s.id=v_statement_id AND s.statement_reference=btrim(p_reference)
        AND s.period_start=p_period_start AND s.period_end=p_period_end
        AND s.currency=p_currency AND s.opening_balance=p_opening_balance
        AND s.closing_balance=p_closing_balance AND s.file_path=p_file_path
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
    p_org,'treasury.bank_statement.imported','financial_bank_statement',v_statement_id,NULL,
    jsonb_build_object('financial_account_id',p_account,'statement_reference',btrim(p_reference),
      'file_sha256',p_file_sha256,'line_count',v_line_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  RETURN v_statement_id;
END;
$function$;


ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;
) THEN
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo.';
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
       OR round(line.amount,2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance,2) <> line.running_balance)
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

  SELECT
    coalesce(bool_or(line.running_balance IS NOT NULL), false),
    coalesce(bool_and(line.running_balance IS NOT NULL), false)
  INTO v_any_running_balance, v_all_running_balances
  FROM jsonb_to_recordset(p_lines) AS line(running_balance numeric);

  IF v_any_running_balance AND NOT v_all_running_balances THEN
    RAISE EXCEPTION 'Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.';
  END IF;

  IF v_all_running_balances THEN
    -- Ascending export: opening balance, then each operation in line order.
    SELECT coalesce(bool_and(
      abs((p_opening_balance + line.cumulative_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_ascending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS cumulative_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    -- Descending export: newest operation first; its running balance is the
    -- closing balance, then older operations are reversed in line order.
    SELECT coalesce(bool_and(
      abs((p_closing_balance - line.prior_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_descending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        coalesce(sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ), 0) AS prior_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    IF NOT v_ascending_balances_valid AND NOT v_descending_balances_valid THEN
      RAISE EXCEPTION 'Les soldes courants ne correspondent ni à un relevé croissant ni à un relevé décroissant.';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id='financial-bank-statements' AND name=p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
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
  ON CONFLICT (organization_id,financial_account_id,file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id FROM public.financial_bank_statements
    WHERE organization_id=p_org AND financial_account_id=p_account AND file_sha256=p_file_sha256
    FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.financial_bank_statements s
      WHERE s.id=v_statement_id AND s.statement_reference=btrim(p_reference)
        AND s.period_start=p_period_start AND s.period_end=p_period_end
        AND s.currency=p_currency AND s.opening_balance=p_opening_balance
        AND s.closing_balance=p_closing_balance AND s.file_path=p_file_path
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
    p_org,'treasury.bank_statement.imported','financial_bank_statement',v_statement_id,NULL,
    jsonb_build_object('financial_account_id',p_account,'statement_reference',btrim(p_reference),
      'file_sha256',p_file_sha256,'line_count',v_line_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  RETURN v_statement_id;
END;
$function$;


ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;
) THEN
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo.';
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
       OR round(line.amount,2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance,2) <> line.running_balance)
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

  SELECT
    coalesce(bool_or(line.running_balance IS NOT NULL), false),
    coalesce(bool_and(line.running_balance IS NOT NULL), false)
  INTO v_any_running_balance, v_all_running_balances
  FROM jsonb_to_recordset(p_lines) AS line(running_balance numeric);

  IF v_any_running_balance AND NOT v_all_running_balances THEN
    RAISE EXCEPTION 'Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.';
  END IF;

  IF v_all_running_balances THEN
    -- Ascending export: opening balance, then each operation in line order.
    SELECT coalesce(bool_and(
      abs((p_opening_balance + line.cumulative_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_ascending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS cumulative_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    -- Descending export: newest operation first; its running balance is the
    -- closing balance, then older operations are reversed in line order.
    SELECT coalesce(bool_and(
      abs((p_closing_balance - line.prior_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_descending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        coalesce(sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ), 0) AS prior_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    IF NOT v_ascending_balances_valid AND NOT v_descending_balances_valid THEN
      RAISE EXCEPTION 'Les soldes courants ne correspondent ni à un relevé croissant ni à un relevé décroissant.';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id='financial-bank-statements' AND name=p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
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
  ON CONFLICT (organization_id,financial_account_id,file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id FROM public.financial_bank_statements
    WHERE organization_id=p_org AND financial_account_id=p_account AND file_sha256=p_file_sha256
    FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.financial_bank_statements s
      WHERE s.id=v_statement_id AND s.statement_reference=btrim(p_reference)
        AND s.period_start=p_period_start AND s.period_end=p_period_end
        AND s.currency=p_currency AND s.opening_balance=p_opening_balance
        AND s.closing_balance=p_closing_balance AND s.file_path=p_file_path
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
    p_org,'treasury.bank_statement.imported','financial_bank_statement',v_statement_id,NULL,
    jsonb_build_object('financial_account_id',p_account,'statement_reference',btrim(p_reference),
      'file_sha256',p_file_sha256,'line_count',v_line_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  RETURN v_statement_id;
END;
$function$;


ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;
) THEN
    RAISE EXCEPTION 'Chemin ou empreinte du relevé invalide.';
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 5000
     OR pg_column_size(p_lines) > 5242880 THEN
    RAISE EXCEPTION 'Le relevé doit contenir entre 1 et 5000 lignes et rester sous 5 Mo.';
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
       OR round(line.amount,2) <> line.amount
       OR (line.running_balance IS NOT NULL AND round(line.running_balance,2) <> line.running_balance)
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

  SELECT
    coalesce(bool_or(line.running_balance IS NOT NULL), false),
    coalesce(bool_and(line.running_balance IS NOT NULL), false)
  INTO v_any_running_balance, v_all_running_balances
  FROM jsonb_to_recordset(p_lines) AS line(running_balance numeric);

  IF v_any_running_balance AND NOT v_all_running_balances THEN
    RAISE EXCEPTION 'Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.';
  END IF;

  IF v_all_running_balances THEN
    -- Ascending export: opening balance, then each operation in line order.
    SELECT coalesce(bool_and(
      abs((p_opening_balance + line.cumulative_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_ascending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS cumulative_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    -- Descending export: newest operation first; its running balance is the
    -- closing balance, then older operations are reversed in line order.
    SELECT coalesce(bool_and(
      abs((p_closing_balance - line.prior_amount) - line.running_balance) <= 0.01
    ), false)
    INTO v_descending_balances_valid
    FROM (
      SELECT
        parsed.running_balance,
        coalesce(sum(parsed.amount) OVER (
          ORDER BY parsed.line_number
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ), 0) AS prior_amount
      FROM jsonb_to_recordset(p_lines) AS parsed(
        line_number integer, amount numeric, running_balance numeric
      )
    ) AS line;

    IF NOT v_ascending_balances_valid AND NOT v_descending_balances_valid THEN
      RAISE EXCEPTION 'Les soldes courants ne correspondent ni à un relevé croissant ni à un relevé décroissant.';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id='financial-bank-statements' AND name=p_file_path
  ) THEN
    RAISE EXCEPTION 'Le fichier privé du relevé doit être téléversé avant son import.';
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
  ON CONFLICT (organization_id,financial_account_id,file_sha256) DO NOTHING
  RETURNING id INTO v_statement_id;

  IF v_statement_id IS NULL THEN
    SELECT id INTO v_statement_id FROM public.financial_bank_statements
    WHERE organization_id=p_org AND financial_account_id=p_account AND file_sha256=p_file_sha256
    FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.financial_bank_statements s
      WHERE s.id=v_statement_id AND s.statement_reference=btrim(p_reference)
        AND s.period_start=p_period_start AND s.period_end=p_period_end
        AND s.currency=p_currency AND s.opening_balance=p_opening_balance
        AND s.closing_balance=p_closing_balance AND s.file_path=p_file_path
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
    p_org,'treasury.bank_statement.imported','financial_bank_statement',v_statement_id,NULL,
    jsonb_build_object('financial_account_id',p_account,'statement_reference',btrim(p_reference),
      'file_sha256',p_file_sha256,'line_count',v_line_count,'period_start',p_period_start,'period_end',p_period_end)
  );
  RETURN v_statement_id;
END;
$function$;


ALTER FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_bank_statement(uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb) TO authenticated;
