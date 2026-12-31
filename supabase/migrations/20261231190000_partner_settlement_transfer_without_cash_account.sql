-- Settlement transfer confirmation without manual cash/bank account selection.
-- This workflow records transfer metadata only; it intentionally does not create an accounting journal.

CREATE OR REPLACE FUNCTION public.record_partner_settlement_transfer_no_account(
  p_settlement_id uuid, p_reference text DEFAULT NULL, p_proof_note text DEFAULT NULL, p_proof_path text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $$
DECLARE v public.partner_settlements%rowtype; v_actor uuid:=auth.uid();
BEGIN
 IF v_actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.team_profiles WHERE user_id=v_actor AND active AND is_management)
 THEN RAISE EXCEPTION 'Hanya Management yang dapat mencatat transfer settlement'; END IF;
 SELECT * INTO v FROM public.partner_settlements WHERE id=p_settlement_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Settlement tidak ditemukan'; END IF;
 IF v.status<>'PARTNER_CONFIRMED' THEN RAISE EXCEPTION 'Settlement harus dikonfirmasi mitra terlebih dahulu'; END IF;
 IF v.settlement_type<>'CAPITAL' OR v.amount IS NULL OR v.amount=0 THEN RAISE EXCEPTION 'Settlement modal atau nominal tidak valid'; END IF;
 UPDATE public.partner_settlements SET status='TRANSFER_SENT',transfer_sent_by=v_actor,transfer_sent_at=now(),
   transfer_reference=nullif(trim(p_reference),''),transfer_proof_note=nullif(trim(p_proof_note),''),
   transfer_proof_path=nullif(trim(p_proof_path),''),cash_account_id=NULL
 WHERE id=p_settlement_id;
 RETURN jsonb_build_object('settlement_id',p_settlement_id,'status','TRANSFER_SENT','amount',v.amount,
   'direction',CASE WHEN v.amount>0 THEN 'MANAGEMENT_TO_STOCKIST' ELSE 'STOCKIST_TO_MANAGEMENT' END,
   'journal_created',false,'account_selection_required',false);
END; $$;

CREATE OR REPLACE FUNCTION public.record_partner_settlement_batch_transfer_no_account(
 p_batch_id uuid,p_reference text DEFAULT NULL,p_proof_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $$
DECLARE v_actor uuid:=auth.uid(); v_batch public.partner_settlement_batches%rowtype; v_total numeric; v_count integer;
BEGIN
 IF v_actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.team_profiles WHERE user_id=v_actor AND active AND is_management)
 THEN RAISE EXCEPTION 'Hanya Management yang dapat mencatat transfer batch'; END IF;
 SELECT * INTO v_batch FROM public.partner_settlement_batches WHERE id=p_batch_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Batch settlement tidak ditemukan'; END IF;
 IF v_batch.status<>'PARTNER_CONFIRMED' THEN RAISE EXCEPTION 'Batch harus dikonfirmasi stockist terlebih dahulu'; END IF;
 SELECT coalesce(sum(amount),0),count(*) INTO v_total,v_count FROM public.partner_settlements
 WHERE settlement_batch_id=p_batch_id AND settlement_type='CAPITAL' AND status='PARTNER_CONFIRMED';
 IF v_count=0 OR abs(abs(v_total)-abs(v_batch.amount))>0.01 THEN RAISE EXCEPTION 'Rincian batch tidak valid atau total tidak cocok'; END IF;
 IF EXISTS (SELECT 1 FROM public.partner_settlements WHERE settlement_batch_id=p_batch_id AND status<>'PARTNER_CONFIRMED')
 THEN RAISE EXCEPTION 'Semua rincian batch harus berstatus PARTNER_CONFIRMED'; END IF;
 UPDATE public.partner_settlement_batches SET status='TRANSFER_SENT',transfer_sent_by=v_actor,transfer_sent_at=now(),
  transfer_reference=nullif(trim(p_reference),''),transfer_proof_note=nullif(trim(p_proof_note),''),cash_account_id=NULL
 WHERE id=p_batch_id;
 UPDATE public.partner_settlements SET status='TRANSFER_SENT',transfer_sent_by=v_actor,transfer_sent_at=now(),
  transfer_reference=nullif(trim(p_reference),''),transfer_proof_note=coalesce(nullif(trim(p_proof_note),''),'Termasuk transfer batch '||p_batch_id),cash_account_id=NULL
 WHERE settlement_batch_id=p_batch_id AND status='PARTNER_CONFIRMED';
 RETURN jsonb_build_object('batch_id',p_batch_id,'status','TRANSFER_SENT','amount',v_total,'detail_count',v_count,'journal_created',false,'account_selection_required',false);
END; $$;
