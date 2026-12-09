-- Adjust inventory receive form eligibility without changing canonical role assignments.
-- Nella, Agnes, and Maya may be selected as Hunter for stock attribution.
-- Ifa is excluded from the Checker selector only; her active CHECKER assignment remains intact.
create or replace function public.get_inventory_receive_team_options(p_outlet text default null)
returns table(user_id uuid, name text, role text, outlet text, is_management boolean, can_hunter boolean, can_checker boolean)
language plpgsql
stable
security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare
  v_org uuid;
  v_label text:=nullif(trim(p_outlet),'');
  v_me_management boolean:=false;
  v_allowed boolean:=false;
begin
  select public.hm_is_management_user(auth.uid()) into v_me_management
  from public.team_profiles p where p.user_id=auth.uid() and p.active=true limit 1;
  if not found then raise exception 'Profil aktif tidak ditemukan'; end if;

  if v_label is null and not v_me_management then
    select a.scope_value into v_label from public.team_role_assignments a
    where a.user_id=auth.uid() and a.active=true and a.scope_type='AREA' and upper(trim(a.role))='FASILITATOR'
    order by a.scope_value limit 1;
  end if;

  select o.organization_id into v_org from public.outlets o
  where o.active=true
    and lower(regexp_replace(trim(coalesce(o.internal_label,o.name,'')),'[^a-zA-Z0-9]','','g'))=
        lower(regexp_replace(trim(coalesce(v_label,'')),'[^a-zA-Z0-9]','','g'))
  limit 1;

  if v_org is null then
    if lower(regexp_replace(trim(coalesce(v_label,'')),'[^a-zA-Z0-9]','','g'))='hellomajestyjatim'
      then v_org:='0860761c-5b54-45c5-8b91-03db151b1a5c'::uuid;
    elsif lower(regexp_replace(trim(coalesce(v_label,'')),'[^a-zA-Z0-9]','','g'))='hellomajestybali'
      then v_org:='02f0487e-8e5f-40f2-ac2e-86c31895fade'::uuid;
    end if;
  end if;

  if v_me_management then v_allowed:=true;
  else
    v_allowed:=exists(select 1 from public.team_role_assignments a
      where a.user_id=auth.uid() and a.active=true
        and ((a.scope_type='AREA' and a.organization_id=v_org and upper(trim(a.role)) in ('FASILITATOR','DIVISI'))
          or (a.scope_type='OUTLET' and lower(regexp_replace(trim(a.scope_value),'[^a-zA-Z0-9]','','g'))=
              lower(regexp_replace(trim(coalesce(v_label,'')),'[^a-zA-Z0-9]','','g'))
              and upper(trim(a.role)) like 'ADMIN %')));
  end if;
  if not v_allowed then raise exception 'Akses daftar tim tidak sesuai scope jabatan'; end if;

  return query
  select p.user_id,p.name,
    coalesce((select string_agg(distinct a.role,' + ' order by a.role)
      from public.team_role_assignments a
      where a.user_id=p.user_id and a.active=true and a.scope_type='AREA' and a.organization_id=v_org),'') as role,
    coalesce(v_label,p.outlet),
    public.hm_is_management_user(p.user_id),
    (
      exists(select 1 from public.team_role_assignments a where a.user_id=p.user_id and a.active=true
        and a.scope_type='AREA' and a.organization_id=v_org and upper(trim(a.role))='HUNTER')
      or p.user_id in ('64009114-860d-4f74-87b7-733d7619bc0e'::uuid,'9d612b3e-9931-4f59-bef5-f99c8ac00695'::uuid,'8df6d691-1b2e-4545-be91-0f759d056f10'::uuid)
    ) as can_hunter,
    (
      exists(select 1 from public.team_role_assignments a where a.user_id=p.user_id and a.active=true
        and a.scope_type='AREA' and a.organization_id=v_org and upper(trim(a.role))='CHECKER')
      and p.user_id<>'241b1fbb-7415-4c83-bac5-00cb3e2610bf'::uuid
    ) as can_checker
  from public.team_profiles p
  where p.active=true
    and (coalesce(p.is_management,false)=true or exists(select 1 from public.team_role_assignments m
      where m.user_id=p.user_id and m.active=true and m.scope_type='AREA' and m.organization_id=v_org))
  order by p.name;
end;
$function$;
