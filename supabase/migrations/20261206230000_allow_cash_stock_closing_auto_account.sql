-- Allow cash walk-in stock closing to use the outlet-mapped cash account automatically.
-- Non-cash methods still require an explicit receiving account.
DO $patch$
DECLARE
  v_def text;
  v_old text := 'if p_pay_now and (p_payment_account_id is null or p_payment_method_id is null) then';
  v_new text := 'if p_pay_now and (p_payment_method_id is null or (coalesce(v_method_code, '''') <> ''CASH'' and p_payment_account_id is null)) then';
BEGIN
  v_def := pg_get_functiondef(
    'public.submit_stock_sale_approval(uuid,numeric,uuid[],uuid,uuid,boolean,numeric,text,numeric,numeric,numeric,text,text)'::regprocedure
  );
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'Expected stock closing payment validation was not found';
  END IF;
  v_def := replace(v_def, v_old, v_new);
  EXECUTE v_def;
END
$patch$;
