create or replace function public.set_team_role_assignment(
 p_user_id uuid,p_role text,p_scope_type text,p_scope_value text,
 p_organization_id uuid default null,p_enabled boolean default true,p_note text default null
)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare
 v_role text:=upper(replace(trim(coalesce(p_role,'')),'_',' '));
 v_scope text:=upper(trim(coalesce(p_scope_type,'')));
 v_value text:=trim(coalesce(p_scope_value,''));
 v_id uuid;
 v_created boolean:=false;
begin
 if auth.uid() is null or not public.hm_is_management_user(auth.uid()) then
  raise exception 'Hanya Management global yang dapat mengelola penugasan role';
 end if;
 if p_user_id is null or v_role='' or p_enabled is null then
  raise exception 'User, role, scope, dan status wajib diisi';
 end if;
 if not exists(select 1 from public.team_profiles p where p.user_id=p_user_id and p.active=true) then
  raise exception 'Anggota tim tidak ditemukan atau tidak aktif';
 end if;
 if v_scope not in ('AREA','OUTLET','STOCKIST','GLOBAL') or v_value='' then
  raise exception 'Scope role tidak valid';
 end if;
 if v_role in ('MANAGEMENT','BUSINESS LEADER','DEVELOPER','DEVELOPER APLIKASI') and v_scope<>'GLOBAL' then
  raise exception 'Role Management/Business Leader/Developer harus menggunakan scope GLOBAL';
 end if;
 if v_scope='GLOBAL' and v_value not in ('GLOBAL','ALL') then
  raise exception 'Scope GLOBAL harus bernilai GLOBAL atau ALL';
 end if;
 if v_scope='AREA' and (p_organization_id is null or not exists(
   select 1 from public.outlets o where o.active=true and o.organization_id=p_organization_id
 )) then raise exception 'Scope AREA harus terhubung ke organization_id aktif'; end if;
 if v_scope='OUTLET' and not exists(
   select 1 from public.outlets o where o.active=true
    and lower(regexp_replace(trim(coalesce(o.internal_label,o.name,'')),'[^a-zA-Z0-9]','','g'))=
        lower(regexp_replace(v_value,'[^a-zA-Z0-9]','','g'))
 ) then raise exception 'Outlet role tidak ditemukan'; end if;
 if v_scope='STOCKIST' and not exists(
   select 1 from public.business_units b where b.operational_status='ACTIVE' and b.can_supply=true
    and lower(trim(b.name))=lower(v_value)
 ) then raise exception 'Stockist role tidak memiliki kapabilitas pemasok aktif'; end if;

 select a.id into v_id from public.team_role_assignments a
 where a.user_id=p_user_id
  and upper(replace(trim(coalesce(a.role,'')),'_',' '))=v_role
  and a.scope_type=v_scope
  and lower(trim(a.scope_value))=lower(v_value)
 order by a.active desc,a.created_at desc limit 1 for update;

 if v_id is null then
  if not p_enabled then raise exception 'Penugasan role tidak ditemukan'; end if;
  insert into public.team_role_assignments(user_id,role,scope_type,scope_value,organization_id,source_type,active)
  values(p_user_id,v_role,v_scope,v_value,p_organization_id,'UNIFIED',true)
  returning id into v_id;
  v_created:=true;
 else
  update public.team_role_assignments
   set active=p_enabled,organization_id=coalesce(p_organization_id,organization_id),
       source_type='UNIFIED',updated_at=now()
  where id=v_id;
 end if;

 insert into public.team_role_status_audit(target_user_id,role,enabled,note)
 values(p_user_id,v_role,p_enabled,nullif(trim(p_note),''));

 return jsonb_build_object('success',true,'assignment_id',v_id,'user_id',p_user_id,
  'role',v_role,'scope_type',v_scope,'scope_value',v_value,'enabled',p_enabled,
  'created',v_created,'primary_secondary_distinction',false,'history_and_attribution_preserved',true);
end;
$$;
