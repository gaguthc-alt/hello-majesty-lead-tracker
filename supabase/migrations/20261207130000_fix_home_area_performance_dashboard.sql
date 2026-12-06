-- Keep the home performance dashboard aligned to the two canonical operating areas.
-- Targets remain sourced only from active REGION rows in monthly_outlet_targets.
-- Management actuals aggregate physical outlets into their canonical area card.
do $patch$
declare d text; old1 text; new1 text; old2 text; new2 text;
begin
 select pg_get_functiondef('public.home_performance_dashboard(timestamptz,timestamptz)'::regprocedure) into d;
 old1 := $old$  SELECT array_agg(x.outlet ORDER BY x.outlet) INTO v_outlets
  FROM (SELECT DISTINCT trim(outlet) outlet FROM public.monthly_outlet_targets WHERE active AND nullif(trim(outlet),'') IS NOT NULL
        UNION SELECT DISTINCT trim(outlet) FROM public.team_profiles WHERE active AND nullif(trim(outlet),'') IS NOT NULL) x
  WHERE lower(x.outlet) NOT IN ('majesty cell','majesty gadget','majesty store')
    AND NOT (v_merge_refill AND lower(trim(x.outlet))='majesty refill phone');$old$;
 new1 := $new$  SELECT array_agg(DISTINCT trim(outlet) ORDER BY trim(outlet)) INTO v_outlets
  FROM public.monthly_outlet_targets
  WHERE active AND target_scope='REGION'
    AND month_start=(p_start AT TIME ZONE 'Asia/Makassar')::date
    AND outlet IN ('Hello Majesty Bali','Hello Majesty Jatim');$new$;
 if position(old1 in d)=0 then raise exception 'Blok daftar area Management tidak ditemukan'; end if;
 d:=replace(d,old1,new1);
 old2 := $old$   SELECT * INTO v_row FROM public.home_performance_summary(p_start,p_end,'',v_outlet,false);
   v_claim:=coalesce(v_row.total_claim_cs,0);v_handover:=coalesce(v_row.total_handover,0);
   v_cs_closing:=coalesce(v_row.total_cs_closing,0);v_sales_closing:=coalesce(v_row.total_sales_closing,0);$old$;
 new2 := $new$   v_actual_outlets:=CASE v_outlet
    WHEN 'Hello Majesty Bali' THEN ARRAY['Majesty Plaza iPhone','Hello Majesty Bali']::text[]
    WHEN 'Hello Majesty Jatim' THEN ARRAY['Majesty Refill Phone','Majesty Space','Majesty Cell','Majesty Store','Majesty Gadget','Hello Majesty Jatim']::text[]
    ELSE ARRAY[v_outlet]::text[] END;
   FOREACH v_actual IN ARRAY v_actual_outlets LOOP
    SELECT * INTO v_row FROM public.home_performance_summary(p_start,p_end,'',v_actual,false);
    v_claim:=v_claim+coalesce(v_row.total_claim_cs,0);v_handover:=v_handover+coalesce(v_row.total_handover,0);
    v_cs_closing:=v_cs_closing+coalesce(v_row.total_cs_closing,0);v_sales_closing:=v_sales_closing+coalesce(v_row.total_sales_closing,0);
   END LOOP;$new$;
 if position(old2 in d)=0 then raise exception 'Blok agregasi Management tidak ditemukan'; end if;
 d:=replace(d,old2,new2);
 execute d;
end;
$patch$;
