-- Legacy stock movement INSERT policies used profile outlet/role checks and
-- allowed Facilitator or broad team fallback. All operational writes now use scoped helpers.
drop policy if exists stock_movements_admin_refill_phone_receive on public.stock_movements;
drop policy if exists stock_movements_facilitator_receive_mrp on public.stock_movements;
drop policy if exists stock_movements_plaza_admin_receive on public.stock_movements;
drop policy if exists stock_movements_team_insert on public.stock_movements;

create policy stock_movements_scoped_insert
on public.stock_movements for insert to authenticated
with check (
 actor_user_id = auth.uid()
 and exists (
  select 1 from public.stock_units su
  where su.id = stock_movements.stock_unit_id
   and (
    public.is_management()
    or (
      movement_type = 'RECEIVED'
      and public.has_inventory_admin_access_for_outlet(su.outlet)
    )
    or (
      movement_type = 'EDIT'
      and public.has_stock_partner_access(
        coalesce(su.partner_name,su.supplier,''),'EDIT'
      )
    )
   )
 )
);
