import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, isDatabaseConfigured } from '../../src/db/index.ts';
import {
  branches,
  containers,
  districts,
  doctors,
  equipmentMaster,
  franchises,
  healthPackageItems,
  healthPackages,
  organizations,
  pathologists,
  qualificationRecords,
  sampleRequirements,
  sampleStabilityRules,
  staffMembers,
  states,
  testCatalog,
  testCategories,
  testMappings,
  testMethods,
  testPriceVersions,
  testReferenceRangeVersions,
  testSubcategories,
  testTatConfigs,
} from '../../src/db/schema.ts';
import {
  requireAuth,
  requirePermission,
  withRlsTransaction,
  writeAuditLog,
  type AuthRequest,
} from '../../src/middleware/auth.ts';

export const masterDataRouter = Router();

// Public non-PII summary for website catalogue/centres
masterDataRouter.get('/public/master-summary', async (_req, res) => {
  if (!isDatabaseConfigured()) {
    res.json({ ok: false, offline: true, reason: 'Database not configured.' });
    return;
  }
  try {
    const [activeBranches, activeTests, activePackages, stateRows] = await Promise.all([
      db
        .select({
          id: branches.id,
          branchCode: branches.branchCode,
          name: branches.name,
          branchType: branches.branchType,
          stateCode: branches.stateCode,
          city: branches.city,
          address: branches.address,
          pincode: branches.pincode,
          phone: branches.phone,
          lat: branches.lat,
          lng: branches.lng,
          isProcessingLab: branches.isProcessingLab,
          isNablAccredited: branches.isNablAccredited,
          nablCertNo: branches.nablCertNo,
          timings: branches.timings,
        })
        .from(branches)
        .where(eq(branches.status, 'ACTIVE')),
      db.select().from(testCatalog).where(eq(testCatalog.active, true)).limit(200),
      db.select().from(healthPackages).where(eq(healthPackages.active, true)).limit(100),
      db.select().from(states).where(eq(states.active, true)),
    ]);
    res.json({ ok: true, branches: activeBranches, tests: activeTests, packages: activePackages, states: stateRows });
  } catch (err) {
    console.error('public master-summary error:', err);
    res.status(500).json({ ok: false, error: 'Failed to load public catalogue.' });
  }
});

// Helper: clean pg error reporting without leaking raw SQL
function handleDbError(res: Parameters<Parameters<typeof masterDataRouter.get>[1]>[1], err: unknown, fallback: string) {
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  const pgCode = e?.code || e?.cause?.code;
  if (pgCode === '23505') {
    res.status(409).json({ ok: false, error: 'A record with this unique code or identifier already exists.' });
    return;
  }
  if (pgCode === '23503') {
    res.status(400).json({ ok: false, error: 'Referenced parent record does not exist.' });
    return;
  }
  console.error(fallback, e?.message || err);
  res.status(500).json({ ok: false, error: fallback });
}

// ---------------------------------------------------------------------------
// 1. ORGANIZATIONS
// ---------------------------------------------------------------------------
const OrgSchema = z.object({
  id: z.number().int().positive().optional(),
  code: z.string().trim().toUpperCase().min(2).max(32),
  name: z.string().trim().min(2).max(140),
  legalName: z.string().trim().min(2).max(180),
  gstin: z.string().trim().max(24).optional().nullable(),
  cin: z.string().trim().max(32).optional().nullable(),
  hqStateCode: z.string().trim().toUpperCase().min(2).max(10).default('DL'),
  primaryDomain: z.string().trim().max(120).optional().nullable(),
  supportEmail: z.string().trim().email().max(140).optional().nullable(),
  supportPhone: z.string().trim().max(24).optional().nullable(),
  active: z.boolean().default(true),
});

masterDataRouter.get('/master/organizations', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(organizations).orderBy(organizations.id);
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch organizations.');
  }
});

masterDataRouter.post('/master/organizations', requireAuth, requirePermission('org:manage'), async (req: AuthRequest, res) => {
  const parsed = OrgSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid organization payload.' });
    return;
  }
  try {
    const { id, ...data } = parsed.data;
    const [row] = id
      ? await db.update(organizations).set({ ...data, updatedAt: new Date() }).where(eq(organizations.id, id)).returning()
      : await db.insert(organizations).values(data).returning();
    if (!row) {
      res.status(404).json({ ok: false, error: 'Organization not found.' });
      return;
    }
    await writeAuditLog({
      user: req.dbUser!,
      action: id ? 'ORG_UPDATED' : 'ORG_CREATED',
      entityType: 'Organization',
      entityId: String(row.id),
      summary: `${id ? 'Updated' : 'Created'} organization ${row.code} (${row.name}).`,
      ipAddress: req.ip,
    });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save organization.');
  }
});

// ---------------------------------------------------------------------------
// 2. STATES & DISTRICTS
// ---------------------------------------------------------------------------
const StateSchema = z.object({
  id: z.number().int().positive().optional(),
  code: z.string().trim().toUpperCase().min(2).max(10),
  name: z.string().trim().min(2).max(80),
  gstStateCode: z.string().trim().min(1).max(4),
  zone: z.enum(['NORTH', 'SOUTH', 'EAST', 'WEST', 'CENTRAL', 'NORTHEAST']).default('NORTH'),
  active: z.boolean().default(true),
});

const DistrictSchema = z.object({
  id: z.number().int().positive().optional(),
  stateCode: z.string().trim().toUpperCase().min(2).max(10),
  code: z.string().trim().toUpperCase().min(2).max(24),
  name: z.string().trim().min(2).max(80),
  active: z.boolean().default(true),
});

masterDataRouter.get('/master/states', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(states).orderBy(states.name);
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch states.');
  }
});

