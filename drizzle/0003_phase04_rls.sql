-- PHASE 04 — PostgreSQL RLS & Immutable Chain-of-Custody Trigger
ALTER TABLE specimens ENABLE ROW LEVEL SECURITY;
ALTER TABLE specimen_chain_of_custody ENABLE ROW LEVEL SECURITY;
ALTER TABLE dispatch_manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE dispatch_manifest_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE temperature_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE specimen_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS specimens_rls_all ON specimens;
CREATE POLICY specimens_rls_all ON specimens FOR ALL
  USING (app_org_matches(organization_id) AND (app_branch_allowed(source_branch_id) OR app_branch_allowed(destination_lab_id)))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS custody_rls_select ON specimen_chain_of_custody;
CREATE POLICY custody_rls_select ON specimen_chain_of_custody FOR SELECT
  USING (app_org_matches(organization_id) AND (branch_id = 'GLOBAL' OR app_branch_allowed(branch_id)));

DROP POLICY IF EXISTS custody_rls_insert ON specimen_chain_of_custody;
CREATE POLICY custody_rls_insert ON specimen_chain_of_custody FOR INSERT
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS manifests_rls_all ON dispatch_manifests;
CREATE POLICY manifests_rls_all ON dispatch_manifests FOR ALL
  USING (app_org_matches(organization_id) AND (app_branch_allowed(origin_branch_id) OR app_branch_allowed(destination_lab_id)))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS manifest_items_rls_all ON dispatch_manifest_items;
CREATE POLICY manifest_items_rls_all ON dispatch_manifest_items FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM dispatch_manifests m
      WHERE m.id = dispatch_manifest_items.manifest_id
        AND app_org_matches(m.organization_id)
        AND (app_branch_allowed(m.origin_branch_id) OR app_branch_allowed(m.destination_lab_id))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM dispatch_manifests m
      WHERE m.id = dispatch_manifest_items.manifest_id
        AND app_org_matches(m.organization_id)
    )
  );

DROP POLICY IF EXISTS temp_logs_rls_all ON temperature_logs;
CREATE POLICY temp_logs_rls_all ON temperature_logs FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS spec_alerts_rls_all ON specimen_alerts;
CREATE POLICY spec_alerts_rls_all ON specimen_alerts FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

-- Enforce append-only immutability on specimen_chain_of_custody
CREATE OR REPLACE FUNCTION prevent_custody_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'specimen_chain_of_custody is append-only; UPDATE and DELETE are prohibited';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_custody_immutable ON specimen_chain_of_custody;
CREATE TRIGGER trg_custody_immutable
  BEFORE UPDATE OR DELETE ON specimen_chain_of_custody
  FOR EACH ROW EXECUTE FUNCTION prevent_custody_mutation();
