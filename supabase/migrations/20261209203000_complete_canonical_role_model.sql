
-- Canonical role assignments are the only source of role membership.
-- team_profiles remains the identity anchor; its role column is legacy/display-only.
create or replace function public.hm_has_any_active_role(p_user_id uuid,p_roles text[])
returns boolean language sql stable security definer
set search_path=pg_catalog,public,pg_temp as $$
 select p_user_id is not null and exists(
  select 1 from public.team_role_assignments a
  join public.team_profiles p on p.user_id=a.user_id and p.active=true
  where a.user_id=p_user_id and a.active=true
   and upper(replace(trim(coalesce(a.role,'')),'_',' ')) =
    any(select upper(replace(trim(x),'_',' ')) from unnest(coalesce(p_roles,array[]::text[])) x)
 );
$$;

create or replace function public.my_role()
returns text language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select coalesce(string_agg(distinct a.role,' + ' order by a.role),'')
 from public.team_role_assignments a
 join public.team_profiles p on p.user_id=a.user_id and p.active=true
 where a.user_id=auth.uid() and a.active=true;
$$;

create or replace function public.is_accounting_management()
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select exists(select 1 from public.team_profiles p where p.user_id=auth.uid() and p.active=true
  and (p.is_management=true or public.has_active_role(p.user_id,'FASILITATOR')));
$$;

create or replace function public.has_stock_partner_access(p_partner_name text,p_permission text default 'VIEW')
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select exists(
  select 1 from public.stock_outlet_user_access a
  join public.team_profiles p on p.user_id=a.user_id and p.active=true
  where a.user_id=auth.uid() and a.active=true
   and upper(trim(a.partner_name))=upper(trim(coalesce(p_partner_name,'')))
   and (not public.has_active_role(a.user_id,'MITRA STOCKIST') or exists(
     select 1 from public.team_role_assignments r where r.user_id=a.user_id and r.active=true
      and upper(replace(trim(coalesce(r.role,'')),'_',' '))='MITRA STOCKIST'
      and upper(trim(coalesce(r.scope_type,''))) in ('STOCKIST','OUTLET')
      and lower(trim(coalesce(r.scope_value,'')))=lower(trim(coalesce(p_partner_name,'')))))
   and case upper(trim(coalesce(p_permission,'VIEW')))
    when 'VIEW' then a.can_view when 'EDIT' then a.can_edit
    when 'STOCK_IN' then a.can_stock_in when 'STOCK_OUT' then a.can_stock_out
    when 'APPROVE_STOCK_IN' then a.can_approve_stock_in else false end
 );
$$;

create or replace function public.get_inventory_receive_requester_profiles(p_user_ids uuid[])
returns table(user_id uuid,name text,role text,is_management boolean,outlet text)
language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select tp.user_id,tp.name,
  coalesce((select string_agg(distinct a.role,' + ' order by a.role)
   from public.team_role_assignments a where a.user_id=tp.user_id and a.active=true),''),
  coalesce(tp.is_management,false),tp.outlet
 from public.team_profiles tp
 where tp.active=true and tp.user_id=any(coalesce(p_user_ids,array[]::uuid[]))
 and exists(select 1 from public.team_profiles me where me.user_id=auth.uid() and me.active=true);
$$;

