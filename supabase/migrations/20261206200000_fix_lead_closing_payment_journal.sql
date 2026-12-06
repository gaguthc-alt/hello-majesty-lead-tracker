-- 2026-12-06: Separate sale recognition from settlement for lead closing.
-- Cash settlement uses the outlet-mapped cash account; manual cash account selection is not required.
CREATE OR REPLACE FUNCTION public.set_sales_closing_with_payment(p_lead_id text, p_stock_id uuid, p_sale_price numeric, p_team_member_ids uuid[] DEFAULT '{}'::uuid[], p_payment_account_id uuid DEFAULT NULL::uuid, p_payment_method_id uuid DEFAULT NULL::uuid, p_pay_now boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_close jsonb;
  v_sale_id uuid;
  v_total numeric;
  v_payment jsonb;
  v_method_code text;
  v_old_finance_closing text;
  v_sale public.sales_transactions%rowtype;
  v_stock public.stock_units%rowtype;
  v_master public.product_master%rowtype;
  v_ar_coa uuid;
  v_revenue_coa uuid;
  v_cogs_coa uuid;
  v_inventory_coa uuid;
  v_partner_capital_coa uuid;
  v_hunter_expense_coa uuid;
  v_hunter_payable_coa uuid;
  v_hunter_commission numeric := 0;
  v_is_accessory boolean := false;
  v_is_cell_partner boolean := false;
  v_lines jsonb;
  v_product text;
  v_cost numeric := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_pay_now THEN
    SELECT code INTO v_method_code
    FROM public.payment_methods
    WHERE id = p_payment_method_id AND active = true;

    IF v_method_code IS NULL THEN
      RAISE EXCEPTION 'Metode pembayaran tidak aktif atau tidak ditemukan';
    END IF;

    IF upper(v_method_code) <> 'CASH' AND p_payment_account_id IS NULL THEN
      RAISE EXCEPTION 'Akun kas/bank wajib dipilih untuk metode pembayaran ini';
    END IF;
  END IF;

  -- Tahan jurnal SALE bawaan sementara; wrapper ini membuat jurnal piutang
  -- terlebih dahulu, lalu pay_sales_transaction mencatat penerimaan pembayaran.
  v_old_finance_closing := current_setting('hello_majesty.finance_closing', true);
  PERFORM set_config('hello_majesty.finance_closing', 'true', true);

  v_close := public.set_sales_closing(
    p_lead_id, p_stock_id, p_sale_price, p_team_member_ids
  );

  PERFORM set_config(
    'hello_majesty.finance_closing',
    coalesce(nullif(v_old_finance_closing, ''), 'false'),
    true
  );

  v_sale_id := (v_close->>'sale_id')::uuid;
  IF v_sale_id IS NULL THEN
    RAISE EXCEPTION 'Transaksi penjualan tidak ditemukan setelah Closing';
  END IF;

  SELECT * INTO v_sale
  FROM public.sales_transactions
  WHERE id = v_sale_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data transaksi penjualan tidak ditemukan';
  END IF;

  SELECT * INTO v_stock
  FROM public.stock_units
  WHERE id = v_sale.stock_unit_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data stok transaksi tidak ditemukan';
  END IF;

  SELECT * INTO v_master
  FROM public.product_master
  WHERE id = v_stock.product_id AND active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Master produk transaksi tidak aktif atau tidak ditemukan';
  END IF;

  v_total := greatest(coalesce(v_sale.sale_price, 0) - coalesce(v_sale.discount, 0), 0);
  v_cost := greatest(coalesce(v_sale.cost, v_stock.cost, 0), 0);
  v_is_accessory := upper(coalesce(v_master.category, '')) LIKE '%ACCESSOR%';
  v_is_cell_partner :=
    upper(coalesce(v_stock.source_type, '')) IN ('STOCKIST', 'MAJESTY_CELL')
    AND upper(coalesce(v_stock.partner_name, '')) IN ('MAJESTY CELL', 'MAJESTY GADGET', 'MAJESTY STORE');

  SELECT id INTO v_ar_coa
  FROM public.accounting_accounts
  WHERE code = '1201' AND active = true;

  SELECT id INTO v_revenue_coa
  FROM public.accounting_accounts
  WHERE code = CASE WHEN v_is_accessory THEN '4102' ELSE '4101' END
    AND active = true;

  SELECT id INTO v_cogs_coa
  FROM public.accounting_accounts
  WHERE code = CASE WHEN v_is_accessory THEN '5102' ELSE '5101' END
    AND active = true;

  SELECT id INTO v_inventory_coa
  FROM public.accounting_accounts
  WHERE code = '1202' AND active = true;

  SELECT id INTO v_partner_capital_coa
  FROM public.accounting_accounts
  WHERE code = CASE
    WHEN upper(coalesce(v_stock.partner_name, '')) = 'MAJESTY CELL'
      AND v_sale.outlet = 'Majesty Refill Phone' THEN '2301'
    WHEN upper(coalesce(v_stock.partner_name, '')) = 'MAJESTY CELL'
      AND v_sale.outlet = 'Majesty Plaza iPhone' THEN '2303'
    WHEN upper(coalesce(v_stock.partner_name, '')) = 'MAJESTY CELL'
      AND v_sale.outlet = 'Majesty Cell' THEN '2309'
    WHEN upper(coalesce(v_stock.partner_name, '')) = 'MAJESTY GADGET'
      AND v_sale.outlet = 'Majesty Plaza iPhone' THEN '2305'
    WHEN upper(coalesce(v_stock.partner_name, '')) = 'MAJESTY STORE'
      AND v_sale.outlet = 'Majesty Plaza iPhone' THEN '2307'
    ELSE NULL
  END AND active = true;

  SELECT id INTO v_hunter_expense_coa
  FROM public.accounting_accounts
  WHERE code = '6112' AND active = true;

  SELECT id INTO v_hunter_payable_coa
  FROM public.accounting_accounts
  WHERE code = '2304' AND active = true;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Nilai penjualan setelah diskon harus lebih dari 0';
  END IF;

  IF v_ar_coa IS NULL OR v_revenue_coa IS NULL OR v_cogs_coa IS NULL
     OR (v_is_cell_partner AND v_partner_capital_coa IS NULL)
     OR (NOT v_is_cell_partner AND v_inventory_coa IS NULL) THEN
    RAISE EXCEPTION 'COA piutang/penjualan/HPP/persediaan/stockist belum lengkap';
  END IF;

  IF v_stock.hunter_user_id IS NOT NULL THEN
    IF v_hunter_expense_coa IS NULL OR v_hunter_payable_coa IS NULL THEN
      RAISE EXCEPTION 'COA komisi Hunter belum tersedia';
    END IF;
    v_hunter_commission := greatest(v_total - v_cost, 0) * 0.10;
  END IF;

  v_product := trim(concat_ws(
    ' — ',
    nullif(v_master.product, ''),
    nullif(v_master.variant, ''),
    nullif(v_stock.color, '')
  ));

  -- Jurnal penjualan: piutang didebit, pendapatan dikredit.
  -- Pembayaran (tunai/bank/provider) dicatat terpisah di bawah.
  v_lines := jsonb_build_array(
    jsonb_build_object(
      'account_id', v_ar_coa,
      'debit', v_total,
      'credit', 0,
      'description', 'Piutang customer atas penjualan ' || coalesce(v_product, v_sale.customer_name, 'produk')
    ),
    jsonb_build_object(
      'account_id', v_revenue_coa,
      'debit', 0,
      'credit', v_total,
      'description', 'Penjualan ' || coalesce(v_product, v_sale.customer_name, 'produk')
    ),
    jsonb_build_object(
      'account_id', v_cogs_coa,
      'debit', v_cost,
      'credit', 0,
      'description', 'HPP ' || coalesce(v_product, 'produk')
    ),
    jsonb_build_object(
      'account_id', CASE WHEN v_is_cell_partner THEN v_partner_capital_coa ELSE v_inventory_coa END,
      'debit', 0,
      'credit', v_cost,
      'description', CASE
        WHEN v_is_cell_partner THEN 'Pengakuan Hutang Modal ' || coalesce(v_stock.partner_name, 'Stockist')
        ELSE 'Pengurangan persediaan'
      END
    )
  );

  IF v_hunter_commission > 0 THEN
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object(
        'account_id', v_hunter_expense_coa,
        'debit', v_hunter_commission,
        'credit', 0,
        'description', 'Beban Komisi Hunter'
      ),
      jsonb_build_object(
        'account_id', v_hunter_payable_coa,
        'debit', 0,
        'credit', v_hunter_commission,
        'description', 'Hutang Komisi Hunter'
      )
    );
  END IF;

  PERFORM public.create_inventory_journal(
    'SALE',
    v_sale_id,
    now(),
    'Penjualan — piutang sebelum pembayaran ' || coalesce(v_product, v_sale.customer_name, ''),
    v_lines
  );

  IF p_pay_now THEN
    SELECT greatest(coalesce(sale_price, 0) - coalesce(discount, 0), 0)
    INTO v_total
    FROM public.sales_transactions
    WHERE id = v_sale_id;

    v_payment := public.pay_sales_transaction(
      v_sale_id,
      v_total,
      p_payment_account_id,
      p_payment_method_id,
      auth.uid(),
      'Pembayaran saat closing'
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'CLOSING',
    'sale_id', v_sale_id,
    'sale', v_close,
    'payment', coalesce(v_payment, 'null'::jsonb),
    'payment_status', CASE
      WHEN p_pay_now THEN coalesce(v_payment->>'status', 'PAID')
      ELSE 'PIUTANG'
    END
  );
END;
$function$

