-- Ensure the stock receipt audit row is written by the database trigger,
-- not by the inserting user's direct stock_movements INSERT privilege.
-- stock_units INSERT RLS remains the authorization gate for the receipt itself.
create or replace function public.log_stock_received()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
begin
  insert into public.stock_movements(
    stock_unit_id,
    movement_type,
    from_status,
    to_status,
    actor_user_id,
    note,
    source_type_snapshot
  )
  values (
    new.id,
    'RECEIVED',
    null,
    new.status,
    auth.uid(),
    coalesce(new.received_source_note, new.receipt_ref),
    new.source_type
  );
  return new;
end;
$function$;

revoke all on function public.log_stock_received() from public;
