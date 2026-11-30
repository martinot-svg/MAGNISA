BEGIN;

-- Cover the supplier_id foreign key on journal_entry_lines.
-- The existing clean-replay contract verifies FK coverage by leading index
-- columns rather than generated index names. Keep this migration idempotent.
CREATE INDEX IF NOT EXISTS journal_entry_lines_supplier_id_idx
  ON public.journal_entry_lines (supplier_id);

COMMIT;
