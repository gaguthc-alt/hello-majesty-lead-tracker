DO $migration$
DECLARE
  v_oid oid;
  v_definition text;
  v_old text := '''PEMBELIAN'',''SERVICE'',''TUKAR TAMBAH'',''KREDIT/CICILAN'',''INFORMASI''';
  v_new text := '''PEMBELIAN'',''JUAL HP'',''SERVICE'',''TUKAR TAMBAH'',''INFORMASI''';
  v_count integer;
BEGIN
  SELECT p.oid INTO v_oid
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='hm_review_whatsapp_conversation'
    AND pg_get_function_identity_arguments(p.oid) =
      'p_conversation_id uuid, p_decision text, p_customer_name text, p_product text, p_need text, p_budget text, p_timeline text, p_preference text, p_score integer, p_reason text, p_follow_up_date date, p_next_action text, p_need_type text, p_initial_data jsonb';
  IF v_oid IS NULL THEN RAISE EXCEPTION 'RPC hm_review_whatsapp_conversation signature not found'; END IF;
  v_definition := pg_get_functiondef(v_oid);
  IF position(v_old in v_definition)=0 THEN RAISE EXCEPTION 'Expected legacy category validation not found in WhatsApp review RPC'; END IF;
  v_definition := replace(v_definition,v_old,v_new);
  EXECUTE v_definition;

  SELECT count(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='create_lead'
    AND pg_get_function_arguments(p.oid) LIKE '%p_need_type%';
  IF v_count <> 1 THEN RAISE EXCEPTION 'Expected exactly one create_lead overload with p_need_type; found %',v_count; END IF;

  SELECT p.oid INTO v_oid
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='create_lead'
    AND pg_get_function_arguments(p.oid) LIKE '%p_need_type%';
  v_definition := pg_get_functiondef(v_oid);
  IF position(v_old in v_definition)=0 THEN RAISE EXCEPTION 'Expected legacy category validation not found in create_lead'; END IF;
  v_definition := replace(v_definition,v_old,v_new);
  EXECUTE v_definition;
END
$migration$;

UPDATE public.leads
SET need_type='PEMBELIAN',
    initial_data=coalesce(initial_data,'{}'::jsonb) ||
      jsonb_build_object(
        'legacy_need_type','KREDIT/CICILAN',
        'payment_method',coalesce(nullif(initial_data->>'payment_method',''),'KREDIT'),
        'credit_details',jsonb_build_object(
          'product',initial_data->'product',
          'price',initial_data->'price',
          'tenor',initial_data->'tenor',
          'dp_budget',initial_data->'dp_budget',
          'credit_history',initial_data->'credit_history'
        )
      ),
    updated_at=now()
WHERE need_type='KREDIT/CICILAN';
