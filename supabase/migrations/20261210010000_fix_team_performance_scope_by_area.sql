CREATE OR REPLACE FUNCTION public.team_lead_performance_report_by_outlet_scoped(
  p_start timestamptz, p_end timestamptz
)
RETURNS TABLE(
  employee_name text, outlet text, claim_cs bigint, handover bigint,
  claim_sales bigint, cs_closing bigint, sales_closing bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_name text;
  v_management boolean := false;
  v_org_ids uuid[];
  v_can_fasilitator boolean := false;
  v_can_sales boolean := false;
BEGIN
  IF v_uid IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start >= p_end THEN
    RAISE EXCEPTION 'Permintaan tidak valid';
  END IF;
  SELECT tp.name,
    coalesce(tp.is_management,false)
      OR public.hm_has_any_active_role(tp.user_id,
        ARRAY['MANAGEMENT','DEVELOPER','DEVELOPER APLIKASI','DIVISI','BUSINESS LEADER'])
  INTO v_name,v_management
  FROM public.team_profiles tp
  WHERE tp.user_id=v_uid AND tp.active=true LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profil aktif tidak ditemukan'; END IF;
  v_management := v_management
    OR public.has_active_role(v_uid,'MANAGEMENT')
    OR public.has_active_role(v_uid,'DEVELOPER')
    OR public.has_active_role(v_uid,'DEVELOPER APLIKASI')
    OR public.has_active_role(v_uid,'DIVISI');
  IF v_management THEN
    RETURN QUERY SELECT r.employee_name,r.outlet,r.claim_cs,r.handover,
      r.claim_sales,r.cs_closing,r.sales_closing
    FROM public.team_lead_performance_report_by_outlet(p_start,p_end) r;
    RETURN;
  END IF;
  v_can_fasilitator := public.has_active_role(v_uid,'FASILITATOR')
    AND EXISTS (SELECT 1 FROM public.team_role_assignments a
      JOIN public.operating_organizations oo ON oo.id=a.organization_id AND oo.active=true
      WHERE a.user_id=v_uid AND a.active=true AND a.scope_type='AREA'
        AND upper(replace(trim(coalesce(a.role,'')),'_',' '))='FASILITATOR');
  v_can_sales := public.has_active_role(v_uid,'SALES')
    AND EXISTS (SELECT 1 FROM public.team_role_assignments a
      JOIN public.operating_organizations oo ON oo.id=a.organization_id AND oo.active=true
      WHERE a.user_id=v_uid AND a.active=true AND a.scope_type='AREA'
        AND upper(replace(trim(coalesce(a.role,'')),'_',' '))='SALES');
  IF NOT (v_can_fasilitator OR v_can_sales) THEN
    RAISE EXCEPTION 'Akses laporan memerlukan role Fasilitator atau Sales aktif pada area terkait';
  END IF;
  SELECT array_agg(DISTINCT a.organization_id) INTO v_org_ids
  FROM public.team_role_assignments a
  JOIN public.operating_organizations oo ON oo.id=a.organization_id AND oo.active=true
  WHERE a.user_id=v_uid AND a.active=true AND a.scope_type='AREA'
    AND a.organization_id IS NOT NULL
    AND ((v_can_fasilitator AND upper(replace(trim(coalesce(a.role,'')),'_',' '))='FASILITATOR')
      OR (v_can_sales AND upper(replace(trim(coalesce(a.role,'')),'_',' '))='SALES'));
  IF coalesce(array_length(v_org_ids,1),0)=0 THEN
    RAISE EXCEPTION 'Penugasan role AREA aktif tidak ditemukan';
  END IF;
  RETURN QUERY
  SELECT r.employee_name,oo.name::text,sum(r.claim_cs)::bigint,sum(r.handover)::bigint,
    sum(r.claim_sales)::bigint,sum(r.cs_closing)::bigint,sum(r.sales_closing)::bigint
  FROM public.team_lead_performance_report_by_outlet(p_start,p_end) r
  JOIN public.operating_organizations oo ON oo.id=ANY(v_org_ids) AND oo.active=true
  WHERE (
    EXISTS (SELECT 1 FROM public.outlets o
      WHERE o.organization_id=oo.id AND o.active=true
        AND lower(trim(coalesce(o.internal_label,o.name,'')))=lower(trim(r.outlet)))
    OR (oo.code='HELLO_MAJESTY_JATIM' AND lower(trim(r.outlet))='hello majesty jatim')
    OR (oo.code='HELLO_MAJESTY_BALI' AND lower(trim(r.outlet))='hello majesty bali'))
    AND (v_can_fasilitator OR lower(trim(coalesce(r.employee_name,'')))=lower(trim(coalesce(v_name,''))))
  GROUP BY r.employee_name,oo.name;
END;
$function$;
