/**
 * Isolated Demo Sandbox Reference Dataset
 * --------------------------------------
 * Strictly separated from verified production Firestore collections.
 * Used exclusively by the Demo Sandbox Evaluator and local verification tests.
 */
import {
  ACCREDITED_SCOPES,
  DEMO_AUDIT_LOGS,
  DEMO_CRITICAL_ALERTS,
  DEMO_DOCTORS,
  DEMO_FRANCHISES,
  DEMO_INVOICES,
  DEMO_RESULTS,
  DEMO_SPECIMENS,
  DEMO_TRFS,
  DEMO_QMS_RECORDS,
  NETWORK_BRANCHES,
  TEST_CATALOG,
} from '../../src/data/networkCatalog';

export const DEMO_SANDBOX_SNAPSHOT = {
  environment: 'DEMO_SANDBOX_ONLY',
  branches: NETWORK_BRANCHES,
  accreditedScopes: ACCREDITED_SCOPES,
  testCatalog: TEST_CATALOG,
  trfs: DEMO_TRFS,
  specimens: DEMO_SPECIMENS,
  results: DEMO_RESULTS,
  invoices: DEMO_INVOICES,
  criticalAlerts: DEMO_CRITICAL_ALERTS,
  franchises: DEMO_FRANCHISES,
  doctors: DEMO_DOCTORS,
  qmsRecords: DEMO_QMS_RECORDS,
  auditLogs: DEMO_AUDIT_LOGS,
};
