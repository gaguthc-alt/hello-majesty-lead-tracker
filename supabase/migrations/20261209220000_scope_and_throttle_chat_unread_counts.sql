create or replace function public.hm_get_chat_unread_counts(p_conversation_ids uuid[])
returns table(conversation_id uuid, unread_count bigint)
language sql
stable
security invoker
set search_path to ''
as $function$
  select c.id, count(m.id)::bigint as unread_count
  from public.chat_conversations c
  join public.chat_messages m
    on m.conversation_id=c.id
   and m.sender_type='CUSTOMER'
  left join public.chat_conversation_reads r
    on r.conversation_id=c.id
   and r.user_id=(select auth.uid())
  where coalesce(cardinality(p_conversation_ids),0)>0
    and c.id=any(p_conversation_ids)
    and m.created_at>coalesce(r.last_read_at,'-infinity'::timestamptz)
  group by c.id;
$function$;
grant execute on function public.hm_get_chat_unread_counts(uuid[]) to authenticated;
