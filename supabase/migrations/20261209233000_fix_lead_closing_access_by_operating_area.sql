-- Fix lead closing access for area-based teams.
-- Lead outlet may be "Hello Majesty Jatim" while the physical stock outlet is
-- "Majesty Refill Phone". Validate Sales role against the lead's operating org.
DO $migration$
DECLARE
  v_def text;
  v_old text := '(true and public.has_sales_area_access_for_outlet(l.outlet) and status_lead=''HANDLE'')';
  v_new text := '(true and (exists (
    select 1
    from public.team_role_assignments ra
    where ra.user_id=auth.uid()
      and ra.active=true
      and upper(trim(ra.role))=''SALES''
      and ra.scope_type=''AREA''
      and ra.organization_id=l.operating_organization_id
  ) or public.has_sales_area_access_for_outlet(l.outlet)) and status_lead=''HANDLE'')';
BEGIN
  SELECT pg_get_functiondef('public.set_sales_closing(text,uuid,numeric)'::regprocedure)
    INTO v_def;

  IF position(v_old IN v_def)=0 THEN
    RAISE EXCEPTION 'Expected legacy outlet-only Sales access check was not found; migration stopped safely';
  END IF;

  v_def := replace(v_def,v_old,v_new);
  EXECUTE v_def;
END
$migration$;
