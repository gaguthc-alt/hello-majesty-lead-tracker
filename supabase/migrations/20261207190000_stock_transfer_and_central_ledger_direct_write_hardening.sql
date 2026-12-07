-- Restrict direct writes to stock transfer records and Central Stock ledger.
-- Mutations and ledger events must go through the scoped SECURITY DEFINER workflows.
revoke all privileges on table public.central_stock_financial_events from anon;
revoke insert, update, delete, truncate, references, trigger on table public.central_stock_financial_events from authenticated;
grant select on table public.central_stock_financial_events to authenticated;

revoke all privileges on table public.stock_transfers from anon;
revoke insert, update, delete, truncate, references, trigger on table public.stock_transfers from authenticated;
grant select on table public.stock_transfers to authenticated;

revoke all privileges on table public.stock_transfer_items from anon;
revoke insert, update, delete, truncate, references, trigger on table public.stock_transfer_items from authenticated;
grant select on table public.stock_transfer_items to authenticated;
