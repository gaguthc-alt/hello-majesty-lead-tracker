-- The frontend uses the three-argument, typed transfer workflow.
-- Disable legacy entry points: one bypasses approval and the other uses obsolete profile-based authorization.
revoke execute on function public.create_stock_transfer(uuid,text,text) from public, anon, authenticated;
revoke execute on function public.hm_request_stock_transfer(uuid,text) from public, anon, authenticated;
grant execute on function public.hm_request_stock_transfer(uuid,text,text) to authenticated;
