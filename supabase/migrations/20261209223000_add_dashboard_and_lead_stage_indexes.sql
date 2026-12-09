-- Targeted indexes for the repeated date-range scans used by home_performance_summary.
create index if not exists idx_leads_claimed_at_active
  on public.leads (claimed_at)
  where cs_claimed_by is not null and archived_at is null;

create index if not exists idx_leads_sales_claimed_at_active
  on public.leads (sales_claimed_at)
  where sales_claimed_by is not null and cs_claimed_by is not null and archived_at is null;

create index if not exists idx_leads_service_claimed_at_active
  on public.leads (service_claimed_at)
  where need_type='SERVICE' and service_claimed_by is not null and cs_claimed_by is not null and archived_at is null;

create index if not exists idx_sales_transactions_sold_outlet_active
  on public.sales_transactions (sold_at,outlet)
  where coalesce(is_cancelled,false)=false;
