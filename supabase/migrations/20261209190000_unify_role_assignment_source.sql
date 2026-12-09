begin;

-- All active role assignments are equal. team_profiles remains the identity
-- anchor for historical foreign keys, but its role column is not authoritative.
drop trigger if exists hm_sync_role_assignments_profile on public.team_profiles;
drop trigger if exists hm_sync_role_assignments_additional on public.team_additional_roles;

create or replace function public.hm_sync_user_role_assignments(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path=pg_catalog,public,pg_temp
as $$
begin
  -- Compatibility no-op: never rebuild canonical assignments from legacy fields.
  return;
end;
$$;

create or replace function public.hm_sync_role_assignments_trigger()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public,pg_temp
as $$
begin
  -- Compatibility no-op for any remaining legacy caller.
  if tg_op='DELETE' then return old; else return new; end if;
end;
$$;

-- Import active legacy roles only when an equivalent active canonical
-- assignment is absent. Keep the legacy table intact for audit/history.
with legacy as (
  select ar.user_id,
         upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')) as role,
         case
           when upper(regexp_replace(trim(ar.role),'[_-]+',' ','g'))='ADMIN STOCKIST ALL' then 'GLOBAL'
           when upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')) like 'ADMIN STOCKIST %' then 'STOCKIST'
           when upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')) like 'ADMIN %' then 'OUTLET'
           else coalesce(area.scope_type,inferred.scope_type,'GLOBAL')
         end as scope_type,
         case
           when upper(regexp_replace(trim(ar.role),'[_-]+',' ','g'))='ADMIN STOCKIST ALL' then 'ALL STOCKISTS'
           when upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')) like 'ADMIN STOCKIST %'
             then trim(substr(upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')),length('ADMIN STOCKIST ')+1))
           when upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')) like 'ADMIN %'
             then trim(substr(upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')),length('ADMIN ')+1))
           else coalesce(area.scope_value,inferred.scope_value,'GLOBAL')
         end as scope_value,
         case
           when upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')) like 'ADMIN %'
             then (select o.organization_id from public.outlets o
                   where o.active=true and lower(trim(coalesce(o.internal_label,o.name,'')))=
                     lower(trim(case
                       when upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')) like 'ADMIN STOCKIST %'
                         then trim(substr(upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')),length('ADMIN STOCKIST ')+1))
                       else trim(substr(upper(regexp_replace(trim(ar.role),'[_-]+',' ','g')),length('ADMIN ')+1))
                     end)) limit 1)
           else coalesce(area.organization_id,inferred.organization_id)
         end as organization_id
  from public.team_additional_roles ar
  join public.team_profiles tp on tp.user_id=ar.user_id and tp.active=true
  left join lateral (
    select a.scope_type,a.scope_value,a.organization_id
    from public.team_role_assignments a
    where a.user_id=ar.user_id and a.active=true and a.scope_type='AREA'
    order by a.created_at limit 1
  ) area on true
  left join lateral (
    select s.scope_type,s.scope_value,s.organization_id
    from public.hm_role_scope(tp.outlet) s
  ) inferred on true
  where ar.active=true
), normalized as (
  select * from legacy
  where scope_type in ('AREA','OUTLET','STOCKIST','GLOBAL')
    and nullif(trim(scope_value),'') is not null
)
insert into public.team_role_assignments
  (user_id,role,scope_type,scope_value,organization_id,source_type,active)
select n.user_id,n.role,n.scope_type,n.scope_value,n.organization_id,'UNIFIED',true
from normalized n
where not exists (
  select 1 from public.team_role_assignments a
  where a.user_id=n.user_id and a.active=true
    and upper(trim(a.role))=upper(trim(n.role))
    and a.scope_type=n.scope_type
    and lower(regexp_replace(trim(a.scope_value),'[^a-zA-Z0-9]','','g'))=
        lower(regexp_replace(trim(n.scope_value),'[^a-zA-Z0-9]','','g'))
)
on conflict do nothing;

-- Repair area assignments that were created without organization_id.
-- Area scope is required by scoped permission checks and dropdown eligibility.
update public.team_role_assignments
set organization_id=case
  when lower(trim(scope_value))='hello majesty jatim' then '0860761c-5b54-45c5-8b91-03db151b1a5c'::uuid
  when lower(trim(scope_value))='hello majesty bali' then '02f0487e-8e5f-40f2-ac2e-86c31895fade'::uuid
  else organization_id
end,
updated_at=now()
where active=true and scope_type='AREA' and organization_id is null
  and lower(trim(scope_value)) in ('hello majesty jatim','hello majesty bali');

create or replace view public.team_role_directory
with (security_invoker=true) as
select a.id as assignment_id,a.user_id,p.name,a.role,a.scope_type,
       a.scope_value,a.organization_id,a.active,p.active as profile_active
from public.team_role_assignments a
join public.team_profiles p on p.user_id=a.user_id
where a.active=true and p.active=true;

commit;
