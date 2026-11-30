-- Add technician-only access to conversations explicitly linked to a SERVICE lead.
-- Existing CS, Sales, Management ownership and policies remain unchanged.
create policy "technician assigned service conversation read"
on public.chat_conversations
for select
to authenticated
using (
  exists (
    select 1
    from public.leads l
    join public.team_profiles p
      on p.user_id = (select auth.uid()) and p.active = true
    join public.team_permissions tp
      on lower(trim(tp.name)) = lower(trim(p.name))
     and lower(trim(tp.outlet)) = lower(trim(l.outlet))
     and tp.active = true
     and tp.can_technician = true
    where l.id = chat_conversations.lead_id
      and upper(trim(coalesce(l.need_type,''))) = 'SERVICE'
      and lower(trim(coalesce(l.service_pic,''))) = lower(trim(p.name))
  )
);

create policy "technician assigned service messages read"
on public.chat_messages
for select
to authenticated
using (
  exists (
    select 1
    from public.chat_conversations c
    join public.leads l on l.id = c.lead_id
    join public.team_profiles p
      on p.user_id = (select auth.uid()) and p.active = true
    join public.team_permissions tp
      on lower(trim(tp.name)) = lower(trim(p.name))
     and lower(trim(tp.outlet)) = lower(trim(l.outlet))
     and tp.active = true
     and tp.can_technician = true
    where c.id = chat_messages.conversation_id
      and upper(trim(coalesce(l.need_type,''))) = 'SERVICE'
      and lower(trim(coalesce(l.service_pic,''))) = lower(trim(p.name))
  )
);

alter table public.chat_messages
  drop constraint if exists chat_messages_sender_type_check;

alter table public.chat_messages
  add constraint chat_messages_sender_type_check
  check (sender_type = any (array[
    'CUSTOMER'::text,'CS'::text,'SALES'::text,'MANAGEMENT'::text,'SYSTEM'::text,'TECHNICIAN'::text
  ]));

create policy "technician assigned service messages insert"
on public.chat_messages
for insert
to authenticated
with check (
  sender_type = 'TECHNICIAN'
  and sender_user_id = (select auth.uid())
  and exists (
    select 1
    from public.chat_conversations c
    join public.leads l on l.id = c.lead_id
    join public.team_profiles p
      on p.user_id = (select auth.uid()) and p.active = true
    join public.team_permissions tp
      on lower(trim(tp.name)) = lower(trim(p.name))
     and lower(trim(tp.outlet)) = lower(trim(l.outlet))
     and tp.active = true
     and tp.can_technician = true
    where c.id = chat_messages.conversation_id
      and upper(trim(coalesce(l.need_type,''))) = 'SERVICE'
      and lower(trim(coalesce(l.service_pic,''))) = lower(trim(p.name))
  )
);
