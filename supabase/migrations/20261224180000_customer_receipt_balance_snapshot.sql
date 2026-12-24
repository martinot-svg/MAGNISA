-- Freeze the invoice balance displayed on an official receipt at the moment it is issued.
-- The receipt remains historically stable when later payments change invoices.balance_due.

ALTER TABLE public.customer_payment_receipts
  ADD COLUMN IF NOT EXISTS remaining_balance_at_issue numeric;

-- Reconstruct legacy snapshots from the invoice amount and chronological confirmed
-- payments. This is exact for ordinary invoices; future receipts are captured atomically.
WITH payment_history AS (
  SELECT
    p.id AS payment_id,
    greatest(
      0,
      coalesce(i.total, 0)
        - coalesce(i.credited_amount, 0)
        - sum(
            CASE
              WHEN lower(coalesce(p.status, 'confirmed')) IN ('cancelled', 'canceled', 'reversed', 'void')
                THEN 0
              ELSE coalesce(p.amount, 0)
            END
          ) OVER (
            PARTITION BY p.organization_id, p.invoice_id
            ORDER BY p.paid_at, p.created_at, p.id
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
          )
    ) AS remaining_balance
  FROM public.payments p
  JOIN public.invoices i
    ON i.id = p.invoice_id
   AND i.organization_id = p.organization_id
)
UPDATE public.customer_payment_receipts r
SET remaining_balance_at_issue = h.remaining_balance
FROM payment_history h
WHERE h.payment_id = r.payment_id
  AND r.organization_id IS NOT NULL
  AND r.remaining_balance_at_issue IS NULL;

UPDATE public.customer_payment_receipts
SET remaining_balance_at_issue = 0
WHERE remaining_balance_at_issue IS NULL;

ALTER TABLE public.customer_payment_receipts
  ALTER COLUMN remaining_balance_at_issue SET DEFAULT 0,
  ALTER COLUMN remaining_balance_at_issue SET NOT NULL;

CREATE OR REPLACE FUNCTION private.capture_customer_receipt_balance_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_balance numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Remitter/CIN corrections must never rewrite the original financial snapshot.
    NEW.remaining_balance_at_issue := OLD.remaining_balance_at_issue;
    RETURN NEW;
  END IF;

  SELECT i.balance_due
    INTO v_balance
  FROM public.payments p
  JOIN public.invoices i
    ON i.id = p.invoice_id
   AND i.organization_id = p.organization_id
  WHERE p.id = NEW.payment_id
    AND p.organization_id = NEW.organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Impossible de figer le solde du reçu : facture du paiement introuvable';
  END IF;

  NEW.remaining_balance_at_issue := greatest(0, coalesce(v_balance, 0));
  RETURN NEW;
END;
$$;

ALTER FUNCTION private.capture_customer_receipt_balance_snapshot() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.capture_customer_receipt_balance_snapshot() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS customer_payment_receipt_balance_snapshot
  ON public.customer_payment_receipts;
CREATE TRIGGER customer_payment_receipt_balance_snapshot
  BEFORE INSERT OR UPDATE OF remaining_balance_at_issue
  ON public.customer_payment_receipts
  FOR EACH ROW
  EXECUTE FUNCTION private.capture_customer_receipt_balance_snapshot();
