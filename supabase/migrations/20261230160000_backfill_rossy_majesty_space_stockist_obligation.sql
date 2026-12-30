-- Backfill the missing Majesty Cell capital obligation for Rossy's pending
-- Majesty Space closing. The original stock receipt was approved before the
-- stockist obligation rule covered this outlet.
INSERT INTO public.partner_stock_obligations
  (stock_unit_id, outlet, partner_name, capital_amount, created_from_approval_id)
SELECT s.id, s.outlet, 'Majesty Cell', coalesce(s.cost,0), r.id
FROM public.stock_units s
JOIN LATERAL (
  SELECT ira.id
  FROM public.inventory_receive_approvals ira
  WHERE ira.stock_unit_id=s.id AND ira.status='APPROVED'
  ORDER BY ira.reviewed_at DESC NULLS LAST, ira.requested_at DESC
  LIMIT 1
) r ON true
WHERE s.id='3e107f41-c98a-435e-be3f-110fbaaa0432'
  AND s.source_type='STOCKIST'
  AND s.partner_name='Majesty Cell'
  AND s.outlet='Majesty Space'
  AND NOT EXISTS (
    SELECT 1 FROM public.partner_stock_obligations o WHERE o.stock_unit_id=s.id
  )
ON CONFLICT (stock_unit_id) DO NOTHING;
