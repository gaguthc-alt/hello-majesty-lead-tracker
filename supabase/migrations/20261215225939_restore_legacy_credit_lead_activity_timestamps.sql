UPDATE public.leads l
SET updated_at=GREATEST(l.created_at,coalesce((
  SELECT max(le.event_at) FROM public.lead_events le WHERE le.lead_id=l.lead_id
),l.created_at))
WHERE l.need_type='PEMBELIAN'
  AND l.initial_data->>'legacy_need_type'='KREDIT/CICILAN';
