-- 2026-12-06: Area-first lead workflow and attribution snapshots.
-- Applied to the linked Supabase project. This migration preserves outlet-level
-- stock/payment accounting while scoping team permissions to operating areas.

BEGIN;

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS facilitator_user_id uuid REFERENCES public.team_profiles(user_id),
  ADD COLUMN IF NOT EXISTS content_creator_user_id uuid REFERENCES public.team_profiles(user_id),
  ADD COLUMN IF NOT EXISTS operating_organization_id uuid REFERENCES public.operating_organizations(id);

ALTER TABLE public.sales_transactions
  ADD COLUMN IF NOT EXISTS facilitator_user_id uuid REFERENCES public.team_profiles(user_id),
  ADD COLUMN IF NOT EXISTS content_creator_user_id uuid REFERENCES public.team_profiles(user_id),
  ADD COLUMN IF NOT EXISTS operating_organization_id uuid REFERENCES public.operating_organizations(id),
  ADD COLUMN IF NOT EXISTS facilitator_commission numeric NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS leads_operating_org_active_idx
  ON public.leads(operating_organization_id, created_at DESC) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS sales_transactions_operating_org_sold_at_idx
  ON public.sales_transactions(operating_organization_id, sold_at DESC) WHERE is_cancelled=false;

CREATE OR REPLACE FUNCTION public.hm_snapshot_lead_area_attribution()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_creator_id uuid; v_facilitator uuid; v_org uuid;
BEGIN
  IF nullif(trim(NEW.content_creator),'') IS NOT NULL THEN
    SELECT tp.user_id INTO v_creator_id FROM public.team_profiles tp
    WHERE lower(trim(tp.name))=lower(trim(NEW.content_creator)) AND tp.active=true
    ORDER BY tp.created_at DESC LIMIT 1;
    SELECT a.facilitator_user_id INTO v_facilitator
    FROM public.content_creator_facilitator_assignments a
    WHERE lower(trim(a.content_creator_name))=lower(trim(NEW.content_creator)) AND a.active=true
    ORDER BY a.updated_at DESC LIMIT 1;
  END IF;
  IF NEW.operating_organization_id IS NULL THEN
    SELECT o.organization_id INTO v_org FROM public.outlets o
    WHERE o.active=true AND lower(trim(coalesce(o.internal_label,o.name)))=lower(trim(coalesce(NEW.outlet,''))) LIMIT 1;
    IF v_org IS NULL AND lower(trim(coalesce(NEW.outlet,''))) IN ('jatim','hello majesty jatim') THEN
      SELECT id INTO v_org FROM public.operating_organizations WHERE code='HELLO_MAJESTY_JATIM' AND active=true LIMIT 1;
    ELSIF v_org IS NULL AND lower(trim(coalesce(NEW.outlet,''))) IN ('bali','hello majesty bali') THEN
      SELECT id INTO v_org FROM public.operating_organizations WHERE code='HELLO_MAJESTY_BALI' AND active=true LIMIT 1;
    END IF;
  ELSE v_org:=NEW.operating_organization_id;
  END IF;
  NEW.content_creator_user_id:=coalesce(NEW.content_creator_user_id,v_creator_id);
  NEW.facilitator_user_id:=coalesce(NEW.facilitator_user_id,v_facilitator);
  NEW.operating_organization_id:=coalesce(NEW.operating_organization_id,v_org);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_hm_snapshot_lead_area_attribution ON public.leads;
CREATE TRIGGER trg_hm_snapshot_lead_area_attribution
BEFORE INSERT OR UPDATE OF content_creator,outlet ON public.leads
FOR EACH ROW EXECUTE FUNCTION public.hm_snapshot_lead_area_attribution();

