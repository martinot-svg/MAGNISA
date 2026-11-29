-- Keep outbound recipient delivery state private to trusted server-side workers.
-- The authenticated application never reads this table directly; the send route
-- writes through createAdminClient() after organization and permission checks.
-- Delivery webhooks update rows through a service_role-only SECURITY DEFINER RPC.
revoke all privileges on table public.orbit_external_message_recipients
  from public, anon, authenticated;
