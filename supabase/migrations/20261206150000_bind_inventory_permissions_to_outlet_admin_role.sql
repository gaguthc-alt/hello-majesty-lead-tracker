-- Inventory permissions are attached to the additional ADMIN <outlet> role.
-- Outlet admins can manage inventory only for their assigned outlet; they do not
-- inherit global Management or Facilitator privileges.

create or replace function public.has_inventory_admin_access_for_outlet(p_outlet text)
returns boolean
language sql stable security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
  select auth.uid() is not null
    and nullif(trim(coalesce(p_outlet,'')),'') is not null
    and exists (
      select 1 from public.team_additional_roles ar
      where ar.user_id=auth.uid() and ar.active=true
        and upper(trim(ar.role))=upper('ADMIN '||trim(p_outlet))
    );
$function$;
grant execute on function public.has_inventory_admin_access_for_outlet(text) to authenticated;

drop policy if exists stock_units_facilitator_insert_pending_own_outlet on public.stock_units;
create policy stock_units_facilitator_insert_pending_own_outlet
on public.stock_units for insert to authenticated
with check (
  (
    (public.has_facilitator_inventory_access()
      and upper(trim(coalesce(outlet,'')))=upper(trim(coalesce(public.facilitator_inventory_outlet(),''))))
    or public.has_inventory_admin_access_for_outlet(outlet)
  )
  and status='PENDING_APPROVAL'
  and (
    upper(trim(coalesce(source_type,'')))='MANAGEMENT'
    or (
      upper(trim(coalesce(source_type,''))) in ('STOCKIST','MAJESTY_CELL','MAJESTY_GADGET','MAJESTY_STORE')
      and upper(trim(coalesce(partner_name,supplier,''))) in ('MAJESTY CELL','MAJESTY GADGET','MAJESTY STORE')
    )
  )
);

drop policy if exists stock_units_management_update on public.stock_units;
create policy stock_units_management_update
on public.stock_units for update to authenticated
using (
  public.is_management()
  or (public.has_facilitator_inventory_access() and outlet=public.facilitator_inventory_outlet())
  or public.has_inventory_admin_access_for_outlet(outlet)
)
with check (
  public.is_management()
  or (public.has_facilitator_inventory_access() and outlet=public.facilitator_inventory_outlet())
  or public.has_inventory_admin_access_for_outlet(outlet)
);

create or replace function public.get_inventory_receive_team_options(p_outlet text default null)
returns table(user_id uuid,name text,role text,outlet text,is_management boolean,can_hunter boolean)
language plpgsql stable security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare v_user public.team_profiles%rowtype; v_outlet text; v_role text; v_is_outlet_admin boolean:=false;
begin
  select * into v_user from public.team_profiles p where p.user_id=auth.uid() and p.active=true limit 1;
  if v_user.user_id is null then raise exception 'Profil aktif tidak ditemukan'; end if;
  v_role:=upper(replace(trim(coalesce(v_user.role,'')),'_',' '));
  v_is_outlet_admin:=public.has_inventory_admin_access_for_outlet(v_user.outlet);
  if coalesce(v_user.is_management,false) then
    v_outlet:=nullif(trim(p_outlet),'');
  else
    if v_role not in ('FASILITATOR','DIVISI','MITRA STOCKIST','ADMIN FINANCE MAJESTY CELL') and not v_is_outlet_admin then
      raise exception 'Akses daftar tim tidak diizinkan';
    end if;
    v_outlet:=coalesce(nullif(trim(p_outlet),''),nullif(trim(v_user.outlet),''));
    if v_is_outlet_admin and lower(regexp_replace(trim(coalesce(v_outlet,'')),'[^a-zA-Z0-9]','','g'))
       <> lower(regexp_replace(trim(coalesce(v_user.outlet,'')),'[^a-zA-Z0-9]','','g')) then
      raise exception 'Admin outlet hanya dapat memuat tim outlet sendiri';
    end if;
    if nullif(trim(p_outlet),'') is not null
       and lower(regexp_replace(trim(p_outlet),'[^a-zA-Z0-9]','','g')) <> lower(regexp_replace(trim(coalesce(v_user.outlet,'')),'[^a-zA-Z0-9]','','g'))
       and not exists (
         select 1 from public.team_permissions tp
         where lower(trim(tp.name))=lower(trim(v_user.name)) and tp.active=true and tp.can_facilitator=true
           and lower(regexp_replace(trim(coalesce(tp.outlet,'')),'[^a-zA-Z0-9]','','g')) = lower(regexp_replace(trim(p_outlet),'[^a-zA-Z0-9]','','g'))
       ) then raise exception 'Outlet di luar kewenangan akun';
    end if;
  end if;
  return query
  select p.user_id,p.name,p.role,p.outlet,coalesce(p.is_management,false),
    exists(select 1 from public.team_permissions tp where tp.active=true and tp.can_hunter=true
      and lower(trim(tp.name))=lower(trim(p.name))
      and lower(regexp_replace(trim(coalesce(tp.outlet,'')),'[^a-zA-Z0-9]','','g'))=lower(regexp_replace(trim(coalesce(p.outlet,'')),'[^a-zA-Z0-9]','','g')))
  from public.team_profiles p
  where p.active=true and coalesce(p.is_management,false)=false
    and (v_outlet is null or lower(regexp_replace(trim(coalesce(p.outlet,'')),'[^a-zA-Z0-9]','','g'))=lower(regexp_replace(trim(v_outlet),'[^a-zA-Z0-9]','','g')))
  order by p.name;
