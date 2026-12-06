create or replace function public.hm_approve_stock_transfer(p_transfer_id uuid, p_approve boolean default true)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog','public','auth'
as $function$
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
  or public.has_inventory_admin_access_for_outlet(v_transfer.to_outlet)
  or public.has_role_assignment('ADMIN STOCKIST '||upper(trim(v_transfer.to_outlet)),'STOCKIST',upper(trim(v_transfer.to_outlet)))
  or public.has_role_assignment('ADMIN '||upper(trim(v_transfer.to_outlet)),'OUTLET',upper(trim(v_transfer.to_outlet)));
 if not v_allowed then raise exception 'Persetujuan mutasi hanya untuk Management atau Admin pada scope tujuan'; end if;
 if p_approve and v_transfer.transfer_type='OWNERSHIP_TRANSFER' then
  if nullif(trim(v_transfer.ownership_from),'') is null or nullif(trim(v_transfer.ownership_to),'') is null then raise exception 'Data pemilik asal/baru belum lengkap'; end if;
  if v_transfer.transaction_value_status<>'CONFIRMED' or coalesce(v_transfer.transaction_value,0)<=0 then raise exception 'Valuasi transaksi belum dikonfirmasi Management'; end if;
  select coalesce(sum(s.cost),0) into v_total from public.stock_transfer_items i join public.stock_units s on s.id=i.stock_unit_id where i.transfer_id=p_transfer_id;
  if v_total<=0 then raise exception 'Nilai modal pengalihan tidak valid'; end if;
 end if;
 for v_item in select i.stock_unit_id,s.source_type,s.partner_name from public.stock_transfer_items i join public.stock_units s on s.id=i.stock_unit_id where i.transfer_id=p_transfer_id loop
  if p_approve then
   update public.stock_units set outlet=v_transfer.to_outlet,status='READY',
    ownership_entity=case when v_transfer.transfer_type='OWNERSHIP_TRANSFER' then v_transfer.ownership_to else coalesce(ownership_entity,v_transfer.ownership_from,v_transfer.from_outlet) end,
    updated_at=now() where id=v_item.stock_unit_id and status='PENDING_APPROVAL';
   if not found then raise exception 'Status stok berubah; mutasi dibatalkan'; end if;
   insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note)
   values(v_item.stock_unit_id,case when v_transfer.transfer_type='OWNERSHIP_TRANSFER' then 'OWNERSHIP_TRANSFER_APPROVED' else 'TRANSFER_APPROVED' end,
    'PENDING_APPROVAL','READY',v_user,
    case when v_transfer.transfer_type='OWNERSHIP_TRANSFER' then 'Pengalihan kepemilikan '||v_transfer.ownership_from||' → '||v_transfer.ownership_to
    else 'Mutasi disetujui; lokasi baru '||v_transfer.to_outlet||' • Kepemilikan tetap '||coalesce(v_item.source_type,'MANAGEMENT')||coalesce(' • '||v_item.partner_name,'') end);
  else
   update public.stock_units set status='READY',updated_at=now() where id=v_item.stock_unit_id and status='PENDING_APPROVAL';
   insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note)
   values(v_item.stock_unit_id,'ADJUSTMENT','PENDING_APPROVAL','READY',v_user,'Permintaan mutasi ditolak; stok tetap di lokasi asal');
  end if;
 end loop;
 update public.stock_transfers set status=case when p_approve then 'RECEIVED' else 'CANCELLED' end,
  approved_by=v_user,approved_at=now(),received_at=case when p_approve then now() else null end where id=p_transfer_id;
 if p_approve and v_transfer.transfer_type='OWNERSHIP_TRANSFER' then select id into v_financial_event from public.central_stock_financial_events where transfer_id=p_transfer_id; end if;
 insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id,created_at)
 values(v_transfer.requested_by,'STOCK_TRANSFER_RESULT',
  case when p_approve then '✅ Mutasi Stok Disetujui' else '❌ Mutasi Stok Ditolak' end,
  v_transfer.from_outlet||' → '||v_transfer.to_outlet||
  case when p_approve then ' • stok telah diterima' else ' • stok tetap di lokasi asal' end||
  case when v_financial_event is not null then ' • tercatat pada buku besar Central Stock' else '' end,p_transfer_id,now());
 return jsonb_build_object('ok',true,'status',case when p_approve then 'RECEIVED' else 'CANCELLED' end,
  'financial_event_id',v_financial_event,
  'transaction_value',case when p_approve and v_transfer.transfer_type='OWNERSHIP_TRANSFER' then v_transfer.transaction_value else 0 end,
  'settlement_direction',case when v_transfer.to_outlet='Central Stock' then 'PAYABLE' when v_transfer.from_outlet='Central Stock' then 'RECEIVABLE' else 'NONE' end);
end
$function$;
