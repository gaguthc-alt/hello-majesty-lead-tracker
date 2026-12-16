create or replace function public.hm_update_lead_incremental(
  p_conversation_id uuid,
  p_data jsonb
) returns public.leads
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.team_profiles%rowtype;
  v_chat public.chat_conversations%rowtype;
  v_lead public.leads%rowtype;
  v_clean jsonb := '{}'::jsonb;
  v_item record;
  v_initial jsonb := '{}'::jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  select * into v_profile from public.team_profiles
   where user_id=v_uid and active=true limit 1;
  if v_profile.user_id is null then raise exception 'Profil tim aktif tidak ditemukan'; end if;
  if upper(coalesce(v_profile.role,'')) not like '%CS%'
     and lower(coalesce(v_profile.role,'')) not like '%customer service%' then
    raise exception 'Fitur ini hanya untuk Customer Service';
  end if;

  select * into v_chat from public.chat_conversations
   where id=p_conversation_id for update;
  if v_chat.id is null then raise exception 'Percakapan tidak ditemukan'; end if;
  if v_chat.claimed_by is distinct from v_uid
     or v_chat.claimed_name is distinct from v_profile.name then
    raise exception 'Hanya PIC CS yang meng-claim chat ini yang dapat memperbarui Lead';
  end if;
  if v_chat.lead_id is null then raise exception 'Lead belum dibuat dari percakapan ini'; end if;

  select * into v_lead from public.leads where id=v_chat.lead_id for update;
  if v_lead.id is null then raise exception 'Lead terkait tidak ditemukan'; end if;
  if v_lead.cs_claimed_by is distinct from v_profile.name then
    raise exception 'Lead bukan milik penanganan CS ini';
  end if;
  if v_lead.sales_handover_at is not null or v_lead.sales_claimed_by is not null
     or v_chat.sales_claimed_by is not null then
    raise exception 'Lead sudah handover/di-claim Sales. Data CS terkunci';
  end if;

  if jsonb_typeof(coalesce(p_data,'{}'::jsonb)) <> 'object' then
    raise exception 'Format data tidak valid';
  end if;

  for v_item in select key,value from jsonb_each(coalesce(p_data,'{}'::jsonb))
  loop
    if jsonb_typeof(v_item.value)='null' then continue; end if;
    if trim(both from v_item.value #>> '{}')='' then continue; end if;
    if v_item.key not in ('customer','need_type','product','need','budget','timeline','preference','customer_location','special','notes') then
      raise exception 'Kolom tidak diizinkan: %',v_item.key;
    end if;
    v_clean := v_clean || jsonb_build_object(v_item.key,v_item.value);
  end loop;

  v_initial := coalesce(v_lead.initial_data,'{}'::jsonb) || (v_clean - 'customer_location' - 'special');
  if v_clean ? 'customer_location' then
    v_initial := v_initial || jsonb_build_object('customer_location',v_clean->'customer_location');
  end if;
  if v_clean ? 'special' then
    v_initial := v_initial || jsonb_build_object('special',v_clean->'special');
  end if;

  update public.leads set
    customer = case when v_clean ? 'customer' then v_clean->>'customer' else customer end,
    need_type = case when v_clean ? 'need_type' then v_clean->>'need_type' else need_type end,
    product = case when v_clean ? 'product' then v_clean->>'product' else product end,
    need = case when v_clean ? 'need' then v_clean->>'need' else need end,
    budget = case when v_clean ? 'budget' then v_clean->>'budget' else budget end,
    timeline = case when v_clean ? 'timeline' then v_clean->>'timeline' else timeline end,
    preference = case when v_clean ? 'preference' then v_clean->>'preference' else preference end,
    initial_data = v_initial,
    catatan = case when v_clean ? 'notes' then concat_ws(E'\\n',nullif(catatan,''),v_clean->>'notes') else catatan end,
    updated_at = now()
  where id=v_lead.id returning * into v_lead;

  return v_lead;
end;
$$;

revoke all on function public.hm_update_lead_incremental(uuid,jsonb) from public, anon;
grant execute on function public.hm_update_lead_incremental(uuid,jsonb) to authenticated;
