-- Fix regional performance aggregation for Hello Majesty Bali.
-- The active team assignment is area-based (Hello Majesty Bali), while
-- operational leads and sales transactions are recorded under the physical outlet.
DO $$
DECLARE
  v_def text;
  v_old text;
  v_new text;
BEGIN
  v_def := pg_get_functiondef('public.home_performance_dashboard(timestamptz,timestamptz)'::regprocedure);

  v_old := $old$SELECT * INTO v_row FROM public.home_performance_summary(p_start,p_end,'',v_outlet,false);$old$;
  v_new := $new$SELECT * INTO v_row FROM public.home_performance_summary(
         p_start,p_end,'',
         CASE WHEN lower(trim(v_outlet))='hello majesty bali' THEN 'Majesty Plaza iPhone' ELSE v_outlet END,
         false
       );$new$;
  IF position(v_old in v_def)=0 THEN RAISE EXCEPTION 'Pola query management tidak ditemukan'; END IF;
  v_def := replace(v_def,v_old,v_new);

  v_old := $old$SELECT * INTO v_row FROM public.home_performance_summary_scoped(p_start,p_end,v_name,v_outlet,false);$old$;
  v_new := $new$SELECT * INTO v_row FROM public.home_performance_summary(
         p_start,p_end,v_name,
         CASE WHEN lower(trim(v_outlet))='hello majesty bali' THEN 'Majesty Plaza iPhone' ELSE v_outlet END,
         false
       );$new$;
  IF position(v_old in v_def)=0 THEN RAISE EXCEPTION 'Pola query anggota tidak ditemukan'; END IF;
  v_def := replace(v_def,v_old,v_new);

  EXECUTE v_def;
END $$;
