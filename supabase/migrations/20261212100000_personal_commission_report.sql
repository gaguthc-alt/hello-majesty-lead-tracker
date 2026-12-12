-- Personal commission endpoint: a creator/facilitator can only read their own row.
create or replace function public.my_commission_report(
  p_month_start date default date_trunc('month', now() at time zone 'Asia/Makassar')::date
)
returns table(
  name text,outlet text,cs_commission numeric,cs_closing_commission numeric,
  sales_commission numeric,freelance_internal_commission numeric,hunter_commission numeric,
  content_creator_commission numeric,facilitator_commission numeric,total_commission numeric
)
language plpgsql
security definer
set search_path=pg_catalog,public,pg_temp
as $function$
declare
  v_name text;
  v_uid uuid:=auth.uid();
begin
  if v_uid is null then raise exception 'Sesi login tidak valid'; end if;
  select tp.name into v_name
  from public.team_profiles tp
  where tp.user_id=v_uid and tp.active=true and coalesce(tp.is_management,false)=false;
  if v_name is null then raise exception 'Profil tim tidak aktif'; end if;
  if not exists(
    select 1 from public.team_role_directory d
    where d.user_id=v_uid
      and upper(replace(d.role,'_',' ')) in ('CONTENT CREATOR','FASILITATOR')
  ) then raise exception 'Akses laporan komisi pribadi tidak tersedia untuk akun ini'; end if;
  return query
  select r.name,r.outlet,r.cs_commission,r.cs_closing_commission,r.sales_commission,
         r.freelance_internal_commission,r.hunter_commission,r.content_creator_commission,
         r.facilitator_commission,r.total_commission
  from public.management_team_commission_report(p_month_start) r
  where lower(trim(r.name))=lower(trim(v_name));
end;
$function$;
revoke all on function public.my_commission_report(date) from public;
grant execute on function public.my_commission_report(date) to authenticated;
