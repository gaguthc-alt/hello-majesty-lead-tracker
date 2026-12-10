-- Keep stock_units.status synchronized with inventory_receive_approvals.status.
-- A rejected or correction-requested receipt must leave the active PENDING_APPROVAL stock queue.

create or replace function public.review_inventory_receive(p_stock_unit_id uuid, p_action text, p_note text default null::text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare
 v_me public.team_profiles%rowtype;
 v_a public.inventory_receive_approvals%rowtype;
 v_stock public.stock_units%rowtype;
 v_partner text;
 v_act text;
 v_product text;
 v_allowed boolean:=false;
begin
 select * into v_me from public.team_profiles where user_id=auth.uid() and active=true limit 1;
 if v_me.user_id is null then raise exception 'User aktif tidak ditemukan'; end if;
 v_act:=upper(trim(coalesce(p_action,'')));
 if v_act not in ('APPROVE','APPROVED','REJECT','REJECTED','CORRECT','CHANGES_REQUESTED') then raise exception 'Aksi tidak valid'; end if;
 if v_act in ('REJECT','REJECTED','CORRECT','CHANGES_REQUESTED') and nullif(trim(coalesce(p_note,'')),'') is null then raise exception 'Catatan wajib diisi'; end if;
 select * into v_a from public.inventory_receive_approvals where stock_unit_id=p_stock_unit_id and status='PENDING' for update;
 if v_a.id is null then raise exception 'Approval Barang Masuk tidak ditemukan atau sudah diproses'; end if;
 select * into v_stock from public.stock_units where id=p_stock_unit_id for update;
 if v_stock.id is null then raise exception 'Data stock tidak ditemukan'; end if;
 if v_a.requested_by=auth.uid() then raise exception 'Penginput tidak boleh menyetujui barang masuknya sendiri'; end if;
 v_partner:=upper(trim(coalesce(v_stock.partner_name,v_stock.supplier,'')));
 v_allowed:=coalesce(v_me.is_management,false)
   or public.has_inventory_admin_access_for_outlet(v_stock.outlet)
   or public.has_role_assignment('ADMIN STOCKIST '||v_partner,'STOCKIST',v_partner)
   or public.has_role_assignment('ADMIN '||v_partner,'OUTLET',v_partner);
 if not v_allowed then raise exception 'Persetujuan hanya untuk Admin sumber stockist, Admin outlet penerima, atau Management'; end if;
 select coalesce(pm.product,'Produk')||case when coalesce(pm.variant,'')<>'' then ' — '||pm.variant else '' end
 into v_product from public.stock_units s left join public.product_master pm on pm.id=s.product_id where s.id=p_stock_unit_id;
 if v_act in ('APPROVE','APPROVED') then
  update public.inventory_receive_approvals set status='APPROVED',reviewed_by=auth.uid(),reviewed_at=now(),review_note=null,updated_at=now() where id=v_a.id;
  update public.stock_units set status='READY',updated_at=now() where id=p_stock_unit_id;
  insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note,source_type_snapshot)
  values(p_stock_unit_id,'RECEIVE_APPROVED','PENDING_APPROVAL','READY',auth.uid(),'Persetujuan Admin sumber/penerima atau Management',v_stock.source_type);
  insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id)
  values(v_a.requested_by,'INVENTORY_RECEIVE_REVIEW','Barang Masuk Disetujui',coalesce(v_product,'Produk')||' disetujui dan masuk Stock READY.',p_stock_unit_id);
  return jsonb_build_object('ok',true,'status','APPROVED','stock_unit_id',p_stock_unit_id);
 elsif v_act in ('REJECT','REJECTED') then
  update public.inventory_receive_approvals set status='REJECTED',reviewed_by=auth.uid(),reviewed_at=now(),review_note=trim(p_note),updated_at=now() where id=v_a.id;
  update public.stock_units set status='REJECTED',updated_at=now() where id=p_stock_unit_id;
  insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note,source_type_snapshot)
  values(p_stock_unit_id,'ADJUSTMENT','PENDING_APPROVAL','REJECTED',auth.uid(),trim(p_note),v_stock.source_type);
  insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id)
  values(v_a.requested_by,'INVENTORY_RECEIVE_REVIEW','Barang Masuk Ditolak',coalesce(v_product,'Produk')||' ditolak. Alasan: '||trim(p_note),p_stock_unit_id);
  return jsonb_build_object('ok',true,'status','REJECTED','stock_unit_id',p_stock_unit_id);
 else
  update public.inventory_receive_approvals set status='CHANGES_REQUESTED',reviewed_by=auth.uid(),reviewed_at=now(),review_note=trim(p_note),updated_at=now() where id=v_a.id;
  update public.stock_units set status='REJECTED',updated_at=now() where id=p_stock_unit_id;
  insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note,source_type_snapshot)
  values(p_stock_unit_id,'ADJUSTMENT','PENDING_APPROVAL','REJECTED',auth.uid(),trim(p_note),v_stock.source_type);
  insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id)
  values(v_a.requested_by,'INVENTORY_RECEIVE_REVIEW','Barang Masuk Perlu Koreksi',coalesce(v_product,'Produk')||' perlu koreksi. Catatan: '||trim(p_note),p_stock_unit_id);
  return jsonb_build_object('ok',true,'status','CHANGES_REQUESTED','stock_unit_id',p_stock_unit_id);
 end if;
end;
$function$;
