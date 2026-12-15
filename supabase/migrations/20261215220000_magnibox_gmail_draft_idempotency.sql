-- Durable idempotency for Gmail draft creation and updates.
-- A retry returns a confirmed draft; an ambiguous provider result is never replayed.

CREATE TABLE IF NOT EXISTS private.magnibox_gmail_draft_requests (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL,
  request_key uuid NOT NULL,
  request_digest text NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','saved')),
  draft_id text,
  provider_message_id text,
  provider_thread_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id, request_key),
  CHECK (
    (status = 'pending' AND draft_id IS NULL AND provider_message_id IS NULL AND provider_thread_id IS NULL)
    OR (status = 'saved' AND nullif(trim(draft_id), '') IS NOT NULL)
  )
);

REVOKE ALL ON private.magnibox_gmail_draft_requests FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.magnibox_reserve_gmail_draft(
  p_org uuid,
  p_connection uuid,
  p_request_key uuid,
  p_request_digest text
)
RETURNS TABLE (
  is_new boolean,
  status text,
  draft_id text,
  provider_message_id text,
  provider_thread_id text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_rows integer;
  v_request private.magnibox_gmail_draft_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'email.send');

  IF p_request_key IS NULL OR p_request_digest IS NULL
     OR p_request_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Référence ou empreinte de brouillon invalide.';
  END IF;

  SELECT * INTO v_request
  FROM private.magnibox_gmail_draft_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_request.connection_id <> p_connection
       OR v_request.request_digest <> p_request_digest THEN
      RAISE EXCEPTION 'Cette référence correspond déjà à un autre brouillon.';
    END IF;
    RETURN QUERY SELECT false, v_request.status, v_request.draft_id,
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

  INSERT INTO private.magnibox_gmail_draft_requests(
    organization_id, user_id, connection_id, request_key, request_digest
  ) VALUES (p_org, auth.uid(), p_connection, p_request_key, p_request_digest)
  ON CONFLICT (organization_id, user_id, request_key) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  SELECT * INTO STRICT v_request
  FROM private.magnibox_gmail_draft_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF v_request.connection_id <> p_connection
     OR v_request.request_digest <> p_request_digest THEN
    RAISE EXCEPTION 'Cette référence correspond déjà à un autre brouillon.';
  END IF;

  RETURN QUERY SELECT (v_rows = 1), v_request.status, v_request.draft_id,
    v_request.provider_message_id, v_request.provider_thread_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.magnibox_complete_gmail_draft(
  p_org uuid,
  p_request_key uuid,
  p_request_digest text,
  p_draft_id text,
  p_provider_message_id text,
  p_provider_thread_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_request private.magnibox_gmail_draft_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Session requise.'; END IF;
  PERFORM public.assert_org_access(p_org);
  PERFORM public.assert_org_permission(p_org, 'email.send');

  IF p_request_key IS NULL OR p_request_digest IS NULL
     OR p_request_digest !~ '^[0-9a-f]{64}$'
     OR nullif(trim(p_draft_id), '') IS NULL THEN
    RAISE EXCEPTION 'Résultat Gmail brouillon invalide.';
  END IF;

  SELECT * INTO STRICT v_request
  FROM private.magnibox_gmail_draft_requests
  WHERE organization_id = p_org
    AND user_id = auth.uid()
    AND request_key = p_request_key
  FOR UPDATE;

  IF v_request.request_digest <> p_request_digest THEN
    RAISE EXCEPTION 'Empreinte de brouillon différente.';
  END IF;

  IF v_request.status = 'saved' THEN
    IF v_request.draft_id <> p_draft_id
       OR v_request.provider_message_id IS DISTINCT FROM p_provider_message_id
       OR v_request.provider_thread_id IS DISTINCT FROM p_provider_thread_id THEN
      RAISE EXCEPTION 'Le résultat Gmail du brouillon ne peut pas être remplacé.';
    END IF;
    RETURN;
  END IF;

  UPDATE private.magnibox_gmail_draft_requests
  SET status = 'saved',
      draft_id = p_draft_id,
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

ALTER FUNCTION public.magnibox_reserve_gmail_draft(uuid,uuid,uuid,text) OWNER TO postgres;
ALTER FUNCTION public.magnibox_complete_gmail_draft(uuid,uuid,text,text,text,text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.magnibox_reserve_gmail_draft(uuid,uuid,uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.magnibox_complete_gmail_draft(uuid,uuid,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.magnibox_reserve_gmail_draft(uuid,uuid,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.magnibox_complete_gmail_draft(uuid,uuid,text,text,text,text) TO authenticated;
