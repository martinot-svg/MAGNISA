-- Distributed, privacy-preserving rate limit for public customer receipt verification.
-- Client IPs are HMACed in the application; raw IP addresses are never persisted.
CREATE TABLE IF NOT EXISTS private.customer_receipt_verification_rate_limits (
  client_key_hash text PRIMARY KEY CHECK (client_key_hash ~ '^[a-f0-9]{64}$'),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS customer_receipt_verification_rate_limits_expiry_idx
  ON private.customer_receipt_verification_rate_limits (expires_at);

ALTER TABLE private.customer_receipt_verification_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.customer_receipt_verification_rate_limits FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.consume_customer_receipt_verification_rate_limit_v1(
  p_client_key_hash text,
  p_window_seconds integer DEFAULT 60,
  p_max_requests integer DEFAULT 30
)
RETURNS TABLE(allowed boolean, retry_after_seconds integer, remaining_requests integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_window_started_at timestamptz;
  v_request_count integer;
BEGIN
  IF p_client_key_hash IS NULL OR p_client_key_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid rate-limit key';
  END IF;
  IF p_window_seconds IS NULL OR p_window_seconds < 10 OR p_window_seconds > 3600
     OR p_max_requests IS NULL OR p_max_requests < 1 OR p_max_requests > 1000 THEN
    RAISE EXCEPTION 'Invalid rate-limit policy';
  END IF;

  v_window_started_at := to_timestamp(
    floor(extract(epoch FROM v_now) / p_window_seconds) * p_window_seconds
  );

  INSERT INTO private.customer_receipt_verification_rate_limits AS rl (
    client_key_hash, window_started_at, request_count, expires_at, updated_at
  )
  VALUES (
    p_client_key_hash,
    v_window_started_at,
    1,
    v_window_started_at + make_interval(secs => p_window_seconds + 600),
    v_now
  )
  ON CONFLICT (client_key_hash) DO UPDATE
    SET window_started_at = EXCLUDED.window_started_at,
        request_count = CASE
          WHEN rl.window_started_at = EXCLUDED.window_started_at THEN rl.request_count + 1
          ELSE 1
        END,
        expires_at = EXCLUDED.expires_at,
        updated_at = EXCLUDED.updated_at
  RETURNING request_count INTO v_request_count;

  -- Opportunistic indexed cleanup avoids an unbounded table without adding
  -- a scheduler dependency. The key is still serialized by the upsert above.
  IF random() < 0.0078125 THEN
    DELETE FROM private.customer_receipt_verification_rate_limits
    WHERE expires_at <= v_now;
  END IF;

  RETURN QUERY
  SELECT
    v_request_count <= p_max_requests,
    CASE
      WHEN v_request_count <= p_max_requests THEN 0
      ELSE greatest(
        1,
        ceil(extract(epoch FROM (
          v_window_started_at + make_interval(secs => p_window_seconds) - v_now
        )))::integer
      )
    END,
    greatest(0, p_max_requests - v_request_count);
END;
$$;

ALTER FUNCTION public.consume_customer_receipt_verification_rate_limit_v1(text,integer,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.consume_customer_receipt_verification_rate_limit_v1(text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_customer_receipt_verification_rate_limit_v1(text,integer,integer) TO service_role;
