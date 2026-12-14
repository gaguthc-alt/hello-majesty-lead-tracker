-- Canonical stock mutation permissions: either endpoint admin may request; source-location admin approves.
-- Preserves LOCATION_ONLY ownership and the existing Management-only ownership transfer workflow.

CREATE OR REPLACE FUNCTION public.hm_approve_stock_transfer(p_transfer_id uuid, p_approve boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
 v_user uuid:=auth.uid();
 v_profile public.team_profiles%rowtype;
 v_transfer public.stock_transfers%rowtype;
 v_item record;
 v_allowed boolean;
 v_total numeric:=0;
 v_financial_event uuid;
begin
 select * into v_profile from public.team_profiles where user_id=v_user and active=true;
 if not found then raise exception 'Profil aktif tidak ditemukan'; end if;
 select * into v_transfer from public.stock_transfers where id=p_transfer_id for update;
 if not found or v_transfer.status<>'PENDING_APPROVAL' then
  raise exception 'Permintaan mutasi tidak ditemukan atau sudah diproses';
 end if;
 v_allowed:=coalesce(v_profile.is_management,false)
  or public.has_inventory_admin_access_for_outlet(v_transfer.from_outlet)
  or public.has_role_assignment('ADMIN STOCKIST '||upper(trim(v_transfer.from_outlet)),'STOCKIST',upper(trim(v_transfer.from_outlet)))
  or public.has_role_assignment('ADMIN '||upper(trim(v_transfer.from_outlet)),'OUTLET',upper(trim(v_transfer.from_outlet)));
 if not v_allowed then raise exception 'Persetujuan mutasi hanya untuk Management atau Admin lokasi asal stok'; end if;
 if p_approve and v_transfer.transfer_type='OWNERSHIP_TRANSFER' then
  if nullif(trim(v_transfer.ownership_from),'') is null or nullif(trim(v_transfer.ownership_to),'') is null then raise exception 'Data pemilik asal/baru belum lengkap'; end if;
  if v_transfer.transaction_value_status<>'CONFIRMED' or coalesce(v_transfer.transaction_value,0)<=0 then raise exception 'Valuasi transaksi belum dikonfirmasi Management'; end if;
  select coalesce(sum(s.cost),0) into v_total from public.stock_transfer_items i join public.stock_units s on s.id=i.stock_unit_id where i.transfer_id=p_transfer_id;
  if v_total<=0 then raise exception 'Nilai modal pengalihan tidak valid'; end if;
 end if;
 for v_item in select i.stock_unit_id,s.source_type,s.partner_name,s.supplier,s.ownership_entity from public.stock_transfer_items i join public.stock_units s on s.id=i.stock_unit_id where i.transfer_id=p_transfer_id loop
  if p_approve then
   update public.stock_units set outlet=v_transfer.to_outlet,status='READY',
    ownership_entity=case when v_transfer.transfer_type='OWNERSHIP_TRANSFER' then v_transfer.ownership_to
     else coalesce(nullif(trim(ownership_entity),''),nullif(trim(v_item.partner_name),''),nullif(trim(v_item.supplier),''),nullif(trim(v_transfer.ownership_from),''),v_transfer.from_outlet) end,
    updated_at=now() where id=v_item.stock_unit_id and status='PENDING_APPROVAL';
   if not found then raise exception 'Status stok berubah; mutasi dibatalkan'; end if;
   insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note)
   values(v_item.stock_unit_id,case when v_transfer.transfer_type='OWNERSHIP_TRANSFER' then 'OWNERSHIP_TRANSFER_APPROVED' else 'TRANSFER_APPROVED' end,
    'PENDING_APPROVAL','READY',v_user,
    case when v_transfer.transfer_type='OWNERSHIP_TRANSFER' then 'Pengalihan kepemilikan '||v_transfer.ownership_from||' → '||v_transfer.ownership_to
     else 'Mutasi lokasi disetujui; '||v_transfer.from_outlet||' → '||v_transfer.to_outlet||' • Kepemilikan tetap '||
      coalesce(nullif(trim(v_item.ownership_entity),''),nullif(trim(v_item.partner_name),''),nullif(trim(v_item.supplier),''),v_transfer.from_outlet) end);
  else
   update public.stock_units set status='READY',updated_at=now() where id=v_item.stock_unit_id and status='PENDING_APPROVAL';
   insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note)
   values(v_item.stock_unit_id,'ADJUSTMENT','PENDING_APPROVAL','READY',v_user,'Permintaan mutasi ditolak; stok tetap di lokasi asal');
  end if;
 end loop;
 update public.stock_transfers set status=case when p_approve then 'RECEIVED' else 'CANCELLED' end,
  approved_by=v_user,approved_at=now(),received_at=case when p_approve then now() else null end where id=p_transfer_id;
 if p_approve and v_transfer.transfer_type='OWNERSHIP_TRANSFER' then
  select id into v_financial_event from public.central_stock_financial_events where transfer_id=p_transfer_id;
 end if;
 insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id,created_at)
 values(v_transfer.requested_by,'STOCK_TRANSFER_RESULT',
  case when p_approve then '✅ Mutasi Stok Disetujui' else '❌ Mutasi Stok Ditolak' end,
  v_transfer.from_outlet||' → '||v_transfer.to_outlet||
  case when p_approve then ' • lokasi stok telah diperbarui' else ' • stok tetap di lokasi asal' end||
  case when v_financial_event is not null then ' • tercatat pada buku besar Central Stock' else '' end,p_transfer_id,now());
 return jsonb_build_object('ok',true,'status',case when p_approve then 'RECEIVED' else 'CANCELLED' end,
  'financial_event_id',v_financial_event,
  'transaction_value',case when p_approve and v_transfer.transfer_type='OWNERSHIP_TRANSFER' then v_transfer.transaction_value else 0 end,
  'settlement_direction',case when v_transfer.to_outlet='Central Stock' then 'PAYABLE' when v_transfer.from_outlet='Central Stock' then 'RECEIVABLE' else 'NONE' end);
