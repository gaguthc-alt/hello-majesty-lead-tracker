-- Harden additional Sales attribution during lead closing.
-- Team members must be active Sales users in the lead's operating area.
-- Use the lead's organization as the source of truth, not the stock outlet label.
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
  v_lead_org := v_lead.operating_organization_id;

  IF v_lead_org IS NULL THEN
    RAISE EXCEPTION 'Area operasional lead belum terpetakan';
  END IF;

  SELECT st.id, st.outlet
    INTO v_sale_id, v_sale_outlet
  FROM public.sales_transactions st
  WHERE st.stock_unit_id = p_stock_id
    AND st.lead_id = v_lead.id
    AND st.sales_user_id = v_actor
  ORDER BY st.created_at DESC
  LIMIT 1;

  IF v_sale_id IS NULL THEN
    RAISE EXCEPTION 'Transaksi penjualan untuk lead ini tidak ditemukan';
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
      JOIN public.team_role_assignments ra ON ra.user_id = p.user_id
      WHERE p.user_id = v_member
        AND p.active = true
        AND ra.active = true
        AND upper(trim(ra.role)) = 'SALES'
        AND ra.scope_type = 'AREA'
        AND ra.organization_id = v_lead_org
    ) THEN
      RAISE EXCEPTION 'Sales terlibat harus memiliki role Sales aktif pada area operasional lead (%)', v_lead_org;
    END IF;

    INSERT INTO public.sales_transaction_team_members(sale_id, user_id)
    VALUES (v_sale_id, v_member)
    ON CONFLICT DO NOTHING;
  END LOOP;

  RETURN jsonb_build_object(
    'status', 'CLOSING',
    'sale_id', v_sale_id,
    'lead', to_jsonb(v_lead),
    'sales_team_count', 1 + (
      SELECT count(*) FROM public.sales_transaction_team_members m
      WHERE m.sale_id = v_sale_id
    )
  );
END;
$function$;
