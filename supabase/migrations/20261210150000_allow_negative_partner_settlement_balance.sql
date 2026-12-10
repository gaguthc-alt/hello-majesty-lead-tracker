-- Allow settlement drafts to represent a negative net balance (credit due to stockist).
-- A negative amount is a reconciliation credit, not an instruction to transfer money.
ALTER TABLE public.partner_settlements
  DROP CONSTRAINT IF EXISTS partner_settlements_amount_check;

ALTER TABLE public.partner_settlements
  ADD CONSTRAINT partner_settlements_amount_check CHECK (amount <> 0);
