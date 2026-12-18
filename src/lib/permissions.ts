import type { UserAccount, UserRole } from '../types/domain';

export type PortalModuleKey =
  | 'overview'
  | 'reception'
  | 'phlebotomy'
  | 'accession'
  | 'logistics'
  | 'analyzer'
  | 'specialty'
  | 'billing'
  | 'franchise'
  | 'doctor_crm'
  | 'patient_portal'
  | 'qms'
  | 'compliance'
  | 'hr'
  | 'admin'
  | 'master_data'
  | 'security'
  | 'audit';

export type PermissionKey =
  | 'org:manage'
  | 'master:read'
  | 'master:write'
  | 'catalog:write'
  | 'pricing:write'
  | 'mapping:write'
  | 'users:manage'
  | 'sessions:manage'
  | 'audit:read'
  | 'qms:manage'
  | 'hr:manage'
  | 'franchise:manage'
  | 'billing:manage'
  | 'lims:operate'
  | 'report:draft'
  | 'report:sign';

export interface RoleDefinition {
  role: UserRole;
  label: string;
  globalScope: boolean;
  mfaRecommended: boolean;
  modules: PortalModuleKey[];
  description: string;
}

export const ROLE_DEFINITIONS: Record<UserRole, RoleDefinition> = {
  SUPER_ADMIN: {
    role: 'SUPER_ADMIN',
    label: 'Super Admin',
    globalScope: true,
    mfaRecommended: true,
    modules: [
      'overview', 'master_data', 'admin', 'security', 'reception', 'phlebotomy',
      'accession', 'logistics', 'analyzer', 'specialty', 'billing', 'franchise',
      'doctor_crm', 'qms', 'compliance', 'hr', 'audit',
    ],
    description: 'Network-wide governance, branch/role provisioning, and read-only immutable audit oversight.',
  },
  CENTRAL_ADMIN: {
    role: 'CENTRAL_ADMIN',
    label: 'Central Admin',
    globalScope: true,
    mfaRecommended: true,
    modules: [
      'overview', 'master_data', 'admin', 'security', 'reception', 'accession',
      'logistics', 'billing', 'franchise', 'doctor_crm', 'qms', 'compliance', 'hr', 'audit',
    ],
    description: 'Central operations, test catalogue, pricing offers, and multi-state hub administration.',
  },
  FRANCHISE_OWNER: {
    role: 'FRANCHISE_OWNER',
    label: 'Franchise Owner',
    globalScope: false,
    mfaRecommended: true,
    modules: ['overview', 'reception', 'billing', 'franchise', 'qms', 'security'],
    description: 'Assigned franchise centre financials, agreement status, renewals, and operational KPIs.',
  },
  COLLECTION_CENTRE: {
    role: 'COLLECTION_CENTRE',
    label: 'Collection Centre',
    globalScope: false,
    mfaRecommended: false,
    modules: ['overview', 'reception', 'phlebotomy', 'logistics', 'billing', 'security'],
    description: 'Patient intake, digital TRF, sample collection, courier handover, and billing receipts.',
  },
  DOCTOR: {
    role: 'DOCTOR',
    label: 'Doctor',
    globalScope: false,
    mfaRecommended: false,
    modules: ['overview', 'doctor_crm', 'security'],
    description: 'Verified clinic profile, QR-TRF generation, patient reports, CME updates, and service statements.',
  },
  PATIENT: {
    role: 'PATIENT',
    label: 'Patient',
    globalScope: false,
    mfaRecommended: false,
    modules: ['overview', 'patient_portal', 'security'],
    description: 'Personal bookings, sample tracking, online prepayment, verified PDF reports, and DPDP consent.',
  },
  RECEPTION: {
    role: 'RECEPTION',
    label: 'Reception',
    globalScope: false,
    mfaRecommended: false,
    modules: ['overview', 'reception', 'billing', 'security'],
    description: 'Walk-in patient registration, digital TRF, clinical history uploads, and billing counter.',
  },
  PHLEBOTOMIST: {
    role: 'PHLEBOTOMIST',
    label: 'Phlebotomist',
    globalScope: false,
    mfaRecommended: false,
    modules: ['overview', 'phlebotomy', 'logistics', 'security'],
    description: 'Home & centre draw queue, barcode printing, draw timestamps, and sample condition entry.',
  },
  SAMPLE_ACCESSION: {
    role: 'SAMPLE_ACCESSION',
    label: 'Sample Accession',
    globalScope: false,
    mfaRecommended: false,
    modules: ['overview', 'accession', 'logistics', 'security'],
    description: 'Receiving desk barcode scans, sample acceptance/rejection, and non-repeatable specimen guard.',
  },
  LAB_TECHNICIAN: {
    role: 'LAB_TECHNICIAN',
    label: 'Laboratory Technician',
    globalScope: false,
    mfaRecommended: true,
    modules: ['overview', 'accession', 'analyzer', 'specialty', 'qms', 'security'],
    description: 'Analyzer ingestion, manual worksheet entry, microscopy uploads, and daily IQC logging.',
  },
  PATHOLOGIST: {
    role: 'PATHOLOGIST',
    label: 'Pathologist',
    globalScope: false,
    mfaRecommended: true,
    modules: ['overview', 'specialty', 'qms', 'security'],
    description: 'Specialty diagnostic reporting, critical alerts, second-opinion requests, digital signature, and amendments.',
  },
  CONSULTING_PATHOLOGIST: {
    role: 'CONSULTING_PATHOLOGIST',
    label: 'Consulting Pathologist',
    globalScope: false,
    mfaRecommended: true,
    modules: ['overview', 'specialty', 'security'],
    description: 'Scoped review and advisory sign-off on referred second-opinion histopathology/cytology cases.',
  },
  QUALITY_MANAGER: {
    role: 'QUALITY_MANAGER',
    label: 'Quality Manager',
    globalScope: true,
    mfaRecommended: true,
    modules: ['overview', 'master_data', 'qms', 'compliance', 'security', 'audit'],
    description: 'ISO 15189:2022 SOPs, IQC/EQAS oversight, CAPA, risk register, and NABL test scope approvals.',
  },
  ACCOUNTS: {
    role: 'ACCOUNTS',
    label: 'Accounts',
    globalScope: true,
    mfaRecommended: true,
    modules: ['overview', 'billing', 'franchise', 'security'],
    description: 'Payment gateway webhook reconciliation, bank/UTR matching, refunds, and credit approvals.',
  },
  LOGISTICS: {
    role: 'LOGISTICS',
    label: 'Logistics',
    globalScope: false,
    mfaRecommended: false,
    modules: ['overview', 'logistics', 'accession', 'security'],
    description: 'Inter-branch specimen pickup manifests, cold-chain temperature monitoring, and reference lab transit.',
  },
  HR: {
    role: 'HR',
    label: 'HR',
    globalScope: true,
    mfaRecommended: true,
    modules: ['overview', 'master_data', 'hr', 'qms', 'security'],
    description: 'Staff profiles, qualification verification, competency records, and NABL signatory authorization logs.',
  },
  COMPLIANCE: {
    role: 'COMPLIANCE',
    label: 'Compliance',
    globalScope: true,
    mfaRecommended: true,
    modules: ['overview', 'master_data', 'compliance', 'qms', 'franchise', 'security', 'audit'],
    description: 'State-specific statutory licenses, expiry alerts, DPDP consent/erasure governance, and audits.',
  },
};

