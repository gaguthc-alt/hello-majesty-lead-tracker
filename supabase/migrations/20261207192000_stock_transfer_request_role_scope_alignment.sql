create or replace function public.hm_request_stock_transfer(
  p_stock_unit_id uuid,
  p_to_outlet text,
  p_transfer_type text
) returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_profile public.team_profiles%rowtype;
  v_stock public.stock_units%rowtype;
  v_transfer uuid;
  v_no text;
  v_count integer := 0;
  v_destination text := trim(coalesce(p_to_outlet,''));
  v_type text := upper(trim(coalesce(p_transfer_type,'LOCATION_ONLY')));
  v_owner text;
  v_source_partner text;
  v_source_allowed boolean := false;
begin
  if v_user is null then raise exception 'Sesi pengguna tidak valid'; end if;
  select * into v_profile from public.team_profiles where user_id=v_user and active=true;
  if not found then raise exception 'Profil aktif tidak ditemukan'; end if;
  if v_type not in ('LOCATION_ONLY','OWNERSHIP_TRANSFER') then raise exception 'Jenis mutasi tidak valid'; end if;
  if v_destination='' then raise exception 'Tujuan mutasi wajib dipilih'; end if;

  select * into v_stock from public.stock_units where id=p_stock_unit_id for update;
  if not found or upper(trim(coalesce(v_stock.status,''))) <> 'READY' then
    raise exception 'Stok tidak ditemukan atau bukan READY';
  end if;
  if upper(trim(v_destination))=upper(trim(coalesce(v_stock.outlet,''))) then
    raise exception 'Tujuan mutasi harus berbeda dari lokasi asal';
  end if;
  if v_destination not in ('Central Stock','Majesty Plaza iPhone','Majesty Refill Phone','Majesty Space','Majesty Cell','Majesty Gadget','Majesty Store') then
    raise exception 'Lokasi tujuan tidak terdaftar';
  end if;

  if upper(v_destination)='CENTRAL STOCK' or upper(trim(coalesce(v_stock.outlet,'')))='CENTRAL STOCK' then
    if not coalesce(v_profile.is_management,false) then
      raise exception 'Mutasi yang melibatkan Central Stock hanya dapat dilakukan Management';
    end if;
  end if;

  if not coalesce(v_profile.is_management,false) then
    v_source_partner := coalesce(nullif(trim(v_stock.partner_name),''),nullif(trim(v_stock.supplier),''));
    v_source_allowed :=
      public.has_inventory_admin_access_for_outlet(v_stock.outlet)
      or (
        upper(trim(coalesce(v_stock.source_type,''))) in ('STOCKIST','MAJESTY_CELL','MAJESTY_GADGET','MAJESTY_STORE')
        and v_source_partner is not null
        and public.has_inventory_admin_access_for_outlet(v_source_partner)
      );
    if not v_source_allowed then
      raise exception 'Pengajuan hanya dapat dilakukan Admin yang memiliki scope pada lokasi sumber stok';
    end if;
    if v_type='OWNERSHIP_TRANSFER' then
      raise exception 'Pengalihan kepemilikan hanya dapat diajukan Management';
    end if;
  end if;

  v_owner := coalesce(
    nullif(trim(v_stock.ownership_entity),''),
    case when upper(coalesce(v_stock.source_type,'')) in ('STOCKIST','MAJESTY_CELL','MAJESTY_GADGET','MAJESTY_STORE')
      then coalesce(nullif(trim(v_stock.partner_name),''),nullif(trim(v_stock.supplier),''))
      else nullif(trim(v_stock.outlet),'') end,
    'Management'
  );

  insert into public.stock_transfers(
    from_outlet,to_outlet,status,requested_by,requested_at,notes,
    transfer_type,ownership_from,ownership_to
  )
  values(
    v_stock.outlet,v_destination,'PENDING_APPROVAL',v_user,now(),
    case when v_type='OWNERSHIP_TRANSFER'
      then 'Pengalihan kepemilikan: '||v_owner||' → '||v_destination||' • Settlement modal diverifikasi saat persetujuan.'
      else 'Pindah lokasi saja • Kepemilikan tetap '||v_owner end,
    v_type,
    case when v_type='OWNERSHIP_TRANSFER' then v_owner else null end,
    case when v_type='OWNERSHIP_TRANSFER' then v_destination else null end
  )
  returning id,transfer_no into v_transfer,v_no;

  insert into public.stock_transfer_items(transfer_id,stock_unit_id) values(v_transfer,p_stock_unit_id);
  update public.stock_units set status='PENDING_APPROVAL',updated_at=now() where id=p_stock_unit_id;
  insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note)
  values(p_stock_unit_id,'TRANSFER_REQUEST','READY','PENDING_APPROVAL',v_user,
    'Permintaan '||case when v_type='OWNERSHIP_TRANSFER' then 'pengalihan kepemilikan' else 'pindah lokasi' end||' ke '||v_destination);

  insert into public.app_notifications(recipient_user_id,notification_type,title,message,reference_id,created_at)
  select distinct tra.user_id,'STOCK_TRANSFER_APPROVAL','📦 Persetujuan Mutasi Stok',
    v_no||' • '||v_stock.outlet||' → '||v_destination||' • '||
      case when v_type='OWNERSHIP_TRANSFER' then 'PENGALIHAN KEPEMILIKAN' else 'PINDAH LOKASI' end,
    v_transfer,now()
  from public.team_role_assignments tra
  join public.team_profiles tp on tp.user_id=tra.user_id and tp.active=true
  where tra.active=true and tra.user_id<>v_user
    and (
      coalesce(tp.is_management,false)
      or (
        upper(replace(trim(coalesce(tra.role,'')),'_',' ')) like 'ADMIN %'
        and (
          (tra.scope_type='OUTLET' and upper(trim(tra.scope_value))=upper(v_destination))
          or (tra.scope_type='STOCKIST' and upper(trim(tra.scope_value))=upper(v_destination))
          or (tra.scope_type='GLOBAL' and upper(trim(tra.scope_value))='ADMIN STOCKIST ALL')
        )
      )
    );
  get diagnostics v_count = row_count;

  return jsonb_build_object('ok',true,'transfer_id',v_transfer,'transfer_no',v_no,
    'status','PENDING_APPROVAL','transfer_type',v_type,
    'ownership_from',case when v_type='OWNERSHIP_TRANSFER' then v_owner end,
    'ownership_to',case when v_type='OWNERSHIP_TRANSFER' then v_destination end,
    'notified_in_app',v_count);
end
$function$;

revoke execute on function public.hm_request_stock_transfer(uuid,text,text) from public, anon;
grant execute on function public.hm_request_stock_transfer(uuid,text,text) to authenticated;
