-- PHASE 08 — PostgreSQL RLS for Website CMS, Blog, FAQs, Feedback & Public Enquiries
ALTER TABLE cms_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE blog_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE faq_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_enquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cms_blocks_rls_all ON cms_blocks;
CREATE POLICY cms_blocks_rls_all ON cms_blocks FOR ALL
  USING (app_org_matches(organization_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS blog_posts_rls_all ON blog_posts;
CREATE POLICY blog_posts_rls_all ON blog_posts FOR ALL
  USING (app_org_matches(organization_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS faq_items_rls_all ON faq_items;
CREATE POLICY faq_items_rls_all ON faq_items FOR ALL
  USING (app_org_matches(organization_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS patient_feedback_rls_all ON patient_feedback;
CREATE POLICY patient_feedback_rls_all ON patient_feedback FOR ALL
  USING (app_org_matches(organization_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS public_enquiries_rls_all ON public_enquiries;
CREATE POLICY public_enquiries_rls_all ON public_enquiries FOR ALL
  USING (
    app_org_matches(organization_id)
    AND (
      branch_id IS NULL
      OR app_branch_allowed(branch_id)
      OR coalesce(current_setting('app.is_global_scope', true), 'false') = 'true'
    )
  )
  WITH CHECK (app_org_matches(organization_id));
