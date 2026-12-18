import {
  bigserial,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
  toDriver(value: Buffer): Buffer {
    return value;
  },
  fromDriver(value: Buffer): Buffer {
    return value;
  },
});

// ---------------------------------------------------------------------------
// PHASE 01 — CORE PLATFORM FOUNDATION (Multi-Org, Geo, RBAC/PBAC, Auth, Audit)
// ---------------------------------------------------------------------------

export const organizations = pgTable('organizations', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  legalName: text('legal_name').notNull(),
  gstin: text('gstin'),
  cin: text('cin'),
  hqStateCode: text('hq_state_code').notNull().default('DL'),
  primaryDomain: text('primary_domain'),
  supportEmail: text('support_email'),
  supportPhone: text('support_phone'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const states = pgTable('states', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // e.g., DL, MH, KA, RJ
  name: text('name').notNull(),
  gstStateCode: text('gst_state_code').notNull(),
  zone: text('zone').notNull().default('NORTH'), // NORTH | SOUTH | EAST | WEST | CENTRAL | NORTHEAST
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const districts = pgTable(
  'districts',
  {
    id: serial('id').primaryKey(),
    stateCode: text('state_code')
      .notNull()
      .references(() => states.code),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('districts_state_idx').on(table.stateCode)],
);

export const branches = pgTable(
  'branches',
  {
    id: text('id').primaryKey(), // e.g., LAB-DEL-01, CC-JAI-01
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchCode: text('branch_code').notNull().unique(),
    name: text('name').notNull(),
    branchType: text('branch_type').notNull(), // CENTRAL_LAB | REGIONAL_LAB | COLLECTION_CENTRE | FRANCHISE_CENTRE | REFERENCE_LAB
    stateCode: text('state_code')
      .notNull()
      .references(() => states.code),
    districtId: integer('district_id').references(() => districts.id),
    city: text('city').notNull(),
    address: text('address').notNull(),
    pincode: text('pincode').notNull(),
    phone: text('phone').notNull().default(''),
    email: text('email'),
    lat: doublePrecision('lat').notNull().default(28.6139),
    lng: doublePrecision('lng').notNull().default(77.209),
    isProcessingLab: boolean('is_processing_lab').notNull().default(false),
    isCollectionCentre: boolean('is_collection_centre').notNull().default(true),
    isFranchise: boolean('is_franchise').notNull().default(false),
    isNablAccredited: boolean('is_nabl_accredited').notNull().default(false),
    nablCertNo: text('nabl_cert_no'),
    nablValidUntil: date('nabl_valid_until'),
    timings: text('timings').notNull().default('Mon-Sun · 07:00 - 20:00 IST'),
    serviceablePincodes: jsonb('serviceable_pincodes').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | SUSPENDED | CLOSED
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('branches_org_idx').on(table.organizationId),
    index('branches_state_idx').on(table.stateCode),
    index('branches_type_idx').on(table.branchType),
  ],
);

export const permissions = pgTable('permissions', {
  key: text('key').primaryKey(), // e.g., master:write, users:manage
  module: text('module').notNull(),
  description: text('description').notNull(),
});

export const roles = pgTable('roles', {
  code: text('code').primaryKey(), // 17 standard roles
  label: text('label').notNull(),
  globalScope: boolean('global_scope').notNull().default(false),
  mfaRecommended: boolean('mfa_recommended').notNull().default(false),
  description: text('description').notNull(),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    roleCode: text('role_code')
      .notNull()
      .references(() => roles.code),
    permissionKey: text('permission_key')
      .notNull()
      .references(() => permissions.key),
  },
  (table) => [uniqueIndex('role_perm_uq').on(table.roleCode, table.permissionKey)],
);

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase Auth UID
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull(),
    phone: text('phone'),
    role: text('role')
      .notNull()
      .default('PATIENT')
      .references(() => roles.code),
    primaryBranchId: text('primary_branch_id')
      .notNull()
      .default('LAB-DEL-01'),
    assignedBranchIds: jsonb('assigned_branch_ids').$type<string[]>().notNull().default([]),
    mfaRequired: boolean('mfa_required').notNull().default(false),
    mfaEnrolled: boolean('mfa_enrolled').notNull().default(false),
    councilRegNo: text('council_reg_no'),
    preferredLocale: text('preferred_locale').notNull().default('en'), // en | hi
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | SUSPENDED | PENDING_VERIFICATION
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('users_org_idx').on(table.organizationId),
    index('users_role_idx').on(table.role),
    index('users_branch_idx').on(table.primaryBranchId),
  ],
);

export const roleInvites = pgTable(
  'role_invites',
  {
    id: serial('id').primaryKey(),
    emailHash: text('email_hash').notNull().unique(), // SHA-256 hex of trimmed lowercase email
    email: text('email').notNull(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    displayName: text('display_name').notNull(),
    role: text('role')
      .notNull()
      .references(() => roles.code),
    primaryBranchId: text('primary_branch_id').notNull(),
    assignedBranchIds: jsonb('assigned_branch_ids').$type<string[]>().notNull().default([]),
    mfaRequired: boolean('mfa_required').notNull().default(false),
    councilRegNo: text('council_reg_no'),
    status: text('status').notNull().default('PENDING'), // PENDING | ACCEPTED | REVOKED
    invitedByUid: text('invited_by_uid').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('role_invites_status_idx').on(table.status)],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    sessionTokenHash: text('session_token_hash').notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    userUid: text('user_uid').notNull(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    activeBranchId: text('active_branch_id').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    mfaVerified: boolean('mfa_verified').notNull().default(false),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('user_sessions_uid_idx').on(table.userUid)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    organizationId: integer('organization_id').notNull().default(1),
    branchId: text('branch_id').notNull().default('GLOBAL'),
    actorUid: text('actor_uid').notNull(),
    actorEmail: text('actor_email'),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    beforeHash: text('before_hash'),
    afterHash: text('after_hash'),
    summary: text('summary').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_org_idx').on(table.organizationId),
    index('audit_logs_branch_idx').on(table.branchId),
    index('audit_logs_entity_idx').on(table.entityType, table.entityId),
    index('audit_logs_created_idx').on(table.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// PHASE 02 — ORGANIZATION & MASTER DATA (22 Master Entities + Versioning)
// ---------------------------------------------------------------------------

export const franchises = pgTable(
  'franchises',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id').references(() => branches.id),
    code: text('code').notNull().unique(),
    applicantName: text('applicant_name').notNull(),
    ownerEmail: text('owner_email').notNull(),
    phone: text('phone').notNull(),
    stateCode: text('state_code')
      .notNull()
      .references(() => states.code),
    districtId: integer('district_id').references(() => districts.id),
    city: text('city').notNull(),
    agreementNo: text('agreement_no'),
    status: text('status').notNull().default('ENQUIRY'), // ENQUIRY | INSPECTION_SCHEDULED | AGREEMENT_PENDING | APPROVED | SUSPENDED | CLOSED
    inspectionScore: integer('inspection_score'),
    complianceVerified: boolean('compliance_verified').notNull().default(false),
    royaltyPercent: numeric('royalty_percent', { precision: 5, scale: 2 }).default('0.00'),
    renewalDueDate: date('renewal_due_date'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('franchises_org_idx').on(table.organizationId)],
);

export const doctors = pgTable(
  'doctors',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    primaryBranchId: text('primary_branch_id')
      .notNull()
      .references(() => branches.id),
    fullName: text('full_name').notNull(),
    qualification: text('qualification').notNull(),
    specialty: text('specialty').notNull(),
    nmcRegNo: text('nmc_reg_no').notNull().unique(),
    clinicName: text('clinic_name').notNull(),
    stateCode: text('state_code')
      .notNull()
      .references(() => states.code),
    city: text('city').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    qrTrfToken: text('qr_trf_token').notNull(),
    verified: boolean('verified').notNull().default(false),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | INACTIVE | SUSPENDED
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('doctors_branch_idx').on(table.primaryBranchId)],
);

export const pathologists = pgTable(
  'pathologists',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    userId: integer('user_id').references(() => users.id),
    primaryBranchId: text('primary_branch_id')
      .notNull()
      .references(() => branches.id),
    fullName: text('full_name').notNull(),
    qualification: text('qualification').notNull(),
    specialty: text('specialty').notNull(),
    councilRegNo: text('council_reg_no').notNull().unique(),
    signingAuthority: boolean('signing_authority').notNull().default(false),
    allowedDisciplines: jsonb('allowed_disciplines').$type<string[]>().notNull().default([]),
    experienceYears: integer('experience_years').notNull().default(0),
    signatureLabel: text('signature_label'),
    phone: text('phone'),
    email: text('email'),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('pathologists_branch_idx').on(table.primaryBranchId)],
);

export const staffMembers = pgTable(
  'staff_members',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    userId: integer('user_id').references(() => users.id),
    employeeCode: text('employee_code').notNull().unique(),
    fullName: text('full_name').notNull(),
    roleCode: text('role_code')
      .notNull()
      .references(() => roles.code),
    primaryBranchId: text('primary_branch_id')
      .notNull()
      .references(() => branches.id),
    department: text('department').notNull(),
    designation: text('designation').notNull(),
    phone: text('phone'),
    email: text('email'),
    joiningDate: date('joining_date'),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('staff_branch_idx').on(table.primaryBranchId)],
);

export const qualificationRecords = pgTable(
  'qualification_records',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    personType: text('person_type').notNull(), // DOCTOR | PATHOLOGIST | STAFF
    personId: integer('person_id').notNull(),
    personName: text('person_name').notNull(),
    qualificationName: text('qualification_name').notNull(),
    institution: text('institution').notNull(),
    registrationCouncil: text('registration_council').notNull(),
    registrationNumber: text('registration_number').notNull(),
    validFrom: date('valid_from'),
    validUntil: date('valid_until'),
    verifiedByUid: text('verified_by_uid'),
    status: text('status').notNull().default('VERIFIED'), // PENDING | VERIFIED | EXPIRED
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('qual_person_idx').on(table.personType, table.personId)],
);

export const equipmentMaster = pgTable(
  'equipment_master',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    equipmentCode: text('equipment_code').notNull().unique(),
    name: text('name').notNull(),
    manufacturer: text('manufacturer').notNull(),
    model: text('model').notNull(),
    serialNumber: text('serial_number').notNull(),
    department: text('department').notNull(),
    interfaceProtocol: text('interface_protocol').notNull().default('HL7'), // HL7 | ASTM | CSV | MANUAL
    calibrationDueDate: date('calibration_due_date'),
    amcValidUntil: date('amc_valid_until'),
    status: text('status').notNull().default('OPERATIONAL'), // OPERATIONAL | CALIBRATION_DUE | MAINTENANCE | RETIRED
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('equipment_branch_idx').on(table.branchId)],
);

