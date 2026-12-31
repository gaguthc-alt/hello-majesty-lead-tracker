-- Correct facilitator commission progress: handover target must use qualified_target,
-- not wa_target (which is the Leads target).
DO $fix$
DECLARE
  r record;
  d text;
  old_text text := 'max(coalesce(m.wa_target,0)) handover_target';
  new_text text := 'max(coalesce(m.qualified_target,0)) handover_target';
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.proname IN (
        'my_facilitator_commission_progress',
        'management_facilitator_commission_progress'
      )
  LOOP
    d := pg_get_functiondef(r.oid);
    IF position(new_text in d)>0 THEN
      RAISE NOTICE '% already corrected', r.proname;
    ELSIF position(old_text in d)>0 THEN
      EXECUTE replace(d, old_text, new_text);
      RAISE NOTICE '% corrected', r.proname;
    ELSE
      RAISE EXCEPTION 'Expected handover target expression not found in %; aborted', r.proname;
    END IF;
  END LOOP;
END
$fix$;
