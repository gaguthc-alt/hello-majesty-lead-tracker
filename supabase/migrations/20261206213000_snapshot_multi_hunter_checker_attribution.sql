-- Snapshot multi-person Hunter and Checker attribution onto each sale.
ALTER TABLE public.sales_transactions
  ADD COLUMN IF NOT EXISTS hunter_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS checker_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];

CREATE OR REPLACE FUNCTION public.sync_sale_from_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_stock public.stock_units%rowtype;
  v_hunters uuid[];
  v_checkers uuid[];
  v_profit numeric;
BEGIN
  SELECT * INTO v_stock FROM public.stock_units WHERE id=NEW.stock_unit_id;
  IF FOUND THEN
    v_hunters := ARRAY(
      SELECT DISTINCT x FROM unnest(coalesce(v_stock.hunter_user_ids,'{}'::uuid[]) ||
        CASE WHEN v_stock.hunter_user_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[v_stock.hunter_user_id] END) x
      WHERE x IS NOT NULL ORDER BY x
    );
    v_checkers := ARRAY(
      SELECT DISTINCT x FROM unnest(coalesce(v_stock.checker_user_ids,'{}'::uuid[]) ||
        CASE WHEN v_stock.checker_user_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[v_stock.checker_user_id] END) x
      WHERE x IS NOT NULL ORDER BY x
    );
    NEW.hunter_user_ids := v_hunters;
    NEW.checker_user_ids := v_checkers;
    NEW.hunter_user_id := coalesce(v_stock.hunter_user_id,v_hunters[1]);
    NEW.checker_user_id := coalesce(v_stock.checker_user_id,v_checkers[1]);
    IF NEW.cost IS NULL OR NEW.cost=0 THEN NEW.cost:=coalesce(v_stock.cost,NEW.cost); END IF;
    IF NEW.outlet IS NULL OR btrim(NEW.outlet)='' THEN NEW.outlet:=v_stock.outlet; END IF;
    v_profit:=greatest(coalesce(NEW.sale_price,0)-coalesce(NEW.discount,0)-coalesce(NEW.cost,v_stock.cost,0),0);
    NEW.hunter_commission:=CASE WHEN cardinality(v_hunters)>0 THEN round(v_profit*0.10,2) ELSE 0 END;
    NEW.checker_commission:=CASE WHEN cardinality(v_checkers)>0 THEN round(v_profit*0.05,2) ELSE 0 END;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.commission_rows(p_kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid:=auth.uid(); v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.organization_members m JOIN public.organizations o ON o.id=m.organization_id
    WHERE m.user_id=v_uid AND m.active=true AND lower(trim(o.name))='buzz creative'
  ) THEN RAISE EXCEPTION 'Komisi Buzz Creative dikelola oleh organisasi'; END IF;
  IF lower(p_kind)='checker' THEN
    IF NOT public.is_management() THEN RAISE EXCEPTION 'Akses komisi Checker hanya untuk Management'; END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id',st.id,'sold_at',st.sold_at,'checker_user_id',st.checker_user_id,
      'checker_user_ids',coalesce(nullif(st.checker_user_ids,'{}'::uuid[]),
        CASE WHEN st.checker_user_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[st.checker_user_id] END),
      'checker_commission',st.checker_commission,'checker_commission_paid_at',st.checker_commission_paid_at,
      'checker_commission_payment_note',st.checker_commission_payment_note,'customer_name',st.customer_name
    ) ORDER BY st.sold_at DESC),'[]'::jsonb) INTO v_rows
    FROM public.sales_transactions st
    WHERE cardinality(coalesce(st.checker_user_ids,'{}'::uuid[]))>0 OR st.checker_user_id IS NOT NULL;
  ELSIF lower(p_kind)='hunter' THEN
    IF NOT public.is_management() AND NOT EXISTS (
      SELECT 1 FROM public.sales_transactions st
      WHERE v_uid=ANY(coalesce(nullif(st.hunter_user_ids,'{}'::uuid[]),
        CASE WHEN st.hunter_user_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[st.hunter_user_id] END))
    ) THEN RAISE EXCEPTION 'Akses komisi Hunter tidak diizinkan'; END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id',st.id,'sold_at',st.sold_at,'hunter_user_id',st.hunter_user_id,
      'hunter_user_ids',coalesce(nullif(st.hunter_user_ids,'{}'::uuid[]),
        CASE WHEN st.hunter_user_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[st.hunter_user_id] END),
      'hunter_commission',st.hunter_commission,'hunter_commission_paid_at',st.hunter_commission_paid_at,
      'hunter_commission_payment_note',st.hunter_commission_payment_note,'customer_name',st.customer_name
    ) ORDER BY st.sold_at DESC),'[]'::jsonb) INTO v_rows
    FROM public.sales_transactions st
    WHERE v_uid=ANY(coalesce(nullif(st.hunter_user_ids,'{}'::uuid[]),
      CASE WHEN st.hunter_user_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[st.hunter_user_id] END))
       OR (public.is_management() AND (cardinality(coalesce(st.hunter_user_ids,'{}'::uuid[]))>0 OR st.hunter_user_id IS NOT NULL));
  ELSE RAISE EXCEPTION 'Jenis komisi tidak valid';
  END IF;
  RETURN coalesce(v_rows,'[]'::jsonb);
END;
$function$;