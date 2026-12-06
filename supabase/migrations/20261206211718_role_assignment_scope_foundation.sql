create table if not exists public.team_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  scope_type text not null check (scope_type in ('AREA','OUTLET','STOCKIST','GLOBAL')),
  scope_value text not null,
  organization_id uuid null references public.operating_organizations(id),
  source_type text not null check (source_type in ('PRIMARY','ADDITIONAL')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists team_role_assignments_unique_active on public.team_role_assignments(user_id, upper(trim(role)), scope_type, lower(trim(scope_value))) where active=true;
create index if not exists team_role_assignments_scope_idx on public.team_role_assignments(user_id, scope_type, lower(trim(scope_value))) where active=true;
alter table public.team_role_assignments enable row level security;
drop policy if exists team_role_assignments_self_or_management_read on public.team_role_assignments;
create policy team_role_assignments_self_or_management_read on public.team_role_assignments for select to authenticated using (user_id=auth.uid() or public.is_management());
create or replace function public.hm_role_scope(p_outlet text)
returns table(scope_type text, scope_value text, organization_id uuid)
language sql stable security definer set search_path=pg_catalog,public,pg_temp
as $$
 select case when lower(regexp_replace(trim(coalesce(p_outlet,'')),'[^a-zA-Z0-9]','','g')) in ('hellomajestyjatim','hellomajestybali') then 'AREA' else 'OUTLET' end,
 coalesce(nullif(trim(p_outlet),''),'GLOBAL'),
 case when lower(regexp_replace(trim(coalesce(p_outlet,'')),'[^a-zA-Z0-9]','','g'))='hellomajestyjatim' then '0860761c-5b54-45c5-8b91-03db151b1a5c'::uuid
 when lower(regexp_replace(trim(coalesce(p_outlet,'')),'[^a-zA-Z0-9]','','g'))='hellomajestybali' then '02f0487e-8e5f-40f2-ac2e-86c31895fade'::uuid
 else (select o.organization_id from public.outlets o where o.active=true and lower(trim(coalesce(o.internal_label,o.name,'')))=lower(trim(coalesce(p_outlet,''))) limit 1) end;
$$;
create or replace function public.hm_sync_user_role_assignments(p_user_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_profile public.team_profiles%rowtype; v_role text; v_scope_type text; v_scope_value text; v_org uuid; v_add record;
begin
 select * into v_profile from public.team_profiles where user_id=p_user_id and active=true limit 1;
 update public.team_role_assignments set active=false,updated_at=now() where user_id=p_user_id and active=true;
 if v_profile.user_id is null then return; end if;
 select s.scope_type,s.scope_value,s.organization_id into v_scope_type,v_scope_value,v_org from public.hm_role_scope(v_profile.outlet) s;
 if nullif(trim(coalesce(v_profile.role,'')),'') is not null then
  insert into public.team_role_assignments(user_id,role,scope_type,scope_value,organization_id,source_type,active)
  values(p_user_id,upper(replace(trim(v_profile.role),'_',' ')),v_scope_type,v_scope_value,v_org,'PRIMARY',true) on conflict do nothing;
 end if;
 for v_add in select upper(replace(trim(ar.role),'_',' ')) role from public.team_additional_roles ar where ar.user_id=p_user_id and ar.active=true loop
  v_role:=v_add.role;
  if v_role='ADMIN STOCKIST ALL' then v_scope_type:='GLOBAL'; v_scope_value:='ALL STOCKISTS'; v_org:=null;
  elsif v_role like 'ADMIN STOCKIST %' then v_scope_type:='STOCKIST'; v_scope_value:=trim(substr(v_role,length('ADMIN STOCKIST ')+1)); v_org:=null;
  elsif v_role like 'ADMIN %' then
   v_scope_type:='OUTLET'; v_scope_value:=trim(substr(v_role,length('ADMIN ')+1));
   select o.organization_id into v_org from public.outlets o where o.active=true and lower(trim(coalesce(o.internal_label,o.name,'')))=lower(trim(v_scope_value)) limit 1;
  else
   select s.scope_type,s.scope_value,s.organization_id into v_scope_type,v_scope_value,v_org from public.hm_role_scope(v_profile.outlet) s;
  end if;
  insert into public.team_role_assignments(user_id,role,scope_type,scope_value,organization_id,source_type,active)
  values(p_user_id,v_role,v_scope_type,v_scope_value,v_org,'ADDITIONAL',true) on conflict do nothing;
 end loop;
end; $$;
create or replace function public.hm_sync_role_assignments_trigger()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 perform public.hm_sync_user_role_assignments(coalesce(new.user_id,old.user_id));
 if tg_op='DELETE' then return old; else return new; end if;
end; $$;
drop trigger if exists hm_sync_role_assignments_profile on public.team_profiles;
create trigger hm_sync_role_assignments_profile after insert or update of role,outlet,active on public.team_profiles for each row execute function public.hm_sync_role_assignments_trigger();
drop trigger if exists hm_sync_role_assignments_additional on public.team_additional_roles;
create trigger hm_sync_role_assignments_additional after insert or update or delete on public.team_additional_roles for each row execute function public.hm_sync_role_assignments_trigger();
do $$ declare r record; begin for r in select user_id from public.team_profiles where active=true loop perform public.hm_sync_user_role_assignments(r.user_id); end loop; end $$;
create or replace function public.has_role_assignment(p_role text,p_scope_type text,p_scope_value text)
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select exists(select 1 from public.team_role_assignments a where a.user_id=auth.uid() and a.active=true and upper(trim(a.role))=upper(trim(coalesce(p_role,''))) and upper(a.scope_type)=upper(trim(coalesce(p_scope_type,''))) and lower(regexp_replace(trim(a.scope_value),'[^a-zA-Z0-9]','','g'))=lower(regexp_replace(trim(coalesce(p_scope_value,'')),'[^a-zA-Z0-9]','','g')));
$$;