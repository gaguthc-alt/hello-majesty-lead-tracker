create or replace function public.hm_is_management_user(p_user_id uuid)
returns boolean language sql stable security definer
set search_path=pg_catalog,public,pg_temp as $$
 select p_user_id is not null and exists(
  select 1 from public.team_profiles p
  where p.user_id=p_user_id and p.active=true
   and (p.is_management=true or exists(
    select 1 from public.team_role_assignments a
    where a.user_id=p_user_id and a.active=true
     and upper(replace(trim(coalesce(a.role,'')),'_',' ')) in ('MANAGEMENT','BUSINESS LEADER')
     and upper(trim(coalesce(a.scope_type,'')))='GLOBAL'
   ))
 );
$$;

create or replace function public.is_management()
returns boolean language sql stable security definer
set search_path=pg_catalog,public,pg_temp as $$
 select public.hm_is_management_user(auth.uid());
$$;

create or replace function public.get_inventory_receive_requester_profiles(p_user_ids uuid[])
returns table(user_id uuid,name text,role text,is_management boolean,outlet text)
language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select tp.user_id,tp.name,
  coalesce((select string_agg(distinct a.role,' + ' order by a.role)
   from public.team_role_assignments a where a.user_id=tp.user_id and a.active=true),''),
  public.hm_is_management_user(tp.user_id),tp.outlet
 from public.team_profiles tp
 where tp.active=true and tp.user_id=any(coalesce(p_user_ids,array[]::uuid[]))
 and exists(select 1 from public.team_profiles me where me.user_id=auth.uid() and me.active=true);
$$;

create or replace function public.hm_can_manage_inventory(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select public.hm_is_management_user(p_user)
  or public.hm_has_any_active_role(p_user,array['DEVELOPER','DEVELOPER APLIKASI'])
  or exists(select 1 from public.team_role_assignments a where a.user_id=p_user and a.active
   and upper(replace(trim(coalesce(a.role,'')),'_',' ')) like 'ADMIN%'
   and upper(trim(coalesce(a.scope_type,''))) in ('OUTLET','STOCKIST'));
$$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.get_inventory_receive_team_options(text)'::regprocedure);
 d:=replace(d,'select public.is_management() into v_me_management','select public.hm_is_management_user(auth.uid()) into v_me_management');
 d:=replace(d,'coalesce(p.is_management,false) or public.hm_has_any_active_role(p.user_id,ARRAY[''MANAGEMENT'',''BUSINESS LEADER''])','public.hm_is_management_user(p.user_id)');
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.home_operating_org_performance(timestamptz,timestamptz)'::regprocedure);
 d:=replace(d,'coalesce(tp.is_management,false) or public.is_management()','public.hm_is_management_user(v_uid)');
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.management_team_commission_report_v3(date)'::regprocedure);
 d:=replace(d,'coalesce(tp.is_management,false) OR public.has_active_role(v_uid,''MANAGEMENT'')','public.hm_is_management_user(v_uid)');
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.team_lead_performance_report_by_outlet_scoped(timestamptz,timestamptz)'::regprocedure);
 d:=replace(d,
 'coalesce(tp.is_management,false) OR public.hm_has_any_active_role(tp.user_id,ARRAY[''MANAGEMENT'',''DEVELOPER'',''DEVELOPER APLIKASI'',''DIVISI'',''BUSINESS LEADER''])',
 'public.hm_is_management_user(tp.user_id) OR public.hm_has_any_active_role(tp.user_id,ARRAY[''DEVELOPER'',''DEVELOPER APLIKASI'',''DIVISI''])');
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.facilitator_sales_report_rows(timestamptz,timestamptz,text)'::regprocedure);
 d:=replace(d,'(coalesce(tp.is_management, false) or public.is_management())','public.hm_is_management_user(v_uid)');
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.partner_capital_due_map(text[])'::regprocedure);
 d:=replace(d,'(coalesce(tp.is_management,false) or public.is_management())','public.hm_is_management_user(v_uid)');
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.disburse_finance_sale(uuid,numeric,uuid,date,text)'::regprocedure);
 d:=replace(d,'IF public.is_management() OR public.has_active_role(v_uid,''ADMIN FINANCE'')',
  'IF public.hm_is_management_user(v_uid) OR public.has_active_role(v_uid,''ADMIN FINANCE'')');
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.reserve_partner_settlement_adjustments(uuid)'::regprocedure);
 d:=replace(d,
 'tp.is_management is true or public.hm_has_any_active_role(tp.user_id,ARRAY[''FASILITATOR'',''MANAGEMENT'',''BUSINESS LEADER''])',
 'public.hm_is_management_user(tp.user_id) or public.has_active_role(tp.user_id,''FASILITATOR'')');
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.get_pending_partner_settlement_adjustments(text,text)'::regprocedure);
 d:=replace(d,
 'tp.is_management is true or public.hm_has_any_active_role(tp.user_id,ARRAY[''MANAGEMENT'',''BUSINESS LEADER''])',
 'public.hm_is_management_user(tp.user_id)');
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.set_team_role_status(uuid,text,boolean,text)'::regprocedure);
 d:=replace(d,'not public.is_management()','not public.hm_is_management_user(auth.uid())');
 execute d;
end $$;

create or replace view public.partner_commission_payroll_view as
select pc.id,pc.sales_transaction_id,pc.stock_unit_id,pc.partner_name,pc.outlet,pc.sold_at,
 pc.profit_basis,pc.commission_rate,pc.commission_amount,pc.status,pc.paid_at,pc.paid_by,
 pc.payment_note,pc.reversed_at,pc.reversal_note,su.color,su.condition,su.grade,
 su.battery_health,su.cost,pm.product as product_name,pm.variant as product_variant,
 st.sale_price,st.gross_profit
from public.partner_commissions pc
join public.stock_units su on su.id=pc.stock_unit_id
join public.sales_transactions st on st.id=pc.sales_transaction_id
left join public.product_master pm on pm.id=su.product_id
where exists(select 1 from public.team_profiles tp where tp.user_id=auth.uid() and tp.active=true
 and (public.hm_is_management_user(tp.user_id)
  or exists(select 1 from public.team_role_assignments a where a.user_id=tp.user_id and a.active=true
   and upper(replace(trim(coalesce(a.role,'')),'_',' '))='MITRA STOCKIST'
   and upper(trim(coalesce(a.scope_type,''))) in ('STOCKIST','OUTLET')
   and lower(trim(coalesce(a.scope_value,'')))=lower(trim(pc.partner_name)))));
