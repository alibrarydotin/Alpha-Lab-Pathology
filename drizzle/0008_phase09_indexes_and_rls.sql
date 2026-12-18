-- PHASE 09 — Production Database Performance Composite & Partial Indexes
-- Safe & idempotent (IF NOT EXISTS). Covers hot branch-isolated clinical, specimen,
-- billing, notification, enquiry, and immutable audit query paths.

-- Patients: duplicate checks by phone digits + branch listings
CREATE INDEX IF NOT EXISTS idx_patients_org_phone_digits
  ON patients (organization_id, phone_digits);
CREATE INDEX IF NOT EXISTS idx_patients_branch_created
  ON patients (primary_branch_id, created_at DESC);

-- TRFs: branch workqueues & order lookup
CREATE INDEX IF NOT EXISTS idx_trfs_branch_status_created
  ON trfs (branch_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trfs_patient_record
  ON trfs (patient_record_id, created_at DESC);

-- Invoices & Payments: aging reports, reconciliation & settlement checks
CREATE INDEX IF NOT EXISTS idx_invoices_branch_settlement
  ON invoices (branch_id, settlement_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_unpaid_partial
  ON invoices (branch_id, due_amount_inr)
  WHERE due_amount_inr > 0;
CREATE INDEX IF NOT EXISTS idx_payments_invoice_status
  ON payments (invoice_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_gateway_order
  ON payments (gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

-- Specimens: barcode scan hot path, destination lab queue & custody lookup
CREATE INDEX IF NOT EXISTS idx_specimens_dest_lab_status
  ON specimens (destination_lab_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_specimens_source_branch_status
  ON specimens (source_branch_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_specimens_trf_id
  ON specimens (trf_id);

-- LIS Cases: pathologist worklist & department filtering
CREATE INDEX IF NOT EXISTS idx_lis_cases_performing_dept_status
  ON lis_cases (performing_lab_id, department, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lis_cases_patient_record
  ON lis_cases (patient_record_id, created_at DESC);

-- Audit Logs: immutable compliance timeline by org/branch/entity
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_branch_created
  ON audit_logs (organization_id, branch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_lookup
  ON audit_logs (entity_type, entity_id, created_at DESC);

-- Notifications: due dispatch scheduler & delivery monitoring
CREATE INDEX IF NOT EXISTS idx_notifications_pending_schedule
  ON notification_logs (status, scheduled_for)
  WHERE status IN ('QUEUED', 'SCHEDULED', 'RETRY');

-- Report Access Tokens: fast token validation
CREATE INDEX IF NOT EXISTS idx_report_access_tokens_active
  ON report_access_tokens (token_hash)
  WHERE revoked = false;

-- Public Enquiries: CRM triage queue
CREATE INDEX IF NOT EXISTS idx_public_enquiries_status_created
  ON public_enquiries (status, created_at DESC);
