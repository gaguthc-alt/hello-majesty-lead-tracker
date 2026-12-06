create or replace function public.hm_enforce_stock_transfer_area_boundary()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare
 v_from_org uuid;
 v_to_org uuid;
 v_from text:=lower(trim(coalesce(new.from_outlet,'')));
 v_to text:=lower(trim(coalesce(new.to_outlet,'')));
begin
 if v_from='' or v_to='' then raise exception 'Outlet asal dan tujuan wajib terisi'; end if;
 if v_from='central stock' or v_to='central stock' then
  if not public.is_management() then raise exception 'Mutasi yang melibatkan Central Stock hanya dapat dilakukan Management'; end if;
  return new;
 end if;
 select o.organization_id into v_from_org from public.outlets o
 where o.active=true and lower(trim(coalesce(o.internal_label,o.name,'')))=v_from limit 1;
 select o.organization_id into v_to_org from public.outlets o
 where o.active=true and lower(trim(coalesce(o.internal_label,o.name,'')))=v_to limit 1;
 if v_from_org is null or v_to_org is null then raise exception 'Outlet asal/tujuan tidak terdaftar dalam organisasi operasional aktif'; end if;
 if v_from_org<>v_to_org then raise exception 'Mutasi lintas area Hello Majesty Jatim/Bali belum diizinkan'; end if;
 return new;
end;
$function$;
drop trigger if exists hm_stock_transfer_area_boundary on public.stock_transfers;
create trigger hm_stock_transfer_area_boundary
before insert or update of from_outlet,to_outlet on public.stock_transfers
for each row execute function public.hm_enforce_stock_transfer_area_boundary();
