-- Allow every active Hello Majesty team profile to access its own sales-report finance summary.
-- Management keeps cross-outlet scope; facilitators keep their assigned area scope.
-- Other active team members remain limited to their profile outlet.
CREATE OR REPLACE FUNCTION public.facilitator_sales_finance_summary(
 p_start timestamptz, p_end timestamptz, p_outlet text DEFAULT NULL
) RETURNS TABLE(payment_method_id uuid, transaction_count bigint, payment_amount numeric)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE
 v_uid uuid := auth.uid();
 v_outlet text;
 v_management boolean := false;
 v_org_id uuid;
 v_org_name text;
 v_area_scope boolean := false;
 v_all_area boolean := false;
BEGIN
 IF v_uid IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start >= p_end THEN
   RAISE EXCEPTION 'Permintaan tidak valid';
 END IF;
 SELECT tp.outlet,coalesce(tp.is_management,false) INTO v_outlet,v_management
 FROM public.team_profiles tp WHERE tp.user_id=v_uid AND tp.active=true LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profil aktif tidak ditemukan'; END IF;
 IF NOT v_management THEN
   SELECT a.organization_id,oo.name INTO v_org_id,v_org_name
   FROM public.team_role_assignments a
   JOIN public.operating_organizations oo ON oo.id=a.organization_id AND oo.active=true
   WHERE a.user_id=v_uid AND a.active=true
     AND upper(replace(trim(coalesce(a.role,'')),'_',' '))='FASILITATOR'
     AND upper(trim(coalesce(a.scope_type,'')))='AREA'
   ORDER BY a.updated_at DESC NULLS LAST LIMIT 1;
   v_area_scope := v_org_id IS NOT NULL;
   IF v_area_scope THEN
     v_all_area := nullif(trim(coalesce(p_outlet,'')),'') IS NULL
       OR lower(trim(p_outlet))=lower(trim(v_org_name))
       OR lower(trim(p_outlet))='semua outlet'
       OR lower(trim(public.hm_canonical_operating_area_label(p_outlet)))=lower(trim(v_org_name));
     IF NOT v_all_area AND NOT EXISTS (
       SELECT 1 FROM public.outlets o
       WHERE o.organization_id=v_org_id AND o.active=true
         AND (lower(trim(o.name))=lower(trim(p_outlet))
           OR lower(trim(coalesce(o.internal_label,'')))=lower(trim(p_outlet))
           OR (o.code='MAJESTY_PLAZA_IPHONE' AND lower(trim(p_outlet))='majesty plaza iphone')
           OR (o.code='MAJESTY_REFILL_PHONE' AND lower(trim(p_outlet))='majesty refill phone')
           OR (o.code='MAJESTY_SPACE' AND lower(trim(p_outlet))='majesty space'))
     ) THEN RAISE EXCEPTION 'Akses outlet tidak diizinkan'; END IF;
   ELSIF nullif(trim(coalesce(p_outlet,'')),'') IS NOT NULL
     AND lower(trim(p_outlet)) NOT IN ('semua outlet',lower(trim(coalesce(v_outlet,'')))) THEN
     RAISE EXCEPTION 'Akses outlet tidak diizinkan';
   END IF;
 END IF;
 RETURN QUERY
 WITH scoped_sales AS (
   SELECT st.id,st.sale_price,st.discount,st.finance_payment_method_id
   FROM public.sales_transactions st
   WHERE st.sold_at>=p_start AND st.sold_at<p_end
     AND coalesce(st.is_cancelled,false)=false
     AND (
       (v_management AND (
         nullif(trim(coalesce(p_outlet,'')),'') IS NULL
         OR lower(trim(p_outlet))='semua outlet'
         OR lower(trim(st.outlet))=lower(trim(p_outlet))
       ))
       OR
       (v_area_scope AND (
         (v_all_area AND EXISTS (
           SELECT 1 FROM public.outlets o
           WHERE o.organization_id=v_org_id AND o.active=true
             AND (lower(trim(o.name))=lower(trim(st.outlet))
               OR lower(trim(coalesce(o.internal_label,'')))=lower(trim(st.outlet))
               OR (o.code='MAJESTY_PLAZA_IPHONE' AND lower(trim(st.outlet))='majesty plaza iphone')
               OR (o.code='MAJESTY_REFILL_PHONE' AND lower(trim(st.outlet))='majesty refill phone')
               OR (o.code='MAJESTY_SPACE' AND lower(trim(st.outlet))='majesty space'))
         ))
         OR (NOT v_all_area AND lower(trim(st.outlet))=lower(trim(p_outlet)))
       ))
       OR
       (NOT v_management AND NOT v_area_scope
         AND lower(trim(coalesce(st.outlet,'')))=lower(trim(coalesce(v_outlet,''))))
     )
 ), payment_lines AS (
   SELECT ss.id,sp.payment_method_id,sp.amount
   FROM scoped_sales ss JOIN public.sales_payments sp ON sp.sale_id=ss.id
   WHERE sp.reversed_at IS NULL AND sp.payment_method_id IS NOT NULL
 ), finance_only AS (
   SELECT ss.id,ss.finance_payment_method_id AS payment_method_id,
     (coalesce(ss.sale_price,0)-coalesce(ss.discount,0)) AS amount
   FROM scoped_sales ss
   WHERE ss.finance_payment_method_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.sales_payments sp WHERE sp.sale_id=ss.id AND sp.reversed_at IS NULL)
 ), all_lines AS (
   SELECT * FROM payment_lines UNION ALL SELECT * FROM finance_only
 )
 SELECT al.payment_method_id,count(DISTINCT al.id),coalesce(sum(al.amount),0)
 FROM all_lines al GROUP BY al.payment_method_id;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.facilitator_sales_report_rows(timestamptz,timestamptz,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.facilitator_sales_profit_total(timestamptz,timestamptz,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.facilitator_sales_finance_summary(timestamptz,timestamptz,text) TO authenticated;
