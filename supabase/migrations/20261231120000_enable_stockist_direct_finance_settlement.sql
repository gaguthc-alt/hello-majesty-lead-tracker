-- Enable the existing stockist-specific settlement and journal path.
-- Finance disbursement goes directly against stockist capital payable;
-- only the customer's cash co-payment is posted to Hello Majesty cash.
DO $$
DECLARE
  v_definition text;
  v_signature regprocedure := 'public.set_sales_closing_with_finance(text,uuid,numeric,uuid[],uuid,numeric,text,numeric,numeric,numeric)'::regprocedure;
BEGIN
  SELECT pg_get_functiondef(v_signature) INTO v_definition;
  IF position('IF false THEN' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected disabled stockist settlement branch was not found; migration stopped.';
  END IF;
  v_definition := replace(v_definition, 'IF false THEN', 'IF v_is_cell_partner THEN');
  EXECUTE v_definition;
END $$;