end;
$function$;

create or replace function public.submit_inventory_receive_approval(p_stock_unit_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare
 v_stock public.stock_units%rowtype; v_me public.team_profiles%rowtype; v_approval uuid; v_product text; v_rec record;
 v_role text; v_partner text; v_is_reviewer boolean; v_internal_facilitator boolean:=false; v_receiver_admin boolean:=false;
begin
 select * into v_me from public.team_profiles where user_id=auth.uid() and active=true limit 1;
 if v_me.user_id is null then raise exception 'Profil pengguna tidak ditemukan'; end if;
 v_role:=upper(replace(coalesce(v_me.role,''),'_',' '));
 select * into v_stock from public.stock_units where id=p_stock_unit_id for update;
 if v_stock.id is null then raise exception 'Stock tidak ditemukan'; end if;
 v_partner:=upper(trim(coalesce(v_stock.partner_name,'')));
 v_internal_facilitator:=
   (v_role='FASILITATOR' and upper(coalesce(v_stock.source_type,''))='MANAGEMENT'
    and lower(trim(coalesce(v_stock.outlet,'')))=lower(trim(coalesce(v_me.outlet,''))))
   or (public.has_inventory_admin_access_for_outlet(v_stock.outlet)
    and upper(coalesce(v_stock.source_type,''))='MANAGEMENT'
    and lower(trim(coalesce(v_stock.outlet,'')))=lower(trim(coalesce(v_me.outlet,''))));
 if not v_internal_facilitator then
  if v_partner not in ('MAJESTY CELL','MAJESTY GADGET','MAJESTY STORE') then
   raise exception 'Partner stock harus Majesty Cell, Majesty Gadget, atau Majesty Store';
  end if;
  if upper(coalesce(v_stock.source_type,'')) not in ('STOCKIST','MAJESTY_CELL','MAJESTY_GADGET','MAJESTY_STORE') then
   raise exception 'Sumber stock harus Stockist';
  end if;
 end if;
 v_is_reviewer:=coalesce(v_me.is_management,false) or v_role in ('DIVISI','DEVELOPER','DEVELOPER APLIKASI')
   or public.has_additional_role(auth.uid(),'ADMIN '||v_partner);
 v_receiver_admin:=public.has_inventory_admin_access_for_outlet(v_stock.outlet);
 if not v_internal_facilitator and not v_is_reviewer and not v_receiver_admin then
  if v_role<>'MITRA STOCKIST' or upper(trim(coalesce(v_me.outlet,'')))<>v_partner then
   raise exception 'Anda tidak berwenang mengajukan barang untuk stockist ini';
  end if;
 end if;
 if not v_internal_facilitator and v_role='ADMIN FINANCE MAJESTY CELL' and v_partner<>'MAJESTY CELL' then
  raise exception 'Admin Finance Majesty Cell hanya dapat mengajukan stock dari Majesty Cell';
 end if;
 if v_stock.status not in ('READY','PENDING_APPROVAL') then raise exception 'Status stock tidak dapat diajukan: %',v_stock.status; end if;
 if exists(select 1 from public.inventory_receive_approvals a where a.stock_unit_id=v_stock.id and a.status='PENDING') then
  return jsonb_build_object('ok',true,'stock_unit_id',v_stock.id,'status','PENDING');
 end if;
 update public.stock_units set status='PENDING_APPROVAL',updated_at=now() where id=v_stock.id;
 insert into public.inventory_receive_approvals(stock_unit_id,requested_by,status)
 values(v_stock.id,auth.uid(),'PENDING') returning id into v_approval;
 select coalesce(pm.product,'Produk')||case when coalesce(pm.variant,'')<>'' then ' — '||pm.variant else '' end
 into v_product from public.product_master pm where pm.id=v_stock.product_id;
 for v_rec in
  select p.user_id from public.team_profiles p
  where p.active=true and p.user_id<>auth.uid() and (
   coalesce(p.is_management,false)=true
   or upper(replace(coalesce(p.role,''),'_',' ')) in ('DIVISI','DEVELOPER','DEVELOPER APLIKASI')
   or exists(select 1 from public.team_additional_roles ar where ar.user_id=p.user_id and ar.active=true
     and upper(replace(ar.role,'_',' ')) in ('ADMIN '||v_partner,'ADMIN STOCKIST '||v_partner,'ADMIN '||upper(trim(v_stock.outlet))))
   or (upper(replace(coalesce(p.role,''),'_',' '))='MITRA STOCKIST' and upper(trim(coalesce(p.outlet,'')))=v_partner)
  )
 loop
  insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id)
  values(v_rec.user_id,'INVENTORY_RECEIVE_APPROVAL','Persetujuan Barang Masuk',
   'Barang masuk '||coalesce(nullif(v_partner,''),'Management')||' untuk '||trim(v_stock.outlet)||' menunggu persetujuan: '||coalesce(v_product,'Produk')||
   '. Periksa IMEI, modal, harga jual dan outlet.',v_stock.id);
 end loop;
 return jsonb_build_object('ok',true,'stock_unit_id',v_stock.id,'approval_id',v_approval,'status','PENDING');
