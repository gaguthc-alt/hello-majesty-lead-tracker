-- Remove legacy permissive INSERT paths that bypass outlet-scoped Admin authorization.
drop policy if exists stock_units_eko_majesty_gadget_insert on public.stock_units;
drop policy if exists stock_units_management_insert on public.stock_units;
drop policy if exists stock_units_plaza_admin_insert on public.stock_units;
drop policy if exists stock_units_stockist_insert_pending on public.stock_units;

-- Goods receipt creation is now limited to scoped outlet Admin or Management.
drop policy if exists goods_receipts_stockist_insert_pending on public.goods_receipts;
drop policy if exists goods_receipts_facilitator_insert_pending_scoped on public.goods_receipts;

-- Approval rows are written only through the guarded review RPC.
drop policy if exists inventory_receive_approvals_eko_majesty_gadget_update on public.inventory_receive_approvals;

-- Remove unnecessary direct destructive/administrative table privileges.
revoke delete, truncate, references, trigger on public.stock_units from authenticated;
revoke insert, update, delete, truncate, references, trigger on public.inventory_receive_approvals from authenticated;
grant select on public.inventory_receive_approvals to authenticated;

-- Ensure goods receipt insert remains explicitly scoped.
drop policy if exists goods_receipts_admin_insert_pending_scoped on public.goods_receipts;
create policy goods_receipts_admin_insert_pending_scoped
on public.goods_receipts for insert to authenticated
with check (
  received_by = auth.uid()
  and lower(trim(coalesce(status,''))) = any(array['pending','draft','menunggu persetujuan','menunggu_persetujuan'])
  and (public.is_management() or public.has_inventory_admin_access_for_outlet(outlet))
);

-- Ensure approval visibility is requester, Management, scoped source/destination Admin,
-- or area Facilitator for the receiving outlet.
drop policy if exists inventory_receive_approvals_scoped_select on public.inventory_receive_approvals;
create policy inventory_receive_approvals_scoped_select
on public.inventory_receive_approvals for select to authenticated
using (
  requested_by = auth.uid()
  or public.is_management()
  or exists (
    select 1 from public.stock_units su
    where su.id = inventory_receive_approvals.stock_unit_id
      and (
        public.has_inventory_admin_access_for_outlet(su.outlet)
        or public.has_inventory_admin_access_for_outlet(coalesce(su.partner_name,su.supplier,''))
        or public.has_facilitator_inventory_access_for_outlet(su.outlet)
      )
  )
);
