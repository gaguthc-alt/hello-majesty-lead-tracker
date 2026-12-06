-- Canonical area labels: one area identity per region.
-- Physical outlet names remain unchanged for inventory, sales and accounting.
BEGIN;

UPDATE public.team_profiles
SET outlet='Hello Majesty Jatim', updated_at=now()
WHERE outlet='Jatim';

UPDATE public.leads
SET outlet='Hello Majesty Jatim', updated_at=now()
WHERE outlet='Jatim';

-- Legacy generic Hello Majesty leads attributed to Aca belong to the Jatim area.
-- Preserve content_creator and all historical attribution fields.
UPDATE public.leads
SET outlet='Hello Majesty Jatim', updated_at=now()
WHERE outlet='Hello Majesty' AND content_creator='Aca';

UPDATE public.team_permissions
SET outlet='Hello Majesty Jatim', updated_at=now()
WHERE outlet='Jatim';

-- Normalize legacy commission assignments without changing Bali or Plaza team assignments.
UPDATE public.team_outlet_commission_assignments a
SET outlet='Hello Majesty Jatim'
FROM public.team_profiles p
WHERE a.user_id=p.user_id
  AND a.outlet='Hello Majesty'
  AND p.outlet='Hello Majesty Jatim'
  AND a.active=true;

UPDATE public.team_outlet_commission_assignments
SET outlet='Hello Majesty Bali'
WHERE active=true AND outlet='Hello Majesty'
  AND user_id='241b1fbb-7415-4c83-bac5-00cb3e2610bf';

UPDATE public.team_outlet_commission_assignments
SET outlet='Majesty Plaza iPhone'
WHERE active=true AND outlet='Hello Majesty'
  AND user_id IN (
    '0a9d5cca-c025-4bb6-9a90-3ade34ee368d',
    '64009114-860d-4f74-87b7-733d7619bc0e',
    '02fa3f73-2060-48fc-9b38-603b58185c3b'
  );

DO $$
DECLARE v_def text; v_oid oid; v_name text;
BEGIN
  FOREACH v_name IN ARRAY ARRAY['home_operating_org_performance','management_performance_sales'] LOOP
    SELECT p.oid,pg_get_functiondef(p.oid) INTO v_oid,v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname=v_name ORDER BY p.oid DESC LIMIT 1;
    IF v_oid IS NOT NULL THEN
      v_def:=replace(v_def, $old$l.outlet='Jatim'$old$, $new$l.outlet='Hello Majesty Jatim'$new$);
      EXECUTE v_def;
    END IF;
  END LOOP;

  SELECT p.oid,pg_get_functiondef(p.oid) INTO v_oid,v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='team_lead_performance_report_by_outlet_scoped'
  ORDER BY p.oid DESC LIMIT 1;
  IF v_oid IS NOT NULL THEN
    v_def:=replace(v_def, $old$lower(trim(r.outlet)) in ('hello majesty','hello majesty jatim','jatim')$old$, $new$lower(trim(r.outlet)) = 'hello majesty jatim'$new$);
    EXECUTE v_def;
  END IF;

  SELECT p.oid,pg_get_functiondef(p.oid) INTO v_oid,v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='home_performance_dashboard'
  ORDER BY p.oid DESC LIMIT 1;
  IF v_oid IS NOT NULL THEN
    v_def:=replace(v_def, $old$('Jatim'),('Hello Majesty'),('Hello Majesty Jatim')$old$, $new$('Hello Majesty Jatim')$new$);
    EXECUTE v_def;
  END IF;
END $$;

COMMIT;
