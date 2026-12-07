-- Contract test for the authoritative bank statement import RPC.
-- Both ascending and descending exports must be validated by cumulative balances.
DO $$
DECLARE
  v_source text;
BEGIN
  SELECT p.prosrc INTO v_source
  FROM pg_proc p
  WHERE p.oid = to_regprocedure(
    'public.create_financial_bank_statement(uuid,uuid,uuid,text,date,date,text,numeric,numeric,text,text,jsonb)'
  );

  IF v_source IS NULL THEN
    RAISE EXCEPTION 'create_financial_bank_statement RPC is missing';
  END IF;

  IF position('v_ascending_balances_valid' in v_source) = 0
     OR position('v_descending_balances_valid' in v_source) = 0
     OR position('ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW' in v_source) = 0
     OR position('ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING' in v_source) = 0 THEN
    RAISE EXCEPTION 'Bank statement RPC must validate cumulative running balances in both export orders';
  END IF;

  IF position('Les soldes courants doivent être renseignés pour toutes les lignes ou aucune.' in v_source) = 0
     OR position('Les soldes courants ne correspondent ni à un relevé croissant ni à un relevé décroissant.' in v_source) = 0 THEN
    RAISE EXCEPTION 'Bank statement RPC must reject partial and inconsistent running balance data';
  END IF;
END;
$$;