CREATE OR REPLACE FUNCTION public.hm_snapshot_sale_area_attribution()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_lead public.leads%rowtype; v_org uuid;
BEGIN
  IF NEW.lead_id IS NOT NULL THEN
    SELECT * INTO v_lead FROM public.leads WHERE id=NEW.lead_id;
    IF FOUND THEN
      NEW.content_creator_user_id:=coalesce(NEW.content_creator_user_id,v_lead.content_creator_user_id);
      NEW.facilitator_user_id:=coalesce(NEW.facilitator_user_id,v_lead.facilitator_user_id);
      NEW.operating_organization_id:=coalesce(NEW.operating_organization_id,v_lead.operating_organization_id);
      NEW.cs_pic:=coalesce(NEW.cs_pic,v_lead.cs,v_lead.cs_claimed_by);
    END IF;
  END IF;
  IF NEW.operating_organization_id IS NULL THEN
    SELECT organization_id INTO v_org FROM public.outlets
    WHERE active=true AND lower(trim(coalesce(internal_label,name)))=lower(trim(coalesce(NEW.outlet,''))) LIMIT 1;
    NEW.operating_organization_id:=v_org;
  END IF;
  IF NEW.sales_closing IS NULL AND NEW.sales_user_id IS NOT NULL THEN
    SELECT name INTO NEW.sales_closing FROM public.team_profiles
    WHERE user_id=NEW.sales_user_id AND active=true LIMIT 1;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_hm_snapshot_sale_area_attribution ON public.sales_transactions;
CREATE TRIGGER trg_hm_snapshot_sale_area_attribution
BEFORE INSERT ON public.sales_transactions
FOR EACH ROW EXECUTE FUNCTION public.hm_snapshot_sale_area_attribution();

UPDATE public.leads l
SET content_creator_user_id=coalesce(l.content_creator_user_id,tp.user_id),
    facilitator_user_id=coalesce(l.facilitator_user_id,a.facilitator_user_id),
    operating_organization_id=coalesce(l.operating_organization_id,
      (SELECT o.organization_id FROM public.outlets o WHERE o.active=true
       AND lower(trim(coalesce(o.internal_label,o.name)))=lower(trim(coalesce(l.outlet,''))) LIMIT 1),
      (SELECT id FROM public.operating_organizations WHERE code=CASE
        WHEN lower(trim(coalesce(l.outlet,''))) IN ('jatim','hello majesty jatim') THEN 'HELLO_MAJESTY_JATIM'
        WHEN lower(trim(coalesce(l.outlet,''))) IN ('bali','hello majesty bali') THEN 'HELLO_MAJESTY_BALI' END LIMIT 1))
FROM public.team_profiles tp
LEFT JOIN public.content_creator_facilitator_assignments a
  ON lower(trim(a.content_creator_name))=lower(trim(tp.name)) AND a.active=true
WHERE lower(trim(tp.name))=lower(trim(l.content_creator)) AND tp.active=true;

UPDATE public.sales_transactions st
SET content_creator_user_id=coalesce(st.content_creator_user_id,l.content_creator_user_id),
    facilitator_user_id=coalesce(st.facilitator_user_id,l.facilitator_user_id),
    operating_organization_id=coalesce(st.operating_organization_id,l.operating_organization_id)
FROM public.leads l WHERE st.lead_id=l.id;