create or replace function public.hm_can_manage_inventory(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select coalesce((select tp.is_management is true from public.team_profiles tp
  where tp.user_id=p_user and tp.active=true limit 1),false)
  or public.hm_has_any_active_role(p_user,array['DEVELOPER','DEVELOPER APLIKASI'])
  or exists(select 1 from public.team_role_assignments a where a.user_id=p_user and a.active
   and upper(replace(trim(coalesce(a.role,'')),'_',' ')) like 'ADMIN%'
   and upper(trim(coalesce(a.scope_type,''))) in ('OUTLET','STOCKIST'));
$$;

create or replace function public.hm_is_active_cs(p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select p_user_id is not null and public.has_active_role(p_user_id,'CS');
$$;

create or replace view public.team_directory as
select p.user_id,p.name,p.outlet,
 coalesce(string_agg(distinct a.role,' + ' order by a.role) filter(where a.id is not null),'') as role,
 p.active
from public.team_profiles p
left join public.team_role_assignments a on a.user_id=p.user_id and a.active=true
where p.active=true
group by p.user_id,p.name,p.outlet,p.active;

create or replace view public.team_role_directory
with (security_invoker=false) as
select a.id as assignment_id,a.user_id,p.name,a.role,a.scope_type,a.scope_value,
 a.organization_id,a.active,p.active as profile_active
from public.team_role_assignments a
join public.team_profiles p on p.user_id=a.user_id
where a.active=true and p.active=true;

revoke all on public.team_role_directory from anon;
grant select on public.team_role_directory to authenticated,service_role;
revoke insert,update,delete,truncate,references,trigger on public.team_directory from authenticated;
grant select on public.team_directory to authenticated,service_role;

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
 and (tp.is_management=true
  or public.hm_has_any_active_role(tp.user_id,ARRAY['MANAGEMENT','BUSINESS LEADER'])
  or exists(select 1 from public.team_role_assignments a where a.user_id=tp.user_id and a.active=true
   and upper(replace(trim(coalesce(a.role,'')),'_',' '))='MITRA STOCKIST'
   and upper(trim(coalesce(a.scope_type,''))) in ('STOCKIST','OUTLET')
   and lower(trim(coalesce(a.scope_value,'')))=lower(trim(pc.partner_name)))));

create or replace view public.stockist_inventory as
select s.id,s.product_id,p.category,p.product,p.variant,s.color,s.outlet,s.imei_1,s.imei_2,
 s.grade,s.condition,s.battery_health,s.completeness,s.minus,s.cost,s.asking_price,s.source_type,
 s.partner_name,s.status,s.received_at,s.sold_at,s.sold_price,s.sold_by_user_id,s.notes,
 s.supplier,s.created_at,s.updated_at
from public.stock_units s join public.product_master p on p.id=s.product_id
where upper(trim(coalesce(s.source_type,'')))='STOCKIST'
and exists(select 1 from public.team_role_assignments a where a.user_id=auth.uid() and a.active=true
 and upper(replace(trim(coalesce(a.role,'')),'_',' '))='MITRA STOCKIST'
 and upper(trim(coalesce(a.scope_type,''))) in ('STOCKIST','OUTLET')
 and lower(trim(coalesce(a.scope_value,'')))=lower(trim(coalesce(s.partner_name,''))));

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.accurate_sync_monitor_sale_details(uuid[])'::regprocedure);
 d:=replace(d,
 $old$SELECT coalesce(tp.is_management,false)
      OR upper(replace(coalesce(tp.role,''),'_',' ')) IN (
        'MANAGEMENT','ADMIN','ADMINISTRATOR','BUSINESS LEADER',
        'ADMIN FINANCE','ADMIN FINANCE MAJESTY CELL',
        'DEVELOPER','DEVELOPER APLIKASI'
      )
    INTO v_allowed
  FROM public.team_profiles tp
  WHERE tp.user_id=v_uid AND tp.active=true
  LIMIT 1;$old$,
 $new$SELECT coalesce(tp.is_management,false)
      OR public.hm_has_any_active_role(v_uid,ARRAY[
        'MANAGEMENT','ADMIN','ADMINISTRATOR','BUSINESS LEADER',
        'ADMIN FINANCE','ADMIN FINANCE MAJESTY CELL',
        'DEVELOPER','DEVELOPER APLIKASI'
      ])
    INTO v_allowed
  FROM public.team_profiles tp
  WHERE tp.user_id=v_uid AND tp.active=true
  LIMIT 1;$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.facilitator_sales_report_rows(timestamptz,timestamptz,text)'::regprocedure);
 d:=replace(d,
 $old$SELECT upper(replace(coalesce(tp.role, ''), '_', ' ')),
         tp.outlet,
         coalesce(tp.is_management, false)
    INTO v_role, v_profile_outlet, v_management$old$,
 $new$SELECT NULL::text,
         tp.outlet,
         coalesce(tp.is_management, false)
    INTO v_role, v_profile_outlet, v_management$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.home_operating_org_performance(timestamptz,timestamptz)'::regprocedure);
 d:=replace(d,
 $old$select coalesce(tp.is_management,false) or upper(replace(coalesce(tp.role,''),'_',' '))='MANAGEMENT'
    into v_is_management
  from public.team_profiles tp where tp.user_id=v_uid and tp.active=true limit 1;$old$,
 $new$select coalesce(tp.is_management,false) or public.has_active_role(v_uid,'MANAGEMENT')
    into v_is_management
  from public.team_profiles tp where tp.user_id=v_uid and tp.active=true limit 1;$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.management_team_commission_report_v3(date)'::regprocedure);
 d:=replace(d,
 $old$SELECT coalesce(tp.is_management,false) OR upper(replace(coalesce(tp.role,''),'_',' '))='MANAGEMENT'
    INTO v_is_management$old$,
 $new$SELECT coalesce(tp.is_management,false) OR public.has_active_role(v_uid,'MANAGEMENT')
    INTO v_is_management$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.partner_capital_due_map(text[])'::regprocedure);
 d:=replace(d,
 $old$SELECT upper(replace(coalesce(tp.role,''),'_',' ')),
         tp.outlet,
         coalesce(tp.is_management,false)
    INTO v_role,v_outlet,v_management$old$,
 $new$SELECT NULL::text,
         tp.outlet,
         coalesce(tp.is_management,false)
    INTO v_role,v_outlet,v_management$new$);
 d:=replace(d,
 $old$IF NOT v_management
     AND v_role NOT IN ('DEVELOPER','DEVELOPER APLIKASI','ADMIN FINANCE')
     AND NOT public.has_active_role(v_uid,'FASILITATOR') THEN$old$,
 $new$IF NOT v_management
     AND NOT public.hm_has_any_active_role(v_uid,ARRAY['DEVELOPER','DEVELOPER APLIKASI','ADMIN FINANCE'])
     AND NOT public.has_active_role(v_uid,'FASILITATOR') THEN$new$);
 d:=replace(d,
 $old$AND (v_management OR v_role IN ('DEVELOPER','DEVELOPER APLIKASI')$old$,
 $new$AND (v_management OR public.hm_has_any_active_role(v_uid,ARRAY['DEVELOPER','DEVELOPER APLIKASI'])$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.team_lead_performance_report_by_outlet_scoped(timestamptz,timestamptz)'::regprocedure);
 d:=replace(d,
 $old$coalesce(tp.is_management,false)
         OR upper(replace(coalesce(tp.role,''),'_',' ')) IN
           ('MANAGEMENT','DEVELOPER','DEVELOPER APLIKASI','DIVISI','BUSINESS LEADER')$old$,
 $new$coalesce(tp.is_management,false)
         OR public.hm_has_any_active_role(tp.user_id,ARRAY['MANAGEMENT','DEVELOPER','DEVELOPER APLIKASI','DIVISI','BUSINESS LEADER'])$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.technician_performance_summary(timestamptz,timestamptz)'::regprocedure);
 d:=replace(d,
 $old$SELECT tp.outlet,
         upper(replace(coalesce(tp.role,''),'_',' ')),
         coalesce(tp.is_management,false)
    INTO v_outlet,v_role,v_management$old$,
 $new$SELECT tp.outlet,
         NULL::text,
         coalesce(tp.is_management,false)
    INTO v_outlet,v_role,v_management$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.hm_copy_chat_creator_attribution_to_lead()'::regprocedure);
 d:=replace(d,
 $old$and (tp.role ilike '%CONTENT CREATOR%' or tp.role is null)
      order by case when tp.role ilike '%CONTENT CREATOR%' then 0 else 1 end,
               tp.updated_at desc nulls last$old$,
 $new$and exists(select 1 from public.team_role_assignments a
          where a.user_id=tp.user_id and a.active=true
            and upper(replace(trim(coalesce(a.role,'')),'_',' '))='CONTENT CREATOR')
      order by tp.updated_at desc nulls last$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.reserve_partner_settlement_adjustments(uuid)'::regprocedure);
 d:=replace(d,
 $old$and (tp.is_management is true or upper(replace(coalesce(tp.role,''),'_',' ')) in ('FASILITATOR','MANAGEMENT','BUSINESS LEADER'))$old$,
 $new$and (tp.is_management is true or public.hm_has_any_active_role(tp.user_id,ARRAY['FASILITATOR','MANAGEMENT','BUSINESS LEADER']))$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.get_pending_partner_settlement_adjustments(text,text)'::regprocedure);
 d:=replace(d,
 $old$and (tp.is_management is true or upper(replace(coalesce(tp.role,''),'_',' ')) in ('MANAGEMENT','BUSINESS LEADER'))$old$,
 $new$and (tp.is_management is true or public.hm_has_any_active_role(tp.user_id,ARRAY['MANAGEMENT','BUSINESS LEADER']))$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.disburse_finance_sale(uuid,numeric,uuid,date,text)'::regprocedure);
 d:=replace(d,
 $old$SELECT upper(replace(coalesce(tp.role,''),'_',' '))
    INTO v_role
  FROM public.team_profiles tp
  WHERE tp.user_id=v_uid AND tp.active IS TRUE
  LIMIT 1;$old$,
 $new$SELECT CASE WHEN tp.user_id IS NOT NULL THEN 'ACTIVE' END
    INTO v_role
  FROM public.team_profiles tp
  WHERE tp.user_id=v_uid AND tp.active IS TRUE
  LIMIT 1;$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.management_performance_sales(timestamptz,timestamptz)'::regprocedure);
 d:=replace(d,
 $old$select upper(replace(coalesce(tp.role,''),'_',' ')),tp.outlet,coalesce(tp.is_management,false)
 into v_role,v_outlet,v_management$old$,
 $new$select NULL::text,tp.outlet,coalesce(tp.is_management,false)
 into v_role,v_outlet,v_management$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.partner_obligation_summary()'::regprocedure);
 d:=replace(d,
 $old$SELECT upper(regexp_replace(replace(trim(coalesce(p.role,'')), '_', ' '), '[[:space:]]+', ' ', 'g')),
         trim(coalesce(p.outlet,''))
    INTO v_role, v_outlet$old$,
 $new$SELECT 'ACTIVE'::text,
         trim(coalesce(p.outlet,''))
    INTO v_role, v_outlet$new$);
 d:=replace(d,
 $old$IF v_management OR v_role IN ('DEVELOPER','DEVELOPER APLIKASI') THEN$old$,
 $new$IF v_management OR public.hm_has_any_active_role(v_uid,ARRAY['DEVELOPER','DEVELOPER APLIKASI']) THEN$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.submit_stock_sale_approval(uuid,numeric,uuid[],uuid,uuid,boolean,numeric,text,numeric,numeric,numeric,text,text)'::regprocedure);
 d:=replace(d,
 $old$upper(replace(coalesce(v_profile.role,''),'_',' '))<>'FREELANCE INTERNAL'
   and not public.has_additional_role(auth.uid(),'FREELANCE_INTERNAL')$old$,
 $new$not public.has_active_role(auth.uid(),'FREELANCE INTERNAL')$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.hm_stockist_update_owned_stock(uuid,jsonb)'::regprocedure);
 d:=replace(d,
 $old$IF NOT FOUND OR v_profile.role<>'MITRA STOCKIST' THEN RAISE EXCEPTION 'Akses hanya untuk akun MITRA STOCKIST aktif'; END IF;$old$,
 $new$IF NOT FOUND OR NOT public.has_active_role(v_user,'MITRA STOCKIST') THEN RAISE EXCEPTION 'Akses hanya untuk akun MITRA STOCKIST aktif'; END IF;$new$);
 d:=replace(d,
 $old$IF v_stock.source_type<>'STOCKIST' OR v_stock.partner_name IS DISTINCT FROM v_profile.outlet THEN RAISE EXCEPTION 'Stok ini bukan milik stockist akun Anda'; END IF;$old$,
 $new$IF v_stock.source_type<>'STOCKIST' OR NOT EXISTS(
  SELECT 1 FROM public.team_role_assignments a WHERE a.user_id=v_user AND a.active=true
   AND upper(replace(trim(coalesce(a.role,'')),'_',' '))='MITRA STOCKIST'
   AND upper(trim(coalesce(a.scope_type,''))) IN ('STOCKIST','OUTLET')
   AND lower(trim(coalesce(a.scope_value,'')))=lower(trim(coalesce(v_stock.partner_name,'')))
 ) THEN RAISE EXCEPTION 'Stok ini bukan milik stockist pada scope akun Anda'; END IF;$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.hm_stockist_withdraw_owned_stock(uuid)'::regprocedure);
 d:=replace(d,
 $old$IF NOT FOUND OR v_profile.role<>'MITRA STOCKIST' THEN RAISE EXCEPTION 'Akses hanya untuk akun MITRA STOCKIST aktif'; END IF;$old$,
 $new$IF NOT FOUND OR NOT public.has_active_role(v_user,'MITRA STOCKIST') THEN RAISE EXCEPTION 'Akses hanya untuk akun MITRA STOCKIST aktif'; END IF;$new$);
 d:=replace(d,
 $old$IF v_stock.source_type<>'STOCKIST' OR v_stock.partner_name IS DISTINCT FROM v_profile.outlet THEN RAISE EXCEPTION 'Stok ini bukan milik stockist akun Anda'; END IF;$old$,
 $new$IF v_stock.source_type<>'STOCKIST' OR NOT EXISTS(
  SELECT 1 FROM public.team_role_assignments a WHERE a.user_id=v_user AND a.active=true
   AND upper(replace(trim(coalesce(a.role,'')),'_',' '))='MITRA STOCKIST'
   AND upper(trim(coalesce(a.scope_type,''))) IN ('STOCKIST','OUTLET')
   AND lower(trim(coalesce(a.scope_value,'')))=lower(trim(coalesce(v_stock.partner_name,'')))
 ) THEN RAISE EXCEPTION 'Stok ini bukan milik stockist pada scope akun Anda'; END IF;$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.mark_partner_stock_out(uuid,text,text)'::regprocedure);
 d:=replace(d,
 $old$v_role:=upper(replace(trim(coalesce(v_profile.role,'')),'_',' '));$old$,
 $new$v_role:='';$new$);
 d:=replace(d,
 $old$if v_role<>'MITRA STOCKIST'
      or lower(trim(coalesce(v_stock.partner_name,'')))<>lower(trim(coalesce(v_profile.outlet,''))) then$old$,
 $new$if not exists(select 1 from public.team_role_assignments a
      where a.user_id=auth.uid() and a.active=true
       and upper(replace(trim(coalesce(a.role,'')),'_',' '))='MITRA STOCKIST'
       and upper(trim(coalesce(a.scope_type,''))) in ('STOCKIST','OUTLET')
       and lower(trim(coalesce(a.scope_value,'')))=lower(trim(coalesce(v_stock.partner_name,'')))) then$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.hm_decide_consignment_return(uuid,boolean,text)'::regprocedure);
 d:=replace(d,
 $old$(upper(trim(coalesce(v_profile.name,'')))='MAJESTY CELL' and upper(trim(coalesce(v_profile.role,'')))='MITRA STOCKIST' and upper(trim(coalesce(v_profile.outlet,'')))='MAJESTY CELL') or coalesce(v_profile.is_management,false) or (upper(trim(coalesce(v_profile.role,''))) in ('DIVISI','DEVELOPER','DEVELOPER APLIKASI') or public.has_active_role(v_user,'DIVISI') or public.has_active_role(v_user,'DEVELOPER') or public.has_active_role(v_user,'DEVELOPER APLIKASI'))$old$,
 $new$(upper(trim(coalesce(v_profile.name,'')))='MAJESTY CELL' and public.has_active_role(v_user,'MITRA STOCKIST') and exists(
  select 1 from public.team_role_assignments a where a.user_id=v_user and a.active=true
   and upper(replace(trim(coalesce(a.role,'')),'_',' '))='MITRA STOCKIST'
   and upper(trim(coalesce(a.scope_type,''))) in ('STOCKIST','OUTLET')
   and upper(trim(coalesce(a.scope_value,'')))='MAJESTY CELL'))
  or coalesce(v_profile.is_management,false) or public.hm_has_any_active_role(v_user,ARRAY['DIVISI','DEVELOPER','DEVELOPER APLIKASI'])$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.hm_list_consignment_returns()'::regprocedure);
 d:=replace(d,
 $old$(upper(trim(coalesce(v_profile.name,'')))='MAJESTY CELL' and upper(trim(coalesce(v_profile.role,'')))='MITRA STOCKIST' and upper(trim(coalesce(v_profile.outlet,'')))='MAJESTY CELL') or coalesce(v_profile.is_management,false) or (upper(trim(coalesce(v_profile.role,''))) in ('DIVISI','DEVELOPER','DEVELOPER APLIKASI') or public.has_active_role(v_user,'DIVISI') or public.has_active_role(v_user,'DEVELOPER') or public.has_active_role(v_user,'DEVELOPER APLIKASI'))$old$,
 $new$(upper(trim(coalesce(v_profile.name,'')))='MAJESTY CELL' and public.has_active_role(v_user,'MITRA STOCKIST') and exists(
  select 1 from public.team_role_assignments a where a.user_id=v_user and a.active=true
   and upper(replace(trim(coalesce(a.role,'')),'_',' '))='MITRA STOCKIST'
   and upper(trim(coalesce(a.scope_type,''))) in ('STOCKIST','OUTLET')
   and upper(trim(coalesce(a.scope_value,'')))='MAJESTY CELL'))
  or coalesce(v_profile.is_management,false) or public.hm_has_any_active_role(v_user,ARRAY['DIVISI','DEVELOPER','DEVELOPER APLIKASI'])$new$);
 execute d;
end $$;

do $$
declare d text;
begin
 d:=pg_get_functiondef('public.enforce_content_creator_stock_photo_only()'::regprocedure);
 d:=replace(d,
 $old$and upper(replace(coalesce(p.role,''),'_',' '))
            in ('DEVELOPER','DEVELOPER APLIKASI')$old$,
 $new$and public.hm_has_any_active_role(p.user_id,ARRAY['DEVELOPER','DEVELOPER APLIKASI'])$new$);
 d:=replace(d,
 $old$upper(replace(coalesce(p.role,''),'_',' ')) = 'CONTENT CREATOR'
          or exists ($old$,
 $new$exists ($new$);
 execute d;
end $$;
