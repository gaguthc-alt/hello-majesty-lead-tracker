-- Enforce the closed stockist network for stock mutation requests.
-- Stockist locations and stockist-owned units may move to Central Stock/internal outlets,
-- but never directly to another partner stockist.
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
 if (
   upper(trim(coalesce(v_stock.outlet,''))) in ('MAJESTY CELL','MAJESTY GADGET','MAJESTY STORE')
   or upper(trim(coalesce(v_stock.source_type,''))) in ('STOCKIST','MAJESTY_CELL','MAJESTY_GADGET','MAJESTY_STORE')
 ) and upper(trim(v_destination)) in ('MAJESTY CELL','MAJESTY GADGET','MAJESTY STORE') then
  raise exception 'Mutasi dari Mitra Stockist ke Mitra Stockist lain tidak diperbolehkan';
 end if;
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
$function$;