-- Store the person who physically remitted a confirmed customer payment.
-- Nullable for historical payments; new payment entry validates and writes it.
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS remitter_name text
  CHECK (remitter_name IS NULL OR char_length(btrim(remitter_name)) BETWEEN 1 AND 120);
