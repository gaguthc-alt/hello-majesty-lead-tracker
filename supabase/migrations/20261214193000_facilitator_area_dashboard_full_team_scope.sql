-- Facilitator AREA scope must expose all team performance for the assigned area.
-- Creator QC/attribution assignments remain separate and do not narrow the facilitator team dashboard.
create or replace function public.team_lead_performance_report_by_outlet_scoped(p_start timestamptz,p_end timestamptz)
returns table(employee_name text,outlet text,claim_cs bigint,handover bigint,claim_sales bigint,cs_closing bigint,sales_closing bigint)
language plpgsql security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
#variable_conflict use_column
declare
 v_uid uuid:=auth.uid(); v_name text; v_management boolean:=false;
 v_is_creator boolean:=false; v_is_facilitator boolean:=false;
 v_creator_names text[]:=array[]::text[];
begin
 if v_uid is null or p_start is null or p_end is null or p_start>=p_end then raise exception 'Permintaan tidak valid'; end if;
 select tp.name,coalesce(tp.is_management,false) into v_name,v_management
 from public.team_profiles tp where tp.user_id=v_uid and tp.active=true limit 1;
 if not found then raise exception 'Profil aktif tidak ditemukan'; end if;
 v_management:=v_management or public.hm_has_any_active_role(v_uid,array['MANAGEMENT','BUSINESS LEADER','DEVELOPER','DEVELOPER APLIKASI','DIVISI']);
 if v_management then
  return query select r.employee_name,r.outlet,r.claim_cs,r.handover,r.claim_sales,r.cs_closing,r.sales_closing
   from public.team_lead_performance_report_by_outlet(p_start,p_end) r;
  return;
 end if;
 v_is_creator:=public.has_active_role(v_uid,'CONTENT CREATOR');
 v_is_facilitator:=public.has_active_role(v_uid,'FASILITATOR');
 if v_is_facilitator and exists(
  select 1 from public.team_role_assignments a
  join public.operating_organizations oo on oo.id=a.organization_id and oo.active=true
  where a.user_id=v_uid and a.active=true and upper(trim(a.scope_type))='AREA'
   and upper(replace(trim(a.role),'_',' '))='FASILITATOR'
 ) then
  return query
  select r.employee_name::text,oo.name::text,
   sum(r.claim_cs)::bigint,sum(r.handover)::bigint,sum(r.claim_sales)::bigint,
   sum(r.cs_closing)::bigint,sum(r.sales_closing)::bigint
  from public.team_lead_performance_report_by_outlet(p_start,p_end) r
  join public.outlets o on o.active=true
   and lower(trim(coalesce(o.internal_label,o.name,'')))=lower(trim(coalesce(r.outlet,'')))
  join public.operating_organizations oo on oo.id=o.organization_id and oo.active=true
  where exists(select 1 from public.team_role_assignments a
   where a.user_id=v_uid and a.active=true and upper(trim(a.scope_type))='AREA'
    and upper(replace(trim(a.role),'_',' '))='FASILITATOR' and a.organization_id=oo.id)
  group by r.employee_name,oo.name;
  return;
 end if;
 if v_is_creator then
  select coalesce(array_agg(distinct trim(tp.name)),array[]::text[]) into v_creator_names
  from public.team_profiles tp where tp.user_id=v_uid and tp.active=true;
 elsif v_is_facilitator then
  select coalesce(array_agg(distinct trim(a.content_creator_name)),array[]::text[]) into v_creator_names
  from public.content_creator_facilitator_assignments a
  where a.facilitator_user_id=v_uid and a.active=true;
 end if;
 if (v_is_creator or v_is_facilitator) and coalesce(array_length(v_creator_names,1),0)>0 then
  return query
  with scoped as (
   select l.* from public.leads l where l.created_at>=p_start and l.created_at<p_end
    and (lower(trim(coalesce(l.content_creator,'')))=any(select lower(trim(x)) from unnest(v_creator_names) x)
      or l.content_creator_user_id=v_uid)
  ), people as (
   select s.cs_claimed_by as name,s.outlet from scoped s where nullif(trim(s.cs_claimed_by),'') is not null
   union select e.employee_name,s.outlet from public.lead_events e join scoped s on s.lead_id=e.lead_id
    where e.event_at>=p_start and e.event_at<p_end and e.event_type='CS_HANDOVER'
   union select s.sales_claimed_by,s.outlet from scoped s where nullif(trim(s.sales_claimed_by),'') is not null
   union select st.cs_closing,st.outlet from public.sales_transactions st join scoped s on s.lead_id=st.lead_id::text
    where st.sold_at>=p_start and st.sold_at<p_end and not coalesce(st.is_cancelled,false) and nullif(trim(st.cs_closing),'') is not null
   union select st.sales_closing,st.outlet from public.sales_transactions st join scoped s on s.lead_id=st.lead_id::text
    where st.sold_at>=p_start and st.sold_at<p_end and not coalesce(st.is_cancelled,false) and nullif(trim(st.sales_closing),'') is not null
  )
  select p.name::text,p.outlet::text,
   (select count(*) from scoped s where s.claimed_at>=p_start and s.claimed_at<p_end and lower(trim(coalesce(s.cs_claimed_by,'')))=lower(trim(p.name)))::bigint,
   (select count(distinct e.lead_id) from public.lead_events e join scoped s on s.lead_id=e.lead_id where e.event_type='CS_HANDOVER' and e.event_at>=p_start and e.event_at<p_end and lower(trim(e.employee_name))=lower(trim(p.name)))::bigint,
   (select count(*) from scoped s where s.sales_claimed_at>=p_start and s.sales_claimed_at<p_end and lower(trim(coalesce(s.sales_claimed_by,'')))=lower(trim(p.name)))::bigint,
   (select count(*) from public.sales_transactions st join scoped s on s.lead_id=st.lead_id::text where st.sold_at>=p_start and st.sold_at<p_end and not coalesce(st.is_cancelled,false) and lower(trim(coalesce(st.cs_closing,'')))=lower(trim(p.name)))::bigint,
   (select count(*) from public.sales_transactions st join scoped s on s.lead_id=st.lead_id::text where st.sold_at>=p_start and st.sold_at<p_end and not coalesce(st.is_cancelled,false) and lower(trim(coalesce(st.sales_closing,'')))=lower(trim(p.name)))::bigint
  from people p where nullif(trim(p.name),'') is not null group by p.name,p.outlet;
  return;
 end if;
 return query select r.employee_name,r.outlet,r.claim_cs,r.handover,r.claim_sales,r.cs_closing,r.sales_closing
  from public.team_lead_performance_report_by_outlet(p_start,p_end) r
  where lower(trim(coalesce(r.employee_name,'')))=lower(trim(v_name));
end;
$function$;
