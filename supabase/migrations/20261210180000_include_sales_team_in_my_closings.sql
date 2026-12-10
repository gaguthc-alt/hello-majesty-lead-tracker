-- Include Sales team members in each user's Closing Saya.
-- Return one row per sales transaction; EXISTS avoids multiplying rows.
CREATE OR REPLACE FUNCTION public.sales_closing_rows(
  p_start timestamp with time zone,
  p_end timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_name text;
  v_management boolean := false;
  v_can_facilitator boolean := false;
  v_can_sales boolean := false;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start >= p_end THEN
    RAISE EXCEPTION 'Permintaan tidak valid';
  END IF;

  SELECT tp.name, coalesce(tp.is_management, false)
    INTO v_name, v_management
  FROM public.team_profiles tp
  WHERE tp.user_id = v_uid AND tp.active = true
  LIMIT 1;

  IF NOT FOUND OR v_name IS NULL THEN
    RAISE EXCEPTION 'Profil aktif tidak ditemukan';
  END IF;

  v_management := v_management
    OR public.has_active_role(v_uid, 'MANAGEMENT')
    OR public.has_active_role(v_uid, 'DEVELOPER')
    OR public.has_active_role(v_uid, 'DEVELOPER APLIKASI');
  v_can_facilitator := public.has_active_role(v_uid, 'FASILITATOR');
  v_can_sales := public.has_active_role(v_uid, 'SALES');

  IF NOT v_management AND NOT v_can_facilitator AND NOT v_can_sales THEN
    RAISE EXCEPTION 'Anda tidak memiliki akses laporan Closing';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', st.id,
    'stock_unit_id', st.stock_unit_id,
    'outlet', st.outlet,
    'sales_user_id', st.sales_user_id,
    'sales_closing', st.sales_closing,
    'sold_at', st.sold_at,
    'sale_price', st.sale_price,
    'customer_name', st.customer_name
  ) ORDER BY st.sold_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM public.sales_transactions st
  WHERE st.sold_at >= p_start
    AND st.sold_at < p_end
    AND coalesce(st.is_cancelled, false) = false
    AND (
      st.sales_user_id = v_uid
      OR EXISTS (
        SELECT 1
        FROM public.sales_transaction_team_members tm
        WHERE tm.sale_id = st.id
          AND tm.user_id = v_uid
      )
    );

  RETURN coalesce(v_rows, '[]'::jsonb);
END;
$function$;
