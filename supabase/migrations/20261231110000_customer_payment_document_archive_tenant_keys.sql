-- Ensure tenant-composite keys exist before immutable document archive foreign keys.
CREATE UNIQUE INDEX IF NOT EXISTS customer_payment_receipts_id_org_uidx
  ON public.customer_payment_receipts(id, organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS customer_payment_refunds_id_org_uidx
  ON public.customer_payment_refunds(id, organization_id);
