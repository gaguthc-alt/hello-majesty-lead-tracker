-- Align payment authorization for Digital lead closing with the area-based
-- Sales role check already enforced by set_sales_closing().
DO $migration$
DECLARE
  v_def text;
  v_old text := 'and public.has_sales_area_access_for_outlet(st.outlet)';
  v_new text := 'and (public.has_sales_area_access_for_outlet(st.outlet) OR exists (
           select 1
           from public.team_role_assignments ra
           where ra.user_id=auth.uid()
             and ra.active=true
             and upper(trim(ra.role))=''SALES''
             and ra.scope_type=''AREA''
             and ra.organization_id=l.operating_organization_id
         ))';
BEGIN
  SELECT pg_get_functiondef('public.pay_sales_transaction(uuid,numeric,uuid,uuid,uuid,text)'::regprocedure)
    INTO v_def;
  IF position(v_old IN v_def)=0 THEN
    RAISE EXCEPTION 'Expected legacy outlet access check not found; migration stopped safely';
  END IF;
  v_def := replace(v_def, v_old, v_new);
  EXECUTE v_def;
END
$migration$;
