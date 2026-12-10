-- Permit an outlet-scoped Admin to view partner inventory for any stockist, but only within the assigned outlet.
do $migration$
declare
  v_oid regprocedure;
  v_def text;
  v_old text;
  v_new text;
  v_name text;
begin
  foreach v_name in array array['majesty_partner_finance_report','majesty_partner_stock_detail_report'] loop
    if v_name='majesty_partner_finance_report' then
      v_oid:='public.majesty_partner_finance_report(date,date,text,text)'::regprocedure;
    else
      v_oid:='public.majesty_partner_stock_detail_report(text,text)'::regprocedure;
    end if;
    select pg_get_functiondef(v_oid::oid) into v_def;
    v_old:=case when v_name='majesty_partner_finance_report' then
      $old$IF v_me.user_id IS NULL OR NOT (
    coalesce(v_me.is_management,false)
    OR v_role IN ('ADMIN FINANCE MAJESTY CELL','FASILITATOR')
    OR (v_role='MITRA STOCKIST' AND upper(trim(coalesce(v_me.outlet,'')))=upper(trim(coalesce(p_partner,''))))
  ) THEN RAISE EXCEPTION 'Akses laporan Majesty Cell tidak diizinkan'; END IF;$old$
      else
      $old$if v_me.user_id is null or not (
   coalesce(v_me.is_management,false)
   or v_role in ('ADMIN FINANCE MAJESTY CELL','FASILITATOR')
   or (v_role='MITRA STOCKIST' and upper(trim(coalesce(v_me.outlet,'')))=upper(trim(coalesce(p_partner,''))))
 ) then raise exception 'Akses laporan stock Majesty Cell tidak diizinkan'; end if;$old$
      end;
    v_new:=case when v_name='majesty_partner_finance_report' then
      $new$IF upper(trim(coalesce(p_partner,''))) NOT IN ('MAJESTY CELL','MAJESTY GADGET','MAJESTY STORE') THEN
    RAISE EXCEPTION 'Mitra stockist tidak valid';
  END IF;
  IF v_me.user_id IS NULL OR NOT (
    coalesce(v_me.is_management,false)
    OR v_role IN ('ADMIN FINANCE MAJESTY CELL','FASILITATOR')
    OR public.has_admin_outlet_access(p_outlet)
    OR (v_role='MITRA STOCKIST' AND upper(trim(coalesce(v_me.outlet,'')))=upper(trim(coalesce(p_partner,''))))
  ) THEN RAISE EXCEPTION 'Akses laporan stockist/outlet tidak diizinkan'; END IF;$new$
      else
      $new$if upper(trim(coalesce(p_partner,''))) not in ('MAJESTY CELL','MAJESTY GADGET','MAJESTY STORE') then
   raise exception 'Mitra stockist tidak valid';
 end if;
 if v_me.user_id is null or not (
   coalesce(v_me.is_management,false)
   or v_role in ('ADMIN FINANCE MAJESTY CELL','FASILITATOR')
   or public.has_admin_outlet_access(p_outlet)
   or (v_role='MITRA STOCKIST' and upper(trim(coalesce(v_me.outlet,'')))=upper(trim(coalesce(p_partner,''))))
 ) then raise exception 'Akses laporan stockist/outlet tidak diizinkan'; end if;$new$
      end;
    if position(v_old in v_def)=0 then
      raise exception 'Authorization block not found in %',v_name;
    end if;
    v_def:=replace(v_def,v_old,v_new);
    execute v_def;
  end loop;
end
$migration$;