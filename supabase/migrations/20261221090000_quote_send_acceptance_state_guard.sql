-- Align quote state transitions with the actual Gmail delivery event.
-- A quote is marked sent only after the provider confirms delivery acceptance.
-- Draft quotes cannot be accepted directly.
CREATE OR REPLACE FUNCTION public.mark_quote_sent(p_org uuid, p_quote uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_status text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'email.send');

  SELECT status
    INTO v_status
    FROM public.quotes
   WHERE id = p_quote
     AND organization_id = p_org
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Devis introuvable';
  END IF;

  -- Idempotent retry after a successful provider send.
  IF v_status = 'sent' THEN
    RETURN;
  END IF;

  IF v_status NOT IN ('draft', 'negotiating') THEN
    RAISE EXCEPTION 'Seul un devis brouillon ou en négociation peut être envoyé';
  END IF;

  UPDATE public.quotes
     SET status = 'sent',
         updated_at = now()
   WHERE id = p_quote
     AND organization_id = p_org;

  PERFORM public.audit_event(
    p_org,
    'quote.sent',
    'quote',
    p_quote,
    jsonb_build_object('status', v_status),
    jsonb_build_object('status', 'sent', 'channel', 'gmail')
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.accept_quote(p_org uuid, p_quote uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_status text;
BEGIN
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'quotes.accept');

  SELECT status
    INTO v_status
    FROM public.quotes
   WHERE id = p_quote
     AND organization_id = p_org
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Devis introuvable';
  END IF;

  IF v_status NOT IN ('sent', 'negotiating') THEN
    RAISE EXCEPTION 'Un devis doit être envoyé avant son acceptation';
  END IF;

  UPDATE public.quotes
     SET status = 'accepted',
         accepted_at = now(),
         updated_at = now()
   WHERE id = p_quote
     AND organization_id = p_org;

  PERFORM public.audit_event(
    p_org,
    'quote.accepted',
    'quote',
    p_quote,
    jsonb_build_object('status', v_status),
    jsonb_build_object('status', 'accepted')
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_quote_sent(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_quote_sent(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.mark_quote_sent(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_quote(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_quote(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.accept_quote(uuid, uuid) TO authenticated;
