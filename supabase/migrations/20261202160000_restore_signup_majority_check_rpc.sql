-- Restore the authenticated majority-check RPC required by requireUser().
-- The underlying private age-check table is already installed in production.
CREATE OR REPLACE FUNCTION public.has_magnisa_signup_age_check()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM private.magnisa_signup_age_checks AS age_check
      WHERE age_check.user_id = auth.uid()
    );
$function$;

REVOKE ALL ON FUNCTION public.has_magnisa_signup_age_check() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_magnisa_signup_age_check() TO authenticated;
