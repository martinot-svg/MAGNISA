-- Keep the versioned legal-rule catalog closed to direct client access.
-- Application code that needs these records must use trusted server-side code.
ALTER TABLE public.fiscal_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.fiscal_rules FROM anon, authenticated;
