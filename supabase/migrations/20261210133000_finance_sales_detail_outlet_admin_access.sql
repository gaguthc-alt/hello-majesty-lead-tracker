do $migration$
declare
 v_def text;
 v_old_gate text;
 v_new_gate text;
 v_old_filter text;
 v_new_filter text;
begin
 select pg_get_functiondef('public.finance_sales_detail_rows(uuid[],boolean)'::regprocedure) into v_def;

 v_old_gate:=$old$ if not v_management and v_role not in ('ADMIN FINANCE','ADMIN FINANCE MAJESTY CELL','MITRA STOCKIST','FASILITATOR','FASILITATOR') and not v_cell_admin then
   raise exception 'Akses data Finance tidak diizinkan';
 end if;$old$;
 v_new_gate:=$new$ if not v_management
   and v_role not in ('ADMIN FINANCE','ADMIN FINANCE MAJESTY CELL','MITRA STOCKIST','FASILITATOR','FASILITATOR')
   and not v_cell_admin
   and not exists(
     select 1 from public.team_role_assignments tra
     where tra.user_id=v_uid and tra.active=true
       and upper(replace(coalesce(tra.role,''),'_',' '))='ADMIN MAJESTY REFILL PHONE'
       and upper(coalesce(tra.scope_type,''))='OUTLET'
       and upper(trim(coalesce(tra.scope_value,'')))='MAJESTY REFILL PHONE'
   ) then
   raise exception 'Akses data Finance tidak diizinkan';
 end if;$new$;

 v_old_filter:=$old$  or (v_role in ('FASILITATOR','FASILITATOR') and lower(trim(coalesce(st.outlet,'')))=lower(trim(coalesce(v_outlet,''))))$old$;
 v_new_filter:=$new$  or (v_role in ('FASILITATOR','FASILITATOR') and lower(trim(coalesce(st.outlet,'')))=lower(trim(coalesce(v_outlet,''))))
  or (exists(
    select 1 from public.team_role_assignments tra
    where tra.user_id=v_uid and tra.active=true
      and upper(replace(coalesce(tra.role,''),'_',' '))='ADMIN MAJESTY REFILL PHONE'
      and upper(coalesce(tra.scope_type,''))='OUTLET'
      and upper(trim(coalesce(tra.scope_value,'')))='MAJESTY REFILL PHONE'
  ) and upper(trim(coalesce(st.outlet,'')))='MAJESTY REFILL PHONE')$new$;

 if position(v_old_gate in v_def)=0 then raise exception 'Finance access gate pattern not found'; end if;
 if position(v_old_filter in v_def)=0 then raise exception 'Finance outlet filter pattern not found'; end if;
 v_def:=replace(v_def,v_old_gate,v_new_gate);
 v_def:=replace(v_def,v_old_filter,v_new_filter);
 execute v_def;
end
$migration$;