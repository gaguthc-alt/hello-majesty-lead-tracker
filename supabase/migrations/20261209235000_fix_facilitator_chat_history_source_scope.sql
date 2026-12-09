create or replace function public.hm_get_visible_chat_messages(p_conversation_id uuid)
returns table(
 id uuid, conversation_id uuid, sender_type text, sender_user_id uuid, message text,
 created_at timestamptz, provider_message_id text, direction text, message_type text,
 delivery_status text, media_url text, metadata jsonb
)
language plpgsql stable security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare
 v_uid uuid:=auth.uid();
 v_chat public.chat_conversations%rowtype;
 v_profile public.team_profiles%rowtype;
 v_allowed boolean:=false;
 v_lead_outlet text;
 v_lead_creator text;
begin
 if v_uid is null then raise exception 'Sesi login tidak valid.' using errcode='28000'; end if;
 select c.* into v_chat from public.chat_conversations c where c.id=p_conversation_id;
 if v_chat.id is null then raise exception 'Percakapan tidak ditemukan.' using errcode='P0002'; end if;
 select tp.* into v_profile from public.team_profiles tp where tp.user_id=v_uid and tp.active=true limit 1;
 if v_profile.user_id is null then raise exception 'Profil tim aktif tidak ditemukan.' using errcode='42501'; end if;
 if v_chat.lead_id is not null then
   select l.outlet,coalesce(nullif(trim(l.content_creator),''),nullif(trim(v_chat.content_creator),''),nullif(trim(v_chat.source_owner),''))
     into v_lead_outlet,v_lead_creator
   from public.leads l where l.id=v_chat.lead_id and l.archived_at is null;
 end if;
 v_allowed:=public.is_management()
  or public.has_active_role(v_uid,'DIVISI')
  or public.has_active_role(v_uid,'DEVELOPER APLIKASI')
  or v_chat.claimed_by=v_uid or v_chat.sales_claimed_by=v_uid
  or (v_lead_outlet is not null and public.hm_facilitator_can_view_source(v_lead_outlet,v_lead_creator));
 if not v_allowed and v_chat.lead_id is not null then
  v_allowed:=exists(
   select 1 from public.leads l
   join public.team_role_assignments r on r.user_id=v_uid and r.active=true
   where l.id=v_chat.lead_id
    and upper(trim(coalesce(l.need_type,'')))='SERVICE'
    and lower(trim(coalesce(l.service_pic,'')))=lower(trim(v_profile.name))
    and upper(replace(replace(trim(coalesce(r.role,'')),' ','_'),'-','_')) in ('TECHNICIAN','TEKNISI')
    and (
      (upper(trim(coalesce(r.scope_type,'')))='AREA'
       and lower(trim(public.hm_canonical_operating_area_label(r.scope_value)))=
           lower(trim(public.hm_canonical_operating_area_label(l.outlet))))
      or (upper(trim(coalesce(r.scope_type,'')))='OUTLET' and lower(trim(r.scope_value))=lower(trim(l.outlet)))
    )
  );
 end if;
 if not v_allowed then raise exception 'Akun tidak memiliki akses ke riwayat percakapan ini.' using errcode='42501'; end if;
 return query
 select m.id,m.conversation_id,m.sender_type,m.sender_user_id,m.message,m.created_at,
  m.provider_message_id,m.direction,m.message_type,m.delivery_status,m.media_url,m.metadata
 from (select m0.* from public.chat_messages m0 where m0.conversation_id=p_conversation_id
  order by m0.created_at desc,m0.id desc limit 200) m
 order by m.created_at asc,m.id asc;
end;
$function$;