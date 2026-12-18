-- PHASE 07 — PostgreSQL RLS for Franchise Lifecycle, Compliance Matrix, NABL/QMS & CC Quality
ALTER TABLE franchise_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE franchise_training_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE state_compliance_matrix ENABLE ROW LEVEL SECURITY;
ALTER TABLE compliance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE qms_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE qms_iqc_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE qms_eqas_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE qms_equipment_reagents ENABLE ROW LEVEL SECURITY;
ALTER TABLE qms_competency_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE qms_nc_capa ENABLE ROW LEVEL SECURITY;
ALTER TABLE qms_risks_mrm_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE nabl_scope_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE cc_quality_monitoring ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fran_app_rls_all ON franchise_applications;
CREATE POLICY fran_app_rls_all ON franchise_applications FOR ALL
  USING (app_org_matches(organization_id) AND (branch_id IS NULL OR app_branch_allowed(branch_id) OR coalesce(current_setting('app.is_global_scope', true), 'false') = 'true'))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS fran_train_rls_all ON franchise_training_records;
CREATE POLICY fran_train_rls_all ON franchise_training_records FOR ALL
  USING (app_org_matches(organization_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS state_comp_rls_all ON state_compliance_matrix;
CREATE POLICY state_comp_rls_all ON state_compliance_matrix FOR ALL
  USING (app_org_matches(organization_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS comp_rec_rls_all ON compliance_records;
CREATE POLICY comp_rec_rls_all ON compliance_records FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS qms_doc_rls_all ON qms_documents;
CREATE POLICY qms_doc_rls_all ON qms_documents FOR ALL
  USING (app_org_matches(organization_id) AND (branch_id = 'GLOBAL' OR app_branch_allowed(branch_id)))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS qms_iqc_rls_all ON qms_iqc_runs;
CREATE POLICY qms_iqc_rls_all ON qms_iqc_runs FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS qms_eqas_rls_all ON qms_eqas_cycles;
CREATE POLICY qms_eqas_rls_all ON qms_eqas_cycles FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS qms_eq_reag_rls_all ON qms_equipment_reagents;
CREATE POLICY qms_eq_reag_rls_all ON qms_equipment_reagents FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS qms_comp_aud_rls_all ON qms_competency_audits;
CREATE POLICY qms_comp_aud_rls_all ON qms_competency_audits FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS qms_nc_rls_all ON qms_nc_capa;
CREATE POLICY qms_nc_rls_all ON qms_nc_capa FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS qms_rmc_rls_all ON qms_risks_mrm_complaints;
CREATE POLICY qms_rmc_rls_all ON qms_risks_mrm_complaints FOR ALL
  USING (app_org_matches(organization_id) AND (branch_id = 'GLOBAL' OR app_branch_allowed(branch_id)))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS nabl_scope_rls_all ON nabl_scope_records;
CREATE POLICY nabl_scope_rls_all ON nabl_scope_records FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS cc_qm_rls_all ON cc_quality_monitoring;
CREATE POLICY cc_qm_rls_all ON cc_quality_monitoring FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));
