-- Sales may close with stock from any outlet in the same operating organization.
-- Central Stock has no operating_organizations mapping and is intentionally excluded.
-- This migration is safe to replay against a database where the guards are already installed.
do $patch$
declare
  d text;
  changed boolean := false;
  old_fragment text;
begin
  select pg_get_functiondef('public.set_sales_closing(text,uuid,numeric)'::regprocedure)
    into d;

  old_fragment := '(public.can_access_unit_resource(''STOCK'',sx.outlet,v_profile.outlet,''CLOSE'') or exists(select 1 from public.team_outlet_commission_assignments aa where aa.user_id=auth.uid() and lower(trim(aa.outlet))=lower(trim(sx.outlet)) and aa.active=true))';
  if position(old_fragment in d) > 0 then
    d := replace(d, old_fragment,
      'exists(select 1 from public.outlets so join public.outlets lo on lo.organization_id=so.organization_id join public.operating_org_members om on om.organization_id=lo.organization_id and om.user_id=auth.uid() and om.active=true where so.active=true and lo.active=true and lower(trim(coalesce(so.internal_label,so.name,'''')))=lower(trim(sx.outlet)) and lower(trim(coalesce(lo.internal_label,lo.name,'''')))=lower(trim(l.outlet)))');
    changed := true;
  end if;

  old_fragment := 'if v_stock.outlet<>v_lead.outlet and not public.can_access_unit_resource(''STOCK'',v_stock.outlet,v_profile.outlet,''CLOSE'') then raise exception ''Sales tidak memiliki izin closing untuk stok outlet %'',v_stock.outlet; end if;';
  if position(old_fragment in d) > 0 then
    d := replace(d, old_fragment,
      'if not exists(select 1 from public.outlets so join public.outlets lo on lo.organization_id=so.organization_id join public.operating_org_members om on om.organization_id=lo.organization_id and om.user_id=auth.uid() and om.active=true where so.active=true and lo.active=true and lower(trim(coalesce(so.internal_label,so.name,'''')))=lower(trim(v_stock.outlet)) and lower(trim(coalesce(lo.internal_label,lo.name,'''')))=lower(trim(v_lead.outlet))) then raise exception ''Stok harus berasal dari outlet dalam area operasional lead yang sama; Central Stock tidak dapat digunakan untuk closing area.''; end if;');
    changed := true;
  end if;

  old_fragment := '(public.can_access_unit_resource(''STOCK'',v_stock.outlet,v_profile.outlet,''CLOSE'') or exists(select 1 from public.team_outlet_commission_assignments aa where aa.user_id=auth.uid() and lower(trim(aa.outlet))=lower(trim(v_stock.outlet)) and aa.active=true))';
  if position(old_fragment in d) > 0 then
    d := replace(d, old_fragment,
      'exists(select 1 from public.outlets so join public.outlets lo on lo.organization_id=so.organization_id join public.operating_org_members om on om.organization_id=lo.organization_id and om.user_id=auth.uid() and om.active=true where so.active=true and lo.active=true and lower(trim(coalesce(so.internal_label,so.name,'''')))=lower(trim(v_stock.outlet)) and lower(trim(coalesce(lo.internal_label,lo.name,'''')))=lower(trim(v_lead.outlet)))');
    changed := true;
  end if;

  -- Correct the legacy unqualified reference if it exists in an older function body.
  if position('coalesce(outlet,' in d) > 0 then
    d := replace(d, 'coalesce(outlet,', 'coalesce(v_lead.outlet,');
    changed := true;
  end if;

  if changed then
    execute d;
  elsif position('Stok harus berasal dari outlet dalam area operasional lead yang sama' in d) = 0 then
    raise exception 'No known closing guard found; refusing to apply an unverified rewrite';
  end if;
end
$patch$;
