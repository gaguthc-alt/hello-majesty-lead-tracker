-- Enforce operating-area membership as the only lead scope.
-- Outlet is a stock/transaction location and must not grant lead visibility.
drop policy if exists leads_select_area_owner_queue_v4 on public.leads;
create policy leads_select_area_owner_queue_v4
on public.leads for select to authenticated
using (
 public.is_management()
 or (
  archived_at is null
  and exists (
   select 1 from public.operating_org_members m
   where m.user_id=auth.uid() and m.active=true
     and leads.operating_organization_id=m.organization_id
  )
  and (
   has_active_role(auth.uid(),'FASILITATOR')
   or (
    coalesce(leads.visibility_user,'') in (
      '',
      (select tp.name from public.team_profiles tp where tp.user_id=auth.uid() and tp.active=true limit 1)
    )
    and (
     leads.cs_claimed_by=(select tp.name from public.team_profiles tp where tp.user_id=auth.uid() and tp.active=true limit 1)
     or leads.sales_claimed_by=(select tp.name from public.team_profiles tp where tp.user_id=auth.uid() and tp.active=true limit 1)
     or leads.service_pic=(select tp.name from public.team_profiles tp where tp.user_id=auth.uid() and tp.active=true limit 1)
     or (public.has_active_role(auth.uid(),'CS')
       and upper(coalesce(leads.status_lead,''))='AVAILABLE'
       and nullif(trim(coalesce(leads.cs_claimed_by,'')),'') is null
       and leads.created_at>=now()-interval '7 days')
     or (public.has_active_role(auth.uid(),'SALES')
       and leads.sales_handover_at is not null
       and nullif(trim(coalesce(leads.sales_claimed_by,'')),'') is null
       and leads.sales_handover_at>=now()-interval '7 days'
       and upper(coalesce(leads.need_type,''))<>'SERVICE')
     or (upper(coalesce(leads.need_type,''))='SERVICE'
       and upper(coalesce(leads.service_status,''))='MENUNGGU PIC'
       and nullif(trim(coalesce(leads.service_pic,'')),'') is null
       and exists(select 1 from public.team_profiles tp
        join public.team_permissions p on lower(trim(p.name))=lower(trim(tp.name))
        where tp.user_id=auth.uid() and tp.active=true
          and p.active=true and p.can_technician=true))
    )
   )
  )
 )
);

create or replace function public.update_lead(p_lead_id text,p_data jsonb)
returns public.leads
language plpgsql
set search_path to 'public'
as $function$
declare
 v_uid uuid:=auth.uid();
 v_profile public.team_profiles%rowtype;
 v_lead public.leads%rowtype;
 v_is_owner boolean:=false;
 v_requested_status text;
begin
 if v_uid is null then raise exception 'Not authenticated'; end if;
 select * into v_profile from public.team_profiles where user_id=v_uid and active=true limit 1;
 if v_profile.user_id is null then raise exception 'Active team profile not found'; end if;
 select * into v_lead from public.leads
 where lead_id=p_lead_id
   and (
    v_profile.is_management
    or exists(select 1 from public.operating_org_members m
      where m.user_id=v_uid and m.active=true
        and m.organization_id=public.leads.operating_organization_id)
   )
 for update;
 if v_lead.id is null then raise exception 'Lead not found or outside your operating area'; end if;
 v_is_owner:=v_profile.is_management
   or v_lead.cs_claimed_by=v_profile.name
   or v_lead.sales_claimed_by=v_profile.name
   or v_lead.service_pic=v_profile.name;
 if not v_is_owner then raise exception 'You do not own this lead'; end if;
 v_requested_status:=nullif(trim(p_data->>'status_lead'),'');
 if not v_profile.is_management and v_requested_status is not null then
   raise exception 'Only management can change status manually';
 end if;
 if v_profile.is_management and v_requested_status='AVAILABLE' then
  update public.leads set
   customer=coalesce(p_data->>'customer',customer),
   whatsapp=coalesce(p_data->>'whatsapp',whatsapp),
   product=coalesce(p_data->>'product',product),
   need=coalesce(p_data->>'need',need),
   need_type=coalesce(p_data->>'need_type',need_type),
   initial_data=case when p_data ? 'initial_data' then coalesce(initial_data,'{}'::jsonb)||coalesce(p_data->'initial_data','{}'::jsonb) else initial_data end,
   budget=coalesce(p_data->>'budget',budget),
   timeline=coalesce(p_data->>'timeline',timeline),
   preference=coalesce(p_data->>'preference',preference),
   objection=coalesce(p_data->>'objection',objection),
   next_action=coalesce(p_data->>'next_action',next_action),
   follow_up_date=case when p_data ? 'follow_up_date' then nullif(p_data->>'follow_up_date','')::date else follow_up_date end,
   hasil=coalesce(p_data->>'hasil',hasil),
   catatan=coalesce(p_data->>'catatan',catatan),
   status_lead='AVAILABLE',
   cs=null,cs_claimed_by=null,claimed_at=null,sales_pic=null,sales_claimed_by=null,sales_claimed_at=null
  where id=v_lead.id returning * into v_lead;
  return v_lead;
 end if;
 update public.leads set
  customer=coalesce(p_data->>'customer',customer),
  whatsapp=coalesce(p_data->>'whatsapp',whatsapp),
  product=coalesce(p_data->>'product',product),
  need=coalesce(p_data->>'need',need),
  need_type=coalesce(p_data->>'need_type',need_type),
  initial_data=case when p_data ? 'initial_data' then coalesce(initial_data,'{}'::jsonb)||coalesce(p_data->'initial_data','{}'::jsonb) else initial_data end,
  budget=coalesce(p_data->>'budget',budget),
  timeline=coalesce(p_data->>'timeline',timeline),
  preference=coalesce(p_data->>'preference',preference),
  objection=coalesce(p_data->>'objection',objection),
  next_action=coalesce(p_data->>'next_action',next_action),
  follow_up_date=case when p_data ? 'follow_up_date' then nullif(p_data->>'follow_up_date','')::date else follow_up_date end,
  hasil=coalesce(p_data->>'hasil',hasil),
  catatan=coalesce(p_data->>'catatan',catatan),
  status_lead=case when v_profile.is_management and v_requested_status is not null then v_requested_status else status_lead end
 where id=v_lead.id returning * into v_lead;
 return v_lead;
end;
$function$;