end;
$function$;

create or replace function public.review_inventory_receive(p_stock_unit_id uuid,p_action text,p_note text default null)
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare
 v_me public.team_profiles%rowtype; v_requester public.team_profiles%rowtype; v_a public.inventory_receive_approvals%rowtype; v_stock public.stock_units%rowtype;
 v_product text; v_me_role text; v_requester_role text; v_partner_role text; v_receiver_outlet text; v_me_outlet text; v_requester_outlet text;
 v_action text; v_management boolean:=false; v_requester_is_sender boolean:=false; v_requester_is_receiver boolean:=false;
 v_me_is_sender boolean:=false; v_me_is_receiver boolean:=false; v_partner_admin boolean:=false; v_cell_admin boolean:=false; v_cell_scope boolean:=false;
begin
 select * into v_me from public.team_profiles where user_id=auth.uid() and active=true limit 1;
 if v_me.user_id is null then raise exception 'User aktif tidak ditemukan'; end if;
 v_me_role:=upper(replace(coalesce(v_me.role,''),'_',' ')); v_me_outlet:=upper(trim(coalesce(v_me.outlet,'')));
 v_management:=coalesce(v_me.is_management,false) or v_me_role in ('DIVISI','DEVELOPER','DEVELOPER APLIKASI');
 v_action:=upper(trim(coalesce(p_action,'')));
 if v_action not in ('APPROVE','APPROVED','REJECT','REJECTED','CORRECT','CHANGES_REQUESTED') then raise exception 'Aksi tidak valid. Gunakan APPROVE, REJECT, atau CORRECT.'; end if;
 if v_action in ('REJECT','REJECTED','CORRECT','CHANGES_REQUESTED') and nullif(trim(coalesce(p_note,'')),'') is null then raise exception 'Catatan wajib diisi untuk penolakan atau permintaan koreksi.'; end if;
 select * into v_a from public.inventory_receive_approvals where stock_unit_id=p_stock_unit_id and status='PENDING' for update;
 if v_a.id is null then raise exception 'Approval Barang Masuk tidak ditemukan atau sudah diproses'; end if;
 select * into v_stock from public.stock_units where id=p_stock_unit_id;
 if v_stock.id is null then raise exception 'Data stock tidak ditemukan'; end if;
 select * into v_requester from public.team_profiles where user_id=v_a.requested_by and active=true limit 1;
 v_partner_role:=upper(trim(coalesce(v_stock.partner_name,''))); v_receiver_outlet:=upper(trim(coalesce(v_stock.outlet,'')));
 v_requester_role:=upper(replace(coalesce(v_requester.role,''),'_',' ')); v_requester_outlet:=upper(trim(coalesce(v_requester.outlet,'')));
 v_partner_admin:=public.has_additional_role(auth.uid(),'ADMIN '||v_partner_role)
   or public.has_additional_role(auth.uid(),'ADMIN STOCKIST '||v_partner_role)
   or exists(select 1 from public.stock_outlet_user_access x where x.user_id=auth.uid() and x.active=true and upper(trim(x.partner_name))=v_partner_role and x.can_approve_stock_in=true);
 v_cell_admin:=public.has_additional_role(auth.uid(),'ADMIN MAJESTY CELL') or public.has_additional_role(auth.uid(),'ADMIN STOCKIST MAJESTY CELL');
 v_cell_scope:=(v_partner_role='MAJESTY CELL' or v_receiver_outlet='MAJESTY CELL');
 v_requester_is_sender:=(v_partner_role<>'' and (v_requester_outlet=v_partner_role or v_requester_role in (v_partner_role,'STOCKIST '||v_partner_role,'MITRA '||v_partner_role))) or (v_requester_role='ADMIN FINANCE MAJESTY CELL' and v_partner_role='MAJESTY CELL');
 v_requester_is_receiver:=v_receiver_outlet<>'' and v_requester_outlet=v_receiver_outlet;
 v_me_is_sender:=(v_partner_role<>'' and (v_me_outlet=v_partner_role or v_me_role in (v_partner_role,'STOCKIST '||v_partner_role,'MITRA '||v_partner_role))) or (v_me_role='ADMIN FINANCE MAJESTY CELL' and v_partner_role='MAJESTY CELL') or (v_me_role='MITRA STOCKIST' and v_me_outlet=v_partner_role) or v_partner_admin;
 v_me_is_receiver:=v_receiver_outlet<>'' and (v_me_outlet=v_receiver_outlet or v_me_role=v_receiver_outlet or public.has_inventory_admin_access_for_outlet(v_receiver_outlet));
 if v_a.requested_by=auth.uid() then raise exception 'Penginput tidak boleh menyetujui barang masuknya sendiri'; end if;
 if not v_management and not (v_cell_admin and v_cell_scope) and not v_partner_admin
   and not ((v_requester_is_sender and v_me_is_receiver) or (v_requester_is_receiver and v_me_is_sender))
   and not (public.has_inventory_admin_access_for_outlet(v_receiver_outlet) and v_requester_is_receiver) then
   raise exception 'Persetujuan hanya dapat dilakukan Admin outlet sumber barang atau Admin outlet penerima yang bukan penginput, atau Management';
 end if;
 select coalesce(pm.product,'Produk')||case when coalesce(pm.variant,'')<>'' then ' — '||pm.variant else '' end into v_product
 from public.stock_units s left join public.product_master pm on pm.id=s.product_id where s.id=p_stock_unit_id;
 if v_action in ('APPROVE','APPROVED') then
  update public.inventory_receive_approvals set status='APPROVED',reviewed_by=auth.uid(),reviewed_at=now(),review_note=null,updated_at=now() where id=v_a.id;
  update public.stock_units set status='READY',updated_at=now() where id=p_stock_unit_id;
  insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note,source_type_snapshot)
  values(p_stock_unit_id,'RECEIVE_APPROVED','PENDING_APPROVAL','READY',auth.uid(),'Persetujuan barang masuk oleh Admin outlet sumber/penerima atau Management',v_stock.source_type);
  insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id)
  values(v_a.requested_by,'INVENTORY_RECEIVE_REVIEW','Barang Masuk Disetujui',coalesce(v_product,'Produk')||' disetujui dan masuk Stock READY.',p_stock_unit_id);
  return jsonb_build_object('ok',true,'status','APPROVED','stock_unit_id',p_stock_unit_id);
 elsif v_action in ('REJECT','REJECTED') then
  update public.inventory_receive_approvals set status='REJECTED',reviewed_by=auth.uid(),reviewed_at=now(),review_note=trim(p_note),updated_at=now() where id=v_a.id;
  insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id)
  values(v_a.requested_by,'INVENTORY_RECEIVE_REVIEW','Barang Masuk Ditolak',coalesce(v_product,'Produk')||' ditolak. Alasan: '||trim(p_note),p_stock_unit_id);
  return jsonb_build_object('ok',true,'status','REJECTED','stock_unit_id',p_stock_unit_id);
 else
  update public.inventory_receive_approvals set status='CHANGES_REQUESTED',reviewed_by=auth.uid(),reviewed_at=now(),review_note=trim(p_note),updated_at=now() where id=v_a.id;
  insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id)
  values(v_a.requested_by,'INVENTORY_RECEIVE_REVIEW','Barang Masuk Perlu Koreksi',coalesce(v_product,'Produk')||' perlu koreksi. Catatan: '||trim(p_note),p_stock_unit_id);
  return jsonb_build_object('ok',true,'status','CHANGES_REQUESTED','stock_unit_id',p_stock_unit_id);
 end if;
end;
$function$;
