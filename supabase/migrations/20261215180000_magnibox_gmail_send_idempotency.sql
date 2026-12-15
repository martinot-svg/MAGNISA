-- Durable, tenant-scoped idempotency for Gmail sends.
-- A retry may reuse a confirmed provider result, but never re-submit an
-- operation whose provider outcome is still ambiguous.

CREATE TABLE IF NOT EXISTS private.magnibox_gmail_send_requests (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  request_key uuid NOT NULL,
  request_digest text NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent')),
  provider_message_id text,
  provider_thread_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id, request_key),
  CHECK (
    (status = 'pending' AND provider_message_id IS NULL AND provider_thread_id IS NULL)
    OR (status = 'sent' AND provider_message_id IS NOT NULL AND provider_thread_id IS NOT NULL)
  )
);

REVOKE ALL ON private.magnibox_gmail_send_requests FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.magnibox_reserve_gmail_send(
  p_org uuid,
  p_connection uuid,
  p_request_key uuid,
  p_request_digest text
)
RETURNS TABLE (
  is_new boolean,
  status text,
  provider_message_id text,
  provider_thread_id text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_rows integer;
  v_request private.magnibox_gmail_send_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'email.send');

  IF p_request_key IS NULL OR p_request_digest IS NULL
     OR p_request_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Référence ou empreinte de demande invalide.';
  END IF;

  -- Allow a confirmed retry to repair email_history even if the user has
  -- since disconnected Gmail. This branch never contacts the provider.
  SELECT * INTO v_request
  FROM private.magnibox_gmail_send_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_request.connection_id <> p_connection
       OR v_request.request_digest <> p_request_digest THEN
      RAISE EXCEPTION 'Cette référence de demande est déjà associée à un autre message.';
    END IF;
    RETURN QUERY SELECT false, v_request.status,
      v_request.provider_message_id, v_request.provider_thread_id;
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.email_connections c
    WHERE c.id = p_connection
      AND c.organization_id = p_org
      AND c.user_id = auth.uid()
      AND c.provider = 'google'
      AND c.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Connexion Gmail active introuvable pour cet utilisateur.';
  END IF;

  INSERT INTO private.magnibox_gmail_send_requests(
    organization_id, user_id, connection_id, request_key, request_digest
  ) VALUES (p_org, auth.uid(), p_connection, p_request_key, p_request_digest)
  ON CONFLICT (organization_id, user_id, request_key) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  SELECT * INTO STRICT v_request
  FROM private.magnibox_gmail_send_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF v_request.connection_id <> p_connection
     OR v_request.request_digest <> p_request_digest THEN
    RAISE EXCEPTION 'Cette référence de demande est déjà associée à un autre message.';
  END IF;

  RETURN QUERY SELECT
    (v_rows = 1),
    v_request.status,
    v_request.provider_message_id,
    v_request.provider_thread_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.magnibox_complete_gmail_send(
  p_org uuid,
  p_request_key uuid,
  p_request_digest text,
  p_provider_message_id text,
  p_provider_thread_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_request private.magnibox_gmail_send_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'email.send');

  IF p_request_key IS NULL OR p_request_digest IS NULL
     OR p_request_digest !~ '^[0-9a-f]{64}$'
     OR nullif(trim(p_provider_message_id), '') IS NULL
     OR nullif(trim(p_provider_thread_id), '') IS NULL THEN
    RAISE EXCEPTION 'Résultat Gmail invalide.';
  END IF;

  SELECT * INTO STRICT v_request
  FROM private.magnibox_gmail_send_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF v_request.request_digest <> p_request_digest THEN
    RAISE EXCEPTION 'Empreinte de demande différente.';
  END IF;

  IF v_request.status = 'sent' THEN
    IF v_request.provider_message_id <> p_provider_message_id
       OR v_request.provider_thread_id <> p_provider_thread_id THEN
      RAISE EXCEPTION 'Le résultat Gmail enregistré ne peut pas être remplacé.';
    END IF;
    RETURN;
  END IF;

  UPDATE private.magnibox_gmail_send_requests
  SET status = 'sent',
      provider_message_id = p_provider_message_id,
      provider_thread_id = p_provider_thread_id,
      updated_at = now()
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
    AND request_digest = p_request_digest
    AND status = 'pending';
END;
$$;

ALTER FUNCTION public.magnibox_reserve_gmail_send(uuid,uuid,uuid,text) OWNER TO postgres;
ALTER FUNCTION public.magnibox_complete_gmail_send(uuid,uuid,text,text,text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.magnibox_reserve_gmail_send(uuid,uuid,uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.magnibox_complete_gmail_send(uuid,uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnibox_reserve_gmail_send(uuid,uuid,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.magnibox_complete_gmail_send(uuid,uuid,text,text,text) TO authenticated;

     OR nullif(trim(p_provider_message_id), '') IS NULL
     OR nullif(trim(p_provider_thread_id), '') IS NULL THEN
    RAISE EXCEPTION 'Résultat Gmail invalide.';
  END IF;

  SELECT * INTO STRICT v_request
  FROM private.magnibox_gmail_send_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF v_request.request_digest <> p_request_digest THEN
    RAISE EXCEPTION 'Empreinte de demande différente.';
  END IF;

  IF v_request.status = 'sent' THEN
    IF v_request.provider_message_id <> p_provider_message_id
       OR v_request.provider_thread_id <> p_provider_thread_id THEN
      RAISE EXCEPTION 'Le résultat Gmail enregistré ne peut pas être remplacé.';
    END IF;
    RETURN;
  END IF;

  UPDATE private.magnibox_gmail_send_requests
  SET status = 'sent',
      provider_message_id = p_provider_message_id,
      provider_thread_id = p_provider_thread_id,
      updated_at = now()
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
    AND request_digest = p_request_digest
    AND status = 'pending';
END;
$$;

ALTER FUNCTION public.magnibox_reserve_gmail_send(uuid,uuid,uuid,text) OWNER TO postgres;
ALTER FUNCTION public.magnibox_complete_gmail_send(uuid,uuid,text,text,text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.magnibox_reserve_gmail_send(uuid,uuid,uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.magnibox_complete_gmail_send(uuid,uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnibox_reserve_gmail_send(uuid,uuid,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.magnibox_complete_gmail_send(uuid,uuid,text,text,text) TO authenticated;
