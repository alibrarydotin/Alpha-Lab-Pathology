-- PHASE 03 — PostgreSQL Row-Level Security (RLS) for Patient, Document, TRF, Invoice, Discount & Payment tables
-- Applied after `drizzle-kit push` updates schema.

ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_qr_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE trfs ENABLE ROW LEVEL SECURITY;
ALTER TABLE trf_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE discount_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS patients_rls_all ON patients;
CREATE POLICY patients_rls_all ON patients FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(primary_branch_id))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(primary_branch_id));

DROP POLICY IF EXISTS doctor_qr_rls_all ON doctor_qr_tokens;
CREATE POLICY doctor_qr_rls_all ON doctor_qr_tokens FOR ALL
  USING (app_org_matches(organization_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS trfs_rls_all ON trfs;
CREATE POLICY trfs_rls_all ON trfs FOR ALL
  USING (app_org_matches(organization_id) AND (app_branch_allowed(branch_id) OR app_branch_allowed(collection_centre_id)))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(branch_id));

DROP POLICY IF EXISTS trf_items_rls_all ON trf_items;
CREATE POLICY trf_items_rls_all ON trf_items FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM trfs t
      WHERE t.id = trf_items.trf_id
        AND app_org_matches(t.organization_id)
        AND (app_branch_allowed(t.branch_id) OR app_branch_allowed(t.collection_centre_id))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM trfs t
      WHERE t.id = trf_items.trf_id
        AND app_org_matches(t.organization_id)
    )
  );

DROP POLICY IF EXISTS patient_docs_rls_all ON patient_documents;
CREATE POLICY patient_docs_rls_all ON patient_documents FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(branch_id));

DROP POLICY IF EXISTS invoices_rls_all ON invoices;
CREATE POLICY invoices_rls_all ON invoices FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(branch_id));

DROP POLICY IF EXISTS discount_approvals_rls_all ON discount_approvals;
CREATE POLICY discount_approvals_rls_all ON discount_approvals FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(branch_id));

DROP POLICY IF EXISTS payments_rls_all ON payments;
CREATE POLICY payments_rls_all ON payments FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(branch_id));