CREATE OR REPLACE FUNCTION public.claim_lead(p_lead_id text,p_role text)
RETURNS public.leads LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_uid uuid:=auth.uid(); v_profile public.team_profiles%rowtype;
        v_lead public.leads%rowtype; v_area_access boolean:=false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF upper(p_role) NOT IN ('CS','SALES') THEN RAISE EXCEPTION 'Invalid role'; END IF;
  SELECT * INTO v_profile FROM public.team_profiles WHERE user_id=v_uid AND active=true LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active team profile not found'; END IF;
  IF coalesce(v_profile.is_management,false) THEN RAISE EXCEPTION 'Management cannot claim leads'; END IF;
  SELECT * INTO v_lead FROM public.leads WHERE lead_id=p_lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead tidak ditemukan'; END IF;
  IF v_lead.operating_organization_id IS NOT NULL THEN
    SELECT EXISTS(SELECT 1 FROM public.operating_org_members m
      WHERE m.user_id=v_uid AND m.active=true
      AND m.organization_id=v_lead.operating_organization_id) INTO v_area_access;
  ELSE
    SELECT EXISTS(SELECT 1 FROM public.operating_org_members m
      JOIN public.outlets o ON o.organization_id=m.organization_id AND o.active=true
      WHERE m.user_id=v_uid AND m.active=true
      AND lower(trim(coalesce(o.internal_label,o.name,'')))=lower(trim(coalesce(v_lead.outlet,''))))
      INTO v_area_access;
  END IF;
  IF NOT v_area_access THEN RAISE EXCEPTION 'Lead berada di luar area operasional Anda'; END IF;
  IF upper(p_role)='CS' THEN
    IF NOT public.has_active_role(v_uid,'CS') THEN RAISE EXCEPTION 'Role CS aktif tidak ditemukan'; END IF;
    IF v_lead.cs_claimed_by IS NOT NULL THEN RAISE EXCEPTION 'Lead sudah di-claim oleh CS %.',v_lead.cs_claimed_by; END IF;
    IF coalesce(v_lead.status_lead,'')<>'AVAILABLE' THEN RAISE EXCEPTION 'Lead is not available for CS claim'; END IF;
    IF v_lead.archived_at IS NOT NULL OR v_lead.created_at<now()-interval '7 days' THEN RAISE EXCEPTION 'Lead sudah melewati masa aktif 7 hari'; END IF;
    UPDATE public.leads SET cs=v_profile.name,cs_claimed_by=v_profile.name,claimed_at=now(),status_lead='CS LOCK'
      WHERE id=v_lead.id RETURNING * INTO v_lead;
  ELSE
    IF NOT public.has_active_role(v_uid,'SALES') THEN RAISE EXCEPTION 'Role SALES aktif tidak ditemukan'; END IF;
    IF v_lead.need_type='SERVICE' THEN RAISE EXCEPTION 'Lead SERVICE tidak masuk alur Claim Sales. Lanjutkan melalui alur Service.'; END IF;
    IF v_lead.sales_handover_at IS NULL THEN RAISE EXCEPTION 'Lead belum masuk antrean handover Sales'; END IF;
    IF v_lead.sales_handover_at<now()-interval '7 days' OR v_lead.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Handover sudah melewati masa aktif 7 hari'; END IF;
    IF v_lead.sales_claimed_by IS NOT NULL THEN RAISE EXCEPTION 'Lead sudah di-claim oleh Sales %.',v_lead.sales_claimed_by; END IF;
    IF v_lead.cs_claimed_by=v_profile.name THEN RAISE EXCEPTION 'CS dan Sales harus orang berbeda pada lead yang sama'; END IF;
    UPDATE public.leads SET sales_pic=v_profile.name,sales_claimed_by=v_profile.name,
      sales_claimed_at=now(),status_lead='HANDLE',next_action='Sales sedang handle'
      WHERE id=v_lead.id RETURNING * INTO v_lead;
  END IF;
  RETURN v_lead;
END $$;

CREATE OR REPLACE FUNCTION public.hm_is_sales_handover_recipient(p_user_id uuid,p_lead_uuid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.leads l
    JOIN public.team_profiles tp ON tp.user_id=p_user_id AND tp.active=true
      AND coalesce(tp.is_management,false)=false
    WHERE l.id=p_lead_uuid AND l.sales_handover_at IS NOT NULL
      AND l.sales_handover_at>=now()-interval '7 days'
      AND l.sales_claimed_by IS NULL AND l.archived_at IS NULL
      AND l.need_type IS DISTINCT FROM 'SERVICE'
      AND public.has_active_role(p_user_id,'SALES')
      AND l.operating_organization_id IS NOT NULL
      AND EXISTS(SELECT 1 FROM public.operating_org_members m
        WHERE m.user_id=p_user_id AND m.active=true
          AND m.organization_id=l.operating_organization_id)
  );
$$;

