create or replace function public.update_sales_transaction_financials(
  p_sale_id uuid,
  p_new_sale_price numeric,
  p_new_cost numeric,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_old record;
  v_new_profit numeric;
  v_stock_status text;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if not public.is_management() then raise exception 'Hanya Management yang dapat mengubah transaksi penjualan'; end if;
  if p_sale_id is null then raise exception 'ID transaksi tidak valid'; end if;
  if p_new_sale_price is null or p_new_sale_price <= 0 then raise exception 'Harga jual harus lebih dari nol'; end if;
  if p_new_cost is null or p_new_cost < 0 then raise exception 'Modal tidak boleh kurang dari nol'; end if;

  select st.id,st.stock_unit_id,st.sale_price,st.discount,st.cost,st.gross_profit,
         st.hunter_commission_paid_at,st.checker_commission_paid_at,
         st.cs_closing,st.checker_user_id,st.accurate_sync_status
    into v_old
  from public.sales_transactions st
  where st.id=p_sale_id and not coalesce(st.is_cancelled,false)
  for update;
  if not found then raise exception 'Transaksi penjualan tidak ditemukan atau sudah dibatalkan'; end if;

  if v_old.hunter_commission_paid_at is not null or v_old.checker_commission_paid_at is not null then
    raise exception 'Komisi Hunter/Checker sudah dibayar. Koreksi komisi yang sudah dibayar harus dicatat terpisah sebelum transaksi diubah.';
  end if;
  if exists (
    select 1 from public.partner_commissions pc
    where pc.sales_transaction_id=p_sale_id
      and (pc.paid_at is not null or upper(coalesce(pc.status,'')) in ('PAID','DIBAYAR','SETTLED'))
  ) then
    raise exception 'Komisi mitra sudah dibayar. Koreksi komisi yang sudah dibayar harus dicatat terpisah sebelum transaksi diubah.';
  end if;
  if v_old.stock_unit_id is null then raise exception 'Transaksi tidak terhubung ke unit stok'; end if;

  select su.status into v_stock_status
  from public.stock_units su where su.id=v_old.stock_unit_id for update;
  if not found or upper(coalesce(v_stock_status,''))<>'SOLD' then
    raise exception 'Status unit stok tidak SOLD. Perubahan dibatalkan.';
  end if;

  v_new_profit:=p_new_sale_price-coalesce(v_old.discount,0)-p_new_cost;

  -- gross_profit adalah generated column: cukup ubah sale_price/cost agar database menghitungnya.
  update public.sales_transactions
  set sale_price=p_new_sale_price,
      cost=p_new_cost,
      cs_closing_commission=case
        when nullif(trim(coalesce(v_old.cs_closing,'')),'') is null then 0
        else greatest(v_new_profit,0)*0.05
      end,
      checker_commission=case
        when v_old.checker_user_id is null then 0
        else greatest(v_new_profit,0)*0.05
      end
  where id=p_sale_id;

  update public.stock_units
  set sold_price=p_new_sale_price,cost=p_new_cost,updated_at=now()
  where id=v_old.stock_unit_id;

  update public.partner_commissions pc
  set profit_basis=v_new_profit,
      commission_amount=round(greatest(v_new_profit,0)*coalesce(pc.commission_rate,0),2),
      updated_at=now()
  where pc.sales_transaction_id=p_sale_id
    and pc.paid_at is null
    and upper(coalesce(pc.status,'')) not in ('PAID','DIBAYAR','SETTLED');

  insert into public.stock_movements(stock_unit_id,movement_type,from_status,to_status,actor_user_id,note)
  values(
    v_old.stock_unit_id,'ADJUSTMENT','SOLD','SOLD',v_uid,
    'Koreksi transaksi penjualan '||p_sale_id::text||
    ': harga jual Rp'||to_char(v_old.sale_price,'FM999G999G999G990')||
    ' menjadi Rp'||to_char(p_new_sale_price,'FM999G999G999G990')||
    '; modal Rp'||to_char(v_old.cost,'FM999G999G999G990')||
    ' menjadi Rp'||to_char(p_new_cost,'FM999G999G999G990')||
    '; laba dihitung ulang.'||
    case when nullif(trim(coalesce(p_note,'')),'') is not null then ' Catatan: '||trim(p_note) else '' end||
    ' Accurate tidak diperbarui otomatis; lakukan koreksi manual.'
  );

  return jsonb_build_object(
    'success',true,'sale_id',p_sale_id,
    'old_sale_price',v_old.sale_price,'new_sale_price',p_new_sale_price,
    'old_cost',v_old.cost,'new_cost',p_new_cost,
    'old_profit',v_old.gross_profit,'new_profit',v_new_profit,
    'accurate_sync_status',v_old.accurate_sync_status,'accurate_action','MANUAL_ONLY'
  );
end;
$function$;

revoke all on function public.update_sales_transaction_financials(uuid,numeric,numeric,text) from public;
grant execute on function public.update_sales_transaction_financials(uuid,numeric,numeric,text) to authenticated;