export const testCategories = pgTable('test_categories', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .notNull()
    .references(() => organizations.id),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  nameHi: text('name_hi'),
  specialtyDeck: text('specialty_deck').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const testSubcategories = pgTable(
  'test_subcategories',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    categoryId: integer('category_id')
      .notNull()
      .references(() => testCategories.id),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    nameHi: text('name_hi'),
    sortOrder: integer('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('subcat_cat_idx').on(table.categoryId)],
);

export const testMethods = pgTable('test_methods', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .notNull()
    .references(() => organizations.id),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  principle: text('principle').notNull(),
  standardRef: text('standard_ref'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sampleRequirements = pgTable('sample_requirements', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .notNull()
    .references(() => organizations.id),
  code: text('code').notNull().unique(),
  sampleType: text('sample_type').notNull(),
  minimumVolume: text('minimum_volume').notNull(),
  fastingRequired: boolean('fasting_required').notNull().default(false),
  fastingHours: integer('fasting_hours').notNull().default(0),
  collectionInstructions: text('collection_instructions').notNull(),
  transportConditions: text('transport_conditions').notNull().default('2-8°C Cold Chain'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const containers = pgTable('containers', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .notNull()
    .references(() => organizations.id),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  capColor: text('cap_color').notNull(),
  additive: text('additive').notNull(),
  drawOrder: integer('draw_order').notNull().default(1),
  volumeCapacity: text('volume_capacity').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sampleStabilityRules = pgTable(
  'sample_stability_rules',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    sampleRequirementId: integer('sample_requirement_id')
      .notNull()
      .references(() => sampleRequirements.id),
    containerId: integer('container_id')
      .notNull()
      .references(() => containers.id),
    ambientHours: integer('ambient_hours').notNull().default(6),
    refrigeratedHours: integer('refrigerated_hours').notNull().default(48),
    frozenDays: integer('frozen_days').notNull().default(7),
    rejectionCriteria: text('rejection_criteria').notNull(),
    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('stability_sample_container_uq').on(
      table.sampleRequirementId,
      table.containerId,
    ),
  ],
);

export const testCatalog = pgTable(
  'test_catalog',
  {
    testCode: text('test_code').primaryKey(), // Strictly unique code per test
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    nameHi: text('name_hi'),
    categoryId: integer('category_id').references(() => testCategories.id),
    subcategoryId: integer('subcategory_id').references(() => testSubcategories.id),
    methodId: integer('method_id').references(() => testMethods.id),
    sampleRequirementId: integer('sample_requirement_id').references(() => sampleRequirements.id),
    containerId: integer('container_id').references(() => containers.id),
    categoryName: text('category_name').notNull().default('Biochemistry'),
    methodName: text('method_name').notNull().default('Automated Photometry'),
    sampleType: text('sample_type').notNull().default('Serum'),
    containerType: text('container_type').notNull().default('SST Yellow Top'),
    volumeRequired: text('volume_required').notNull().default('3.0 mL'),
    fastingRequired: boolean('fasting_required').notNull().default(false),
    collectionInstructions: text('collection_instructions').notNull().default(''),
    specimenRepeatability: text('specimen_repeatability').notNull().default('REPEATABLE'),
    specialtyDeck: text('specialty_deck').notNull().default('BIOCHEMISTRY'),
    tatHours: integer('tat_hours').notNull().default(12),
    urgentTatHours: integer('urgent_tat_hours').notNull().default(4),
    mrpInr: numeric('mrp_inr', { precision: 10, scale: 2 }).notNull(),
    offerPriceInr: numeric('offer_price_inr', { precision: 10, scale: 2 }).notNull(),
    defaultPerformingLabId: text('default_performing_lab_id').notNull(),
    defaultIssuingLabId: text('default_issuing_lab_id').notNull(),
    isOutsourced: boolean('is_outsourced').notNull().default(false),
    version: integer('version').notNull().default(1),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('test_catalog_org_idx').on(table.organizationId)],
);

// Explicit separation of Performing Lab, Report Issuing Lab, Accreditation Status, Approved Scope & Authorized Professional
export const testMappings = pgTable(
  'test_mappings',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    testCode: text('test_code')
      .notNull()
      .references(() => testCatalog.testCode),
    sourceBranchId: text('source_branch_id')
      .notNull()
      .references(() => branches.id),
    performingLabId: text('performing_lab_id')
      .notNull()
      .references(() => branches.id),
    issuingLabId: text('issuing_lab_id')
      .notNull()
      .references(() => branches.id),
    accreditationStatus: text('accreditation_status').notNull().default('NON_ACCREDITED'), // NABL_ACCREDITED | NON_ACCREDITED | IN_PROCESS | EXPIRED
    nablCertNo: text('nabl_cert_no'),
    approvedScope: text('approved_scope').notNull().default('Standard Clinical Testing'),
    authorizedProfessionalId: integer('authorized_professional_id').references(() => pathologists.id),
    authorizedProfessionalName: text('authorized_professional_name'),
    isOutsourced: boolean('is_outsourced').notNull().default(false),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('test_mappings_test_idx').on(table.testCode),
    index('test_mappings_branch_idx').on(table.sourceBranchId, table.performingLabId),
  ],
);

// Effective-date versioning for prices and offers
export const testPriceVersions = pgTable(
  'test_price_versions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    testCode: text('test_code')
      .notNull()
      .references(() => testCatalog.testCode),
    stateCode: text('state_code').notNull().default('ALL'),
    version: integer('version').notNull().default(1),
    mrpInr: numeric('mrp_inr', { precision: 10, scale: 2 }).notNull(),
    offerPriceInr: numeric('offer_price_inr', { precision: 10, scale: 2 }).notNull(),
    b2bPriceInr: numeric('b2b_price_inr', { precision: 10, scale: 2 }),
    gstPercent: numeric('gst_percent', { precision: 5, scale: 2 }).notNull().default('0.00'),
    offerLabel: text('offer_label'),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    changeReason: text('change_reason').notNull().default('Initial baseline pricing'),
    approvedByUid: text('approved_by_uid'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('price_versions_test_idx').on(table.testCode, table.effectiveFrom)],
);

// Effective-date versioning for reference ranges
export const testReferenceRangeVersions = pgTable(
  'test_reference_range_versions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    testCode: text('test_code')
      .notNull()
      .references(() => testCatalog.testCode),
    parameterCode: text('parameter_code').notNull(),
    parameterLabel: text('parameter_label').notNull(),
    unit: text('unit').notNull(),
    gender: text('gender').notNull().default('ALL'), // ALL | M | F
    ageMinYears: numeric('age_min_years', { precision: 5, scale: 2 }).notNull().default('0'),
    ageMaxYears: numeric('age_max_years', { precision: 5, scale: 2 }).notNull().default('125'),
    refLow: text('ref_low'),
    refHigh: text('ref_high'),
    refText: text('ref_text').notNull(),
    panicLow: text('panic_low'),
    panicHigh: text('panic_high'),
    version: integer('version').notNull().default(1),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    approvedByUid: text('approved_by_uid'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ref_range_test_idx').on(table.testCode, table.parameterCode)],
);

// Effective-date versioning for Test TAT configuration
export const testTatConfigs = pgTable(
  'test_tat_configs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    testCode: text('test_code')
      .notNull()
      .references(() => testCatalog.testCode),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    routineTatHours: integer('routine_tat_hours').notNull().default(12),
    urgentTatHours: integer('urgent_tat_hours').notNull().default(4),
    cutoffTime: text('cutoff_time').notNull().default('17:00'),
    workingDays: text('working_days').notNull().default('MON-SUN'),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    version: integer('version').notNull().default(1),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('tat_cfg_test_branch_idx').on(table.testCode, table.branchId)],
);

export const healthPackages = pgTable(
  'health_packages',
  {
    id: text('id').primaryKey(), // e.g., PKG-WELL-CORE
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    nameHi: text('name_hi'),
    tagline: text('tagline').notNull(),
    mrpInr: numeric('mrp_inr', { precision: 10, scale: 2 }).notNull(),
    offerPriceInr: numeric('offer_price_inr', { precision: 10, scale: 2 }).notNull(),
    fastingRequired: boolean('fasting_required').notNull().default(false),
    idealFor: text('ideal_for').notNull(),
    applicableStates: jsonb('applicable_states').$type<string[]>().notNull().default(['DL']),
    testCodes: jsonb('test_codes').$type<string[]>().notNull().default([]),
    effectiveFrom: date('effective_from').notNull().default('2026-01-01'),
    effectiveTo: date('effective_to'),
    version: integer('version').notNull().default(1),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('packages_org_idx').on(table.organizationId)],
);

export const healthPackageItems = pgTable(
  'health_package_items',
  {
    id: serial('id').primaryKey(),
    packageId: text('package_id')
      .notNull()
      .references(() => healthPackages.id),
    testCode: text('test_code')
      .notNull()
      .references(() => testCatalog.testCode),
  },
  (table) => [uniqueIndex('pkg_item_uq').on(table.packageId, table.testCode)],
);

// ---------------------------------------------------------------------------
// PHASE 03 — PATIENT, PRIVATE DOCUMENTS, DIGITAL TRF, INVOICES & PAYMENTS
// ---------------------------------------------------------------------------

export const patients = pgTable(
  'patients',
  {
    id: serial('id').primaryKey(),
    patientId: text('patient_id').notNull().unique(), // Unique human-readable ID, e.g., ALP-P-2026-00001
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    primaryBranchId: text('primary_branch_id')
      .notNull()
      .references(() => branches.id),
    fullName: text('full_name').notNull(),
    phone: text('phone').notNull(),
    phoneDigits: text('phone_digits').notNull(), // Last 10 digits normalized for duplicate detection
    ageYears: integer('age_years').notNull(),
    gender: text('gender').notNull(), // M | F | O
    dob: date('dob'),
    email: text('email'),
    address: text('address'),
    city: text('city'),
    stateCode: text('state_code'),
    pincode: text('pincode'),
    abhaId: text('abha_id'),
    dpdpConsentAccepted: boolean('dpdp_consent_accepted').notNull().default(true),
    dpdpConsentAt: timestamp('dpdp_consent_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUid: text('created_by_uid').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('patients_org_idx').on(table.organizationId),
    index('patients_branch_idx').on(table.primaryBranchId),
    index('patients_phone_digits_idx').on(table.phoneDigits),
    index('patients_name_idx').on(table.fullName),
  ],
);

export const favoriteTests = pgTable(
  'favorite_tests',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    userUid: text('user_uid').notNull(),
    testCode: text('test_code')
      .notNull()
      .references(() => testCatalog.testCode),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('fav_test_user_uq').on(table.organizationId, table.userUid, table.testCode)],
);

export const doctorQrTokens = pgTable(
  'doctor_qr_tokens',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctors.id),
    token: text('token').notNull().unique(),
    defaultBranchId: text('default_branch_id').references(() => branches.id),
    suggestedTestCodes: jsonb('suggested_test_codes').$type<string[]>().notNull().default([]),
    label: text('label').notNull().default('Clinic Standard TRF QR'),
    active: boolean('active').notNull().default(true),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('doctor_qr_doc_idx').on(table.doctorId)],
);

export const trfs = pgTable(
  'trfs',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(), // e.g., ALP-261218-AB12
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    patientRecordId: integer('patient_record_id')
      .notNull()
      .references(() => patients.id),
    patientUidCode: text('patient_uid_code').notNull(), // Snapshot of patients.patientId
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    collectionCentreId: text('collection_centre_id')
      .notNull()
      .references(() => branches.id),
    doctorId: integer('doctor_id').references(() => doctors.id),
    doctorName: text('doctor_name'),
    doctorQrToken: text('doctor_qr_token'),
    collectionMode: text('collection_mode').notNull().default('WALK_IN'), // WALK_IN | HOME_COLLECTION | B2B_PICKUP
    clinicalHistory: text('clinical_history').notNull().default(''),
    fastingStatus: text('fasting_status').notNull().default('NOT_SPECIFIED'), // FASTING | NON_FASTING | POST_PRANDIAL | NOT_SPECIFIED
    biopsySite: text('biopsy_site'),
    anticoagulantsNote: text('anticoagulants_note'),
    priorReportRef: text('prior_report_ref'),
    status: text('status').notNull().default('REGISTERED'), // REGISTERED | COLLECTED | IN_TRANSIT | ACCESSIONED | VERIFIED | RELEASED | CANCELLED
    billingStatus: text('billing_status').notNull().default('UNPAID'), // UNPAID | PENDING_VERIFICATION | PARTIAL | PAID | REFUNDED
    grossMrpInr: numeric('gross_mrp_inr', { precision: 10, scale: 2 }).notNull(),
    offerDiscountInr: numeric('offer_discount_inr', { precision: 10, scale: 2 }).notNull().default('0.00'),
    extraDiscountInr: numeric('extra_discount_inr', { precision: 10, scale: 2 }).notNull().default('0.00'),
    netPayableInr: numeric('net_payable_inr', { precision: 10, scale: 2 }).notNull(),
    dpdpConsentAccepted: boolean('dpdp_consent_accepted').notNull().default(true),
    dpdpConsentAt: timestamp('dpdp_consent_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUid: text('created_by_uid').notNull(),
    createdByName: text('created_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('trfs_org_idx').on(table.organizationId),
    index('trfs_branch_idx').on(table.branchId),
    index('trfs_patient_idx').on(table.patientRecordId),
    index('trfs_status_idx').on(table.status),
    index('trfs_created_idx').on(table.createdAt),
  ],
);

export const trfItems = pgTable(
  'trf_items',
  {
    id: serial('id').primaryKey(),
    trfId: integer('trf_id')
      .notNull()
      .references(() => trfs.id),
    itemType: text('item_type').notNull(), // TEST | PACKAGE
    testCode: text('test_code').references(() => testCatalog.testCode),
    packageId: text('package_id').references(() => healthPackages.id),
    itemName: text('item_name').notNull(),
    mrpInr: numeric('mrp_inr', { precision: 10, scale: 2 }).notNull(),
    offerPriceInr: numeric('offer_price_inr', { precision: 10, scale: 2 }).notNull(),
    performingLabId: text('performing_lab_id'),
    issuingLabId: text('issuing_lab_id'),
    tatHours: integer('tat_hours').notNull().default(12),
    sampleType: text('sample_type'),
    containerType: text('container_type'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('trf_items_trf_idx').on(table.trfId)],
);

export const patientDocuments = pgTable(
  'patient_documents',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    patientRecordId: integer('patient_record_id')
      .notNull()
      .references(() => patients.id),
    trfId: integer('trf_id').references(() => trfs.id),
    docCategory: text('doc_category').notNull(), // PRESCRIPTION | USG | CT | MRI | PREVIOUS_REPORT | PAYMENT_PROOF | ID_PROOF | OTHER
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    sha256Hash: text('sha256_hash').notNull(),
    contentBytes: bytea('content_bytes').notNull(),
    notes: text('notes'),
    uploadedByUid: text('uploaded_by_uid').notNull(),
    uploadedByName: text('uploaded_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('patient_docs_patient_idx').on(table.patientRecordId),
    index('patient_docs_trf_idx').on(table.trfId),
    index('patient_docs_branch_idx').on(table.branchId),
  ],
);

export const invoices = pgTable(
  'invoices',
  {
    id: serial('id').primaryKey(),
    invoiceNumber: text('invoice_number').notNull().unique(), // e.g., INV-261218-AB12
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    trfId: integer('trf_id')
      .notNull()
      .references(() => trfs.id)
      .unique(),
    patientRecordId: integer('patient_record_id')
      .notNull()
      .references(() => patients.id),
    grossMrpInr: numeric('gross_mrp_inr', { precision: 10, scale: 2 }).notNull(),
    offerDiscountInr: numeric('offer_discount_inr', { precision: 10, scale: 2 }).notNull().default('0.00'),
    extraDiscountInr: numeric('extra_discount_inr', { precision: 10, scale: 2 }).notNull().default('0.00'),
    netPayableInr: numeric('net_payable_inr', { precision: 10, scale: 2 }).notNull(),
    paidInr: numeric('paid_inr', { precision: 10, scale: 2 }).notNull().default('0.00'), // STRICTLY VERIFIED PAYMENTS ONLY
    pendingInr: numeric('pending_inr', { precision: 10, scale: 2 }).notNull().default('0.00'), // AWAITING VERIFICATION
    dueAmountInr: numeric('due_amount_inr', { precision: 10, scale: 2 }).notNull(),
    settlementStatus: text('settlement_status').notNull().default('UNPAID'), // UNPAID | PENDING_VERIFICATION | PARTIAL | PAID | REFUNDED
    emergencyOverride: boolean('emergency_override').notNull().default(false),
    emergencyOverrideReason: text('emergency_override_reason'),
    dueDate: date('due_date'),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('invoices_org_idx').on(table.organizationId),
    index('invoices_branch_idx').on(table.branchId),
    index('invoices_status_idx').on(table.settlementStatus),
    index('invoices_patient_idx').on(table.patientRecordId),
  ],
);

export const discountApprovals = pgTable(
  'discount_approvals',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    trfId: integer('trf_id')
      .notNull()
      .references(() => trfs.id),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id),
    requestedAmountInr: numeric('requested_amount_inr', { precision: 10, scale: 2 }).notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED
    requestedByUid: text('requested_by_uid').notNull(),
    requestedByName: text('requested_by_name').notNull(),
    decidedByUid: text('decided_by_uid'),
    decidedByName: text('decided_by_name'),
    decisionNote: text('decision_note'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('disc_appr_branch_idx').on(table.branchId),
    index('disc_appr_status_idx').on(table.status),
    index('disc_appr_invoice_idx').on(table.invoiceId),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    receiptNumber: text('receipt_number').notNull().unique(), // e.g., RCP-261218-AB12
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id),
    trfId: integer('trf_id')
      .notNull()
      .references(() => trfs.id),
    amountInr: numeric('amount_inr', { precision: 10, scale: 2 }).notNull(),
    paymentMode: text('payment_mode').notNull(), // CASH | UPI | BANK_TRANSFER | GATEWAY
    status: text('status').notNull().default('PENDING_VERIFICATION'), // PENDING_VERIFICATION | VERIFIED | REJECTED | REFUNDED
    referenceNo: text('reference_no'), // UTR / Cheque / Txn / Gateway Payment ID
    gatewayOrderId: text('gateway_order_id'),
    gatewayVerified: boolean('gateway_verified').notNull().default(false),
    proofDocumentId: integer('proof_document_id').references(() => patientDocuments.id),
    notes: text('notes'),
    collectedByUid: text('collected_by_uid').notNull(),
    collectedByName: text('collected_by_name').notNull(),
    verifiedByUid: text('verified_by_uid'),
    verifiedByName: text('verified_by_name'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('payments_invoice_idx').on(table.invoiceId),
    index('payments_branch_idx').on(table.branchId),
    index('payments_status_idx').on(table.status),
    index('payments_gateway_order_idx').on(table.gatewayOrderId),
  ],
);

// ---------------------------------------------------------------------------
// PHASE 04 — SPECIMEN MANAGEMENT, BARCODES, CHAIN OF CUSTODY & LOGISTICS
// ---------------------------------------------------------------------------

export const specimens = pgTable(
  'specimens',
  {
    id: serial('id').primaryKey(),
    specimenUid: text('specimen_uid').notNull().unique(), // e.g., SMP-261218-XXXX
    barcodeValue: text('barcode_value').notNull().unique(), // Code 128 value e.g., ALP-DEL-A1B2C3
    qrPayload: text('qr_payload').notNull(), // Compact signed verification payload
    integrityToken: text('integrity_token').notNull(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    trfId: integer('trf_id')
      .notNull()
      .references(() => trfs.id),
    orderNumber: text('order_number').notNull(),
    patientRecordId: integer('patient_record_id')
      .notNull()
      .references(() => patients.id),
    patientUidCode: text('patient_uid_code').notNull(),
    sourceBranchId: text('source_branch_id')
      .notNull()
      .references(() => branches.id),
    destinationLabId: text('destination_lab_id')
      .notNull()
      .references(() => branches.id),
    containerId: integer('container_id').references(() => containers.id),
    containerName: text('container_name').notNull(),
    containerCapColor: text('container_cap_color').notNull().default('Lavender'),
    sampleType: text('sample_type').notNull(),
    volumeRequired: text('volume_required').notNull().default('3.0 mL'),
    tubeInstructions: text('tube_instructions').notNull().default('Standard gentle inversion'),
    testCodes: jsonb('test_codes').$type<string[]>().notNull().default([]),
    repeatability: text('repeatability').notNull().default('REPEATABLE'), // REPEATABLE | LIMITED_REPEAT | NON_REPEATABLE
    repeatBlocked: boolean('repeat_blocked').notNull().default(false),
    parentSpecimenId: integer('parent_specimen_id'),
    isRecollection: boolean('is_recollection').notNull().default(false),
    isOutsourced: boolean('is_outsourced').notNull().default(false),
    status: text('status').notNull().default('REGISTERED'),
    // REGISTERED | COLLECTED | IN_TRANSIT | RECEIVED | ACCEPTED | REJECTED | RECOLLECTION_REQUESTED | ESCALATED_CLINICIAN | MISSING | DAMAGED | PROCESSING
    phlebotomyChecklist: jsonb('phlebotomy_checklist')
      .$type<{
        twoIdentifiersVerified: boolean;
        correctTubeSelected: boolean;
        minimumVolumeDrawn: boolean;
        fastingVerified: boolean;
        labelAppliedAtBedside: boolean;
        invertedProperly: boolean;
      }>()
      .notNull()
      .default({
        twoIdentifiersVerified: false,
        correctTubeSelected: false,
        minimumVolumeDrawn: false,
        fastingVerified: false,
        labelAppliedAtBedside: false,
        invertedProperly: false,
      }),
    collectorUid: text('collector_uid'),
    collectorName: text('collector_name'),
    collectedAt: timestamp('collected_at', { withTimezone: true }),
    acceptedByUid: text('accepted_by_uid'),
    acceptedByName: text('accepted_by_name'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    rejectionNotes: text('rejection_notes'),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
    labelPrintCount: integer('label_print_count').notNull().default(0),
    lastPrintedAt: timestamp('last_printed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('specimens_org_idx').on(table.organizationId),
    index('specimens_trf_idx').on(table.trfId),
    index('specimens_patient_idx').on(table.patientRecordId),
    index('specimens_branch_idx').on(table.sourceBranchId, table.destinationLabId),
    index('specimens_status_idx').on(table.status),
  ],
);

export const specimenChainOfCustody = pgTable(
  'specimen_chain_of_custody',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    specimenId: integer('specimen_id')
      .notNull()
      .references(() => specimens.id),
    barcodeValue: text('barcode_value').notNull(),
    branchId: text('branch_id').notNull(),
    eventType: text('event_type').notNull(),
    actorUid: text('actor_uid').notNull(),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    locationName: text('location_name').notNull(),
    temperatureC: numeric('temperature_c', { precision: 5, scale: 2 }),
    manifestNumber: text('manifest_number'),
    notes: text('notes'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('custody_specimen_idx').on(table.specimenId),
    index('custody_barcode_idx').on(table.barcodeValue),
    index('custody_created_idx').on(table.createdAt),
  ],
);

export const dispatchManifests = pgTable(
  'dispatch_manifests',
  {
    id: serial('id').primaryKey(),
    manifestNumber: text('manifest_number').notNull().unique(), // e.g., MAN-261218-XXXX
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    originBranchId: text('origin_branch_id')
      .notNull()
      .references(() => branches.id),
    destinationLabId: text('destination_lab_id')
      .notNull()
      .references(() => branches.id),
    transportMode: text('transport_mode').notNull().default('COURIER'), // COURIER | BUS | DEDICATED_VAN | BIKE_RUNNER | AIR_CARGO
    carrierName: text('carrier_name').notNull(),
    vehicleOrBusNo: text('vehicle_or_bus_no'),
    driverOrRunnerName: text('driver_or_runner_name'),
    driverPhone: text('driver_phone'),
    waybillNo: text('waybill_no'),
    expectedArrivalAt: timestamp('expected_arrival_at', { withTimezone: true }),
    dispatchTempC: numeric('dispatch_temp_c', { precision: 5, scale: 2 }),
    currentLocation: text('current_location'),
    status: text('status').notNull().default('DRAFT'), // DRAFT | DISPATCHED | IN_TRANSIT | PARTIALLY_RECEIVED | RECEIVED | CLOSED_WITH_ALERT
    dispatchedByUid: text('dispatched_by_uid'),
    dispatchedByName: text('dispatched_by_name'),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    receivedByUid: text('received_by_uid'),
    receivedByName: text('received_by_name'),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('manifests_org_idx').on(table.organizationId),
    index('manifests_origin_idx').on(table.originBranchId),
    index('manifests_dest_idx').on(table.destinationLabId),
    index('manifests_status_idx').on(table.status),
  ],
);

export const dispatchManifestItems = pgTable(
  'dispatch_manifest_items',
  {
    id: serial('id').primaryKey(),
    manifestId: integer('manifest_id')
      .notNull()
      .references(() => dispatchManifests.id),
    specimenId: integer('specimen_id')
      .notNull()
      .references(() => specimens.id),
    barcodeValue: text('barcode_value').notNull(),
    receiveStatus: text('receive_status').notNull().default('PENDING'), // PENDING | RECEIVED | MISSING | DAMAGED
    receivedTempC: numeric('received_temp_c', { precision: 5, scale: 2 }),
    conditionNotes: text('condition_notes'),
    scannedByUid: text('scanned_by_uid'),
    scannedByName: text('scanned_by_name'),
    scannedAt: timestamp('scanned_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('manifest_specimen_uq').on(table.manifestId, table.specimenId),
    index('manifest_items_manifest_idx').on(table.manifestId),
  ],
);

export const temperatureLogs = pgTable(
  'temperature_logs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    manifestId: integer('manifest_id').references(() => dispatchManifests.id),
    specimenId: integer('specimen_id').references(() => specimens.id),
    temperatureC: numeric('temperature_c', { precision: 5, scale: 2 }).notNull(),
    minAllowedC: numeric('min_allowed_c', { precision: 5, scale: 2 }).notNull().default('2.00'),
    maxAllowedC: numeric('max_allowed_c', { precision: 5, scale: 2 }).notNull().default('8.00'),
    isExcursion: boolean('is_excursion').notNull().default(false),
    checkpointLocation: text('checkpoint_location').notNull(),
    recordedByUid: text('recorded_by_uid').notNull(),
    recordedByName: text('recorded_by_name').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('temp_logs_manifest_idx').on(table.manifestId),
    index('temp_logs_specimen_idx').on(table.specimenId),
    index('temp_logs_branch_idx').on(table.branchId),
  ],
);

export const specimenAlerts = pgTable(
  'specimen_alerts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    specimenId: integer('specimen_id').references(() => specimens.id),
    manifestId: integer('manifest_id').references(() => dispatchManifests.id),
    alertType: text('alert_type').notNull(), // MISSING | DAMAGED | TEMP_EXCURSION | SCAN_MISMATCH | DUPLICATE_SCAN | NON_REPEATABLE_ESCALATION
    severity: text('severity').notNull().default('CRITICAL'), // WARNING | CRITICAL
    message: text('message').notNull(),
    status: text('status').notNull().default('OPEN'), // OPEN | ACKNOWLEDGED | RESOLVED
    resolutionNote: text('resolution_note'),
    createdByUid: text('created_by_uid').notNull(),
    createdByName: text('created_by_name').notNull(),
    resolvedByUid: text('resolved_by_uid'),
    resolvedByName: text('resolved_by_name'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('spec_alerts_branch_idx').on(table.branchId),
    index('spec_alerts_status_idx').on(table.status),
  ],
);

// ---------------------------------------------------------------------------
// PHASE 05 — ADVANCED LABORATORY INFORMATION SYSTEM (9 Departments, WSI, Sign-Off)
// ---------------------------------------------------------------------------

export const lisCases = pgTable(
  'lis_cases',
  {
    id: serial('id').primaryKey(),
    caseNumber: text('case_number').notNull().unique(), // e.g., LIS-261218-XXXX
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    trfId: integer('trf_id')
      .notNull()
      .references(() => trfs.id),
    specimenId: integer('specimen_id').references(() => specimens.id),
    barcodeValue: text('barcode_value'),
    orderNumber: text('order_number').notNull(),
    patientRecordId: integer('patient_record_id')
      .notNull()
      .references(() => patients.id),
    patientUidCode: text('patient_uid_code').notNull(),
    sourceBranchId: text('source_branch_id')
      .notNull()
      .references(() => branches.id),
    performingLabId: text('performing_lab_id')
      .notNull()
      .references(() => branches.id),
    issuingLabId: text('issuing_lab_id')
      .notNull()
      .references(() => branches.id),
    department: text('department').notNull(),
    // HAEMATOLOGY | CLINICAL_PATHOLOGY | BIOCHEMISTRY | MICROBIOLOGY | CYTOPATHOLOGY | HISTOPATHOLOGY | IMMUNOHISTOCHEMISTRY | SEROLOGY_IMMUNOLOGY | SPECIAL_INVESTIGATIONS
    testCode: text('test_code').notNull(),
    testName: text('test_name').notNull(),
    sampleType: text('sample_type').notNull().default('Serum'),
    priority: text('priority').notNull().default('ROUTINE'), // ROUTINE | URGENT | STAT
    status: text('status').notNull().default('ALLOCATED'),
    // ALLOCATED | PROCESSING | DRAFT | TECH_VALIDATED | PATHOLOGIST_REVIEW | SECOND_OPINION | APPROVED | RELEASED | AMENDED
    clinicalHistorySnapshot: text('clinical_history_snapshot').notNull().default(''),
    assignedTechUid: text('assigned_tech_uid'),
    assignedTechName: text('assigned_tech_name'),
    assignedPathologistId: integer('assigned_pathologist_id').references(() => pathologists.id),
    assignedPathologistUid: text('assigned_pathologist_uid'),
    assignedPathologistName: text('assigned_pathologist_name'),
    currentVersionNo: integer('current_version_no').notNull().default(0),
    hasAbnormalFlag: boolean('has_abnormal_flag').notNull().default(false),
    hasCriticalFlag: boolean('has_critical_flag').notNull().default(false),
    criticalAcknowledged: boolean('critical_acknowledged').notNull().default(false),
    isAmended: boolean('is_amended').notNull().default(false),
    hasAddendum: boolean('has_addendum').notNull().default(false),
    secondOpinionPending: boolean('second_opinion_pending').notNull().default(false),
    processingStartedAt: timestamp('processing_started_at', { withTimezone: true }),
    validatedByUid: text('validated_by_uid'),
    validatedByName: text('validated_by_name'),
    validatedAt: timestamp('validated_at', { withTimezone: true }),
    approvedByUid: text('approved_by_uid'),
    approvedByName: text('approved_by_name'),
    approvedByQualification: text('approved_by_qualification'),
    approvedByCouncilRegNo: text('approved_by_council_reg_no'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    releasedByUid: text('released_by_uid'),
    releasedByName: text('released_by_name'),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    latestSignatureHash: text('latest_signature_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('lis_cases_org_idx').on(table.organizationId),
    index('lis_cases_dept_idx').on(table.department),
    index('lis_cases_status_idx').on(table.status),
    index('lis_cases_trf_idx').on(table.trfId),
    index('lis_cases_patient_idx').on(table.patientRecordId),
    index('lis_cases_branch_idx').on(table.sourceBranchId, table.performingLabId),
  ],
);

// APPEND-ONLY immutable version ledger (enforced by DB trigger trg_lis_versions_immutable)
export const lisResultVersions = pgTable(
  'lis_result_versions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    caseId: integer('case_id')
      .notNull()
      .references(() => lisCases.id),
    branchId: text('branch_id').notNull(),
    versionNo: integer('version_no').notNull(),
    versionType: text('version_type').notNull(),
    // DRAFT | TECH_VALIDATION | REVIEW | FINAL_SIGNED | AMENDMENT | ADDENDUM
    structuredData: jsonb('structured_data').$type<Record<string, unknown>>().notNull().default({}),
    summaryImpression: text('summary_impression').notNull().default(''),
    interpretation: text('interpretation').notNull().default(''),
    abnormalCount: integer('abnormal_count').notNull().default(0),
    criticalCount: integer('critical_count').notNull().default(0),
    isCritical: boolean('is_critical').notNull().default(false),
    changeReason: text('change_reason').notNull().default('Initial entry'),
    authoredByUid: text('authored_by_uid').notNull(),
    authoredByName: text('authored_by_name').notNull(),
    authoredByRole: text('authored_by_role').notNull(),
    signedByUid: text('signed_by_uid'),
    signedByName: text('signed_by_name'),
    signedByQualification: text('signed_by_qualification'),
    signedByCouncilRegNo: text('signed_by_council_reg_no'),
    signatureHash: text('signature_hash'),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    contentHash: text('content_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('lis_ver_case_no_uq').on(table.caseId, table.versionNo),
    index('lis_ver_case_idx').on(table.caseId),
  ],
);

export const lisMicroscopyImages = pgTable(
  'lis_microscopy_images',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    caseId: integer('case_id')
      .notNull()
      .references(() => lisCases.id),
    imageKind: text('image_kind').notNull().default('MICROSCOPY'), // MICROSCOPY | SMEAR | GROSS | SLIDE_WSI
    slideLabel: text('slide_label').notNull(),
    stain: text('stain').notNull().default('H&E'),
    magnification: text('magnification').notNull().default('40x'),
    scannerVendor: text('scanner_vendor'),
    tileFormat: text('tile_format').notNull().default('SINGLE_IMAGE'), // SINGLE_IMAGE | DZI_TILES | IIIF_COMPATIBLE
    externalTileManifestUrl: text('external_tile_manifest_url'),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    widthPx: integer('width_px'),
    heightPx: integer('height_px'),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    sha256Hash: text('sha256_hash').notNull(),
    contentBytes: bytea('content_bytes').notNull(),
    caption: text('caption'),
    uploadedByUid: text('uploaded_by_uid').notNull(),
    uploadedByName: text('uploaded_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('lis_img_case_idx').on(table.caseId),
    index('lis_img_branch_idx').on(table.branchId),
  ],
);

export const lisSlideAnnotations = pgTable(
  'lis_slide_annotations',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    imageId: integer('image_id')
      .notNull()
      .references(() => lisMicroscopyImages.id),
    caseId: integer('case_id')
      .notNull()
      .references(() => lisCases.id),
    shape: text('shape').notNull().default('PIN'), // PIN | RECT | CIRCLE
    xNorm: doublePrecision('x_norm').notNull(),
    yNorm: doublePrecision('y_norm').notNull(),
    widthNorm: doublePrecision('width_norm').notNull().default(0.08),
    heightNorm: doublePrecision('height_norm').notNull().default(0.08),
    zoomLevel: doublePrecision('zoom_level').notNull().default(1),
    label: text('label').notNull(),
    note: text('note').notNull().default(''),
    color: text('color').notNull().default('#DC2626'),
    createdByUid: text('created_by_uid').notNull(),
    createdByName: text('created_by_name').notNull(),
    createdByRole: text('created_by_role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('lis_ann_image_idx').on(table.imageId),
    index('lis_ann_case_idx').on(table.caseId),
  ],
);

export const lisSecondOpinions = pgTable(
  'lis_second_opinions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    caseId: integer('case_id')
      .notNull()
      .references(() => lisCases.id),
    requestedByUid: text('requested_by_uid').notNull(),
    requestedByName: text('requested_by_name').notNull(),
    requestedByRole: text('requested_by_role').notNull(),
    requestReason: text('request_reason').notNull(),
    consultantPathologistId: integer('consultant_pathologist_id')
      .notNull()
      .references(() => pathologists.id),
    consultantUid: text('consultant_uid'),
    consultantName: text('consultant_name').notNull(),
    consultantQualification: text('consultant_qualification').notNull(),
    consultantCouncilRegNo: text('consultant_council_reg_no').notNull(),
    status: text('status').notNull().default('REQUESTED'), // REQUESTED | IN_REVIEW | COMPLETED | DECLINED
    consultantComments: text('consultant_comments'),
    diagnosticOpinion: text('diagnostic_opinion'),
    agreesWithPrimary: boolean('agrees_with_primary'),
    signatureHash: text('signature_hash'),
    respondedByUid: text('responded_by_uid'),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('lis_secop_case_idx').on(table.caseId),
    index('lis_secop_consultant_idx').on(table.consultantPathologistId),
  ],
);

export const lisHistoBlocksSlides = pgTable(
  'lis_histo_blocks_slides',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    caseId: integer('case_id')
      .notNull()
      .references(() => lisCases.id),
    blockCode: text('block_code').notNull(), // e.g., B1, B2
    specimenPart: text('specimen_part').notNull(),
    grossDescription: text('gross_description').notNull().default(''),
    fixative: text('fixative').notNull().default('10% NBF'),
    slideCode: text('slide_code').notNull(), // e.g., B1-S1
    stain: text('stain').notNull().default('H&E'),
    sectionThicknessUm: text('section_thickness_um').notNull().default('4 um'),
    status: text('status').notNull().default('GROSSED'), // GROSSED | EMBEDDED | SECTIONED | STAINED | ISSUED | ARCHIVED
    createdByUid: text('created_by_uid').notNull(),
    createdByName: text('created_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('lis_histo_case_idx').on(table.caseId)],
);

export const lisAnalyzerBatches = pgTable(
  'lis_analyzer_batches',
  {
    id: serial('id').primaryKey(),
    batchNumber: text('batch_number').notNull().unique(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    analyzerName: text('analyzer_name').notNull(),
    protocol: text('protocol').notNull().default('HL7'), // CSV | HL7 | ASTM
    rawPayloadHash: text('raw_payload_hash').notNull(),
    parsedCount: integer('parsed_count').notNull().default(0),
    matchedCount: integer('matched_count').notNull().default(0),
    unmatchedCount: integer('unmatched_count').notNull().default(0),
    parsedRows: jsonb('parsed_rows')
      .$type<Array<{ barcode: string; analyteCode: string; value: string; unit: string; flag: string; matchedCaseId?: number }>>()
      .notNull()
      .default([]),
    importedByUid: text('imported_by_uid').notNull(),
    importedByName: text('imported_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('lis_analyzer_branch_idx').on(table.branchId)],
);

export const lisCriticalAlerts = pgTable(
  'lis_critical_alerts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    caseId: integer('case_id')
      .notNull()
      .references(() => lisCases.id),
    parameterLabel: text('parameter_label').notNull(),
    observedValue: text('observed_value').notNull(),
    flag: text('flag').notNull(), // CRITICAL_LOW | CRITICAL_HIGH | PANIC
    notifiedTo: text('notified_to').notNull().default('Ordering Clinician'),
    readbackNote: text('readback_note'),
    status: text('status').notNull().default('OPEN'), // OPEN | ACKNOWLEDGED
    acknowledgedByUid: text('acknowledged_by_uid'),
    acknowledgedByName: text('acknowledged_by_name'),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('lis_crit_case_idx').on(table.caseId),
    index('lis_crit_status_idx').on(table.status),
  ],
);

// ---------------------------------------------------------------------------
// PHASE 06 — FINANCE, ACCOUNTING, CLEARANCE RULES & COMMUNICATIONS
// ---------------------------------------------------------------------------

export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    accountName: text('account_name').notNull(),
    bankName: text('bank_name').notNull(),
    accountNumberMasked: text('account_number_masked').notNull(),
    ifscCode: text('ifsc_code').notNull(),
    upiId: text('upi_id'),
    accountType: text('account_type').notNull().default('CURRENT'), // CURRENT | ESCROW | NODAL | COLLECTION
    isPrimary: boolean('is_primary').notNull().default(false),
    active: boolean('active').notNull().default(true),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('bank_acc_branch_idx').on(table.branchId)],
);

export const cashRegisters = pgTable(
  'cash_registers',
  {
    id: serial('id').primaryKey(),
    registerDate: date('register_date').notNull(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    openingBalanceInr: numeric('opening_balance_inr', { precision: 12, scale: 2 }).notNull().default('0.00'),
    cashInInr: numeric('cash_in_inr', { precision: 12, scale: 2 }).notNull().default('0.00'),
    cashOutInr: numeric('cash_out_inr', { precision: 12, scale: 2 }).notNull().default('0.00'),
    expectedClosingInr: numeric('expected_closing_inr', { precision: 12, scale: 2 }).notNull().default('0.00'),
    actualClosingInr: numeric('actual_closing_inr', { precision: 12, scale: 2 }),
    varianceInr: numeric('variance_inr', { precision: 12, scale: 2 }),
    status: text('status').notNull().default('OPEN'), // OPEN | CLOSED
    openedByUid: text('opened_by_uid').notNull(),
    openedByName: text('opened_by_name').notNull(),
    closedByUid: text('closed_by_uid'),
    closedByName: text('closed_by_name'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('cash_reg_branch_date_uq').on(table.branchId, table.registerDate),
    index('cash_reg_org_idx').on(table.organizationId),
  ],
);

export const cashRegisterEntries = pgTable(
  'cash_register_entries',
  {
    id: serial('id').primaryKey(),
    registerId: integer('register_id')
      .notNull()
      .references(() => cashRegisters.id),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    entryType: text('entry_type').notNull(), // CASH_IN | CASH_OUT | BANK_DROP | REFUND_CASH | EXPENSE
    amountInr: numeric('amount_inr', { precision: 10, scale: 2 }).notNull(),
    referenceNo: text('reference_no'),
    description: text('description').notNull(),
    recordedByUid: text('recorded_by_uid').notNull(),
    recordedByName: text('recorded_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('cash_entry_reg_idx').on(table.registerId)],
);

export const refundsReversals = pgTable(
  'refunds_reversals',
  {
    id: serial('id').primaryKey(),
    refundNumber: text('refund_number').notNull().unique(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id),
    paymentId: integer('payment_id').references(() => payments.id),
    entryKind: text('entry_kind').notNull().default('REFUND'), // REFUND | REVERSAL
    amountInr: numeric('amount_inr', { precision: 10, scale: 2 }).notNull(),
    refundMode: text('refund_mode').notNull().default('BANK_TRANSFER'), // CASH | UPI | BANK_TRANSFER | GATEWAY_REVERSAL
    reason: text('reason').notNull(),
    referenceNo: text('reference_no'),
    status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | PROCESSED | REJECTED
    requestedByUid: text('requested_by_uid').notNull(),
    requestedByName: text('requested_by_name').notNull(),
    decidedByUid: text('decided_by_uid'),
    decidedByName: text('decided_by_name'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('refunds_invoice_idx').on(table.invoiceId),
    index('refunds_branch_idx').on(table.branchId),
  ],
);

export const creditNotes = pgTable(
  'credit_notes',
  {
    id: serial('id').primaryKey(),
    creditNoteNumber: text('credit_note_number').notNull().unique(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id),
    amountInr: numeric('amount_inr', { precision: 10, scale: 2 }).notNull(),
    gstAmountInr: numeric('gst_amount_inr', { precision: 10, scale: 2 }).notNull().default('0.00'),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('ISSUED'), // ISSUED | APPLIED | CANCELLED
    issuedByUid: text('issued_by_uid').notNull(),
    issuedByName: text('issued_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('credit_notes_invoice_idx').on(table.invoiceId)],
);

export const franchiseSettlements = pgTable(
  'franchise_settlements',
  {
    id: serial('id').primaryKey(),
    settlementNumber: text('settlement_number').notNull().unique(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    franchiseId: integer('franchise_id').references(() => franchises.id),
    periodLabel: text('period_label').notNull(), // e.g., 2026-12
    grossBilledInr: numeric('gross_billed_inr', { precision: 12, scale: 2 }).notNull(),
    collectedInr: numeric('collected_inr', { precision: 12, scale: 2 }).notNull(),
    royaltyPercent: numeric('royalty_percent', { precision: 5, scale: 2 }).notNull().default('15.00'),
    labShareInr: numeric('lab_share_inr', { precision: 12, scale: 2 }).notNull(),
    franchiseNetPayableInr: numeric('franchise_net_payable_inr', { precision: 12, scale: 2 }).notNull(),
    adjustmentsInr: numeric('adjustments_inr', { precision: 10, scale: 2 }).notNull().default('0.00'),
    status: text('status').notNull().default('DRAFT'), // DRAFT | APPROVED | PAID
    payoutReference: text('payout_reference'),
    notes: text('notes'),
    createdByUid: text('created_by_uid').notNull(),
    createdByName: text('created_by_name').notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('fran_settle_branch_idx').on(table.branchId)],
);

export const financialClearanceRules = pgTable(
  'financial_clearance_rules',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id').notNull().default('DEFAULT'), // DEFAULT or specific branch ID
    ruleName: text('rule_name').notNull(),
    mode: text('mode').notNull().default('FULL_PAYMENT'), // FULL_PAYMENT | PARTIAL_PERCENT | CREDIT_ALLOWED | ALWAYS_RELEASE
    minPaidPercent: integer('min_paid_percent').notNull().default(100),
    allowB2bCredit: boolean('allow_b2b_credit').notNull().default(true),
    allowCriticalBypass: boolean('allow_critical_bypass').notNull().default(true), // Enforced true in code regardless
    requireManagerOverride: boolean('require_manager_override').notNull().default(true),
    active: boolean('active').notNull().default(true),
    updatedByUid: text('updated_by_uid').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('fin_clearance_org_branch_uq').on(table.organizationId, table.branchId)],
);

// Only SHA-256 hash of expiring access token is stored — never plaintext tokens!
export const reportAccessTokens = pgTable(
  'report_access_tokens',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    caseId: integer('case_id')
      .notNull()
      .references(() => lisCases.id),
    patientRecordId: integer('patient_record_id')
      .notNull()
      .references(() => patients.id),
    tokenHash: text('token_hash').notNull().unique(),
    purpose: text('purpose').notNull().default('PATIENT_REPORT'), // PATIENT_REPORT | DOCTOR_REPORT | CRITICAL_ALERT
    recipientHint: text('recipient_hint').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    maxAccesses: integer('max_accesses').notNull().default(5),
    accessCount: integer('access_count').notNull().default(0),
    lastAccessedAt: timestamp('last_accessed_at', { withTimezone: true }),
    revoked: boolean('revoked').notNull().default(false),
    createdByUid: text('created_by_uid').notNull(),
    createdByName: text('created_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('rep_tok_case_idx').on(table.caseId),
    index('rep_tok_exp_idx').on(table.expiresAt),
  ],
);

export const notificationLogs = pgTable(
  'notification_logs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    recipientType: text('recipient_type').notNull(), // PATIENT | DOCTOR | STAFF | CLINICIAN
    recipientName: text('recipient_name').notNull(),
    recipientContact: text('recipient_contact').notNull(), // Phone / Email (masked in public views)
    channel: text('channel').notNull(), // SMS | WHATSAPP | EMAIL | IN_APP
    eventType: text('event_type').notNull(), // REPORT_READY | CRITICAL_ALERT | INVOICE_RECEIPT | DUE_REMINDER | APPOINTMENT
    subject: text('subject').notNull(),
    messageBody: text('message_body').notNull(),
    isCriticalMedical: boolean('is_critical_medical').notNull().default(false),
    bypassedBillingGate: boolean('bypassed_billing_gate').notNull().default(false),
    caseId: integer('case_id').references(() => lisCases.id),
    invoiceId: integer('invoice_id').references(() => invoices.id),
    accessTokenId: integer('access_token_id').references(() => reportAccessTokens.id),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }),
    status: text('status').notNull().default('QUEUED'), // SCHEDULED | QUEUED | SENT | CONFIG_PENDING | FAILED | BLOCKED_CLEARANCE
    providerMessageId: text('provider_message_id'),
    errorDetail: text('error_detail'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdByUid: text('created_by_uid').notNull(),
    createdByName: text('created_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notif_branch_idx').on(table.branchId),
    index('notif_status_idx').on(table.status),
    index('notif_channel_idx').on(table.channel),
  ],
);

// ---------------------------------------------------------------------------
// PHASE 07 — FRANCHISE LIFECYCLE, COMPLIANCE MATRIX & NABL / ISO 15189 QMS
// ---------------------------------------------------------------------------

export const franchiseApplications = pgTable(
  'franchise_applications',
  {
    id: serial('id').primaryKey(),
    applicationNumber: text('application_number').notNull().unique(), // FRN-YYMMDD-XXXX
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id'), // Assigned only upon approval/activation
    applicantName: text('applicant_name').notNull(),
    contactEmail: text('contact_email').notNull(),
    contactPhone: text('contact_phone').notNull(),
    proposedCentreName: text('proposed_centre_name').notNull(),
    stateCode: text('state_code').notNull(),
    city: text('city').notNull(),
    addressLine: text('address_line').notNull(),
    areaSqFt: integer('area_sq_ft').notNull().default(250),
    proposedInvestmentInr: numeric('proposed_investment_inr', { precision: 12, scale: 2 }).notNull().default('0.00'),
    stage: text('stage').notNull().default('APPLIED'),
    // APPLIED | UNDER_VERIFICATION | SITE_INSPECTED | LICENCE_VERIFIED | AGREEMENT_SIGNED | APPROVED | ACTIVE | SUSPENDED | CLOSED | REJECTED
    applicantVerified: boolean('applicant_verified').notNull().default(false),
    verificationNotes: text('verification_notes'),
    verifiedByUid: text('verified_by_uid'),
    verifiedByName: text('verified_by_name'),
    siteInspectionScore: integer('site_inspection_score'),
    siteInspectionChecklist: jsonb('site_inspection_checklist')
      .$type<{
        receptionArea: boolean;
        phlebotomyBay: boolean;
        coldChainReady: boolean;
        bmwSegregation: boolean;
        powerBackup: boolean;
        signageAndHygiene: boolean;
      }>()
      .notNull()
      .default({
        receptionArea: false,
        phlebotomyBay: false,
        coldChainReady: false,
        bmwSegregation: false,
        powerBackup: false,
        signageAndHygiene: false,
      }),
    siteInspectorName: text('site_inspector_name'),
    siteInspectedAt: timestamp('site_inspected_at', { withTimezone: true }),
    licenceVerified: boolean('licence_verified').notNull().default(false),
    licenceRefSummary: text('licence_ref_summary'),
    agreementNumber: text('agreement_number'),
    agreementStartDate: date('agreement_start_date'),
    agreementExpiryDate: date('agreement_expiry_date'),
    agreementSigned: boolean('agreement_signed').notNull().default(false),
    royaltyPercent: numeric('royalty_percent', { precision: 5, scale: 2 }).notNull().default('15.00'),
    renewalCount: integer('renewal_count').notNull().default(0),
    lastRenewedAt: timestamp('last_renewed_at', { withTimezone: true }),
    performanceScore: numeric('performance_score', { precision: 5, scale: 2 }),
    monthlyVolumeTarget: integer('monthly_volume_target').notNull().default(300),
    monthlyActualVolume: integer('monthly_actual_volume').notNull().default(0),
    sampleRejectionRatePct: numeric('sample_rejection_rate_pct', { precision: 5, scale: 2 }).notNull().default('0.00'),
    approvedByUid: text('approved_by_uid'),
    approvedByName: text('approved_by_name'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    suspensionReason: text('suspension_reason'),
    closureReason: text('closure_reason'),
    sourceChannel: text('source_channel').notNull().default('STAFF_PORTAL'), // ONLINE_PORTAL | STAFF_PORTAL
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('fran_app_org_idx').on(table.organizationId),
    index('fran_app_stage_idx').on(table.stage),
    index('fran_app_state_idx').on(table.stateCode),
  ],
);

export const franchiseTrainingRecords = pgTable(
  'franchise_training_records',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    applicationId: integer('application_id')
      .notNull()
      .references(() => franchiseApplications.id),
    staffName: text('staff_name').notNull(),
    staffRole: text('staff_role').notNull(),
    moduleName: text('module_name').notNull(),
    trainerName: text('trainer_name').notNull(),
    assessmentScore: integer('assessment_score').notNull().default(0),
    status: text('status').notNull().default('SCHEDULED'), // SCHEDULED | COMPLETED | FAILED
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('fran_train_app_idx').on(table.applicationId)],
);

export const stateComplianceMatrix = pgTable(
  'state_compliance_matrix',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    stateCode: text('state_code').notNull(),
    requirementCode: text('requirement_code').notNull(),
    category: text('category').notNull(),
    // LICENCE | GST | CLINICAL_ESTABLISHMENT | BIOMEDICAL_WASTE | STAFF_QUALIFICATION | PROFESSIONAL_REG | EQUIPMENT_CALIBRATION | INSURANCE
    title: text('title').notNull(),
    authority: text('authority').notNull(),
    renewalMonths: integer('renewal_months').notNull().default(12),
    mandatory: boolean('mandatory').notNull().default(true),
    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('state_comp_org_state_code_uq').on(table.organizationId, table.stateCode, table.requirementCode),
    index('state_comp_state_idx').on(table.stateCode),
  ],
);

export const complianceRecords = pgTable(
  'compliance_records',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    stateCode: text('state_code').notNull(),
    category: text('category').notNull(),
    // LICENCE | GST | CLINICAL_ESTABLISHMENT | BIOMEDICAL_WASTE | STAFF_QUALIFICATION | PROFESSIONAL_REG | EQUIPMENT_CALIBRATION | INSURANCE
    title: text('title').notNull(),
    referenceNumber: text('reference_number').notNull(),
    issuingAuthority: text('issuing_authority').notNull(),
    issueDate: date('issue_date'),
    expiryDate: date('expiry_date'),
    documentVerified: boolean('document_verified').notNull().default(false),
    documentSha256: text('document_sha256'),
    verifiedByUid: text('verified_by_uid'),
    verifiedByName: text('verified_by_name'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    status: text('status').notNull().default('PENDING_VERIFICATION'), // PENDING_VERIFICATION | VALID | EXPIRING_SOON | EXPIRED | SUSPENDED
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('comp_rec_branch_idx').on(table.branchId),
    index('comp_rec_cat_idx').on(table.category),
    index('comp_rec_exp_idx').on(table.expiryDate),
  ],
);

export const qmsDocuments = pgTable(
  'qms_documents',
  {
    id: serial('id').primaryKey(),
    documentCode: text('document_code').notNull().unique(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id').notNull().default('GLOBAL'),
    docCategory: text('doc_category').notNull().default('SOP'), // QUALITY_MANUAL | SOP | WORK_INSTRUCTION | POLICY | FORM
    department: text('department').notNull().default('GENERAL'),
    title: text('title').notNull(),
    version: text('version').notNull().default('1.0'),
    status: text('status').notNull().default('DRAFT'), // DRAFT | UNDER_REVIEW | APPROVED | OBSOLETE
    authorName: text('author_name').notNull(),
    approvedByUid: text('approved_by_uid'),
    approvedByName: text('approved_by_name'),
    effectiveDate: date('effective_date'),
    nextReviewDate: date('next_review_date'),
    summary: text('summary').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('qms_doc_org_idx').on(table.organizationId)],
);

export const qmsIqcRuns = pgTable(
  'qms_iqc_runs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    department: text('department').notNull(),
    analyzerName: text('analyzer_name').notNull(),
    analyteName: text('analyte_name').notNull(),
    controlLotNo: text('control_lot_no').notNull(),
    controlLevel: text('control_level').notNull().default('LEVEL_1'), // LEVEL_1 | LEVEL_2 | LEVEL_3
    targetMean: numeric('target_mean', { precision: 12, scale: 4 }).notNull(),
    targetSd: numeric('target_sd', { precision: 12, scale: 4 }).notNull(),
    observedValue: numeric('observed_value', { precision: 12, scale: 4 }).notNull(),
    zScore: numeric('z_score', { precision: 8, scale: 2 }).notNull(),
    westgardFlag: text('westgard_flag').notNull().default('OK'), // OK | WARNING_1_2S | REJECT_1_3S
    status: text('status').notNull().default('PASS'), // PASS | WARNING | FAIL
    correctiveAction: text('corrective_action'),
    runByUid: text('run_by_uid').notNull(),
    runByName: text('run_by_name').notNull(),
    runAt: timestamp('run_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('iqc_branch_idx').on(table.branchId),
    index('iqc_status_idx').on(table.status),
  ],
);

export const qmsEqasCycles = pgTable(
  'qms_eqas_cycles',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    providerName: text('provider_name').notNull(),
    programName: text('program_name').notNull(),
    cycleCode: text('cycle_code').notNull(),
    department: text('department').notNull(),
    submittedValue: text('submitted_value').notNull(),
    peerMean: text('peer_mean'),
    zScore: numeric('z_score', { precision: 8, scale: 2 }).notNull().default('0.00'),
    outcome: text('outcome').notNull().default('SATISFACTORY'), // SATISFACTORY | QUESTIONABLE | UNSATISFACTORY
    capaNotes: text('capa_notes'),
    recordedByUid: text('recorded_by_uid').notNull(),
    recordedByName: text('recorded_by_name').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('eqas_branch_idx').on(table.branchId)],
);

export const qmsEquipmentReagents = pgTable(
  'qms_equipment_reagents',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    recordType: text('record_type').notNull(), // MAINTENANCE | REAGENT_LOT
    itemName: text('item_name').notNull(),
    lotOrSerialNo: text('lot_or_serial_no').notNull(),
    vendorOrEngineer: text('vendor_or_engineer'),
    eventType: text('event_type').notNull(), // PREVENTIVE | BREAKDOWN | CALIBRATION | LOT_VERIFICATION | OPEN_VIAL
    eventDate: date('event_date').notNull(),
    nextDueOrExpiry: date('next_due_or_expiry'),
    qcStatus: text('qc_status').notNull().default('PASS'), // PASS | QUARANTINED | FAIL | PENDING
    notes: text('notes'),
    recordedByUid: text('recorded_by_uid').notNull(),
    recordedByName: text('recorded_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('qms_eq_reag_branch_idx').on(table.branchId)],
);

export const qmsCompetencyAudits = pgTable(
  'qms_competency_audits',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    recordType: text('record_type').notNull(), // COMPETENCY | INTERNAL_AUDIT
    titleOrStaffName: text('title_or_staff_name').notNull(),
    clauseOrSkillArea: text('clause_or_skill_area').notNull(),
    assessorOrAuditor: text('assessor_or_auditor').notNull(),
    scoreOrFindingsCount: integer('score_or_findings_count').notNull().default(0),
    outcome: text('outcome').notNull().default('COMPETENT'), // COMPETENT | NEEDS_RETRAINING | CONFORMING | MINOR_NC | MAJOR_NC
    nextDueDate: date('next_due_date'),
    notes: text('notes'),
    recordedByUid: text('recorded_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('qms_comp_aud_branch_idx').on(table.branchId)],
);

export const qmsNcCapa = pgTable(
  'qms_nc_capa',
  {
    id: serial('id').primaryKey(),
    ncCode: text('nc_code').notNull().unique(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    department: text('department').notNull(),
    severity: text('severity').notNull().default('MINOR'), // MINOR | MAJOR | CRITICAL
    description: text('description').notNull(),
    rootCause: text('root_cause'),
    correctiveAction: text('corrective_action'),
    preventiveAction: text('preventive_action'),
    ownerName: text('owner_name').notNull(),
    targetCloseDate: date('target_close_date'),
    effectivenessVerified: boolean('effectiveness_verified').notNull().default(false),
    status: text('status').notNull().default('OPEN'), // OPEN | CAPA_ASSIGNED | VERIFICATION | CLOSED
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('qms_nc_branch_idx').on(table.branchId)],
);

export const qmsRisksMrmComplaints = pgTable(
  'qms_risks_mrm_complaints',
  {
    id: serial('id').primaryKey(),
    recordCode: text('record_code').notNull().unique(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id').notNull().default('GLOBAL'),
    recordType: text('record_type').notNull(), // RISK | MRM | COMPLAINT
    title: text('title').notNull(),
    description: text('description').notNull(),
    severityOrLevel: text('severity_or_level').notNull().default('MEDIUM'), // LOW | MEDIUM | HIGH | CRITICAL
    likelihood: integer('likelihood'),
    impact: integer('impact'),
    riskScore: integer('risk_score'),
    mitigationOrResolution: text('mitigation_or_resolution'),
    ownerName: text('owner_name').notNull(),
    meetingOrDueDate: date('meeting_or_due_date'),
    status: text('status').notNull().default('OPEN'), // OPEN | IN_PROGRESS | MITIGATED | CLOSED
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('qms_rmc_org_idx').on(table.organizationId)],
);

export const nablScopeRecords = pgTable(
  'nabl_scope_records',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    scopeType: text('scope_type').notNull().default('TEST'), // CENTRE | DEPARTMENT | TEST
    testCode: text('test_code'),
    department: text('department').notNull(),
    disciplineName: text('discipline_name').notNull(),
    accreditationBody: text('accreditation_body').notNull().default('NABL (ISO 15189:2022)'),
    certificateNumber: text('certificate_number'),
    status: text('status').notNull().default('PENDING'),
    // PENDING | APPLIED | ASSESSMENT | ACCREDITED | SUSPENDED | EXPIRED | WITHDRAWN
    validFrom: date('valid_from'),
    validUntil: date('valid_until'),
    documentVerified: boolean('document_verified').notNull().default(false),
    evidenceDocRef: text('evidence_doc_ref'),
    approvedByUid: text('approved_by_uid'),
    approvedByName: text('approved_by_name'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    notes: text('notes'),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('nabl_scope_branch_idx').on(table.branchId),
    index('nabl_scope_status_idx').on(table.status),
  ],
);

export const ccQualityMonitoring = pgTable(
  'cc_quality_monitoring',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    auditDate: date('audit_date').notNull(),
    auditorName: text('auditor_name').notNull(),
    checklistScore: integer('checklist_score').notNull().default(0),
    coldChainCompliant: boolean('cold_chain_compliant').notNull().default(true),
    phlebotomyHygieneOk: boolean('phlebotomy_hygiene_ok').notNull().default(true),
    bmwSegregationOk: boolean('bmw_segregation_ok').notNull().default(true),
    rejectionRatePct: numeric('rejection_rate_pct', { precision: 5, scale: 2 }).notNull().default('0.00'),
    status: text('status').notNull().default('SATISFACTORY'), // SATISFACTORY | NEEDS_IMPROVEMENT | CRITICAL
    correctiveNotes: text('corrective_notes'),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('cc_qm_branch_idx').on(table.branchId)],
);

// ---------------------------------------------------------------------------
// PHASE 08 — PUBLIC WEBSITE CMS, BLOG, FAQS, FEEDBACK & ENQUIRY MANAGEMENT
// ---------------------------------------------------------------------------

export const cmsBlocks = pgTable(
  'cms_blocks',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    blockKey: text('block_key').notNull(), // e.g., site_config | hero | about | contact | offer_banner | policy_privacy | policy_terms | policy_refund
    titleEn: text('title_en').notNull(),
    titleHi: text('title_hi').notNull().default(''),
    bodyEn: text('body_en').notNull().default(''),
    bodyHi: text('body_hi').notNull().default(''),
    metaJson: jsonb('meta_json').$type<Record<string, unknown>>().notNull().default({}),
    published: boolean('published').notNull().default(true),
    updatedByUid: text('updated_by_uid').notNull(),
    updatedByName: text('updated_by_name').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('cms_blocks_org_key_uq').on(table.organizationId, table.blockKey)],
);

export const blogPosts = pgTable(
  'blog_posts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    slug: text('slug').notNull().unique(),
    category: text('category').notNull().default('Diagnostics'),
    titleEn: text('title_en').notNull(),
    titleHi: text('title_hi').notNull().default(''),
    excerptEn: text('excerpt_en').notNull(),
    excerptHi: text('excerpt_hi').notNull().default(''),
    bodyEn: text('body_en').notNull(),
    bodyHi: text('body_hi').notNull().default(''),
    authorName: text('author_name').notNull(),
    readTimeMinutes: integer('read_time_minutes').notNull().default(4),
    published: boolean('published').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('blog_posts_org_pub_idx').on(table.organizationId, table.published)],
);

export const faqItems = pgTable(
  'faq_items',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    category: text('category').notNull().default('General'),
    questionEn: text('question_en').notNull(),
    questionHi: text('question_hi').notNull().default(''),
    answerEn: text('answer_en').notNull(),
    answerHi: text('answer_hi').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    published: boolean('published').notNull().default(true),
    createdByUid: text('created_by_uid').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('faq_items_org_sort_idx').on(table.organizationId, table.sortOrder)],
);

export const patientFeedback = pgTable(
  'patient_feedback',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: text('branch_id'),
    patientName: text('patient_name').notNull(),
    city: text('city').notNull().default(''),
    rating: integer('rating').notNull().default(5), // 1..5
    comment: text('comment').notNull(),
    orderRef: text('order_ref'),
    verifiedVisit: boolean('verified_visit').notNull().default(false),
    approved: boolean('approved').notNull().default(false), // NEVER auto-publish unmoderated reviews
    moderatedByUid: text('moderated_by_uid'),
    moderatedByName: text('moderated_by_name'),
    moderatedAt: timestamp('moderated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('pat_fb_org_app_idx').on(table.organizationId, table.approved)],
);

export const publicEnquiries = pgTable(
  'public_enquiries',
  {
    id: serial('id').primaryKey(),
    enquiryNumber: text('enquiry_number').notNull().unique(), // ENQ-YYMMDD-XXXX
    organizationId: integer('organization_id')
      .notNull()
      .references(() => organizations.id),
    enquiryType: text('enquiry_type').notNull().default('GENERAL'),
    // GENERAL | BOOK_TEST | HOME_COLLECTION | CORPORATE | HEALTH_CAMP | FRANCHISE | DOCTOR_REG | CALLBACK
    fullName: text('full_name').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    city: text('city').notNull().default(''),
    pincode: text('pincode'),
    branchId: text('branch_id'),
    preferredDate: date('preferred_date'),
    preferredSlot: text('preferred_slot'),
    selectedTestsJson: jsonb('selected_tests_json').$type<string[]>().notNull().default([]),
    message: text('message').notNull().default(''),
    sourcePage: text('source_page').notNull().default('home'),
    status: text('status').notNull().default('NEW'), // NEW | CONTACTED | SCHEDULED | CONVERTED | CLOSED
    assignedToName: text('assigned_to_name'),
    staffNotes: text('staff_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('pub_enq_org_status_idx').on(table.organizationId, table.status),
    index('pub_enq_type_idx').on(table.enquiryType),
  ],
);
