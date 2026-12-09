do $$
declare d text;
begin
 d:=pg_get_functiondef('public.get_inventory_receive_team_options(text)'::regprocedure);
 d:=replace(d,
 $old$select coalesce(p.is_management,false) into v_me_management
  from public.team_profiles p$old$,
 $new$select public.is_management() into v_me_management
  from public.team_profiles p$new$);
 d:=replace(d,
 $old$coalesce(p.is_management,false),
    exists(select 1 from public.team_role_assignments a where a.user_id=p.user_id and a.active=true$old$,
 $new$coalesce(p.is_management,false) or public.hm_has_any_active_role(p.user_id,ARRAY['MANAGEMENT','BUSINESS LEADER']),
    exists(select 1 from public.team_role_assignments a where a.user_id=p.user_id and a.active=true$new$);
 execute d;
end $$;

create or replace function public.get_inventory_receive_requester_profiles(p_user_ids uuid[])
returns table(user_id uuid,name text,role text,is_management boolean,outlet text)
language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select tp.user_id,tp.name,
  coalesce((select string_agg(distinct a.role,' + ' order by a.role)
   from public.team_role_assignments a where a.user_id=tp.user_id and a.active=true),''),
  (coalesce(tp.is_management,false) or public.hm_has_any_active_role(tp.user_id,ARRAY['MANAGEMENT','BUSINESS LEADER'])),
  tp.outlet
 from public.team_profiles tp
 where tp.active=true and tp.user_id=any(coalesce(p_user_ids,array[]::uuid[]))
 and exists(select 1 from public.team_profiles me where me.user_id=auth.uid() and me.active=true);
$$;

create or replace function public.hm_can_manage_inventory(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select coalesce((select tp.is_management is true from public.team_profiles tp
  where tp.user_id=p_user and tp.active=true limit 1),false)
  or public.hm_has_any_active_role(p_user,array['MANAGEMENT','BUSINESS LEADER','DEVELOPER','DEVELOPER APLIKASI'])
  or exists(select 1 from public.team_role_assignments a where a.user_id=p_user and a.active
   and upper(replace(trim(coalesce(a.role,'')),'_',' ')) like 'ADMIN%'
   and upper(trim(coalesce(a.scope_type,''))) in ('OUTLET','STOCKIST'));
$$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.facilitator_sales_report_rows(timestamptz,timestamptz,text)'::regprocedure);
 d:=replace(d,$old$coalesce(tp.is_management, false)$old$,$new$(coalesce(tp.is_management, false) or public.is_management())$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.home_operating_org_performance(timestamptz,timestamptz)'::regprocedure);
 d:=replace(d,
 $old$select coalesce(tp.is_management,false) or public.has_active_role(v_uid,'MANAGEMENT')
    into v_is_management$old$,
 $new$select coalesce(tp.is_management,false) or public.is_management()
    into v_is_management$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.partner_capital_due_map(text[])'::regprocedure);
 d:=replace(d,
 $old$coalesce(tp.is_management,false)
    INTO v_role,v_outlet,v_management$old$,
 $new$(coalesce(tp.is_management,false) or public.is_management())
    INTO v_role,v_outlet,v_management$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.disburse_finance_sale(uuid,numeric,uuid,date,text)'::regprocedure);
 d:=replace(d,
 $old$IF EXISTS (
    SELECT 1 FROM public.team_profiles tp
    WHERE tp.user_id=v_uid AND tp.active IS TRUE AND tp.is_management IS TRUE
  ) OR public.has_active_role(v_uid,'ADMIN FINANCE')$old$,
 $new$IF public.is_management() OR public.has_active_role(v_uid,'ADMIN FINANCE')$new$);
 execute d;
end $$;
