-- Show Buzz Creative members individually in Management > Komisi Tim.
-- Do not roll their commission categories into one organization row.
create or replace function public.hm_management_team_commission_report_v3_internal(p_month_start date)
returns table(
  name text,outlet text,cs_commission numeric,cs_closing_commission numeric,
  sales_commission numeric,freelance_internal_commission numeric,hunter_commission numeric,
  checker_commission numeric,content_creator_commission numeric,facilitator_commission numeric,
  total_commission numeric
)
language sql
security definer
set search_path=pg_catalog,public,pg_temp
as $function$
  select b.name,b.outlet,b.cs_commission,b.cs_closing_commission,b.sales_commission,
         b.freelance_internal_commission,b.hunter_commission,b.checker_commission,
         b.content_creator_commission,b.facilitator_commission,b.total_commission
  from public.hm_management_team_commission_report_v2_internal(p_month_start) b
  where lower(trim(b.name)) <> 'buzz creative';
$function$;
