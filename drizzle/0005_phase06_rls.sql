-- PHASE 06 — PostgreSQL RLS for Finance, Accounting, Clearance & Communication tables
ALTER TABLE bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_register_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE franchise_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_clearance_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_access_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bank_acc_rls_all ON bank_accounts;
CREATE POLICY bank_acc_rls_all ON bank_accounts FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS cash_reg_rls_all ON cash_registers;
CREATE POLICY cash_reg_rls_all ON cash_registers FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS cash_entry_rls_all ON cash_register_entries;
CREATE POLICY cash_entry_rls_all ON cash_register_entries FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS refunds_rls_all ON refunds_reversals;
CREATE POLICY refunds_rls_all ON refunds_reversals FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS credit_notes_rls_all ON credit_notes;
CREATE POLICY credit_notes_rls_all ON credit_notes FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS fran_settle_rls_all ON franchise_settlements;
CREATE POLICY fran_settle_rls_all ON franchise_settlements FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS fin_clearance_rls_all ON financial_clearance_rules;
CREATE POLICY fin_clearance_rls_all ON financial_clearance_rules FOR ALL
  USING (app_org_matches(organization_id) AND (branch_id = 'DEFAULT' OR app_branch_allowed(branch_id)))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS rep_tok_rls_all ON report_access_tokens;
CREATE POLICY rep_tok_rls_all ON report_access_tokens FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));

DROP POLICY IF EXISTS notif_logs_rls_all ON notification_logs;
CREATE POLICY notif_logs_rls_all ON notification_logs FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id));
