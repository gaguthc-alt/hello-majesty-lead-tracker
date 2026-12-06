-- Area-scoped facilitator sales reporting.
-- Facilitators inherit outlet visibility from active operating-area membership.
CREATE OR REPLACE FUNCTION public.facilitator_sales_report_rows(
  p_start timestamptz,
  p_end timestamptz,
  p_outlet text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_profile_outlet text;
  v_management boolean := false;
  v_org_id uuid;
  v_org_name text;
  v_allowed_outlets text[] := ARRAY[]::text[];
  v_facilitator boolean := false;
  v_all_area boolean := false;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start >= p_end THEN
    RAISE EXCEPTION 'Permintaan tidak valid';
  END IF;

  SELECT upper(replace(coalesce(tp.role, ''), '_', ' ')),
         tp.outlet,
         coalesce(tp.is_management, false)
    INTO v_role, v_profile_outlet, v_management
  FROM public.team_profiles tp
  WHERE tp.user_id = v_uid AND tp.active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil aktif tidak ditemukan';
  END IF;

  IF NOT v_management AND v_role = 'FASILITATOR' THEN
    v_facilitator := true;

    SELECT om.organization_id, oo.name
      INTO v_org_id, v_org_name
    FROM public.operating_org_members om
    JOIN public.operating_organizations oo
      ON oo.id = om.organization_id AND oo.active = true
    WHERE om.user_id = v_uid AND om.active = true
    ORDER BY om.updated_at DESC NULLS LAST
    LIMIT 1;

    IF v_org_id IS NULL THEN
      RAISE EXCEPTION 'Keanggotaan area fasilitator tidak ditemukan';
    END IF;

    SELECT coalesce(array_agg(DISTINCT x.outlet_name), ARRAY[]::text[])
      INTO v_allowed_outlets
    FROM (
      SELECT o.name AS outlet_name
      FROM public.outlets o
      WHERE o.organization_id = v_org_id AND o.active = true
      UNION ALL
      SELECT CASE o.code
        WHEN 'MAJESTY_PLAZA_IPHONE' THEN 'Majesty Plaza iPhone'
        WHEN 'MAJESTY_REFILL_PHONE' THEN 'Majesty Refill Phone'
        WHEN 'MAJESTY_SPACE' THEN 'Majesty Space'
        ELSE NULL
      END
      FROM public.outlets o
      WHERE o.organization_id = v_org_id AND o.active = true
    ) x
    WHERE x.outlet_name IS NOT NULL;

    v_all_area :=
      nullif(trim(coalesce(p_outlet, '')), '') IS NULL
      OR lower(trim(p_outlet)) = lower(trim(v_org_name))
      OR lower(trim(p_outlet)) = 'semua outlet';

    IF NOT v_all_area AND NOT EXISTS (
      SELECT 1
      FROM unnest(v_allowed_outlets) a(outlet_name)
      WHERE lower(trim(a.outlet_name)) = lower(trim(p_outlet))
    ) THEN
      RAISE EXCEPTION 'Akses outlet tidak diizinkan';
    END IF;

  ELSIF NOT v_management THEN
    IF nullif(trim(coalesce(p_outlet, '')), '') IS NOT NULL
       AND lower(trim(p_outlet)) NOT IN (
         'semua outlet',
         lower(trim(coalesce(v_profile_outlet, '')))
       ) THEN
      RAISE EXCEPTION 'Akses outlet tidak diizinkan';
    END IF;
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', st.id,
        'outlet', st.outlet,
        'gross_profit', CASE WHEN v_management THEN st.gross_profit ELSE NULL END,
        'sale_price', st.sale_price,
        'discount', st.discount,
        'sold_at', st.sold_at,
        'finance_payment_method_id', st.finance_payment_method_id,
        'customer_source', st.customer_source,
        'closing_capacity', st.closing_capacity,
        'stock_unit_id', st.stock_unit_id
      )
      ORDER BY st.sold_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.sales_transactions st
  WHERE st.sold_at >= p_start
    AND st.sold_at < p_end
    AND coalesce(st.is_cancelled, false) = false
    AND (
      (
        v_management
        AND (
          nullif(trim(coalesce(p_outlet, '')), '') IS NULL
          OR lower(trim(p_outlet)) = 'semua outlet'
          OR lower(trim(st.outlet)) = lower(trim(p_outlet))
        )
      )
      OR (
        v_facilitator
        AND (
          (
            v_all_area
            AND EXISTS (
              SELECT 1
              FROM unnest(v_allowed_outlets) a(outlet_name)
              WHERE lower(trim(a.outlet_name)) = lower(trim(st.outlet))
            )
          )
          OR (
            NOT v_all_area
            AND lower(trim(st.outlet)) = lower(trim(p_outlet))
          )
        )
      )
      OR (
        NOT v_management
        AND NOT v_facilitator
        AND lower(trim(coalesce(st.outlet, ''))) =
            lower(trim(coalesce(v_profile_outlet, '')))
      )
    );

  RETURN coalesce(v_rows, '[]'::jsonb);
END;
$fn$;