masterDataRouter.post('/master/states', requireAuth, requirePermission('master:write'), async (req: AuthRequest, res) => {
  const parsed = StateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid state payload.' });
    return;
  }
  try {
    const { id, ...data } = parsed.data;
    const [row] = id
      ? await db.update(states).set(data).where(eq(states.id, id)).returning()
      : await db.insert(states).values(data).returning();
    await writeAuditLog({ user: req.dbUser!, action: id ? 'STATE_UPDATED' : 'STATE_CREATED', entityType: 'State', entityId: row.code, summary: `Saved state ${row.code} — ${row.name}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save state.');
  }
});

masterDataRouter.get('/master/districts', requireAuth, requirePermission('master:read'), async (req, res) => {
  try {
    const stateCode = typeof req.query.stateCode === 'string' ? req.query.stateCode.trim().toUpperCase() : '';
    const rows = stateCode
      ? await db.select().from(districts).where(eq(districts.stateCode, stateCode)).orderBy(districts.name)
      : await db.select().from(districts).orderBy(districts.stateCode, districts.name);
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch districts.');
  }
});

masterDataRouter.post('/master/districts', requireAuth, requirePermission('master:write'), async (req: AuthRequest, res) => {
  const parsed = DistrictSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid district payload.' });
    return;
  }
  try {
    const { id, ...data } = parsed.data;
    const [row] = id
      ? await db.update(districts).set(data).where(eq(districts.id, id)).returning()
      : await db.insert(districts).values(data).returning();
    await writeAuditLog({ user: req.dbUser!, action: id ? 'DISTRICT_UPDATED' : 'DISTRICT_CREATED', entityType: 'District', entityId: row.code, summary: `Saved district ${row.code} (${row.stateCode}).`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save district.');
  }
});

// ---------------------------------------------------------------------------
// 3-5. BRANCHES, COLLECTION CENTRES & PROCESSING LABS (RLS-SCOPED)
// ---------------------------------------------------------------------------
const BranchSchema = z.object({
  id: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,40}$/),
  branchCode: z.string().trim().toUpperCase().min(2).max(24),
  name: z.string().trim().min(2).max(160),
  branchType: z.enum(['CENTRAL_LAB', 'REGIONAL_LAB', 'COLLECTION_CENTRE', 'FRANCHISE_CENTRE', 'REFERENCE_LAB']),
  stateCode: z.string().trim().toUpperCase().min(2).max(10),
  districtId: z.number().int().positive().optional().nullable(),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().min(5).max(260),
  pincode: z.string().trim().regex(/^[0-9]{6}$/, 'Pincode must be 6 digits'),
  phone: z.string().trim().max(24).default(''),
  email: z.string().trim().max(140).optional().nullable(),
  lat: z.number().min(-90).max(90).default(28.6139),
  lng: z.number().min(-180).max(180).default(77.209),
  isProcessingLab: z.boolean().default(false),
  isCollectionCentre: z.boolean().default(true),
  isFranchise: z.boolean().default(false),
  isNablAccredited: z.boolean().default(false),
  nablCertNo: z.string().trim().max(48).optional().nullable(),
  nablValidUntil: z.string().trim().max(16).optional().nullable(),
  timings: z.string().trim().max(120).default('Mon-Sun · 07:00 - 20:00 IST'),
  serviceablePincodes: z.array(z.string()).max(100).default([]),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'CLOSED']).default('ACTIVE'),
});

masterDataRouter.get('/master/branches', requireAuth, requirePermission('master:read'), async (req: AuthRequest, res) => {
  try {
    const typeFilter = typeof req.query.branchType === 'string' ? req.query.branchType.trim() : '';
    const rows = await withRlsTransaction(req.dbUser!, (tx) =>
      typeFilter
        ? tx.select().from(branches).where(eq(branches.branchType, typeFilter)).orderBy(branches.branchCode)
        : tx.select().from(branches).orderBy(branches.branchCode),
    );
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch branches.');
  }
});

masterDataRouter.post('/master/branches', requireAuth, requirePermission('master:write'), async (req: AuthRequest, res) => {
  const parsed = BranchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid branch payload.' });
    return;
  }
  try {
    const data = parsed.data;
    const [row] = await withRlsTransaction(req.dbUser!, (tx) =>
      tx
        .insert(branches)
        .values({
          ...data,
          organizationId: req.dbUser!.organizationId,
          nablValidUntil: data.nablValidUntil || null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: branches.id,
          set: {
            branchCode: data.branchCode,
            name: data.name,
            branchType: data.branchType,
            stateCode: data.stateCode,
            districtId: data.districtId ?? null,
            city: data.city,
            address: data.address,
            pincode: data.pincode,
            phone: data.phone,
            email: data.email ?? null,
            lat: data.lat,
            lng: data.lng,
            isProcessingLab: data.isProcessingLab,
            isCollectionCentre: data.isCollectionCentre,
            isFranchise: data.isFranchise,
            isNablAccredited: data.isNablAccredited,
            nablCertNo: data.nablCertNo ?? null,
            nablValidUntil: data.nablValidUntil || null,
            timings: data.timings,
            serviceablePincodes: data.serviceablePincodes,
            status: data.status,
            updatedAt: new Date(),
          },
        })
        .returning(),
    );
    await writeAuditLog({ user: req.dbUser!, branchId: row.id, action: 'BRANCH_SAVED', entityType: 'Branch', entityId: row.id, summary: `Saved branch ${row.branchCode} (${row.branchType}, NABL=${row.isNablAccredited}).`, ipAddress: req.ip });
    res.status(200).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save branch.');
  }
});

// ---------------------------------------------------------------------------
// 6. FRANCHISES (RLS-SCOPED)
// ---------------------------------------------------------------------------
const FranchiseSchema = z.object({
  id: z.number().int().positive().optional(),
  branchId: z.string().trim().max(40).optional().nullable(),
  code: z.string().trim().toUpperCase().min(2).max(32),
  applicantName: z.string().trim().min(2).max(140),
  ownerEmail: z.string().trim().email().max(140),
  phone: z.string().trim().min(7).max(24),
  stateCode: z.string().trim().toUpperCase().min(2).max(10),
  districtId: z.number().int().positive().optional().nullable(),
  city: z.string().trim().min(2).max(80),
  agreementNo: z.string().trim().max(48).optional().nullable(),
  status: z.enum(['ENQUIRY', 'INSPECTION_SCHEDULED', 'AGREEMENT_PENDING', 'APPROVED', 'SUSPENDED', 'CLOSED']).default('ENQUIRY'),
  inspectionScore: z.number().int().min(0).max(100).optional().nullable(),
  complianceVerified: z.boolean().default(false),
  royaltyPercent: z.coerce.number().min(0).max(100).default(0),
  renewalDueDate: z.string().trim().max(16).optional().nullable(),
});

masterDataRouter.get('/master/franchises', requireAuth, requirePermission('master:read'), async (req: AuthRequest, res) => {
  try {
    const rows = await withRlsTransaction(req.dbUser!, (tx) => tx.select().from(franchises).orderBy(desc(franchises.createdAt)));
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch franchises.');
  }
});

masterDataRouter.post('/master/franchises', requireAuth, requirePermission('franchise:manage'), async (req: AuthRequest, res) => {
  const parsed = FranchiseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid franchise payload.' });
    return;
  }
  try {
    const { id, royaltyPercent, renewalDueDate, ...rest } = parsed.data;
    const values = {
      ...rest,
      organizationId: req.dbUser!.organizationId,
      branchId: rest.branchId || null,
      royaltyPercent: royaltyPercent.toFixed(2),
      renewalDueDate: renewalDueDate || null,
      updatedAt: new Date(),
    };
    const [row] = await withRlsTransaction(req.dbUser!, (tx) =>
      id
        ? tx.update(franchises).set(values).where(eq(franchises.id, id)).returning()
        : tx.insert(franchises).values(values).returning(),
    );
    await writeAuditLog({ user: req.dbUser!, branchId: row.branchId || 'GLOBAL', action: id ? 'FRANCHISE_UPDATED' : 'FRANCHISE_CREATED', entityType: 'Franchise', entityId: row.code, summary: `Saved franchise ${row.code} (${row.status}).`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save franchise.');
  }
});

// ---------------------------------------------------------------------------
// 7. DOCTORS (RLS-SCOPED)
// ---------------------------------------------------------------------------
const DoctorSchema = z.object({
  id: z.number().int().positive().optional(),
  primaryBranchId: z.string().trim().min(2).max(40),
  fullName: z.string().trim().min(2).max(120),
  qualification: z.string().trim().min(2).max(120),
  specialty: z.string().trim().min(2).max(100),
  nmcRegNo: z.string().trim().toUpperCase().min(3).max(48),
  clinicName: z.string().trim().min(2).max(140),
  stateCode: z.string().trim().toUpperCase().min(2).max(10),
  city: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(7).max(24),
  email: z.string().trim().max(140).optional().nullable(),
  qrTrfToken: z.string().trim().min(4).max(48).optional(),
  verified: z.boolean().default(false),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).default('ACTIVE'),
});

masterDataRouter.get('/master/doctors', requireAuth, requirePermission('master:read'), async (req: AuthRequest, res) => {
  try {
    const rows = await withRlsTransaction(req.dbUser!, (tx) => tx.select().from(doctors).orderBy(doctors.fullName));
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch doctors.');
  }
});

masterDataRouter.post('/master/doctors', requireAuth, requirePermission('master:write'), async (req: AuthRequest, res) => {
  const parsed = DoctorSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid doctor payload.' });
    return;
  }
  try {
    const { id, qrTrfToken, ...rest } = parsed.data;
    const values = {
      ...rest,
      organizationId: req.dbUser!.organizationId,
      qrTrfToken: qrTrfToken || `QR-${rest.nmcRegNo.replace(/[^A-Z0-9]/g, '').slice(0, 12)}`,
      updatedAt: new Date(),
    };
    const [row] = await withRlsTransaction(req.dbUser!, (tx) =>
      id
        ? tx.update(doctors).set(values).where(eq(doctors.id, id)).returning()
        : tx.insert(doctors).values(values).returning(),
    );
    await writeAuditLog({ user: req.dbUser!, branchId: row.primaryBranchId, action: id ? 'DOCTOR_UPDATED' : 'DOCTOR_CREATED', entityType: 'Doctor', entityId: row.nmcRegNo, summary: `Saved doctor ${row.fullName} (${row.nmcRegNo}).`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save doctor.');
  }
});

// ---------------------------------------------------------------------------
// 8. PATHOLOGISTS (RLS-SCOPED)
// ---------------------------------------------------------------------------
const PathologistSchema = z.object({
  id: z.number().int().positive().optional(),
  primaryBranchId: z.string().trim().min(2).max(40),
  fullName: z.string().trim().min(2).max(120),
  qualification: z.string().trim().min(2).max(120),
  specialty: z.string().trim().min(2).max(100),
  councilRegNo: z.string().trim().toUpperCase().min(3).max(48),
  signingAuthority: z.boolean().default(false),
  allowedDisciplines: z.array(z.string()).default([]),
  experienceYears: z.coerce.number().int().min(0).max(70).default(0),
  signatureLabel: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(24).optional().nullable(),
  email: z.string().trim().max(140).optional().nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).default('ACTIVE'),
});

masterDataRouter.get('/master/pathologists', requireAuth, requirePermission('master:read'), async (req: AuthRequest, res) => {
  try {
    const rows = await withRlsTransaction(req.dbUser!, (tx) => tx.select().from(pathologists).orderBy(pathologists.fullName));
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch pathologists.');
  }
});

masterDataRouter.post('/master/pathologists', requireAuth, requirePermission('master:write'), async (req: AuthRequest, res) => {
  const parsed = PathologistSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid pathologist payload.' });
    return;
  }
  try {
    const { id, ...rest } = parsed.data;
    const values = { ...rest, organizationId: req.dbUser!.organizationId, updatedAt: new Date() };
    const [row] = await withRlsTransaction(req.dbUser!, (tx) =>
      id
        ? tx.update(pathologists).set(values).where(eq(pathologists.id, id)).returning()
        : tx.insert(pathologists).values(values).returning(),
    );
    await writeAuditLog({ user: req.dbUser!, branchId: row.primaryBranchId, action: id ? 'PATHOLOGIST_UPDATED' : 'PATHOLOGIST_CREATED', entityType: 'Pathologist', entityId: row.councilRegNo, summary: `Saved pathologist ${row.fullName} (signingAuthority=${row.signingAuthority}).`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save pathologist.');
  }
});

// ---------------------------------------------------------------------------
// 9. STAFF MASTER (RLS-SCOPED)
// ---------------------------------------------------------------------------
const StaffSchema = z.object({
  id: z.number().int().positive().optional(),
  employeeCode: z.string().trim().toUpperCase().min(2).max(32),
  fullName: z.string().trim().min(2).max(120),
  roleCode: z.string().trim().toUpperCase().min(2).max(40),
  primaryBranchId: z.string().trim().min(2).max(40),
  department: z.string().trim().min(2).max(80),
  designation: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(24).optional().nullable(),
  email: z.string().trim().max(140).optional().nullable(),
  joiningDate: z.string().trim().max(16).optional().nullable(),
  status: z.enum(['ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'RESIGNED']).default('ACTIVE'),
});

masterDataRouter.get('/master/staff', requireAuth, requirePermission('master:read'), async (req: AuthRequest, res) => {
  try {
    const rows = await withRlsTransaction(req.dbUser!, (tx) => tx.select().from(staffMembers).orderBy(staffMembers.employeeCode));
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch staff members.');
  }
});

masterDataRouter.post('/master/staff', requireAuth, requirePermission('hr:manage'), async (req: AuthRequest, res) => {
  const parsed = StaffSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid staff payload.' });
    return;
  }
  try {
    const { id, joiningDate, ...rest } = parsed.data;
    const values = { ...rest, joiningDate: joiningDate || null, organizationId: req.dbUser!.organizationId, updatedAt: new Date() };
    const [row] = await withRlsTransaction(req.dbUser!, (tx) =>
      id
        ? tx.update(staffMembers).set(values).where(eq(staffMembers.id, id)).returning()
        : tx.insert(staffMembers).values(values).returning(),
    );
    await writeAuditLog({ user: req.dbUser!, branchId: row.primaryBranchId, action: id ? 'STAFF_UPDATED' : 'STAFF_CREATED', entityType: 'Staff', entityId: row.employeeCode, summary: `Saved staff ${row.employeeCode} — ${row.fullName}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save staff member.');
  }
});

// ---------------------------------------------------------------------------
// 10. QUALIFICATION & REGISTRATION RECORDS
// ---------------------------------------------------------------------------
const QualificationSchema = z.object({
  id: z.number().int().positive().optional(),
  personType: z.enum(['DOCTOR', 'PATHOLOGIST', 'STAFF']),
  personId: z.coerce.number().int().positive().default(1),
  personName: z.string().trim().min(2).max(120),
  qualificationName: z.string().trim().min(2).max(120),
  institution: z.string().trim().min(2).max(140),
  registrationCouncil: z.string().trim().min(2).max(120),
  registrationNumber: z.string().trim().toUpperCase().min(2).max(60),
  validFrom: z.string().trim().max(16).optional().nullable(),
  validUntil: z.string().trim().max(16).optional().nullable(),
  status: z.enum(['PENDING', 'VERIFIED', 'EXPIRED']).default('VERIFIED'),
});

masterDataRouter.get('/master/qualifications', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try {
    const rows = await db.select().from(qualificationRecords).orderBy(desc(qualificationRecords.createdAt));
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch qualification records.');
  }
});

