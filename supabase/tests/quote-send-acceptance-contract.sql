-- Contract tests for the quote send/acceptance state machine.
DO $$
DECLARE
  v_send text;
  v_accept text;
BEGIN
  IF to_regprocedure('public.mark_quote_sent(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Quote sent-state RPC is missing';
  END IF;

  SELECT pg_get_functiondef('public.mark_quote_sent(uuid,uuid)'::regprocedure)
    INTO v_send;
  SELECT pg_get_functiondef('public.accept_quote(uuid,uuid)'::regprocedure)
    INTO v_accept;

  IF position('assert_org_access' IN v_send) = 0
     OR position('assert_org_permission' IN v_send) = 0
     OR position('email.send' IN v_send) = 0
     OR position('FOR UPDATE' IN v_send) = 0
     OR position('quote.sent' IN v_send) = 0 THEN
    RAISE EXCEPTION 'Quote send RPC must enforce tenant access, permission, locking and audit';
  END IF;

  IF position('IF v_status = ''sent''' IN v_send) = 0
     OR position('v_status NOT IN (''draft'', ''negotiating'')' IN v_send) = 0 THEN
    RAISE EXCEPTION 'Quote send RPC must be idempotent and reject invalid transitions';
  END IF;

  IF position('v_status NOT IN (''sent'', ''negotiating'')' IN v_accept) = 0
     OR position('Un devis doit être envoyé avant son acceptation' IN v_accept) = 0 THEN
    RAISE EXCEPTION 'A draft quote must not be accepted before sending';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.mark_quote_sent(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mark_quote_sent(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.accept_quote(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Quote state RPC grants are not restricted to authenticated users';
  END IF;
END;
$$;
