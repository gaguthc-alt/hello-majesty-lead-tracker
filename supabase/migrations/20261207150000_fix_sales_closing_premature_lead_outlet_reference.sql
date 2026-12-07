-- Fix Sales closing rejection caused by checking v_lead.outlet before v_lead is populated.
-- During the lead SELECT predicate, use the candidate row l.outlet.
-- Keep v_lead.outlet checks after SELECT ... FOR UPDATE, where the row is populated.
DO $migration$
DECLARE
  v_def text;
  v_prefix text;
  v_suffix text;
  v_cut integer;
  v_count integer;
BEGIN
  SELECT pg_get_functiondef('public.set_sales_closing(text,uuid,numeric)'::regprocedure)
    INTO v_def;

  v_cut := position(' for update; if not found then' IN v_def);
  IF v_cut = 0 THEN
    RAISE EXCEPTION 'Closing function structure changed; migration aborted safely';
  END IF;

  v_prefix := left(v_def, v_cut - 1);
  v_suffix := substr(v_def, v_cut);

  v_count := (length(v_prefix) - length(replace(v_prefix, 'coalesce(v_lead.outlet', '')))
              / length('coalesce(v_lead.outlet');
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'Expected 2 premature v_lead.outlet references, found %; migration aborted safely', v_count;
  END IF;

  v_prefix := replace(v_prefix, 'coalesce(v_lead.outlet', 'coalesce(l.outlet');
  EXECUTE v_prefix || v_suffix;
END
$migration$;
