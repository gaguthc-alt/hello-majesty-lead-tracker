create table if not exists public.lead_claim_rules (
  rule_key text primary key,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid null
);

alter table public.lead_claim_rules enable row level security;
revoke all on public.lead_claim_rules from anon, authenticated;

insert into public.lead_claim_rules(rule_key, enabled)
values ('majesty_plaza_iphone_priority_claim_5m', false)
on conflict (rule_key) do update
set enabled = false, updated_at = now();

do $$
declare
  v_def text;
  v_anchor text;
  v_insert text;
begin
  select pg_get_functiondef('public.claim_lead(text,text)'::regprocedure) into v_def;

  if position('majesty_plaza_iphone_priority_claim_5m' in v_def) > 0 then
    return;
  end if;

  v_anchor := $anchor$
  if not public.has_active_role(v_uid,'SALES') then raise exception 'Role SALES aktif tidak ditemukan'; end if;
$anchor$;

  v_insert := $replacement$
  if not public.has_active_role(v_uid,'SALES') then raise exception 'Role SALES aktif tidak ditemukan'; end if;
  if exists (
    select 1 from public.lead_claim_rules r
    where r.rule_key = 'majesty_plaza_iphone_priority_claim_5m'
      and r.enabled = true
  )
  and lower(trim(coalesce(v_lead.outlet,''))) = 'majesty plaza iphone'
  and lower(trim(coalesce(v_profile.name,''))) in ('ifa','tyo','ebi','aal')
  and upper(replace(trim(coalesce(v_profile.role,'')),' ','_')) in ('FASILITATOR','CONTENT_CREATOR','FREELANCE_INTERNAL')
  and coalesce(v_lead.sales_handover_at,v_lead.created_at) > now() - interval '5 minutes' then
    raise exception 'Prioritas Sales: akun Anda dapat claim lead Majesty Plaza iPhone setelah 5 menit sejak handover.';
  end if;
$replacement$;

  if position(v_anchor in v_def) = 0 then
    raise exception 'Anchor claim_lead tidak ditemukan; fungsi tidak diubah.';
  end if;

  v_def := replace(v_def, v_anchor, v_insert);
  execute v_def;
end $$;
