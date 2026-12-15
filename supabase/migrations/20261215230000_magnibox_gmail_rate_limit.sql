-- Atomic, database-backed burst protection for Gmail OAuth operations.
-- Retries that resolve to an existing idempotency row do not consume another slot.
-- Defaults are intentionally conservative and can be revised with measured usage.

CREATE TABLE IF NOT EXISTS private.magnibox_gmail_rate_limits (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  operation text NOT NULL CHECK (operation IN ('send','draft')),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  PRIMARY KEY (organization_id, user_id, operation, window_started_at)
);

REVOKE ALL ON private.magnibox_gmail_rate_limits FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.enforce_magnibox_gmail_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_operation text;
  v_limit integer;
  v_window timestamptz;
  v_count integer;
BEGIN
  IF TG_TABLE_NAME = 'magnibox_gmail_send_requests' THEN
    v_operation := 'send';
    v_limit := 5;
  ELSIF TG_TABLE_NAME = 'magnibox_gmail_draft_requests' THEN
    v_operation := 'draft';
    v_limit := 15;
  ELSE
    RAISE EXCEPTION 'Unsupported MAGNIBOX Gmail operation.';
  END IF;

  v_window := date_trunc('minute', statement_timestamp());

  INSERT INTO private.magnibox_gmail_rate_limits(
    organization_id, user_id, operation, window_started_at, request_count
  ) VALUES (
    NEW.organization_id, NEW.user_id, v_operation, v_window, 1
  )
  ON CONFLICT (organization_id, user_id, operation, window_started_at)
  DO UPDATE SET request_count = private.magnibox_gmail_rate_limits.request_count + 1
  WHERE private.magnibox_gmail_rate_limits.request_count < v_limit
  RETURNING request_count INTO v_count;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Limite de débit Gmail dépassée. Réessaie dans une minute.'
      USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM private.magnibox_gmail_rate_limits
  WHERE organization_id = NEW.organization_id
    AND user_id = NEW.user_id
    AND window_started_at < now() - interval '2 days';

  RETURN NEW;
END;
$$;

ALTER FUNCTION private.enforce_magnibox_gmail_rate_limit() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.enforce_magnibox_gmail_rate_limit() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS magnibox_gmail_send_rate_limit ON private.magnibox_gmail_send_requests;
CREATE TRIGGER magnibox_gmail_send_rate_limit
BEFORE INSERT ON private.magnibox_gmail_send_requests
FOR EACH ROW EXECUTE FUNCTION private.enforce_magnibox_gmail_rate_limit();

DROP TRIGGER IF EXISTS magnibox_gmail_draft_rate_limit ON private.magnibox_gmail_draft_requests;
CREATE TRIGGER magnibox_gmail_draft_rate_limit
BEFORE INSERT ON private.magnibox_gmail_draft_requests
FOR EACH ROW EXECUTE FUNCTION private.enforce_magnibox_gmail_rate_limit();
