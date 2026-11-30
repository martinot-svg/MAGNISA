\set ON_ERROR_STOP on
\echo 'MAGNISA index-performance contract: PostgreSQL catalog checks'

-- Guard the indexes that support observed production query shapes.
DO $$
DECLARE
  v_missing text[];
BEGIN
  SELECT array_agg(required.name)
    INTO v_missing
  FROM (VALUES
    ('audit_logs_org_date_idx'),
    ('journal_entries_org_date_idx'),
    ('notifications_recipient_unread_idx')
  ) AS required(name)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_class idx
    JOIN pg_namespace ns ON ns.oid = idx.relnamespace
    WHERE ns.nspname = 'public' AND idx.relname = required.name AND idx.relkind = 'i'
      AND EXISTS (SELECT 1 FROM pg_index pi WHERE pi.indexrelid = idx.oid AND pi.indisvalid AND pi.indisready)
  );
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Observed query-path indexes missing or invalid: %', array_to_string(v_missing, ', ');
  END IF;
END $$;

-- FK indexes are validated by their indexed columns, not by generated names.
-- PostgreSQL/Supabase-generated suffixes can change across clean replays.
DO $$
DECLARE
  v_uncovered text[];
BEGIN
  SELECT array_agg(format('%I.%I (%s)', child_ns.nspname, child.relname, c.conname))
    INTO v_uncovered
  FROM pg_constraint c
  JOIN pg_class child ON child.oid = c.conrelid
  JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
  WHERE c.contype = 'f'
    AND child_ns.nspname = 'public'
    AND child.relname IN ('journal_entry_lines', 'payments')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_index i
      WHERE i.indrelid = c.conrelid
        AND i.indisvalid AND i.indisready AND i.indpred IS NULL
        AND i.indnkeyatts >= cardinality(c.conkey)
        AND ARRAY(
          SELECT k.attnum::smallint
          FROM unnest(i.indkey) WITH ORDINALITY k(attnum, ord)
          WHERE k.ord <= cardinality(c.conkey)
          ORDER BY k.ord
        ) = c.conkey
    );

  IF v_uncovered IS NOT NULL THEN
    RAISE EXCEPTION 'Foreign keys lack a valid leading-column index: %', array_to_string(v_uncovered, ', ');
  END IF;
END $$;

-- A referenced unique/primary/exclusion constraint must retain its backing index.
DO $$
DECLARE v_broken integer;
BEGIN
  SELECT count(*) INTO v_broken
  FROM pg_constraint c LEFT JOIN pg_index i ON i.indexrelid = c.conindid
  WHERE c.contype IN ('p','u','x')
    AND (c.conindid = 0 OR i.indexrelid IS NULL OR NOT i.indisvalid OR NOT i.indisready);
  IF v_broken <> 0 THEN
    RAISE EXCEPTION 'Found % constraints without a valid backing index', v_broken;
  END IF;
END $$;

\echo 'Foreign-key child-side index coverage report (leading columns, valid non-partial indexes)'
SELECT child_ns.nspname AS child_schema, child.relname AS child_table, c.conname AS foreign_key,
  ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum ORDER BY k.ord) AS fk_columns,
  EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = c.conrelid AND i.indisvalid AND i.indisready AND i.indpred IS NULL
      AND i.indnkeyatts >= cardinality(c.conkey)
      AND ARRAY(SELECT a.attnum FROM unnest(i.indkey) WITH ORDINALITY k(attnum, ord)
                JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
                WHERE k.ord <= cardinality(c.conkey) ORDER BY k.ord) = c.conkey
  ) AS child_fk_index_covered,
  c.confdeltype AS on_delete
FROM pg_constraint c
JOIN pg_class child ON child.oid = c.conrelid
JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
WHERE c.contype = 'f' AND child_ns.nspname IN ('public','private')
ORDER BY child_ns.nspname, child.relname, c.conname;

\echo 'Potential exact duplicate indexes (review only; no automatic drops)'
SELECT ns.nspname AS schema_name, tbl.relname AS table_name,
  string_agg(idx.relname, ', ' ORDER BY idx.relname) AS index_names,
  pg_get_indexdef((array_agg(i.indexrelid))[1]) AS representative_definition,
  bool_or(i.indisunique) AS any_unique,
  bool_or(EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid)) AS any_constraint_backed
FROM pg_index i
JOIN pg_class tbl ON tbl.oid = i.indrelid
JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
JOIN pg_class idx ON idx.oid = i.indexrelid
WHERE ns.nspname IN ('public','private') AND i.indisvalid AND i.indisready
GROUP BY ns.nspname, tbl.relname, i.indclass, i.indkey, i.indcollation, i.indoption, i.indpred, i.indexprs
HAVING count(*) > 1
ORDER BY ns.nspname, tbl.relname;

\echo 'Observed production query-shape EXPLAIN plans (estimates only; no query execution)'
EXPLAIN (COSTS, VERBOSE, FORMAT TEXT)
SELECT id, action, entity_type, entity_id, created_at
FROM public.audit_logs
WHERE organization_id = '00000000-0000-0000-0000-000000000001'::uuid
ORDER BY created_at DESC LIMIT 50;

EXPLAIN (COSTS, VERBOSE, FORMAT TEXT)
SELECT jl.id, jl.account_key, jl.debit, jl.credit, je.entry_date, je.reference
FROM public.journal_entry_lines jl
JOIN public.journal_entries je ON je.id = jl.journal_entry_id
WHERE jl.organization_id = '00000000-0000-0000-0000-000000000001'::uuid
ORDER BY jl.id LIMIT 50;

EXPLAIN (COSTS, VERBOSE, FORMAT TEXT)
SELECT id, title, created_at FROM public.notifications
WHERE organization_id = '00000000-0000-0000-0000-000000000001'::uuid
  AND recipient_user_id = '00000000-0000-0000-0000-000000000002'::uuid
  AND read_at IS NULL AND archived_at IS NULL
ORDER BY created_at DESC LIMIT 50;

EXPLAIN (COSTS, VERBOSE, FORMAT TEXT)
SELECT id, invoice_id, amount, paid_at FROM public.payments
WHERE invoice_id = '00000000-0000-0000-0000-000000000003'::uuid;

\echo 'Index contract completed. EXPLAIN output is planner estimates on the clean replay database; it is not a production benchmark.'
