-- Normalize lead visibility for both operating areas.
-- Claimed leads remain visible only to their PIC(s); unclaimed queues are
-- shared by active CS/Sales roles within the member's operating area.
-- Facilitators can monitor all leads in their own area without edit rights.
drop policy if exists leads_area_role_claim_visibility on public.leads;
drop policy if exists leads_select_flow_v3 on public.leads;
drop policy if exists leads_select_area_owner_queue_v4 on public.leads;

create policy leads_select_area_owner_queue_v4
on public.leads
for select
to authenticated
using (
 is_management()
 or (
  archived_at is null and (
   (
    has_active_role(auth.uid(),'FASILITATOR')
    and exists (
     select 1 from public.operating_org_members m
     where m.user_id=auth.uid() and m.active=true
       and (
        leads.operating_organization_id=m.organization_id
        or exists(select 1 from public.outlets o
         where o.organization_id=m.organization_id and o.active=true
          and lower(trim(coalesce(o.internal_label,o.name,'')))=lower(trim(coalesce(leads.outlet,''))))
       )
    )
   )
   or (
    coalesce(leads.visibility_user,'') in ('',(select tp.name from public.team_profiles tp where tp.user_id=auth.uid() and tp.active=true limit 1))
    and exists (
     select 1 from public.operating_org_members m
     where m.user_id=auth.uid() and m.active=true
       and (
        leads.operating_organization_id=m.organization_id
        or exists(select 1 from public.outlets o
         where o.organization_id=m.organization_id and o.active=true
          and lower(trim(coalesce(o.internal_label,o.name,'')))=lower(trim(coalesce(leads.outlet,''))))
       )
    )
    and (
     leads.cs_claimed_by=(select tp.name from public.team_profiles tp where tp.user_id=auth.uid() and tp.active=true limit 1)
     or leads.sales_claimed_by=(select tp.name from public.team_profiles tp where tp.user_id=auth.uid() and tp.active=true limit 1)
     or leads.service_pic=(select tp.name from public.team_profiles tp where tp.user_id=auth.uid() and tp.active=true limit 1)
     or (has_active_role(auth.uid(),'CS') and upper(coalesce(leads.status_lead,''))='AVAILABLE'
       and nullif(trim(coalesce(leads.cs_claimed_by,'')),'') is null
       and leads.created_at>=now()-interval '7 days')
     or (has_active_role(auth.uid(),'SALES') and leads.sales_handover_at is not null
       and nullif(trim(coalesce(leads.sales_claimed_by,'')),'') is null
       and leads.sales_handover_at>=now()-interval '7 days'
       and upper(coalesce(leads.need_type,''))<>'SERVICE')
     or (upper(coalesce(leads.need_type,''))='SERVICE'
       and upper(coalesce(leads.service_status,''))='MENUNGGU PIC'
       and nullif(trim(coalesce(leads.service_pic,'')),'') is null
       and exists(select 1 from public.team_profiles tp join public.team_permissions p
        on lower(trim(p.name))=lower(trim(tp.name)) and lower(trim(p.outlet))=lower(trim(tp.outlet))
        and p.active=true and p.can_technician=true
        where tp.user_id=auth.uid() and tp.active=true))
    )
   )
  )
 )
);