export const ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  SUPER_ADMIN: [
    'org:manage', 'master:read', 'master:write', 'catalog:write', 'pricing:write',
    'mapping:write', 'users:manage', 'sessions:manage', 'audit:read', 'qms:manage',
    'hr:manage', 'franchise:manage', 'billing:manage', 'lims:operate', 'report:draft',
  ],
  CENTRAL_ADMIN: [
    'master:read', 'master:write', 'catalog:write', 'pricing:write', 'mapping:write',
    'users:manage', 'sessions:manage', 'audit:read', 'qms:manage', 'hr:manage',
    'franchise:manage', 'billing:manage', 'lims:operate',
  ],
  QUALITY_MANAGER: ['master:read', 'catalog:write', 'mapping:write', 'qms:manage', 'audit:read'],
  COMPLIANCE: ['master:read', 'audit:read', 'qms:manage', 'franchise:manage'],
  HR: ['master:read', 'hr:manage', 'users:manage'],
  ACCOUNTS: ['master:read', 'billing:manage', 'franchise:manage'],
  FRANCHISE_OWNER: ['master:read', 'billing:manage', 'franchise:manage'],
  PATHOLOGIST: ['master:read', 'report:draft', 'report:sign', 'qms:manage'],
  CONSULTING_PATHOLOGIST: ['master:read', 'report:sign'],
  LAB_TECHNICIAN: ['master:read', 'lims:operate', 'report:draft'],
  RECEPTION: ['master:read', 'lims:operate', 'billing:manage'],
  COLLECTION_CENTRE: ['master:read', 'lims:operate', 'billing:manage'],
  PHLEBOTOMIST: ['master:read', 'lims:operate'],
  SAMPLE_ACCESSION: ['master:read', 'lims:operate'],
  LOGISTICS: ['master:read', 'lims:operate'],
  DOCTOR: ['master:read'],
  PATIENT: [],
};

export function isGlobalRole(role: UserRole): boolean {
  return ROLE_DEFINITIONS[role]?.globalScope ?? false;
}

export function hasPermission(user: Pick<UserAccount, 'role' | 'status'> | null, perm: PermissionKey): boolean {
  if (!user || user.status !== 'ACTIVE') return false;
  return ROLE_PERMISSIONS[user.role]?.includes(perm) ?? false;
}

export function canAccessModule(user: UserAccount | null, module: PortalModuleKey): boolean {
  if (!user || user.status !== 'ACTIVE') return false;
  return ROLE_DEFINITIONS[user.role].modules.includes(module);
}

export function canAccessBranch(user: UserAccount | null, branchId: string): boolean {
  if (!user || user.status !== 'ACTIVE') return false;
  if (ROLE_DEFINITIONS[user.role].globalScope) return true;
  return user.primaryBranchId === branchId || user.assignedBranchIds.includes(branchId);
}

export function canSignOffReport(user: UserAccount | null): boolean {
  if (!user || user.status !== 'ACTIVE') return false;
  if (user.role !== 'PATHOLOGIST' && user.role !== 'CONSULTING_PATHOLOGIST') return false;
  return Boolean(user.councilRegNo && user.councilRegNo.trim().length >= 4);
}
