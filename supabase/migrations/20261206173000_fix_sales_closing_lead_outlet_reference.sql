-- Qualify the lead outlet in the operating-organization membership checks.
-- The unqualified reference was resolved against no FROM relation and caused
-- "column outlet does not exist" during Sales closing.
do $$
declare
  d text;
begin
  select pg_get_functiondef('public.set_sales_closing(text,uuid,numeric)'::regprocedure)
    into d;
  if position('coalesce(v_lead.outlet,' in d) = 0 then
    if position('coalesce(outlet,' in d) = 0 then
      raise exception 'Expected set_sales_closing outlet reference not found; migration aborted';
    end if;
    d := replace(d, 'coalesce(outlet,', 'coalesce(v_lead.outlet,');
    execute d;
  end if;
end $$;