masterDataRouter.post('/master/qualifications', requireAuth, requirePermission('hr:manage'), async (req: AuthRequest, res) => {
  const parsed = QualificationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid qualification payload.' });
    return;
  }
  try {
    const { id, validFrom, validUntil, ...rest } = parsed.data;
    const values = {
      ...rest,
      organizationId: req.dbUser!.organizationId,
      validFrom: validFrom || null,
      validUntil: validUntil || null,
      verifiedByUid: req.dbUser!.uid,
    };
    const [row] = id
      ? await db.update(qualificationRecords).set(values).where(eq(qualificationRecords.id, id)).returning()
      : await db.insert(qualificationRecords).values(values).returning();
    await writeAuditLog({ user: req.dbUser!, action: id ? 'QUALIFICATION_UPDATED' : 'QUALIFICATION_CREATED', entityType: 'Qualification', entityId: String(row.id), summary: `Saved credential ${row.registrationNumber} for ${row.personName}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save qualification record.');
  }
});

// ---------------------------------------------------------------------------
// 11. EQUIPMENT MASTER (RLS-SCOPED)
// ---------------------------------------------------------------------------
const EquipmentSchema = z.object({
  id: z.number().int().positive().optional(),
  branchId: z.string().trim().min(2).max(40),
  equipmentCode: z.string().trim().toUpperCase().min(2).max(32),
  name: z.string().trim().min(2).max(140),
  manufacturer: z.string().trim().min(2).max(100),
  model: z.string().trim().min(1).max(80),
  serialNumber: z.string().trim().min(2).max(80),
  department: z.string().trim().min(2).max(80),
  interfaceProtocol: z.enum(['HL7', 'ASTM', 'CSV', 'MANUAL']).default('HL7'),
  calibrationDueDate: z.string().trim().max(16).optional().nullable(),
  amcValidUntil: z.string().trim().max(16).optional().nullable(),
  status: z.enum(['OPERATIONAL', 'CALIBRATION_DUE', 'MAINTENANCE', 'RETIRED']).default('OPERATIONAL'),
});

masterDataRouter.get('/master/equipment', requireAuth, requirePermission('master:read'), async (req: AuthRequest, res) => {
  try {
    const rows = await withRlsTransaction(req.dbUser!, (tx) => tx.select().from(equipmentMaster).orderBy(equipmentMaster.equipmentCode));
    res.json({ ok: true, items: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to fetch equipment master.');
  }
});

masterDataRouter.post('/master/equipment', requireAuth, requirePermission('master:write'), async (req: AuthRequest, res) => {
  const parsed = EquipmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid equipment payload.' });
    return;
  }
  try {
    const { id, calibrationDueDate, amcValidUntil, ...rest } = parsed.data;
    const values = {
      ...rest,
      organizationId: req.dbUser!.organizationId,
      calibrationDueDate: calibrationDueDate || null,
      amcValidUntil: amcValidUntil || null,
      updatedAt: new Date(),
    };
    const [row] = await withRlsTransaction(req.dbUser!, (tx) =>
      id
        ? tx.update(equipmentMaster).set(values).where(eq(equipmentMaster.id, id)).returning()
        : tx.insert(equipmentMaster).values(values).returning(),
    );
    await writeAuditLog({ user: req.dbUser!, branchId: row.branchId, action: id ? 'EQUIPMENT_UPDATED' : 'EQUIPMENT_CREATED', entityType: 'Equipment', entityId: row.equipmentCode, summary: `Saved equipment ${row.equipmentCode} (${row.status}).`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) {
    handleDbError(res, err, 'Failed to save equipment.');
  }
});

// ---------------------------------------------------------------------------
// 12-18. CATEGORIES, SUBCATEGORIES, METHODS, SAMPLES, CONTAINERS, STABILITY, TEST CATALOG
// ---------------------------------------------------------------------------
masterDataRouter.get('/master/test-categories', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(testCategories).orderBy(testCategories.sortOrder, testCategories.name) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch test categories.'); }
});

masterDataRouter.post('/master/test-categories', requireAuth, requirePermission('catalog:write'), async (req: AuthRequest, res) => {
  const parsed = z.object({
    id: z.number().int().positive().optional(),
    code: z.string().trim().toUpperCase().min(2).max(24),
    name: z.string().trim().min(2).max(100),
    nameHi: z.string().trim().max(120).optional().nullable(),
    specialtyDeck: z.enum(['HEMATOLOGY', 'CLINICAL_PATHOLOGY', 'CYTOPATHOLOGY', 'HISTOPATHOLOGY', 'MICROBIOLOGY', 'BIOCHEMISTRY', 'IMMUNOLOGY']),
    sortOrder: z.coerce.number().int().min(0).default(0),
    active: z.boolean().default(true),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const { id, ...rest } = parsed.data;
    const [row] = id
      ? await db.update(testCategories).set(rest).where(eq(testCategories.id, id)).returning()
      : await db.insert(testCategories).values({ ...rest, organizationId: req.dbUser!.organizationId }).returning();
    await writeAuditLog({ user: req.dbUser!, action: 'TEST_CATEGORY_SAVED', entityType: 'TestCategory', entityId: row.code, summary: `Saved category ${row.code} — ${row.name}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to save category.'); }
});

masterDataRouter.get('/master/test-subcategories', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(testSubcategories).orderBy(testSubcategories.categoryId, testSubcategories.sortOrder) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch test subcategories.'); }
});

masterDataRouter.post('/master/test-subcategories', requireAuth, requirePermission('catalog:write'), async (req: AuthRequest, res) => {
  const parsed = z.object({
    id: z.number().int().positive().optional(),
    categoryId: z.coerce.number().int().positive(),
    code: z.string().trim().toUpperCase().min(2).max(24),
    name: z.string().trim().min(2).max(100),
    nameHi: z.string().trim().max(120).optional().nullable(),
    sortOrder: z.coerce.number().int().min(0).default(0),
    active: z.boolean().default(true),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const { id, ...rest } = parsed.data;
    const [row] = id
      ? await db.update(testSubcategories).set(rest).where(eq(testSubcategories.id, id)).returning()
      : await db.insert(testSubcategories).values({ ...rest, organizationId: req.dbUser!.organizationId }).returning();
    await writeAuditLog({ user: req.dbUser!, action: 'TEST_SUBCATEGORY_SAVED', entityType: 'TestSubcategory', entityId: row.code, summary: `Saved subcategory ${row.code} — ${row.name}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to save subcategory.'); }
});

masterDataRouter.get('/master/test-methods', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(testMethods).orderBy(testMethods.code) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch test methods.'); }
});

masterDataRouter.post('/master/test-methods', requireAuth, requirePermission('catalog:write'), async (req: AuthRequest, res) => {
  const parsed = z.object({
    id: z.number().int().positive().optional(),
    code: z.string().trim().toUpperCase().min(2).max(24),
    name: z.string().trim().min(2).max(120),
    principle: z.string().trim().min(2).max(240),
    standardRef: z.string().trim().max(80).optional().nullable(),
    active: z.boolean().default(true),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const { id, ...rest } = parsed.data;
    const [row] = id
      ? await db.update(testMethods).set(rest).where(eq(testMethods.id, id)).returning()
      : await db.insert(testMethods).values({ ...rest, organizationId: req.dbUser!.organizationId }).returning();
    await writeAuditLog({ user: req.dbUser!, action: 'TEST_METHOD_SAVED', entityType: 'TestMethod', entityId: row.code, summary: `Saved method ${row.code}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to save test method.'); }
});

masterDataRouter.get('/master/sample-requirements', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(sampleRequirements).orderBy(sampleRequirements.code) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch sample requirements.'); }
});

masterDataRouter.post('/master/sample-requirements', requireAuth, requirePermission('catalog:write'), async (req: AuthRequest, res) => {
  const parsed = z.object({
    id: z.number().int().positive().optional(),
    code: z.string().trim().toUpperCase().min(2).max(24),
    sampleType: z.string().trim().min(2).max(100),
    minimumVolume: z.string().trim().min(1).max(40),
    fastingRequired: z.boolean().default(false),
    fastingHours: z.coerce.number().int().min(0).max(24).default(0),
    collectionInstructions: z.string().trim().min(2).max(320),
    transportConditions: z.string().trim().min(2).max(120),
    active: z.boolean().default(true),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const { id, ...rest } = parsed.data;
    const [row] = id
      ? await db.update(sampleRequirements).set(rest).where(eq(sampleRequirements.id, id)).returning()
      : await db.insert(sampleRequirements).values({ ...rest, organizationId: req.dbUser!.organizationId }).returning();
    await writeAuditLog({ user: req.dbUser!, action: 'SAMPLE_REQ_SAVED', entityType: 'SampleRequirement', entityId: row.code, summary: `Saved sample requirement ${row.code}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to save sample requirement.'); }
});

masterDataRouter.get('/master/containers', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(containers).orderBy(containers.drawOrder, containers.code) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch containers.'); }
});

masterDataRouter.post('/master/containers', requireAuth, requirePermission('catalog:write'), async (req: AuthRequest, res) => {
  const parsed = z.object({
    id: z.number().int().positive().optional(),
    code: z.string().trim().toUpperCase().min(2).max(24),
    name: z.string().trim().min(2).max(120),
    capColor: z.string().trim().min(2).max(40),
    additive: z.string().trim().min(1).max(80),
    drawOrder: z.coerce.number().int().min(1).max(20).default(1),
    volumeCapacity: z.string().trim().min(1).max(40),
    active: z.boolean().default(true),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const { id, ...rest } = parsed.data;
    const [row] = id
      ? await db.update(containers).set(rest).where(eq(containers.id, id)).returning()
      : await db.insert(containers).values({ ...rest, organizationId: req.dbUser!.organizationId }).returning();
    await writeAuditLog({ user: req.dbUser!, action: 'CONTAINER_SAVED', entityType: 'Container', entityId: row.code, summary: `Saved tube/container ${row.code}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to save container.'); }
});

masterDataRouter.get('/master/sample-stability', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(sampleStabilityRules).orderBy(sampleStabilityRules.id) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch sample stability rules.'); }
});

masterDataRouter.post('/master/sample-stability', requireAuth, requirePermission('catalog:write'), async (req: AuthRequest, res) => {
  const parsed = z.object({
    id: z.number().int().positive().optional(),
    sampleRequirementId: z.coerce.number().int().positive(),
    containerId: z.coerce.number().int().positive(),
    ambientHours: z.coerce.number().int().min(0).max(720),
    refrigeratedHours: z.coerce.number().int().min(0).max(1440),
    frozenDays: z.coerce.number().int().min(0).max(365),
    rejectionCriteria: z.string().trim().min(2).max(320),
    notes: z.string().trim().max(240).optional().nullable(),
    active: z.boolean().default(true),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const { id, ...rest } = parsed.data;
    const [row] = id
      ? await db.update(sampleStabilityRules).set(rest).where(eq(sampleStabilityRules.id, id)).returning()
      : await db.insert(sampleStabilityRules).values({ ...rest, organizationId: req.dbUser!.organizationId }).returning();
    await writeAuditLog({ user: req.dbUser!, action: 'STABILITY_RULE_SAVED', entityType: 'SampleStability', entityId: String(row.id), summary: `Saved sample stability rule #${row.id}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to save sample stability rule.'); }
});

// 14. TEST CATALOGUE (Unique test_code!)
const TestCatalogSchema = z
  .object({
    testCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,32}$/, 'Test code must be 2–32 chars (A-Z, 0-9, _, -)'),
    name: z.string().trim().min(2).max(140),
    nameHi: z.string().trim().max(160).optional().nullable(),
    categoryId: z.coerce.number().int().positive().optional().nullable(),
    subcategoryId: z.coerce.number().int().positive().optional().nullable(),
    methodId: z.coerce.number().int().positive().optional().nullable(),
    sampleRequirementId: z.coerce.number().int().positive().optional().nullable(),
    containerId: z.coerce.number().int().positive().optional().nullable(),
    categoryName: z.string().trim().min(2).max(64).default('Biochemistry'),
    methodName: z.string().trim().min(2).max(120).default('Automated'),
    sampleType: z.string().trim().min(2).max(80).default('Serum'),
    containerType: z.string().trim().min(2).max(80).default('SST Yellow Top'),
    volumeRequired: z.string().trim().min(1).max(40).default('3.0 mL'),
    fastingRequired: z.boolean().default(false),
    collectionInstructions: z.string().trim().max(320).default(''),
    specimenRepeatability: z.enum(['REPEATABLE', 'LIMITED_REPEAT', 'NON_REPEATABLE']).default('REPEATABLE'),
    specialtyDeck: z.enum(['HEMATOLOGY', 'CLINICAL_PATHOLOGY', 'CYTOPATHOLOGY', 'HISTOPATHOLOGY', 'MICROBIOLOGY', 'BIOCHEMISTRY', 'IMMUNOLOGY']).default('BIOCHEMISTRY'),
    tatHours: z.coerce.number().int().min(1).max(720).default(12),
    urgentTatHours: z.coerce.number().int().min(1).max(720).default(4),
    mrpInr: z.coerce.number().min(0),
    offerPriceInr: z.coerce.number().min(0),
    defaultPerformingLabId: z.string().trim().min(2).max(40),
    defaultIssuingLabId: z.string().trim().min(2).max(40),
    isOutsourced: z.boolean().default(false),
    active: z.boolean().default(true),
  })
  .refine((d) => d.offerPriceInr <= d.mrpInr, { message: 'Offer price cannot exceed MRP.', path: ['offerPriceInr'] });

masterDataRouter.get('/master/test-catalog', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(testCatalog).orderBy(testCatalog.testCode) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch test catalogue.'); }
});

masterDataRouter.post('/master/test-catalog', requireAuth, requirePermission('catalog:write'), async (req: AuthRequest, res) => {
  const parsed = TestCatalogSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const d = parsed.data;
    const isUpdate = req.body?.isUpdate === true;
    const existing = await db.select({ version: testCatalog.version }).from(testCatalog).where(eq(testCatalog.testCode, d.testCode)).limit(1);
    if (existing[0] && !isUpdate) {
      res.status(409).json({ ok: false, error: `Test code '${d.testCode}' already exists. Each test must have a unique code.` });
      return;
    }
    const nextVersion = existing[0] ? existing[0].version + 1 : 1;
    const payload = {
      ...d,
      organizationId: req.dbUser!.organizationId,
      mrpInr: d.mrpInr.toFixed(2),
      offerPriceInr: d.offerPriceInr.toFixed(2),
      version: nextVersion,
      updatedAt: new Date(),
    };
    const [row] = existing[0]
      ? await db.update(testCatalog).set(payload).where(eq(testCatalog.testCode, d.testCode)).returning()
      : await db.insert(testCatalog).values(payload).returning();
    await writeAuditLog({ user: req.dbUser!, action: existing[0] ? 'TEST_UPDATED' : 'TEST_CREATED', entityType: 'TestCatalog', entityId: row.testCode, summary: `${existing[0] ? 'Updated' : 'Created'} test ${row.testCode} v${row.version} (Performing=${row.defaultPerformingLabId}, Issuing=${row.defaultIssuingLabId}).`, ipAddress: req.ip });
    res.status(existing[0] ? 200 : 201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to save test catalogue item.'); }
});

// 19-20. PERFORMING / ISSUING LAB MAPPING (Separate Records + Accreditation + Scope + Signatory)
const MappingSchema = z.object({
  id: z.number().int().positive().optional(),
  testCode: z.string().trim().toUpperCase().min(2).max(32),
  sourceBranchId: z.string().trim().min(2).max(40),
  performingLabId: z.string().trim().min(2).max(40),
  issuingLabId: z.string().trim().min(2).max(40),
  accreditationStatus: z.enum(['NABL_ACCREDITED', 'NON_ACCREDITED', 'IN_PROCESS', 'EXPIRED']).default('NON_ACCREDITED'),
  nablCertNo: z.string().trim().max(48).optional().nullable(),
  approvedScope: z.string().trim().min(2).max(200),
  authorizedProfessionalId: z.coerce.number().int().positive().optional().nullable(),
  authorizedProfessionalName: z.string().trim().max(120).optional().nullable(),
  isOutsourced: z.boolean().default(false),
  effectiveFrom: z.string().trim().min(8).max(16),
  effectiveTo: z.string().trim().max(16).optional().nullable(),
  active: z.boolean().default(true),
});

masterDataRouter.get('/master/test-mappings', requireAuth, requirePermission('master:read'), async (req: AuthRequest, res) => {
  try {
    const rows = await withRlsTransaction(req.dbUser!, (tx) => tx.select().from(testMappings).orderBy(testMappings.testCode, desc(testMappings.effectiveFrom)));
    res.json({ ok: true, items: rows });
  } catch (err) { handleDbError(res, err, 'Failed to fetch test mappings.'); }
});

masterDataRouter.post('/master/test-mappings', requireAuth, requirePermission('mapping:write'), async (req: AuthRequest, res) => {
  const parsed = MappingSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const { id, effectiveTo, ...rest } = parsed.data;
    if (effectiveTo && effectiveTo < rest.effectiveFrom) {
      res.status(400).json({ ok: false, error: 'Effective-to date cannot precede effective-from date.' });
      return;
    }
    const values = { ...rest, effectiveTo: effectiveTo || null, organizationId: req.dbUser!.organizationId };
    const [row] = await withRlsTransaction(req.dbUser!, (tx) =>
      id
        ? tx.update(testMappings).set(values).where(eq(testMappings.id, id)).returning()
        : tx.insert(testMappings).values(values).returning(),
    );
    await writeAuditLog({ user: req.dbUser!, branchId: row.performingLabId, action: id ? 'TEST_MAPPING_UPDATED' : 'TEST_MAPPING_CREATED', entityType: 'TestMapping', entityId: `${row.testCode}:${row.performingLabId}`, summary: `Mapped ${row.testCode}: Performing=${row.performingLabId}, Issuing=${row.issuingLabId}, Accreditation=${row.accreditationStatus}.`, ipAddress: req.ip });
    res.status(id ? 200 : 201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to save test mapping.'); }
});

// 21. EFFECTIVE-DATE PRICING & OFFERS VERSIONING
const PriceVersionSchema = z
  .object({
    testCode: z.string().trim().toUpperCase().min(2).max(32),
    stateCode: z.string().trim().toUpperCase().min(2).max(10).default('ALL'),
    mrpInr: z.coerce.number().min(0),
    offerPriceInr: z.coerce.number().min(0),
    b2bPriceInr: z.coerce.number().min(0).optional().nullable(),
    gstPercent: z.coerce.number().min(0).max(28).default(0),
    offerLabel: z.string().trim().max(120).optional().nullable(),
    effectiveFrom: z.string().trim().min(8).max(16),
    effectiveTo: z.string().trim().max(16).optional().nullable(),
    changeReason: z.string().trim().min(2).max(240),
  })
  .refine((d) => d.offerPriceInr <= d.mrpInr, { message: 'Offer price cannot exceed MRP.', path: ['offerPriceInr'] });

masterDataRouter.get('/master/test-prices', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(testPriceVersions).orderBy(testPriceVersions.testCode, desc(testPriceVersions.version)) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch price versions.'); }
});

masterDataRouter.post('/master/test-prices', requireAuth, requirePermission('pricing:write'), async (req: AuthRequest, res) => {
  const parsed = PriceVersionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const d = parsed.data;
    if (d.effectiveTo && d.effectiveTo < d.effectiveFrom) {
      res.status(400).json({ ok: false, error: 'Effective-to date cannot precede effective-from date.' });
      return;
    }
    const maxVerRes = await db
      .select({ maxVer: sql<number>`coalesce(max(${testPriceVersions.version}), 0)` })
      .from(testPriceVersions)
      .where(and(eq(testPriceVersions.testCode, d.testCode), eq(testPriceVersions.stateCode, d.stateCode)));
    const nextVersion = Number(maxVerRes[0]?.maxVer ?? 0) + 1;

    const [row] = await db
      .insert(testPriceVersions)
      .values({
        organizationId: req.dbUser!.organizationId,
        testCode: d.testCode,
        stateCode: d.stateCode,
        version: nextVersion,
        mrpInr: d.mrpInr.toFixed(2),
        offerPriceInr: d.offerPriceInr.toFixed(2),
        b2bPriceInr: d.b2bPriceInr != null ? d.b2bPriceInr.toFixed(2) : null,
        gstPercent: d.gstPercent.toFixed(2),
        offerLabel: d.offerLabel || null,
        effectiveFrom: d.effectiveFrom,
        effectiveTo: d.effectiveTo || null,
        changeReason: d.changeReason,
        approvedByUid: req.dbUser!.uid,
        active: true,
      })
      .returning();

    await writeAuditLog({ user: req.dbUser!, action: 'PRICE_VERSION_CREATED', entityType: 'TestPriceVersion', entityId: `${row.testCode}:v${row.version}`, summary: `Added price v${row.version} for ${row.testCode} (${row.stateCode}): MRP ₹${row.mrpInr}, Offer ₹${row.offerPriceInr}, from ${row.effectiveFrom}.`, ipAddress: req.ip });
    res.status(201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to create price version.'); }
});

// EFFECTIVE-DATE REFERENCE RANGE VERSIONING
const RefRangeSchema = z.object({
  testCode: z.string().trim().toUpperCase().min(2).max(32),
  parameterCode: z.string().trim().toUpperCase().min(1).max(24),
  parameterLabel: z.string().trim().min(1).max(100),
  unit: z.string().trim().min(1).max(32),
  gender: z.enum(['ALL', 'M', 'F']).default('ALL'),
  ageMinYears: z.coerce.number().min(0).max(125).default(0),
  ageMaxYears: z.coerce.number().min(0).max(125).default(125),
  refLow: z.string().trim().max(32).optional().nullable(),
  refHigh: z.string().trim().max(32).optional().nullable(),
  refText: z.string().trim().min(1).max(200),
  panicLow: z.string().trim().max(32).optional().nullable(),
  panicHigh: z.string().trim().max(32).optional().nullable(),
  effectiveFrom: z.string().trim().min(8).max(16),
  effectiveTo: z.string().trim().max(16).optional().nullable(),
});

masterDataRouter.get('/master/test-reference-ranges', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(testReferenceRangeVersions).orderBy(testReferenceRangeVersions.testCode, desc(testReferenceRangeVersions.version)) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch reference range versions.'); }
});

masterDataRouter.post('/master/test-reference-ranges', requireAuth, requirePermission('catalog:write'), async (req: AuthRequest, res) => {
  const parsed = RefRangeSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const d = parsed.data;
    const maxVerRes = await db
      .select({ maxVer: sql<number>`coalesce(max(${testReferenceRangeVersions.version}), 0)` })
      .from(testReferenceRangeVersions)
      .where(and(eq(testReferenceRangeVersions.testCode, d.testCode), eq(testReferenceRangeVersions.parameterCode, d.parameterCode), eq(testReferenceRangeVersions.gender, d.gender)));
    const nextVersion = Number(maxVerRes[0]?.maxVer ?? 0) + 1;
    const [row] = await db
      .insert(testReferenceRangeVersions)
      .values({
        organizationId: req.dbUser!.organizationId,
        testCode: d.testCode,
        parameterCode: d.parameterCode,
        parameterLabel: d.parameterLabel,
        unit: d.unit,
        gender: d.gender,
        ageMinYears: String(d.ageMinYears),
        ageMaxYears: String(d.ageMaxYears),
        refLow: d.refLow || null,
        refHigh: d.refHigh || null,
        refText: d.refText,
        panicLow: d.panicLow || null,
        panicHigh: d.panicHigh || null,
        version: nextVersion,
        effectiveFrom: d.effectiveFrom,
        effectiveTo: d.effectiveTo || null,
        approvedByUid: req.dbUser!.uid,
        active: true,
      })
      .returning();
    await writeAuditLog({ user: req.dbUser!, action: 'REF_RANGE_VERSION_CREATED', entityType: 'ReferenceRange', entityId: `${row.testCode}:${row.parameterCode}:v${row.version}`, summary: `Added ref range v${row.version} for ${row.testCode} / ${row.parameterCode} (${row.gender}) effective ${row.effectiveFrom}.`, ipAddress: req.ip });
    res.status(201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to create reference range version.'); }
});

// 19. TEST TAT CONFIGURATION (EFFECTIVE-DATE VERSIONED)
const TatConfigSchema = z.object({
  testCode: z.string().trim().toUpperCase().min(2).max(32),
  branchId: z.string().trim().min(2).max(40),
  routineTatHours: z.coerce.number().int().min(1).max(720),
  urgentTatHours: z.coerce.number().int().min(1).max(720),
  cutoffTime: z.string().trim().min(4).max(12).default('17:00'),
  workingDays: z.string().trim().min(3).max(32).default('MON-SUN'),
  effectiveFrom: z.string().trim().min(8).max(16),
  effectiveTo: z.string().trim().max(16).optional().nullable(),
});

masterDataRouter.get('/master/test-tat-configs', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(testTatConfigs).orderBy(testTatConfigs.testCode, desc(testTatConfigs.version)) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch TAT configurations.'); }
});

masterDataRouter.post('/master/test-tat-configs', requireAuth, requirePermission('catalog:write'), async (req: AuthRequest, res) => {
  const parsed = TatConfigSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const d = parsed.data;
    const maxVerRes = await db
      .select({ maxVer: sql<number>`coalesce(max(${testTatConfigs.version}), 0)` })
      .from(testTatConfigs)
      .where(and(eq(testTatConfigs.testCode, d.testCode), eq(testTatConfigs.branchId, d.branchId)));
    const nextVersion = Number(maxVerRes[0]?.maxVer ?? 0) + 1;
    const [row] = await db
      .insert(testTatConfigs)
      .values({
        organizationId: req.dbUser!.organizationId,
        testCode: d.testCode,
        branchId: d.branchId,
        routineTatHours: d.routineTatHours,
        urgentTatHours: d.urgentTatHours,
        cutoffTime: d.cutoffTime,
        workingDays: d.workingDays,
        effectiveFrom: d.effectiveFrom,
        effectiveTo: d.effectiveTo || null,
        version: nextVersion,
        active: true,
      })
      .returning();
    await writeAuditLog({ user: req.dbUser!, branchId: row.branchId, action: 'TAT_CONFIG_VERSION_CREATED', entityType: 'TatConfig', entityId: `${row.testCode}:${row.branchId}:v${row.version}`, summary: `Added TAT v${row.version} (${row.routineTatHours}h routine / ${row.urgentTatHours}h urgent).`, ipAddress: req.ip });
    res.status(201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to create TAT configuration.'); }
});

// 22. HEALTH PACKAGE BUILDER
const PackageSchema = z
  .object({
    id: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,48}$/),
    name: z.string().trim().min(2).max(140),
    nameHi: z.string().trim().max(160).optional().nullable(),
    tagline: z.string().trim().min(2).max(240),
    testCodes: z.array(z.string().trim().toUpperCase()).min(1).max(40),
    mrpInr: z.coerce.number().min(0),
    offerPriceInr: z.coerce.number().min(0),
    fastingRequired: z.boolean().default(false),
    idealFor: z.string().trim().min(2).max(160),
    applicableStates: z.array(z.string()).min(1).max(36),
    effectiveFrom: z.string().trim().min(8).max(16).default('2026-01-01'),
    effectiveTo: z.string().trim().max(16).optional().nullable(),
    active: z.boolean().default(true),
  })
  .refine((d) => d.offerPriceInr <= d.mrpInr, { message: 'Offer price cannot exceed MRP.', path: ['offerPriceInr'] });

masterDataRouter.get('/master/health-packages', requireAuth, requirePermission('master:read'), async (_req, res) => {
  try { res.json({ ok: true, items: await db.select().from(healthPackages).orderBy(healthPackages.id) }); }
  catch (err) { handleDbError(res, err, 'Failed to fetch health packages.'); }
});

masterDataRouter.post('/master/health-packages', requireAuth, requirePermission('pricing:write'), async (req: AuthRequest, res) => {
  const parsed = PackageSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message }); return; }
  try {
    const d = parsed.data;
    const existing = await db.select({ version: healthPackages.version }).from(healthPackages).where(eq(healthPackages.id, d.id)).limit(1);
    const nextVersion = existing[0] ? existing[0].version + 1 : 1;
    const [row] = await db
      .insert(healthPackages)
      .values({
        id: d.id,
        organizationId: req.dbUser!.organizationId,
        name: d.name,
        nameHi: d.nameHi || null,
        tagline: d.tagline,
        mrpInr: d.mrpInr.toFixed(2),
        offerPriceInr: d.offerPriceInr.toFixed(2),
        fastingRequired: d.fastingRequired,
        idealFor: d.idealFor,
        applicableStates: d.applicableStates,
        testCodes: d.testCodes,
        effectiveFrom: d.effectiveFrom,
        effectiveTo: d.effectiveTo || null,
        version: nextVersion,
        active: d.active,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: healthPackages.id,
        set: {
          name: d.name,
          nameHi: d.nameHi || null,
          tagline: d.tagline,
          mrpInr: d.mrpInr.toFixed(2),
          offerPriceInr: d.offerPriceInr.toFixed(2),
          fastingRequired: d.fastingRequired,
          idealFor: d.idealFor,
          applicableStates: d.applicableStates,
          testCodes: d.testCodes,
          effectiveFrom: d.effectiveFrom,
          effectiveTo: d.effectiveTo || null,
          version: nextVersion,
          active: d.active,
          updatedAt: new Date(),
        },
      })
      .returning();

    // Sync normalized join table
    await db.delete(healthPackageItems).where(eq(healthPackageItems.packageId, row.id));
    for (const tc of d.testCodes) {
      await db.insert(healthPackageItems).values({ packageId: row.id, testCode: tc }).onConflictDoNothing();
    }

    await writeAuditLog({ user: req.dbUser!, action: existing[0] ? 'PACKAGE_UPDATED' : 'PACKAGE_CREATED', entityType: 'HealthPackage', entityId: row.id, summary: `Saved package ${row.id} v${row.version} (${d.testCodes.length} tests).`, ipAddress: req.ip });
    res.status(existing[0] ? 200 : 201).json({ ok: true, item: row });
  } catch (err) { handleDbError(res, err, 'Failed to save health package.'); }
});
