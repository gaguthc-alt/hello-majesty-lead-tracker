-- The authorization gate checks for any active Admin scope, not the existence of a pending row.
create or replace function public.hm_list_pending_stock_transfers()
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','public','auth'
as $function$
declare v_user uuid:=auth.uid(); v_profile public.team_profiles%rowtype; v_rows jsonb;
begin
 select * into v_profile from public.team_profiles where user_id=v_user and active=true;
 if not found then raise exception 'Profil aktif tidak ditemukan'; end if;
 if not coalesce(v_profile.is_management,false) and not exists(
  select 1 from public.team_role_assignments a where a.user_id=v_user and a.active=true
   and ((a.scope_type='OUTLET' and upper(trim(a.role)) like 'ADMIN %')
     or (a.scope_type='STOCKIST' and upper(trim(a.role)) like 'ADMIN%'))
 ) then raise exception 'Tidak memiliki akses melihat permintaan mutasi'; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',t.id,'transfer_no',t.transfer_no,'from_outlet',t.from_outlet,'to_outlet',t.to_outlet,
  'transfer_type',t.transfer_type,'ownership_from',t.ownership_from,'ownership_to',t.ownership_to,
  'requested_at',t.requested_at,'requested_by',t.requested_by,'requester_name',rq.name,
  'items',coalesce(it.items,'[]'::jsonb)
 ) order by t.requested_at desc),'[]'::jsonb) into v_rows
 from public.stock_transfers t left join public.team_profiles rq on rq.user_id=t.requested_by
 left join lateral (
  select jsonb_agg(jsonb_build_object('id',s.id,'product',p.product,'variant',p.variant,
   'color',s.color,'imei_1',s.imei_1,'partner_name',s.partner_name,'source_type',s.source_type,'cost',s.cost)) items
  from public.stock_transfer_items i join public.stock_units s on s.id=i.stock_unit_id
  join public.product_master p on p.id=s.product_id where i.transfer_id=t.id
 ) it on true
 where t.status='PENDING_APPROVAL' and (coalesce(v_profile.is_management,false)
  or public.has_inventory_admin_access_for_outlet(t.to_outlet)
  or public.has_role_assignment('ADMIN STOCKIST '||upper(trim(t.to_outlet)),'STOCKIST',upper(trim(t.to_outlet)))
  or public.has_role_assignment('ADMIN '||upper(trim(t.to_outlet)),'OUTLET',upper(trim(t.to_outlet))));
 return v_rows;
end;
$function$;