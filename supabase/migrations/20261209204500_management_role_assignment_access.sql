create or replace function public.is_management()
returns boolean language sql stable security definer
set search_path=pg_catalog,public,pg_temp as $$
 select exists(select 1 from public.team_profiles p where p.user_id=auth.uid() and p.active=true
  and (p.is_management=true or public.has_active_role(p.user_id,'MANAGEMENT')
       or public.has_active_role(p.user_id,'BUSINESS LEADER')));
$$;

create or replace function public.set_team_role_status(p_user_id uuid,p_role text,p_enabled boolean,p_note text default null)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare v_role text:=upper(replace(trim(coalesce(p_role,'')),'_',' ')); v_updated integer:=0;
begin
 if auth.uid() is null or not public.is_management() then
  raise exception 'Hanya Management aktif yang dapat mengubah status role';
 end if;
 if p_user_id is null or v_role='' or p_enabled is null then
  raise exception 'User, role, dan status wajib diisi';
 end if;
 update public.team_role_assignments set active=p_enabled,updated_at=now()
 where user_id=p_user_id and upper(replace(trim(coalesce(role,'')),'_',' '))=v_role;
 get diagnostics v_updated=row_count;
 if v_updated=0 then raise exception 'Penugasan role tidak ditemukan'; end if;
 insert into public.team_role_status_audit(target_user_id,role,enabled,note)
 values(p_user_id,v_role,p_enabled,nullif(trim(p_note),''));
 return jsonb_build_object('success',true,'user_id',p_user_id,'role',v_role,'enabled',p_enabled,
  'updated_assignments',v_updated,'role_model','unified','primary_secondary_distinction',false,
  'history_and_attribution_preserved',true);
end;
$$;