end
$function$


CREATE OR REPLACE FUNCTION public.hm_list_pending_stock_transfers()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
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
  or public.has_inventory_admin_access_for_outlet(t.from_outlet)
  or public.has_role_assignment('ADMIN STOCKIST '||upper(trim(t.from_outlet)),'STOCKIST',upper(trim(t.from_outlet)))
  or public.has_role_assignment('ADMIN '||upper(trim(t.from_outlet)),'OUTLET',upper(trim(t.from_outlet))));
 return v_rows;
end
$function$


CREATE OR REPLACE FUNCTION public.hm_request_stock_transfer(p_stock_unit_id uuid, p_to_outlet text, p_transfer_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
 v_user uuid:=auth.uid(); v_profile public.team_profiles%rowtype; v_stock public.stock_units%rowtype;
 v_transfer uuid; v_no text; v_count integer:=0; v_destination text:=trim(coalesce(p_to_outlet,''));
 v_type text:=upper(trim(coalesce(p_transfer_type,'LOCATION_ONLY'))); v_owner text; v_source_partner text;
 v_request_allowed boolean:=false;
begin
 if v_user is null then raise exception 'Sesi pengguna tidak valid'; end if;
 select * into v_profile from public.team_profiles where user_id=v_user and active=true;
 if not found then raise exception 'Profil aktif tidak ditemukan'; end if;
 if v_type not in ('LOCATION_ONLY','OWNERSHIP_TRANSFER') then raise exception 'Jenis mutasi tidak valid'; end if;
 if v_destination='' then raise exception 'Tujuan mutasi wajib dipilih'; end if;
 select * into v_stock from public.stock_units where id=p_stock_unit_id for update;
 if not found or upper(trim(coalesce(v_stock.status,'')))<>'READY' then raise exception 'Stok tidak ditemukan atau bukan READY'; end if;
 if upper(trim(v_destination))=upper(trim(coalesce(v_stock.outlet,''))) then raise exception 'Tujuan mutasi harus berbeda dari lokasi asal'; end if;
 if v_destination not in ('Central Stock','Majesty Plaza iPhone','Majesty Refill Phone','Majesty Space','Majesty Cell','Majesty Gadget','Majesty Store') then raise exception 'Lokasi tujuan tidak terdaftar'; end if;
 if upper(v_destination)='CENTRAL STOCK' or upper(trim(coalesce(v_stock.outlet,'')))='CENTRAL STOCK' then
  if not coalesce(v_profile.is_management,false) then raise exception 'Mutasi yang melibatkan Central Stock hanya dapat dilakukan Management'; end if;
 end if;
 if not coalesce(v_profile.is_management,false) then
  if v_type='OWNERSHIP_TRANSFER' then raise exception 'Pengalihan kepemilikan hanya dapat diajukan Management'; end if;
  v_request_allowed:=public.has_inventory_admin_access_for_outlet(v_stock.outlet)
   or public.has_inventory_admin_access_for_outlet(v_destination)
   or public.has_role_assignment('ADMIN STOCKIST '||upper(trim(v_stock.outlet)),'STOCKIST',upper(trim(v_stock.outlet)))
   or public.has_role_assignment('ADMIN '||upper(trim(v_stock.outlet)),'OUTLET',upper(trim(v_stock.outlet)))
   or public.has_role_assignment('ADMIN STOCKIST '||upper(trim(v_destination)),'STOCKIST',upper(trim(v_destination)))
   or public.has_role_assignment('ADMIN '||upper(trim(v_destination)),'OUTLET',upper(trim(v_destination)));
  if not v_request_allowed then raise exception 'Pengajuan hanya dapat dilakukan Admin lokasi asal atau lokasi tujuan'; end if;
 end if;
 v_source_partner:=coalesce(nullif(trim(v_stock.partner_name),''),nullif(trim(v_stock.supplier),''));
 v_owner:=coalesce(nullif(trim(v_stock.ownership_entity),''),case when upper(coalesce(v_stock.source_type,'')) in ('STOCKIST','MAJESTY_CELL','MAJESTY_GADGET','MAJESTY_STORE') then v_source_partner else nullif(trim(v_stock.outlet),'') end,'Management');
 insert into public.stock_transfers(from_outlet,to_outlet,status,requested_by,requested_at,notes,transfer_type,ownership_from,ownership_to)
 values(v_stock.outlet,v_destination,'PENDING_APPROVAL',v_user,now(),case when v_type='OWNERSHIP_TRANSFER' then 'Pengalihan kepemilikan: '||v_owner||' → '||v_destination else 'Pindah lokasi saja • Kepemilikan tetap '||v_owner end,v_type,case when v_type='OWNERSHIP_TRANSFER' then v_owner end,case when v_type='OWNERSHIP_TRANSFER' then v_destination end)
 returning id,transfer_no into v_transfer,v_no;
 insert into public.stock_transfer_items(transfer_id,stock_unit_id) values(v_transfer,p_stock_unit_id);
 update public.stock_units set status='PENDING_APPROVAL',updated_at=now() where id=p_stock_unit_id;
 insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note)
 values(p_stock_unit_id,'TRANSFER_REQUEST','READY','PENDING_APPROVAL',v_user,'Permintaan pindah lokasi '||v_stock.outlet||' → '||v_destination||' • Pemilik tetap '||v_owner);
 insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id,created_at)
 select distinct tra.user_id,'STOCK_TRANSFER_APPROVAL','📦 Persetujuan Mutasi Stok',v_no||' • '||v_stock.outlet||' → '||v_destination||' • MENUNGGU PERSETUJUAN ADMIN LOKASI ASAL',v_transfer,now()
 from public.team_role_assignments tra join public.team_profiles tp on tp.user_id=tra.user_id and tp.active=true
 where tra.active=true and tra.user_id<>v_user
  and (coalesce(tp.is_management,false) or (
   upper(replace(trim(coalesce(tra.role,'')),'_',' ')) like 'ADMIN %'
   and ((tra.scope_type='OUTLET' and upper(trim(tra.scope_value))=upper(v_stock.outlet))
    or (tra.scope_type='STOCKIST' and upper(trim(tra.scope_value))=upper(v_stock.outlet))
    or (tra.scope_type='GLOBAL' and upper(trim(tra.scope_value))='ADMIN STOCKIST ALL'))));
 get diagnostics v_count=row_count;
 return jsonb_build_object('ok',true,'transfer_id',v_transfer,'transfer_no',v_no,'status','PENDING_APPROVAL','transfer_type',v_type,
  'ownership_from',case when v_type='OWNERSHIP_TRANSFER' then v_owner end,'ownership_to',case when v_type='OWNERSHIP_TRANSFER' then v_destination end,'notified_in_app',v_count);
end
$function$

