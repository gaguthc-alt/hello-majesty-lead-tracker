-- WhatsApp message history follows the lead's operating organization,
-- not the member's legacy primary outlet label.
DROP POLICY IF EXISTS whatsapp_messages_select_authenticated ON public.whatsapp_messages;

CREATE POLICY whatsapp_messages_select_area_team
ON public.whatsapp_messages
FOR SELECT
TO authenticated
USING (
  public.is_management()
  OR sent_by_user_id = auth.uid()
  OR EXISTS (
    SELECT 1
    FROM public.leads l
    JOIN public.team_profiles p
      ON p.user_id = auth.uid()
     AND p.active = true
    WHERE l.lead_id = whatsapp_messages.lead_id
      AND l.archived_at IS NULL
      AND (
        l.cs_claimed_by = p.name
        OR l.sales_claimed_by = p.name
        OR (
          l.operating_organization_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.team_role_assignments ra
            WHERE ra.user_id = auth.uid()
              AND ra.active = true
              AND ra.organization_id = l.operating_organization_id
              AND upper(trim(coalesce(ra.scope_type,''))) = 'AREA'
              AND upper(replace(trim(coalesce(ra.role,'')),'_',' ')) IN
                  ('CS','SALES','FASILITATOR')
          )
          AND (
            public.has_active_role(auth.uid(),'CS')
            OR public.has_active_role(auth.uid(),'SALES')
            OR public.has_active_role(auth.uid(),'FASILITATOR')
          )
        )
      )
  )
);
