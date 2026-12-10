-- Allow an outlet-scoped Admin to create and inspect only that outlet's capital settlement drafts.
-- The caller must hold an active ADMIN role assignment scoped to the exact outlet.
create or replace function public.create_partner_stock_obligation_settlement(
 p_stock_unit_ids uuid[],
 p_settlement_date date default current_date,
 p_note text default null
) returns jsonb
language plpgsql security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare
 v_actor uuid:=auth.uid();
 v_role text;
 v_partner text;
 v_outlet text;
 v_amount numeric:=0;
 v_settlement_id uuid;
 v_count integer:=0;
 v_management boolean:=false;
begin
 if v_actor is null then raise exception 'Not authenticated'; end if;
 select role,coalesce(is_management,false) into v_role,v_management
 from public.team_profiles where user_id=v_actor and active=true limit 1;
 if v_role is null then raise exception 'Profil aktif tidak ditemukan'; end if;
 if coalesce(array_length(p_stock_unit_ids,1),0)=0 then raise exception 'Pilih minimal 1 unit'; end if;
 select min(partner_name),min(outlet),count(*),
   coalesce(sum(capital_amount-coalesce((
     select sum(psi.capital_amount) from public.partner_settlement_items psi
     join public.partner_settlements ps on ps.id=psi.settlement_id
     where psi.stock_unit_id=o.stock_unit_id and ps.settlement_type='CAPITAL'
       and upper(ps.status) not in ('CANCELLED','REJECTED')
   ),0)),0)
 into v_partner,v_outlet,v_count,v_amount
 from public.partner_stock_obligations o where o.stock_unit_id=any(p_stock_unit_ids);
 if v_count<>array_length(p_stock_unit_ids,1) then
   raise exception 'Ada unit yang bukan kewajiban stokist atau tidak ditemukan';
 end if;
 if exists(select 1 from public.partner_stock_obligations o
   where o.stock_unit_id=any(p_stock_unit_ids)
     and (o.partner_name<>v_partner or o.outlet<>v_outlet)) then
   raise exception 'Pilih satu mitra dan satu outlet dalam satu settlement';
 end if;
 if not v_management
    and upper(replace(coalesce(v_role,''),'_',' '))<>'ADMIN FINANCE MAJESTY CELL'
    and not public.has_admin_outlet_access(v_outlet) then
   raise exception 'Akses settlement tidak diizinkan untuk outlet ini';
 end if;
 if v_partner is null or v_amount<=0 then raise exception 'Tidak ada sisa kewajiban untuk unit terpilih'; end if;
 if not exists(select 1 from public.partner_business_rules r
   where r.active=true and r.outlet=v_outlet
     and lower(trim(r.partner_name))=lower(trim(v_partner))) then
   raise exception 'Aturan stockist untuk outlet ini belum aktif';
 end if;
 if exists(select 1 from public.partner_settlement_items psi
   join public.partner_settlements ps on ps.id=psi.settlement_id
   where psi.stock_unit_id=any(p_stock_unit_ids)
     and ps.settlement_type='CAPITAL'
     and upper(ps.status) not in ('CANCELLED','REJECTED')) then
   raise exception 'Sebagian unit sudah memiliki settlement; muat ulang daftar kewajiban';
 end if;
 insert into public.partner_settlements(
   partner_name,outlet,settlement_type,period_start,period_end,
   settlement_date,amount,note,status,created_by
 ) values(v_partner,v_outlet,'CAPITAL',p_settlement_date,p_settlement_date,
   p_settlement_date,v_amount,coalesce(p_note,'Draft kewajiban modal '||v_partner||' - '||v_outlet),
   'DRAFT',v_actor) returning id into v_settlement_id;
 insert into public.partner_settlement_items(
   settlement_id,stock_unit_id,sales_transaction_id,capital_amount,profit_amount,partner_profit_share
 )
 select v_settlement_id,o.stock_unit_id,st.id,
   o.capital_amount-coalesce((
     select sum(psi.capital_amount) from public.partner_settlement_items psi
     join public.partner_settlements ps on ps.id=psi.settlement_id
     where psi.stock_unit_id=o.stock_unit_id and ps.settlement_type='CAPITAL'
       and upper(ps.status) not in ('CANCELLED','REJECTED')
   ),0),0,0
 from public.partner_stock_obligations o
 left join public.sales_transactions st on st.stock_unit_id=o.stock_unit_id
 where o.stock_unit_id=any(p_stock_unit_ids)
   and o.capital_amount-coalesce((
     select sum(psi.capital_amount) from public.partner_settlement_items psi
     join public.partner_settlements ps on ps.id=psi.settlement_id
     where psi.stock_unit_id=o.stock_unit_id and ps.settlement_type='CAPITAL'
       and upper(ps.status) not in ('CANCELLED','REJECTED')
   ),0)>0;
 return jsonb_build_object('settlement_id',v_settlement_id,'partner_name',v_partner,
   'outlet',v_outlet,'amount',v_amount,'units',v_count,'status','DRAFT');
end;
$function$;

drop policy if exists partner_settlement_items_outlet_admin_select on public.partner_settlement_items;
create policy partner_settlement_items_outlet_admin_select
on public.partner_settlement_items for select to authenticated
using (exists(
 select 1 from public.partner_settlements s
 where s.id=partner_settlement_items.settlement_id
   and public.has_admin_outlet_access(s.outlet)
));