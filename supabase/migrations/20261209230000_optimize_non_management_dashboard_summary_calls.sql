-- Reduce non-management dashboard work by reusing the total_* values
-- already returned by home_performance_summary for the same outlet.
-- No KPI formulas, filters, permissions, or output fields are changed.
DO $migration$
DECLARE
  d text;
  old text;
  new text;
BEGIN
  SELECT pg_get_functiondef('public.home_performance_dashboard(timestamptz,timestamptz)'::regprocedure) INTO d;

  old := $old$    SELECT * INTO v_row FROM public.home_performance_summary(p_start,p_end,v_name,v_actual,false);
    v_own_claim:=v_own_claim+coalesce(v_row.own_claim_cs,0);
    v_own_handover:=v_own_handover+coalesce(v_row.own_handover,0);
    v_own_cs:=v_own_cs+coalesce(v_row.own_cs_closing,0);
    v_own_sales:=v_own_sales+coalesce(v_row.own_sales_closing,0);
    SELECT * INTO v_row FROM public.home_performance_summary(p_start,p_end,'',v_actual,false);
    SELECT (v_claim+count(*))::bigint INTO v_claim FROM public.leads l WHERE l.outlet=v_actual AND l.claimed_at>=p_start AND l.claimed_at<p_end AND nullif(trim(l.cs_claimed_by),'') IS NOT NULL;v_handover:=v_handover+coalesce(v_row.total_handover,0);
    v_cs_closing:=v_cs_closing+coalesce(v_row.total_cs_closing,0);v_sales_closing:=v_sales_closing+coalesce(v_row.total_sales_closing,0);$old$;

  new := $new$    SELECT * INTO v_row FROM public.home_performance_summary(p_start,p_end,v_name,v_actual,false);
    v_own_claim:=v_own_claim+coalesce(v_row.own_claim_cs,0);
    v_own_handover:=v_own_handover+coalesce(v_row.own_handover,0);
    v_own_cs:=v_own_cs+coalesce(v_row.own_cs_closing,0);
    v_own_sales:=v_own_sales+coalesce(v_row.own_sales_closing,0);
    SELECT (v_claim+count(*))::bigint INTO v_claim FROM public.leads l WHERE l.outlet=v_actual AND l.claimed_at>=p_start AND l.claimed_at<p_end AND nullif(trim(l.cs_claimed_by),'') IS NOT NULL;
    v_handover:=v_handover+coalesce(v_row.total_handover,0);
    v_cs_closing:=v_cs_closing+coalesce(v_row.total_cs_closing,0);
    v_sales_closing:=v_sales_closing+coalesce(v_row.total_sales_closing,0);$new$;

  IF position(old in d)=0 THEN
    RAISE EXCEPTION 'Expected non-management dashboard block not found; migration aborted';
  END IF;

  d := replace(d,old,new);
  EXECUTE d;
END
$migration$;