CREATE OR REPLACE FUNCTION public.handover_lead_to_sales(p_lead_id text)
RETURNS public.leads LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_uid uuid:=auth.uid(); v_profile public.team_profiles%rowtype;
        v_lead public.leads%rowtype; v_area_access boolean:=false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO v_profile FROM public.team_profiles WHERE user_id=v_uid AND active=true LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active team profile not found'; END IF;
  IF coalesce(v_profile.is_management,false) THEN RAISE EXCEPTION 'Management cannot handover leads'; END IF;
  IF NOT public.has_active_role(v_uid,'CS') THEN RAISE EXCEPTION 'Role CS aktif tidak ditemukan'; END IF;
  SELECT * INTO v_lead FROM public.leads WHERE lead_id=p_lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead not found'; END IF;
  IF v_lead.operating_organization_id IS NOT NULL THEN
    SELECT EXISTS(SELECT 1 FROM public.operating_org_members m
      WHERE m.user_id=v_uid AND m.active=true
      AND m.organization_id=v_lead.operating_organization_id) INTO v_area_access;
  ELSE
    SELECT EXISTS(SELECT 1 FROM public.operating_org_members m
      JOIN public.outlets o ON o.organization_id=m.organization_id AND o.active=true
      WHERE m.user_id=v_uid AND m.active=true
      AND lower(trim(coalesce(o.internal_label,o.name,'')))=lower(trim(coalesce(v_lead.outlet,''))))
      INTO v_area_access;
  END IF;
  IF NOT v_area_access THEN RAISE EXCEPTION 'Lead berada di luar area operasional Anda'; END IF;
  IF v_lead.need_type='SERVICE' THEN RAISE EXCEPTION 'Lead SERVICE harus menggunakan alur Service'; END IF;
  IF v_lead.cs_claimed_by IS DISTINCT FROM v_profile.name THEN RAISE EXCEPTION 'Hanya CS Owner yang dapat handover lead'; END IF;
  IF v_lead.sales_claimed_by IS NOT NULL THEN RAISE EXCEPTION 'Lead sudah di-claim Sales %.',v_lead.sales_claimed_by; END IF;
  IF v_lead.sales_handover_at IS NOT NULL THEN RAISE EXCEPTION 'Lead sudah di-handover ke Sales'; END IF;
  UPDATE public.leads SET sales_handover_at=now(),sales_handover_by=v_profile.name,
    next_action='Menunggu Sales claim',updated_at=now()
    WHERE id=v_lead.id RETURNING * INTO v_lead;
  RETURN v_lead;
END $$;


-- Normalize transaction-area snapshots for legacy outlet labels used by sales.
CREATE OR REPLACE FUNCTION public.hm_snapshot_sale_area_attribution()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $
DECLARE v_lead public.leads%rowtype; v_org uuid;
BEGIN
  IF NEW.lead_id IS NOT NULL THEN
    SELECT * INTO v_lead FROM public.leads WHERE id=NEW.lead_id;
    IF FOUND THEN
      NEW.content_creator_user_id:=coalesce(NEW.content_creator_user_id,v_lead.content_creator_user_id);
      NEW.facilitator_user_id:=coalesce(NEW.facilitator_user_id,v_lead.facilitator_user_id);
      NEW.operating_organization_id:=coalesce(NEW.operating_organization_id,v_lead.operating_organization_id);
      NEW.cs_pic:=coalesce(NEW.cs_pic,v_lead.cs,v_lead.cs_claimed_by);
    END IF;
  END IF;
  IF NEW.operating_organization_id IS NULL THEN
    SELECT organization_id INTO v_org FROM public.outlets
    WHERE active=true AND lower(trim(coalesce(internal_label,name)))=lower(trim(coalesce(NEW.outlet,''))) LIMIT 1;
    IF v_org IS NULL AND lower(trim(coalesce(NEW.outlet,''))) IN
      ('majesty refill phone','majesty space','majesty cell','majesty gadget','majesty store') THEN
      SELECT id INTO v_org FROM public.operating_organizations
      WHERE code='HELLO_MAJESTY_JATIM' AND active=true LIMIT 1;
    ELSIF v_org IS NULL AND lower(trim(coalesce(NEW.outlet,'')))='majesty plaza iphone' THEN
      SELECT id INTO v_org FROM public.operating_organizations
      WHERE code='HELLO_MAJESTY_BALI' AND active=true LIMIT 1;
    END IF;
    NEW.operating_organization_id:=v_org;
  END IF;
  IF NEW.sales_closing IS NULL AND NEW.sales_user_id IS NOT NULL THEN
    SELECT name INTO NEW.sales_closing FROM public.team_profiles
    WHERE user_id=NEW.sales_user_id AND active=true LIMIT 1;
  END IF;
  RETURN NEW;
END $;

UPDATE public.sales_transactions
SET operating_organization_id=(
  SELECT id FROM public.operating_organizations
  WHERE code=CASE
    WHEN lower(trim(outlet)) IN ('majesty refill phone','majesty space','majesty cell','majesty gadget','majesty store')
      THEN 'HELLO_MAJESTY_JATIM'
    WHEN lower(trim(outlet))='majesty plaza iphone' THEN 'HELLO_MAJESTY_BALI'
  END LIMIT 1
)
WHERE operating_organization_id IS NULL
  AND lower(trim(coalesce(outlet,''))) IN
    ('majesty refill phone','majesty space','majesty cell','majesty gadget','majesty store','majesty plaza iphone');

COMMIT;
