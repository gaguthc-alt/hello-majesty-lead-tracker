-- Allow Sales Terlibat to be validated by the lead's operating area,
-- not only by the physical stock outlet label.
CREATE OR REPLACE FUNCTION public.set_sales_closing(
  p_lead_id text,
  p_stock_id uuid,
  p_sale_price numeric,
  p_team_member_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_lead public.leads%ROWTYPE;
  v_sale_id uuid;
  v_actor uuid := auth.uid();
  v_member uuid;
  v_sale_outlet text;
  v_lead_org uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  v_lead := public.set_sales_closing(p_lead_id, p_stock_id, p_sale_price);

  SELECT st.id, st.outlet, st.operating_organization_id
    INTO v_sale_id, v_sale_outlet, v_lead_org
  FROM public.sales_transactions st
  WHERE st.stock_unit_id = p_stock_id
  ORDER BY st.created_at DESC
  LIMIT 1;

  IF v_sale_id IS NULL THEN
    RAISE EXCEPTION 'Transaksi penjualan tidak ditemukan setelah Closing';
  END IF;

  DELETE FROM public.sales_transaction_team_members
  WHERE sale_id = v_sale_id;

  FOREACH v_member IN ARRAY coalesce(p_team_member_ids, '{}'::uuid[]) LOOP
    IF v_member IS NULL OR v_member = v_actor THEN
      CONTINUE;
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.team_profiles p
      WHERE p.user_id = v_member
        AND p.active = true
        AND (
          lower(trim(coalesce(p.outlet, ''))) = lower(trim(v_sale_outlet))
          OR public.can_access_unit_resource('STOCK', v_sale_outlet, p.outlet, 'CLOSE')
          OR EXISTS (
            SELECT 1
            FROM public.team_outlet_commission_assignments aa
            WHERE aa.user_id = v_member
              AND aa.active = true
              AND lower(trim(aa.outlet)) = lower(trim(v_sale_outlet))
          )
          OR EXISTS (
            SELECT 1
            FROM public.team_role_assignments ra
            WHERE ra.user_id = v_member
              AND ra.active = true
              AND upper(trim(ra.role)) = 'SALES'
              AND ra.scope_type = 'AREA'
              AND ra.organization_id = v_lead_org
          )
        )
    ) THEN
      RAISE EXCEPTION 'Sales terlibat tidak valid untuk area operasional transaksi';
    END IF;

    INSERT INTO public.sales_transaction_team_members(sale_id, user_id)
    VALUES (v_sale_id, v_member)
    ON CONFLICT DO NOTHING;
  END LOOP;

  RETURN jsonb_build_object(
    'status', 'CLOSING',
    'sale_id', v_sale_id,
    'lead', to_jsonb(v_lead)
  );
END;
$function$;
