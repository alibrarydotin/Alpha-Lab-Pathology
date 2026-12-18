-- PHASE 05 — PostgreSQL RLS & Immutable Report Version Trigger
ALTER TABLE lis_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE lis_result_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE lis_microscopy_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE lis_slide_annotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE lis_second_opinions ENABLE ROW LEVEL SECURITY;
ALTER TABLE lis_histo_blocks_slides ENABLE ROW LEVEL SECURITY;
ALTER TABLE lis_analyzer_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE lis_critical_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lis_cases_rls_all ON lis_cases;
CREATE POLICY lis_cases_rls_all ON lis_cases FOR ALL
  USING (
    app_org_matches(organization_id)
    AND (app_branch_allowed(source_branch_id) OR app_branch_allowed(performing_lab_id) OR app_branch_allowed(issuing_lab_id))
  )
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS lis_versions_rls_select ON lis_result_versions;
CREATE POLICY lis_versions_rls_select ON lis_result_versions FOR SELECT
  USING (app_org_matches(organization_id) AND (branch_id = 'GLOBAL' OR app_branch_allowed(branch_id)));

DROP POLICY IF EXISTS lis_versions_rls_insert ON lis_result_versions;
CREATE POLICY lis_versions_rls_insert ON lis_result_versions FOR INSERT
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS lis_images_rls_all ON lis_microscopy_images;
CREATE POLICY lis_images_rls_all ON lis_microscopy_images FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS lis_annotations_rls_all ON lis_slide_annotations;
CREATE POLICY lis_annotations_rls_all ON lis_slide_annotations FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS lis_secop_rls_all ON lis_second_opinions;
CREATE POLICY lis_secop_rls_all ON lis_second_opinions FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS lis_histo_rls_all ON lis_histo_blocks_slides;
CREATE POLICY lis_histo_rls_all ON lis_histo_blocks_slides FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS lis_analyzer_rls_all ON lis_analyzer_batches;
CREATE POLICY lis_analyzer_rls_all ON lis_analyzer_batches FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS lis_crit_rls_all ON lis_critical_alerts;
CREATE POLICY lis_crit_rls_all ON lis_critical_alerts FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

-- Enforce strict append-only immutability on lis_result_versions (preserves signed versions, amendments & addenda)
CREATE OR REPLACE FUNCTION prevent_lis_version_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'lis_result_versions is append-only; use AMENDMENT or ADDENDUM to create a new version';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_lis_versions_immutable ON lis_result_versions;
CREATE TRIGGER trg_lis_versions_immutable
  BEFORE UPDATE OR DELETE ON lis_result_versions
  FOR EACH ROW EXECUTE FUNCTION prevent_lis_version_mutation();
