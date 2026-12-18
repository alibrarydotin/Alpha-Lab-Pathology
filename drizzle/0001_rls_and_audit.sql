-- PHASE 01 & 02 — PostgreSQL Row-Level Security (RLS) & Immutable Audit Protection
-- Applied after Drizzle schema push (`npx drizzle-kit push --config=src/db/drizzle.config.ts --force`).
-- Session context variables set per transaction via parameterized `set_config(..., true)`:
--   app.current_org_id       (integer as text)
--   app.current_user_uid     (Firebase UID)
--   app.current_role         (one of the 17 roles)
--   app.is_global_scope      ('true' | 'false')
--   app.allowed_branch_ids   (comma-separated branch IDs)

-- Helper function: safe branch membership check from transaction GUC
CREATE OR REPLACE FUNCTION app_branch_allowed(target_branch text)
RETURNS boolean AS $$
BEGIN
  IF coalesce(current_setting('app.is_global_scope', true), 'false') = 'true' THEN
    RETURN true;
  END IF;
  IF coalesce(current_setting('app.current_org_id', true), '') = '' THEN
    RETURN true;
  END IF;
  RETURN target_branch = ANY(string_to_array(coalesce(current_setting('app.allowed_branch_ids', true), ''), ','));
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app_org_matches(target_org integer)
RETURNS boolean AS $$
BEGIN
  IF coalesce(current_setting('app.current_org_id', true), '') = '' THEN
    RETURN true;
  END IF;
  RETURN target_org::text = current_setting('app.current_org_id', true);
END;
$$ LANGUAGE plpgsql STABLE;

-- Enable RLS on tenant/branch-scoped tables
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE franchises ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE pathologists ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE equipment_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE test_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Policies: Branches (org match + global or allowed branch)
DROP POLICY IF EXISTS branches_rls_select ON branches;
CREATE POLICY branches_rls_select ON branches FOR SELECT
  USING (app_org_matches(organization_id) AND app_branch_allowed(id));

DROP POLICY IF EXISTS branches_rls_write ON branches;
CREATE POLICY branches_rls_write ON branches FOR ALL
  USING (app_org_matches(organization_id) AND coalesce(current_setting('app.is_global_scope', true), 'true') = 'true')
  WITH CHECK (app_org_matches(organization_id));

-- Policies: Franchises
DROP POLICY IF EXISTS franchises_rls_all ON franchises;
CREATE POLICY franchises_rls_all ON franchises FOR ALL
  USING (app_org_matches(organization_id) AND (branch_id IS NULL OR app_branch_allowed(branch_id)))
  WITH CHECK (app_org_matches(organization_id));

-- Policies: Doctors
DROP POLICY IF EXISTS doctors_rls_all ON doctors;
CREATE POLICY doctors_rls_all ON doctors FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(primary_branch_id))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(primary_branch_id));

-- Policies: Pathologists
DROP POLICY IF EXISTS pathologists_rls_all ON pathologists;
CREATE POLICY pathologists_rls_all ON pathologists FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(primary_branch_id))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(primary_branch_id));

-- Policies: Staff Members
DROP POLICY IF EXISTS staff_rls_all ON staff_members;
CREATE POLICY staff_rls_all ON staff_members FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(primary_branch_id))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(primary_branch_id));

-- Policies: Equipment Master
DROP POLICY IF EXISTS equipment_rls_all ON equipment_master;
CREATE POLICY equipment_rls_all ON equipment_master FOR ALL
  USING (app_org_matches(organization_id) AND app_branch_allowed(branch_id))
  WITH CHECK (app_org_matches(organization_id) AND app_branch_allowed(branch_id));

-- Policies: Test Mappings (visible if source or performing lab allowed)
DROP POLICY IF EXISTS test_mappings_rls_all ON test_mappings;
CREATE POLICY test_mappings_rls_all ON test_mappings FOR ALL
  USING (
    app_org_matches(organization_id)
    AND (app_branch_allowed(source_branch_id) OR app_branch_allowed(performing_lab_id))
  )
  WITH CHECK (app_org_matches(organization_id));

-- Policies: User Sessions (self or global admin)
DROP POLICY IF EXISTS user_sessions_rls_all ON user_sessions;
CREATE POLICY user_sessions_rls_all ON user_sessions FOR ALL
  USING (
    app_org_matches(organization_id)
    AND (
      coalesce(current_setting('app.current_user_uid', true), '') = ''
      OR user_uid = current_setting('app.current_user_uid', true)
      OR current_setting('app.current_role', true) IN ('SUPER_ADMIN', 'CENTRAL_ADMIN')
    )
  )
  WITH CHECK (app_org_matches(organization_id));

-- Policies: Audit Logs (append-only, read by org + branch/global)
DROP POLICY IF EXISTS audit_logs_rls_select ON audit_logs;
CREATE POLICY audit_logs_rls_select ON audit_logs FOR SELECT
  USING (app_org_matches(organization_id) AND (branch_id = 'GLOBAL' OR app_branch_allowed(branch_id)));

DROP POLICY IF EXISTS audit_logs_rls_insert ON audit_logs;
CREATE POLICY audit_logs_rls_insert ON audit_logs FOR INSERT
  WITH CHECK (app_org_matches(organization_id));

-- Enforce immutability of audit_logs via trigger (prevents UPDATE/DELETE even by app user)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; UPDATE and DELETE are prohibited';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
