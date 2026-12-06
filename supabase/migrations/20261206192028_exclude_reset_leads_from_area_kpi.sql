-- Reset/expired customer cycles are WA incoming, not Leads KPI.
-- Keep WA counts sourced from lead creation; exclude reset cycles from area Leads actual.
DO $migration$
DECLARE
  v_def text;
  v_old text := 'and l.archived_at is null;';
  v_new text := 'and l.archived_at is null and not exists (select 1 from public.lead_events le where le.lead_id=l.lead_id and le.event_type=''RESET'' and le.event_at>=p_start and le.event_at<p_end);';
BEGIN
  SELECT pg_get_functiondef('public.home_operating_org_performance(timestamptz,timestamptz)'::regprocedure)
    INTO v_def;
  IF position(v_old in v_def)=0 THEN
    RAISE EXCEPTION 'Expected lead KPI filter was not found; migration aborted';
  END IF;
  v_def := replace(v_def,v_old,v_new);
  EXECUTE v_def;
END
$migration$;
