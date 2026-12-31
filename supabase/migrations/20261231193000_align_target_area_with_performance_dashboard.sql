-- Keep Target Area Leads and Handover aligned with the canonical Dashboard Performa calculation.
-- The canonical summary excludes STOCK_SIAP_JUAL and applies the same area mapping
-- used by the Management performance dashboard.
DO $patch$
DECLARE
  v_def text;
  v_old text := $old$  SELECT count(DISTINCT l.id)::integer INTO v_leads
  FROM public.leads l
  WHERE (l.operating_organization_id=v_org_id OR l.outlet=v_org_name
         OR l.outlet=ANY(v_outlets)
         OR (v_org_code='HELLO_MAJESTY_JATIM' AND l.outlet='Hello Majesty'))
    AND l.created_at>=p_start AND l.created_at<p_end AND coalesce(l.initial_data->>'source','') <> 'STOCK_SIAP_JUAL';

  SELECT count(DISTINCT e.lead_id)::integer INTO v_handover
  FROM public.lead_events e
  LEFT JOIN public.leads l ON l.id=e.lead_id
  WHERE e.event_type='CS_HANDOVER'
    AND e.event_at>=p_start AND e.event_at<p_end AND EXISTS (SELECT 1 FROM public.leads lx WHERE lx.lead_id=e.lead_id AND coalesce(lx.initial_data->>'source','') <> 'STOCK_SIAP_JUAL')
    AND (e.outlet=v_org_name OR e.outlet=ANY(v_outlets)
         OR (v_org_code='HELLO_MAJESTY_JATIM' AND e.outlet='Hello Majesty')
         OR l.operating_organization_id=v_org_id);$old$;
  v_new text := $new$  -- Samakan Leads dan Handover dengan sumber resmi Dashboard Performa.
  SELECT s.total_claim_cs::integer, s.total_handover::integer
    INTO v_leads, v_handover
  FROM public.home_performance_summary(p_start,p_end,'',v_org_name,false) s;$new$;
BEGIN
  SELECT pg_get_functiondef('public.home_operating_org_performance(timestamptz,timestamptz)'::regprocedure)
    INTO v_def;

  IF position(v_new in v_def)>0 THEN
    RAISE NOTICE 'Target Area already uses the canonical Dashboard Performa summary.';
    RETURN;
  END IF;

  IF position(v_old in v_def)=0 THEN
    RAISE EXCEPTION 'Expected Target Area KPI block not found; migration aborted to avoid an unsafe replacement.';
  END IF;

  EXECUTE replace(v_def,v_old,v_new);
END
$patch$;
