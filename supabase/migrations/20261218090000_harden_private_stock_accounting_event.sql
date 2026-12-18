-- Keep the private implementation inaccessible to direct authenticated RPC calls.
-- The public entrypoint is the only supported caller and enforces organization
-- membership plus accounting.manage before entering the SECURITY DEFINER core.

CREATE OR REPLACE FUNCTION public.process_stock_accounting_event(
  p_organization_id uuid,
  p_event_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_org_member(p_organization_id) THEN
    RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
  END IF;

  PERFORM public.assert_org_access(p_organization_id);
  PERFORM public.assert_org_permission(p_organization_id, 'accounting.manage');

  RETURN private.process_stock_accounting_event(p_organization_id, p_event_id);
END;
$function$;

REVOKE EXECUTE ON FUNCTION private.process_stock_accounting_event(uuid, uuid)
  FROM PUBLIC, anon, authenticated;

DO $contract$
BEGIN
  IF has_function_privilege('authenticated', 'private.process_stock_accounting_event(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.process_stock_accounting_event(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Private stock accounting implementation must not be directly executable by client roles';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.process_stock_accounting_event(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated callers must retain the guarded public stock accounting entrypoint';
  END IF;

  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.process_stock_accounting_event(uuid,uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'Public stock accounting entrypoint must execute with its fixed owner context after authorization';
  END IF;
END;
$contract$;
