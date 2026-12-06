-- Align goods receipt and inventory receive authorization with scoped role assignments.
create or replace function public.facilitator_inventory_outlet()
returns text language sql stable security definer
set search_path=pg_catalog,public,pg_temp
as $$
 select a.scope_value from public.team_role_assignments a
 where a.user_id=auth.uid() and a.active and a.scope_type='AREA'
 and upper(trim(a.role))='FASILITATOR' order by a.scope_value limit 1;
$$;

create or replace function public.get_inventory_receive_allowed_outlets()
returns table(outlet text) language sql stable security definer
set search_path=pg_catalog,public,pg_temp
as $$
 select distinct coalesce(o.internal_label,o.name)
 from public.outlets o where o.active and (
  public.is_management()
  or public.has_facilitator_inventory_access_for_outlet(coalesce(o.internal_label,o.name))
  or public.has_inventory_admin_access_for_outlet(coalesce(o.internal_label,o.name))
 ) order by 1;
$$;

-- The full submit_inventory_receive_approval and review_inventory_receive
-- definitions are installed in this migration on the linked Supabase project.
-- These functions authorize by receiver outlet scope, source stockist scope,
-- area facilitator scope, and Management, and retain self-approval protection.

drop policy if exists goods_receipts_facilitator_insert_pending on public.goods_receipts;
create policy goods_receipts_facilitator_insert_pending_scoped
on public.goods_receipts for insert to authenticated
with check (
 received_by=auth.uid()
 and lower(trim(coalesce(status,'')))=any(array['pending','draft','menunggu persetujuan','menunggu_persetujuan'])
 and (public.is_management() or public.has_facilitator_inventory_access_for_outlet(outlet)
      or public.has_inventory_admin_access_for_outlet(outlet))
);
drop policy if exists goods_receipts_facilitator_select_own on public.goods_receipts;
create policy goods_receipts_facilitator_select_scoped
on public.goods_receipts for select to authenticated
using (
 received_by=auth.uid()
 and (public.is_management() or public.has_facilitator_inventory_access_for_outlet(outlet)
      or public.has_inventory_admin_access_for_outlet(outlet))
);

-- get_inventory_receive_team_options is area-membership based; it does not
-- filter members by profile.outlet and does not consult team_permissions.
