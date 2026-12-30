-- 2026-12-30: Route Majesty Cell-owned stock sold at Majesty Space through
-- the stockist capital COA and preserve direct cash receipt for settlement.
DO $migration$
DECLARE
  d text;
  old_map text := $old$WHEN upper(coalesce(v_stock.partner_name, '')) = 'MAJESTY CELL'
      AND v_sale.outlet = 'Majesty Cell' THEN '2309'$old$;
  new_map text := $new$WHEN upper(coalesce(v_stock.partner_name, '')) = 'MAJESTY CELL'
      AND v_sale.outlet = 'Majesty Cell' THEN '2309'
    WHEN upper(coalesce(v_stock.partner_name, '')) = 'MAJESTY CELL'
      AND v_sale.outlet = 'Majesty Space' THEN '2310'$new$;
  old_decl text := '  v_method_code text;';
  new_decl text := '  v_method_code text;
  v_payment_receiver text;';
  old_body text := $old$  if v_sale_id is null then raise exception 'ID transaksi Closing tidak ditemukan setelah proses penjualan'; end if;$old$;
  new_body text := $new$  if v_sale_id is null then raise exception 'ID transaksi Closing tidak ditemukan setelah proses penjualan'; end if;

  v_payment_receiver := nullif(trim(coalesce(a.payment_received_by_outlet,'')),'');
  if v_payment_receiver is null
     and upper(trim(coalesce(s.source_type,''))) in ('STOCKIST','MAJESTY_CELL')
     and upper(trim(coalesce(v_method_code,'')))='CASH' then
    v_payment_receiver := nullif(trim(coalesce(s.partner_name,'')),'');
  end if;

  if v_payment_receiver is not null then
    update public.sales_transactions
       set payment_received_by_outlet=v_payment_receiver
     where id=v_sale_id;
    update public.stock_sale_approvals
       set payment_received_by_outlet=v_payment_receiver
     where id=a.id;
  end if;$new$;
BEGIN
  d := pg_get_functiondef('public.set_sales_closing_with_payment(text,uuid,numeric,uuid[],uuid,uuid,boolean)'::regprocedure);
  IF position(old_map in d)=0 THEN
    RAISE EXCEPTION 'Mapping COA Majesty Space belum ditemukan pada fungsi closing; migrasi dihentikan.';
  END IF;
  d := replace(d,old_map,new_map);
  EXECUTE d;

  d := pg_get_functiondef('public.review_stock_sale_approval(uuid,text,text)'::regprocedure);
  IF position(old_decl in d)=0 OR position(old_body in d)=0 THEN
    RAISE EXCEPTION 'Titik integrasi review_stock_sale_approval tidak cocok; migrasi dihentikan.';
  END IF;
  d := replace(d,old_decl,new_decl);
  d := replace(d,old_body,new_body);
  EXECUTE d;
END
$migration$;

-- Rossy's pending request was confirmed as cash received directly by Majesty Cell.
UPDATE public.stock_sale_approvals a
SET payment_received_by_outlet = 'Majesty Cell'
FROM public.stock_units s
WHERE a.id = 'b9630404-f4b1-4b99-b1a1-ab9e4eb6c263'
  AND a.stock_unit_id = s.id
  AND a.status = 'PENDING'
  AND s.source_type = 'STOCKIST'
  AND s.partner_name = 'Majesty Cell'
  AND s.outlet = 'Majesty Space'
  AND EXISTS (
    SELECT 1 FROM public.payment_methods pm
    WHERE pm.id = a.payment_method_id AND pm.code = 'CASH'
  );
