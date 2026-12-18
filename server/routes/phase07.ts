import express, { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import {
  branches,
  ccQualityMonitoring,
  complianceRecords,
  franchiseApplications,
  franchiseTrainingRecords,
  nablScopeRecords,
  organizations,
  qmsCompetencyAudits,
  qmsDocuments,
  qmsEqasCycles,
  qmsEquipmentReagents,
  qmsIqcRuns,
  qmsNcCapa,
  qmsRisksMrmComplaints,
  stateComplianceMatrix,
} from '../../src/db/schema.ts';
import {
  requireAuth,
  requireRoles,
  withRlsTransaction,
  writeAuditLog,
  type AuthRequest,
} from '../../src/middleware/auth.ts';
import { formatCodeWithDate } from '../../src/lib/trfLogic.ts';
import {
  classifyRenewalAlert,
  computeRiskMatrix,
  evaluateEqasScore,
  evaluateFranchiseActivationGate,
  evaluateFranchiseApprovalGate,
  evaluateIqcRun,
  evaluateNablAccreditationGuard,
  type FranchiseStage,
} from '../../src/lib/phase07Logic.ts';
import type { UserRole } from '../../src/types/domain.ts';

export const phase07Router = Router();

const FRANCHISE_READ_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'FRANCHISE_OWNER',
  'QUALITY_MANAGER',
  'COMPLIANCE',
  'ACCOUNTS',
  'HR',
];

const FRANCHISE_ADMIN_ROLES: UserRole[] = ['SUPER_ADMIN', 'CENTRAL_ADMIN'];

const QMS_READ_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'QUALITY_MANAGER',
  'COMPLIANCE',
  'PATHOLOGIST',
  'CONSULTING_PATHOLOGIST',
  'LAB_TECHNICIAN',
  'FRANCHISE_OWNER',
  'HR',
];

const QMS_WRITE_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'QUALITY_MANAGER',
  'COMPLIANCE',
  'PATHOLOGIST',
  'CONSULTING_PATHOLOGIST',
  'LAB_TECHNICIAN',
];

const QUALITY_ADMIN_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'QUALITY_MANAGER',
  'COMPLIANCE',
];

function handleErr(res: express.Response, err: unknown, fallback: string) {
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  const pgCode = e?.code || e?.cause?.code;
  if (pgCode === '23505') {
    res.status(409).json({ ok: false, error: 'Duplicate code or record already exists.' });
    return;
  }
  if (pgCode === '23503') {
    res.status(400).json({ ok: false, error: 'Referenced branch, organization, or application not found.' });
    return;
  }
  console.error(fallback, e?.message || err);
  res.status(500).json({ ok: false, error: fallback });
}

// ---------------------------------------------------------------------------
// 1. PUBLIC ONLINE FRANCHISE APPLICATION INTAKE (No private listing exposed)
// ---------------------------------------------------------------------------
const OnlineApplicationSchema = z.object({
  applicantName: z.string().min(2).max(120),
  contactEmail: z.string().email().max(140),
  contactPhone: z.string().min(8).max(20),
  proposedCentreName: z.string().min(2).max(140),
  stateCode: z.string().min(2).max(10),
  city: z.string().min(2).max(80),
  addressLine: z.string().min(5).max(300),
  areaSqFt: z.number().int().min(100).max(50000).default(250),
  proposedInvestmentInr: z.number().min(0).max(100000000).default(0),
});

phase07Router.post('/public/franchise-applications', async (req, res) => {
  const parsed = OnlineApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Please complete all required franchise application fields.' });
    return;
  }
  try {
    const [org] = await db.select({ id: organizations.id }).from(organizations).limit(1);
    if (!org) {
      res.status(503).json({ ok: false, error: 'Network organization record is not initialized yet.' });
      return;
    }
    const applicationNumber = formatCodeWithDate('FRN');
    const [row] = await db
      .insert(franchiseApplications)
      .values({
        applicationNumber,
        organizationId: org.id,
        applicantName: parsed.data.applicantName,
        contactEmail: parsed.data.contactEmail.toLowerCase(),
        contactPhone: parsed.data.contactPhone,
        proposedCentreName: parsed.data.proposedCentreName,
        stateCode: parsed.data.stateCode.toUpperCase(),
        city: parsed.data.city,
        addressLine: parsed.data.addressLine,
        areaSqFt: parsed.data.areaSqFt,
        proposedInvestmentInr: parsed.data.proposedInvestmentInr.toFixed(2),
        stage: 'APPLIED',
        applicantVerified: false,
        licenceVerified: false,
        agreementSigned: false,
        sourceChannel: 'ONLINE_PORTAL',
      })
      .returning({
        applicationNumber: franchiseApplications.applicationNumber,
        stage: franchiseApplications.stage,
      });

    res.status(201).json({
      ok: true,
      applicationNumber: row.applicationNumber,
      stage: row.stage,
      message: 'Application submitted. Our network team will verify applicant, site, and licences before approval.',
    });
  } catch (err) {
    handleErr(res, err, 'Failed to submit franchise application.');
  }
});

// ---------------------------------------------------------------------------
// 2. FRANCHISE LIFECYCLE MANAGEMENT (11 Stages & Controls)
// ---------------------------------------------------------------------------
phase07Router.get('/franchise/bootstrap', requireAuth, requireRoles(FRANCHISE_READ_ROLES), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const data = await withRlsTransaction(user, async (tx) => {
      const applications = await tx.select().from(franchiseApplications).orderBy(desc(franchiseApplications.createdAt)).limit(150);
      const training = await tx.select().from(franchiseTrainingRecords).orderBy(desc(franchiseTrainingRecords.createdAt)).limit(200);
      const branchList = await tx.select({ id: branches.id, name: branches.name, branchCode: branches.branchCode, stateCode: branches.stateCode, status: branches.status }).from(branches);

      const enrichedApps = applications.map((a) => {
        const appTraining = training.filter((tr) => tr.applicationId === a.id && tr.status === 'COMPLETED').length;
        const gateState = {
          applicantVerified: a.applicantVerified,
          siteInspectionScore: a.siteInspectionScore,
          licenceVerified: a.licenceVerified,
          agreementSigned: a.agreementSigned,
          agreementExpiryDate: a.agreementExpiryDate,
          trainingCompletedCount: appTraining,
        };
        return {
          ...a,
          trainingCompletedCount: appTraining,
          approvalGate: evaluateFranchiseApprovalGate(gateState),
          activationGate: evaluateFranchiseActivationGate({ ...gateState, stage: a.stage as FranchiseStage }),
          agreementAlert: classifyRenewalAlert(a.agreementExpiryDate),
        };
      });

      return { applications: enrichedApps, training, branches: branchList };
    });
    res.json({ ok: true, ...data });
  } catch (err) {
    handleErr(res, err, 'Failed to load franchise lifecycle console.');
  }
});

phase07Router.post('/franchise/applications', requireAuth, requireRoles(FRANCHISE_READ_ROLES), async (req: AuthRequest, res) => {
  const parsed = OnlineApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid applicant details, city, state, and address are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const app = await withRlsTransaction(user, async (tx) => {
      const applicationNumber = formatCodeWithDate('FRN');
      const [row] = await tx
        .insert(franchiseApplications)
        .values({
          applicationNumber,
          organizationId: user.organizationId,
          applicantName: parsed.data.applicantName,
          contactEmail: parsed.data.contactEmail.toLowerCase(),
          contactPhone: parsed.data.contactPhone,
          proposedCentreName: parsed.data.proposedCentreName,
          stateCode: parsed.data.stateCode.toUpperCase(),
          city: parsed.data.city,
          addressLine: parsed.data.addressLine,
          areaSqFt: parsed.data.areaSqFt,
          proposedInvestmentInr: parsed.data.proposedInvestmentInr.toFixed(2),
          stage: 'APPLIED',
          sourceChannel: 'STAFF_PORTAL',
        })
        .returning();
      return row;
    });
    await writeAuditLog({ user, branchId: 'GLOBAL', action: 'FRANCHISE_APPLICATION_CREATED', entityType: 'franchise_application', entityId: String(app.id), summary: `Created franchise application ${app.applicationNumber} for ${app.proposedCentreName}.` });
    res.status(201).json({ ok: true, application: app });
  } catch (err) {
    handleErr(res, err, 'Failed to create franchise application.');
  }
});

phase07Router.post('/franchise/applications/:id/verify', requireAuth, requireRoles(FRANCHISE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ verified: z.boolean(), notes: z.string().min(3).max(400) }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Verification status and notes are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [updated] = await tx
        .update(franchiseApplications)
        .set({
          applicantVerified: parsed.data.verified,
          verificationNotes: parsed.data.notes,
          verifiedByUid: user.uid,
          verifiedByName: user.displayName,
          stage: parsed.data.verified ? 'UNDER_VERIFICATION' : 'APPLIED',
          updatedAt: new Date(),
        })
        .where(eq(franchiseApplications.id, id))
        .returning();
      return updated ?? null;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'Application not found.' });
      return;
    }
    await writeAuditLog({ user, branchId: 'GLOBAL', action: 'FRANCHISE_APPLICANT_VERIFIED', entityType: 'franchise_application', entityId: String(id), summary: `Applicant verification set to ${parsed.data.verified} for ${row.applicationNumber}.` });
    res.json({ ok: true, application: row });
  } catch (err) {
    handleErr(res, err, 'Failed to verify applicant.');
  }
});

phase07Router.post('/franchise/applications/:id/inspect', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({
    siteInspectionScore: z.number().int().min(0).max(100),
    checklist: z.object({
      receptionArea: z.boolean(),
      phlebotomyBay: z.boolean(),
      coldChainReady: z.boolean(),
      bmwSegregation: z.boolean(),
      powerBackup: z.boolean(),
      signageAndHygiene: z.boolean(),
    }),
  }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Site inspection score (0-100) and checklist required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [updated] = await tx
        .update(franchiseApplications)
        .set({
          siteInspectionScore: parsed.data.siteInspectionScore,
          siteInspectionChecklist: parsed.data.checklist,
          siteInspectorName: user.displayName,
          siteInspectedAt: new Date(),
          stage: parsed.data.siteInspectionScore >= 70 ? 'SITE_INSPECTED' : 'UNDER_VERIFICATION',
          updatedAt: new Date(),
        })
        .where(eq(franchiseApplications.id, id))
        .returning();
      return updated ?? null;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'Application not found.' });
      return;
    }
    res.json({ ok: true, application: row });
  } catch (err) {
    handleErr(res, err, 'Failed to save site inspection.');
  }
});

phase07Router.post('/franchise/applications/:id/licence', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ licenceVerified: z.boolean(), licenceRefSummary: z.string().min(3).max(300) }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Licence verification summary is required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [updated] = await tx
        .update(franchiseApplications)
        .set({
          licenceVerified: parsed.data.licenceVerified,
          licenceRefSummary: parsed.data.licenceRefSummary,
          stage: parsed.data.licenceVerified ? 'LICENCE_VERIFIED' : 'SITE_INSPECTED',
          updatedAt: new Date(),
        })
        .where(eq(franchiseApplications.id, id))
        .returning();
      return updated ?? null;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'Application not found.' });
      return;
    }
    res.json({ ok: true, application: row });
  } catch (err) {
    handleErr(res, err, 'Failed to update licence verification.');
  }
});

phase07Router.post('/franchise/applications/:id/agreement', requireAuth, requireRoles(FRANCHISE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({
    agreementNumber: z.string().min(3).max(80),
    agreementStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    agreementExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    royaltyPercent: z.number().min(0).max(100).default(15),
    agreementSigned: z.boolean().default(true),
  }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid agreement number and start/expiry dates are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [updated] = await tx
        .update(franchiseApplications)
        .set({
          agreementNumber: parsed.data.agreementNumber,
          agreementStartDate: parsed.data.agreementStartDate,
          agreementExpiryDate: parsed.data.agreementExpiryDate,
          royaltyPercent: parsed.data.royaltyPercent.toFixed(2),
          agreementSigned: parsed.data.agreementSigned,
          stage: parsed.data.agreementSigned ? 'AGREEMENT_SIGNED' : 'LICENCE_VERIFIED',
          updatedAt: new Date(),
        })
        .where(eq(franchiseApplications.id, id))
        .returning();
      return updated ?? null;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'Application not found.' });
      return;
    }
    res.json({ ok: true, application: row });
  } catch (err) {
    handleErr(res, err, 'Failed to save agreement.');
  }
});

phase07Router.post('/franchise/applications/:id/approve', requireAuth, requireRoles(FRANCHISE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ branchId: z.string().max(40).optional() }).safeParse(req.body || {});
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid application ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [app] = await tx.select().from(franchiseApplications).where(eq(franchiseApplications.id, id)).limit(1);
      if (!app) return { code: 404 as const, error: 'Application not found.' };

      const gate = evaluateFranchiseApprovalGate({
        applicantVerified: app.applicantVerified,
        siteInspectionScore: app.siteInspectionScore,
        licenceVerified: app.licenceVerified,
        agreementSigned: app.agreementSigned,
        agreementExpiryDate: app.agreementExpiryDate,
        trainingCompletedCount: 0,
      });
      if (!gate.allowed) {
        return { code: 409 as const, error: `Cannot approve centre yet. Missing: ${gate.missing.join(', ')}.` };
      }

      const [updated] = await tx
        .update(franchiseApplications)
        .set({
          stage: 'APPROVED',
          branchId: parsed.success && parsed.data.branchId ? parsed.data.branchId : app.branchId,
          approvedByUid: user.uid,
          approvedByName: user.displayName,
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(franchiseApplications.id, id))
        .returning();
      return { code: 200 as const, application: updated };
    });
    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }
    await writeAuditLog({ user, branchId: out.application.branchId || 'GLOBAL', action: 'FRANCHISE_CENTRE_APPROVED', entityType: 'franchise_application', entityId: String(id), summary: `Approved franchise centre ${out.application.proposedCentreName} (${out.application.applicationNumber}).` });
    res.json({ ok: true, application: out.application });
  } catch (err) {
    handleErr(res, err, 'Failed to approve franchise centre.');
  }
});

phase07Router.post('/franchise/applications/:id/activate', requireAuth, requireRoles(FRANCHISE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid application ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [app] = await tx.select().from(franchiseApplications).where(eq(franchiseApplications.id, id)).limit(1);
      if (!app) return { code: 404 as const, error: 'Application not found.' };
      const trainings = await tx.select().from(franchiseTrainingRecords).where(eq(franchiseTrainingRecords.applicationId, id));
      const completed = trainings.filter((t) => t.status === 'COMPLETED').length;

      const gate = evaluateFranchiseActivationGate({
        stage: app.stage as FranchiseStage,
        applicantVerified: app.applicantVerified,
        siteInspectionScore: app.siteInspectionScore,
        licenceVerified: app.licenceVerified,
        agreementSigned: app.agreementSigned,
        agreementExpiryDate: app.agreementExpiryDate,
        trainingCompletedCount: completed,
      });
      if (!gate.allowed) {
        return { code: 409 as const, error: `Cannot activate centre yet. Missing: ${gate.missing.join(', ')}.` };
      }

      const [updated] = await tx
        .update(franchiseApplications)
        .set({ stage: 'ACTIVE', activatedAt: new Date(), suspensionReason: null, updatedAt: new Date() })
        .where(eq(franchiseApplications.id, id))
        .returning();
      return { code: 200 as const, application: updated };
    });
    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }
    await writeAuditLog({ user, branchId: out.application.branchId || 'GLOBAL', action: 'FRANCHISE_CENTRE_ACTIVATED', entityType: 'franchise_application', entityId: String(id), summary: `Activated centre ${out.application.proposedCentreName}.` });
    res.json({ ok: true, application: out.application });
  } catch (err) {
    handleErr(res, err, 'Failed to activate franchise centre.');
  }
});

phase07Router.post('/franchise/applications/:id/renew', requireAuth, requireRoles(FRANCHISE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ newExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), royaltyPercent: z.number().min(0).max(100).optional() }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid new expiry date (YYYY-MM-DD) is required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [app] = await tx.select().from(franchiseApplications).where(eq(franchiseApplications.id, id)).limit(1);
      if (!app) return null;
      const [updated] = await tx
        .update(franchiseApplications)
        .set({
          agreementExpiryDate: parsed.data.newExpiryDate,
          royaltyPercent: parsed.data.royaltyPercent !== undefined ? parsed.data.royaltyPercent.toFixed(2) : app.royaltyPercent,
          renewalCount: app.renewalCount + 1,
          lastRenewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(franchiseApplications.id, id))
        .returning();
      return updated;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'Application not found.' });
      return;
    }
    res.json({ ok: true, application: row });
  } catch (err) {
    handleErr(res, err, 'Failed to renew agreement.');
  }
});

phase07Router.post('/franchise/applications/:id/performance', requireAuth, requireRoles(FRANCHISE_READ_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({
    performanceScore: z.number().min(0).max(100),
    monthlyVolumeTarget: z.number().int().min(0),
    monthlyActualVolume: z.number().int().min(0),
    sampleRejectionRatePct: z.number().min(0).max(100),
  }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid performance metrics are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [updated] = await tx
        .update(franchiseApplications)
        .set({
          performanceScore: parsed.data.performanceScore.toFixed(2),
          monthlyVolumeTarget: parsed.data.monthlyVolumeTarget,
          monthlyActualVolume: parsed.data.monthlyActualVolume,
          sampleRejectionRatePct: parsed.data.sampleRejectionRatePct.toFixed(2),
          updatedAt: new Date(),
        })
        .where(eq(franchiseApplications.id, id))
        .returning();
      return updated ?? null;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'Application not found.' });
      return;
    }
    res.json({ ok: true, application: row });
  } catch (err) {
    handleErr(res, err, 'Failed to update performance metrics.');
  }
});

phase07Router.post('/franchise/applications/:id/status', requireAuth, requireRoles(FRANCHISE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ stage: z.enum(['SUSPENDED', 'CLOSED', 'REJECTED']), reason: z.string().min(4).max(400) }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Target status and reason are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [updated] = await tx
        .update(franchiseApplications)
        .set({
          stage: parsed.data.stage,
          suspensionReason: parsed.data.stage === 'SUSPENDED' ? parsed.data.reason : null,
          closureReason: parsed.data.stage !== 'SUSPENDED' ? parsed.data.reason : null,
          updatedAt: new Date(),
        })
        .where(eq(franchiseApplications.id, id))
        .returning();
      return updated ?? null;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'Application not found.' });
      return;
    }
    await writeAuditLog({ user, branchId: row.branchId || 'GLOBAL', action: `FRANCHISE_${parsed.data.stage}`, entityType: 'franchise_application', entityId: String(id), summary: `${parsed.data.stage} centre ${row.proposedCentreName}: ${parsed.data.reason}` });
    res.json({ ok: true, application: row });
  } catch (err) {
    handleErr(res, err, 'Failed to update franchise status.');
  }
});

phase07Router.post('/franchise/training', requireAuth, requireRoles(FRANCHISE_READ_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    applicationId: z.number().int().positive(),
    staffName: z.string().min(2).max(120),
    staffRole: z.string().min(2).max(80),
    moduleName: z.string().min(2).max(160),
    trainerName: z.string().min(2).max(120),
    assessmentScore: z.number().int().min(0).max(100),
    status: z.enum(['SCHEDULED', 'COMPLETED', 'FAILED']).default('COMPLETED'),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid staff training details are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(franchiseTrainingRecords)
        .values({
          organizationId: user.organizationId,
          applicationId: parsed.data.applicationId,
          staffName: parsed.data.staffName,
          staffRole: parsed.data.staffRole,
          moduleName: parsed.data.moduleName,
          trainerName: parsed.data.trainerName,
          assessmentScore: parsed.data.assessmentScore,
          status: parsed.data.status,
          completedAt: parsed.data.status === 'COMPLETED' ? new Date() : null,
          createdByUid: user.uid,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, training: row });
  } catch (err) {
    handleErr(res, err, 'Failed to record franchise staff training.');
  }
});

// ---------------------------------------------------------------------------
// 3. STATE-SPECIFIC COMPLIANCE MATRIX, RECORDS & RENEWAL ALERTS
// ---------------------------------------------------------------------------
phase07Router.get('/compliance/bootstrap', requireAuth, requireRoles(QMS_READ_ROLES), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const data = await withRlsTransaction(user, async (tx) => {
      const matrix = await tx.select().from(stateComplianceMatrix).orderBy(stateComplianceMatrix.stateCode, stateComplianceMatrix.requirementCode);
      const records = await tx.select().from(complianceRecords).orderBy(desc(complianceRecords.updatedAt)).limit(250);
      const branchList = await tx.select({ id: branches.id, name: branches.name, branchCode: branches.branchCode, stateCode: branches.stateCode }).from(branches);

      const enriched = records.map((r) => ({ ...r, alert: classifyRenewalAlert(r.expiryDate) }));
      const alerts = enriched
        .filter((r) => r.alert.level === 'EXPIRED' || r.alert.level === 'DUE_30' || r.alert.level === 'DUE_60' || r.alert.level === 'DUE_90')
        .sort((a, b) => (a.alert.daysRemaining ?? 9999) - (b.alert.daysRemaining ?? 9999));

      return { matrix, records: enriched, renewalAlerts: alerts, branches: branchList };
    });
    res.json({ ok: true, ...data });
  } catch (err) {
    handleErr(res, err, 'Failed to load compliance dashboard.');
  }
});

phase07Router.post('/compliance/matrix', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    stateCode: z.string().min(2).max(10),
    requirementCode: z.string().min(2).max(40),
    category: z.enum(['LICENCE', 'GST', 'CLINICAL_ESTABLISHMENT', 'BIOMEDICAL_WASTE', 'STAFF_QUALIFICATION', 'PROFESSIONAL_REG', 'EQUIPMENT_CALIBRATION', 'INSURANCE']),
    title: z.string().min(2).max(160),
    authority: z.string().min(2).max(120),
    renewalMonths: z.number().int().min(1).max(120).default(12),
    mandatory: z.boolean().default(true),
    notes: z.string().max(400).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid state code, requirement code, category, and authority are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(stateComplianceMatrix)
        .values({
          organizationId: user.organizationId,
          stateCode: parsed.data.stateCode.toUpperCase(),
          requirementCode: parsed.data.requirementCode.toUpperCase(),
          category: parsed.data.category,
          title: parsed.data.title,
          authority: parsed.data.authority,
          renewalMonths: parsed.data.renewalMonths,
          mandatory: parsed.data.mandatory,
          notes: parsed.data.notes || null,
          createdByUid: user.uid,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, rule: row });
  } catch (err) {
    handleErr(res, err, 'Failed to add state compliance matrix rule.');
  }
});

phase07Router.post('/compliance/records', requireAuth, requireRoles(QMS_WRITE_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40),
    stateCode: z.string().min(2).max(10),
    category: z.enum(['LICENCE', 'GST', 'CLINICAL_ESTABLISHMENT', 'BIOMEDICAL_WASTE', 'STAFF_QUALIFICATION', 'PROFESSIONAL_REG', 'EQUIPMENT_CALIBRATION', 'INSURANCE']),
    title: z.string().min(2).max(160),
    referenceNumber: z.string().min(2).max(100),
    issuingAuthority: z.string().min(2).max(120),
    issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    details: z.record(z.string(), z.unknown()).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Branch, category, title, reference number, and authority are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const alert = classifyRenewalAlert(parsed.data.expiryDate);
    const status = alert.level === 'EXPIRED' ? 'EXPIRED' : 'PENDING_VERIFICATION';
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(complianceRecords)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          stateCode: parsed.data.stateCode.toUpperCase(),
          category: parsed.data.category,
          title: parsed.data.title,
          referenceNumber: parsed.data.referenceNumber,
          issuingAuthority: parsed.data.issuingAuthority,
          issueDate: parsed.data.issueDate || null,
          expiryDate: parsed.data.expiryDate || null,
          documentVerified: false,
          status,
          details: parsed.data.details || {},
          createdByUid: user.uid,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, record: { ...row, alert } });
  } catch (err) {
    handleErr(res, err, 'Failed to save compliance record.');
  }
});

phase07Router.post('/compliance/records/:id/verify', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ documentVerified: z.boolean() }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Verification decision required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [existing] = await tx.select().from(complianceRecords).where(eq(complianceRecords.id, id)).limit(1);
      if (!existing) return null;
      const alert = classifyRenewalAlert(existing.expiryDate);
      const nextStatus = !parsed.data.documentVerified
        ? 'PENDING_VERIFICATION'
        : alert.level === 'EXPIRED'
          ? 'EXPIRED'
          : alert.level === 'DUE_30' || alert.level === 'DUE_60'
            ? 'EXPIRING_SOON'
            : 'VALID';
      const [updated] = await tx
        .update(complianceRecords)
        .set({
          documentVerified: parsed.data.documentVerified,
          verifiedByUid: user.uid,
          verifiedByName: user.displayName,
          verifiedAt: new Date(),
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(complianceRecords.id, id))
        .returning();
      return updated;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'Compliance record not found.' });
      return;
    }
    res.json({ ok: true, record: row });
  } catch (err) {
    handleErr(res, err, 'Failed to verify compliance document.');
  }
});

// ---------------------------------------------------------------------------
// 4. NABL / ISO 15189:2022 QMS, ACCREDITATION SCOPE GUARD & CC QUALITY
// ---------------------------------------------------------------------------
phase07Router.get('/qms/bootstrap', requireAuth, requireRoles(QMS_READ_ROLES), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const data = await withRlsTransaction(user, async (tx) => {
      const [documents, iqcRuns, eqasCycles, equipmentReagents, competencyAudits, ncCapa, rmc, nablScopes, ccQuality, branchList] = await Promise.all([
        tx.select().from(qmsDocuments).orderBy(desc(qmsDocuments.updatedAt)).limit(120),
        tx.select().from(qmsIqcRuns).orderBy(desc(qmsIqcRuns.runAt)).limit(120),
        tx.select().from(qmsEqasCycles).orderBy(desc(qmsEqasCycles.recordedAt)).limit(100),
        tx.select().from(qmsEquipmentReagents).orderBy(desc(qmsEquipmentReagents.createdAt)).limit(120),
        tx.select().from(qmsCompetencyAudits).orderBy(desc(qmsCompetencyAudits.createdAt)).limit(120),
        tx.select().from(qmsNcCapa).orderBy(desc(qmsNcCapa.updatedAt)).limit(120),
        tx.select().from(qmsRisksMrmComplaints).orderBy(desc(qmsRisksMrmComplaints.createdAt)).limit(120),
        tx.select().from(nablScopeRecords).orderBy(desc(nablScopeRecords.updatedAt)).limit(120),
        tx.select().from(ccQualityMonitoring).orderBy(desc(ccQualityMonitoring.auditDate)).limit(100),
        tx.select({ id: branches.id, name: branches.name, branchCode: branches.branchCode, status: branches.status }).from(branches),
      ]);
      return { documents, iqcRuns, eqasCycles, equipmentReagents, competencyAudits, ncCapa, rmc, nablScopes, ccQuality, branches: branchList };
    });
    res.json({ ok: true, ...data });
  } catch (err) {
    handleErr(res, err, 'Failed to load NABL / QMS console.');
  }
});

phase07Router.post('/qms/documents', requireAuth, requireRoles(QMS_WRITE_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40).default('GLOBAL'),
    docCategory: z.enum(['QUALITY_MANUAL', 'SOP', 'WORK_INSTRUCTION', 'POLICY', 'FORM']).default('SOP'),
    department: z.string().min(2).max(80).default('GENERAL'),
    title: z.string().min(2).max(200),
    version: z.string().min(1).max(20).default('1.0'),
    effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    nextReviewDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    summary: z.string().max(600).default(''),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid document title and category are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const documentCode = formatCodeWithDate(parsed.data.docCategory === 'SOP' ? 'SOP' : 'DOC');
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(qmsDocuments)
        .values({
          documentCode,
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          docCategory: parsed.data.docCategory,
          department: parsed.data.department,
          title: parsed.data.title,
          version: parsed.data.version,
          status: 'DRAFT',
          authorName: user.displayName,
          effectiveDate: parsed.data.effectiveDate || null,
          nextReviewDate: parsed.data.nextReviewDate || null,
          summary: parsed.data.summary,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, document: row });
  } catch (err) {
    handleErr(res, err, 'Failed to create QMS document.');
  }
});

phase07Router.post('/qms/documents/:id/status', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ status: z.enum(['UNDER_REVIEW', 'APPROVED', 'OBSOLETE']) }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid status required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [updated] = await tx
        .update(qmsDocuments)
        .set({
          status: parsed.data.status,
          approvedByUid: parsed.data.status === 'APPROVED' ? user.uid : undefined,
          approvedByName: parsed.data.status === 'APPROVED' ? user.displayName : undefined,
          updatedAt: new Date(),
        })
        .where(eq(qmsDocuments.id, id))
        .returning();
      return updated ?? null;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'Document not found.' });
      return;
    }
    res.json({ ok: true, document: row });
  } catch (err) {
    handleErr(res, err, 'Failed to update document status.');
  }
});

phase07Router.post('/qms/iqc', requireAuth, requireRoles(QMS_WRITE_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40),
    department: z.string().min(2).max(80),
    analyzerName: z.string().min(2).max(120),
    analyteName: z.string().min(1).max(80),
    controlLotNo: z.string().min(1).max(60),
    controlLevel: z.enum(['LEVEL_1', 'LEVEL_2', 'LEVEL_3']).default('LEVEL_1'),
    targetMean: z.number(),
    targetSd: z.number().positive(),
    observedValue: z.number(),
    correctiveAction: z.string().max(400).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid IQC mean, positive SD, and observed value required.' });
    return;
  }
  const evalRes = evaluateIqcRun(parsed.data);
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(qmsIqcRuns)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          department: parsed.data.department,
          analyzerName: parsed.data.analyzerName,
          analyteName: parsed.data.analyteName,
          controlLotNo: parsed.data.controlLotNo,
          controlLevel: parsed.data.controlLevel,
          targetMean: parsed.data.targetMean.toFixed(4),
          targetSd: parsed.data.targetSd.toFixed(4),
          observedValue: parsed.data.observedValue.toFixed(4),
          zScore: evalRes.zScore.toFixed(2),
          westgardFlag: evalRes.westgardFlag,
          status: evalRes.status,
          correctiveAction: parsed.data.correctiveAction || null,
          runByUid: user.uid,
          runByName: user.displayName,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, iqc: row });
  } catch (err) {
    handleErr(res, err, 'Failed to record IQC run.');
  }
});

phase07Router.post('/qms/eqas', requireAuth, requireRoles(QMS_WRITE_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40),
    providerName: z.string().min(2).max(120),
    programName: z.string().min(2).max(120),
    cycleCode: z.string().min(1).max(60),
    department: z.string().min(2).max(80),
    submittedValue: z.string().min(1).max(80),
    peerMean: z.string().max(80).optional(),
    zScore: z.number(),
    capaNotes: z.string().max(400).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid EQAS cycle details and Z-score required.' });
    return;
  }
  const outcome = evaluateEqasScore(parsed.data.zScore);
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(qmsEqasCycles)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          providerName: parsed.data.providerName,
          programName: parsed.data.programName,
          cycleCode: parsed.data.cycleCode,
          department: parsed.data.department,
          submittedValue: parsed.data.submittedValue,
          peerMean: parsed.data.peerMean || null,
          zScore: parsed.data.zScore.toFixed(2),
          outcome,
          capaNotes: parsed.data.capaNotes || null,
          recordedByUid: user.uid,
          recordedByName: user.displayName,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, eqas: row });
  } catch (err) {
    handleErr(res, err, 'Failed to record EQAS / PT cycle.');
  }
});

phase07Router.post('/qms/equipment-reagents', requireAuth, requireRoles(QMS_WRITE_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40),
    recordType: z.enum(['MAINTENANCE', 'REAGENT_LOT']),
    itemName: z.string().min(2).max(160),
    lotOrSerialNo: z.string().min(1).max(80),
    vendorOrEngineer: z.string().max(120).optional(),
    eventType: z.string().min(2).max(60),
    eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    nextDueOrExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    qcStatus: z.enum(['PASS', 'QUARANTINED', 'FAIL', 'PENDING']).default('PASS'),
    notes: z.string().max(400).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid maintenance or reagent lot details are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(qmsEquipmentReagents)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          recordType: parsed.data.recordType,
          itemName: parsed.data.itemName,
          lotOrSerialNo: parsed.data.lotOrSerialNo,
          vendorOrEngineer: parsed.data.vendorOrEngineer || null,
          eventType: parsed.data.eventType,
          eventDate: parsed.data.eventDate,
          nextDueOrExpiry: parsed.data.nextDueOrExpiry || null,
          qcStatus: parsed.data.qcStatus,
          notes: parsed.data.notes || null,
          recordedByUid: user.uid,
          recordedByName: user.displayName,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, record: row });
  } catch (err) {
    handleErr(res, err, 'Failed to save equipment/reagent record.');
  }
});

phase07Router.post('/qms/competency-audits', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40),
    recordType: z.enum(['COMPETENCY', 'INTERNAL_AUDIT']),
    titleOrStaffName: z.string().min(2).max(160),
    clauseOrSkillArea: z.string().min(2).max(120),
    assessorOrAuditor: z.string().min(2).max(120),
    scoreOrFindingsCount: z.number().int().min(0).max(500).default(0),
    outcome: z.string().min(2).max(40),
    nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    notes: z.string().max(400).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid competency or internal audit record required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(qmsCompetencyAudits)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          recordType: parsed.data.recordType,
          titleOrStaffName: parsed.data.titleOrStaffName,
          clauseOrSkillArea: parsed.data.clauseOrSkillArea,
          assessorOrAuditor: parsed.data.assessorOrAuditor,
          scoreOrFindingsCount: parsed.data.scoreOrFindingsCount,
          outcome: parsed.data.outcome,
          nextDueDate: parsed.data.nextDueDate || null,
          notes: parsed.data.notes || null,
          recordedByUid: user.uid,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, record: row });
  } catch (err) {
    handleErr(res, err, 'Failed to record competency / internal audit.');
  }
});

phase07Router.post('/qms/nc-capa', requireAuth, requireRoles(QMS_WRITE_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40),
    department: z.string().min(2).max(80),
    severity: z.enum(['MINOR', 'MAJOR', 'CRITICAL']).default('MINOR'),
    description: z.string().min(5).max(800),
    rootCause: z.string().max(600).optional(),
    correctiveAction: z.string().max(600).optional(),
    preventiveAction: z.string().max(600).optional(),
    ownerName: z.string().min(2).max(120),
    targetCloseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid NC description, department, and owner are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const ncCode = formatCodeWithDate('NC');
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(qmsNcCapa)
        .values({
          ncCode,
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          department: parsed.data.department,
          severity: parsed.data.severity,
          description: parsed.data.description,
          rootCause: parsed.data.rootCause || null,
          correctiveAction: parsed.data.correctiveAction || null,
          preventiveAction: parsed.data.preventiveAction || null,
          ownerName: parsed.data.ownerName,
          targetCloseDate: parsed.data.targetCloseDate || null,
          status: parsed.data.correctiveAction ? 'CAPA_ASSIGNED' : 'OPEN',
          createdByUid: user.uid,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, nc: row });
  } catch (err) {
    handleErr(res, err, 'Failed to raise Nonconformity / CAPA.');
  }
});

phase07Router.post('/qms/nc-capa/:id/update', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({
    status: z.enum(['CAPA_ASSIGNED', 'VERIFICATION', 'CLOSED']),
    effectivenessVerified: z.boolean().default(false),
    rootCause: z.string().max(600).optional(),
    correctiveAction: z.string().max(600).optional(),
    preventiveAction: z.string().max(600).optional(),
  }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid CAPA update required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [updated] = await tx
        .update(qmsNcCapa)
        .set({
          status: parsed.data.status,
          effectivenessVerified: parsed.data.effectivenessVerified,
          rootCause: parsed.data.rootCause,
          correctiveAction: parsed.data.correctiveAction,
          preventiveAction: parsed.data.preventiveAction,
          updatedAt: new Date(),
        })
        .where(eq(qmsNcCapa.id, id))
        .returning();
      return updated ?? null;
    });
    if (!row) {
      res.status(404).json({ ok: false, error: 'NC/CAPA record not found.' });
      return;
    }
    res.json({ ok: true, nc: row });
  } catch (err) {
    handleErr(res, err, 'Failed to update NC/CAPA.');
  }
});

phase07Router.post('/qms/rmc', requireAuth, requireRoles(QMS_WRITE_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40).default('GLOBAL'),
    recordType: z.enum(['RISK', 'MRM', 'COMPLAINT']),
    title: z.string().min(2).max(200),
    description: z.string().min(4).max(1000),
    severityOrLevel: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
    likelihood: z.number().int().min(1).max(5).optional(),
    impact: z.number().int().min(1).max(5).optional(),
    mitigationOrResolution: z.string().max(800).optional(),
    ownerName: z.string().min(2).max(120),
    meetingOrDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid risk, MRM, or complaint details are required.' });
    return;
  }
  const prefix = parsed.data.recordType === 'RISK' ? 'RSK' : parsed.data.recordType === 'MRM' ? 'MRM' : 'CMP';
  const riskCalc = parsed.data.recordType === 'RISK' && parsed.data.likelihood && parsed.data.impact
    ? computeRiskMatrix(parsed.data.likelihood, parsed.data.impact)
    : null;
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(qmsRisksMrmComplaints)
        .values({
          recordCode: formatCodeWithDate(prefix),
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          recordType: parsed.data.recordType,
          title: parsed.data.title,
          description: parsed.data.description,
          severityOrLevel: riskCalc ? riskCalc.level : parsed.data.severityOrLevel,
          likelihood: parsed.data.likelihood ?? null,
          impact: parsed.data.impact ?? null,
          riskScore: riskCalc ? riskCalc.score : null,
          mitigationOrResolution: parsed.data.mitigationOrResolution || null,
          ownerName: parsed.data.ownerName,
          meetingOrDueDate: parsed.data.meetingOrDueDate || null,
          status: 'OPEN',
          createdByUid: user.uid,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, record: row });
  } catch (err) {
    handleErr(res, err, 'Failed to save QMS register record.');
  }
});

// NABL Accreditation Scope Tracking — HARD GUARD: Never auto-declare unapproved centre/test accredited!
phase07Router.post('/qms/nabl-scope', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40),
    scopeType: z.enum(['CENTRE', 'DEPARTMENT', 'TEST']).default('TEST'),
    testCode: z.string().max(40).optional(),
    department: z.string().min(2).max(80),
    disciplineName: z.string().min(2).max(120),
    certificateNumber: z.string().max(80).optional(),
    validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    evidenceDocRef: z.string().max(200).optional(),
    documentVerified: z.boolean().default(false),
    status: z.enum(['PENDING', 'APPLIED', 'ASSESSMENT', 'ACCREDITED', 'SUSPENDED', 'EXPIRED', 'WITHDRAWN']).default('PENDING'),
    notes: z.string().max(400).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid branch, department, and discipline are required.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [br] = await tx.select().from(branches).where(eq(branches.id, parsed.data.branchId)).limit(1);
      const guard = evaluateNablAccreditationGuard({
        actorRole: user.role,
        requestedStatus: parsed.data.status,
        centreApproved: Boolean(br && br.status === 'ACTIVE'),
        certificateNumber: parsed.data.certificateNumber,
        validFrom: parsed.data.validFrom,
        validUntil: parsed.data.validUntil,
        documentVerified: parsed.data.documentVerified,
      });
      if (!guard.allowed) {
        return { code: 403 as const, error: guard.reason };
      }

      const [inserted] = await tx
        .insert(nablScopeRecords)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          scopeType: parsed.data.scopeType,
          testCode: parsed.data.testCode || null,
          department: parsed.data.department,
          disciplineName: parsed.data.disciplineName,
          certificateNumber: parsed.data.certificateNumber || null,
          status: parsed.data.status,
          validFrom: parsed.data.validFrom || null,
          validUntil: parsed.data.validUntil || null,
          documentVerified: parsed.data.documentVerified,
          evidenceDocRef: parsed.data.evidenceDocRef || null,
          approvedByUid: parsed.data.status === 'ACCREDITED' ? user.uid : null,
          approvedByName: parsed.data.status === 'ACCREDITED' ? user.displayName : null,
          approvedAt: parsed.data.status === 'ACCREDITED' ? new Date() : null,
          notes: parsed.data.notes || null,
          createdByUid: user.uid,
        })
        .returning();
      return { code: 201 as const, scope: inserted };
    });

    if ('error' in out) {
      res.status(out.code ?? 403).json({ ok: false, error: out.error });
      return;
    }
    await writeAuditLog({ user, branchId: out.scope.branchId, action: `NABL_SCOPE_${out.scope.status}`, entityType: 'nabl_scope', entityId: String(out.scope.id), summary: `${out.scope.scopeType} ${out.scope.testCode || out.scope.disciplineName} marked ${out.scope.status}.` });
    res.status(201).json({ ok: true, scope: out.scope });
  } catch (err) {
    handleErr(res, err, 'Failed to save NABL scope record.');
  }
});

phase07Router.post('/qms/nabl-scope/:id/status', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({
    status: z.enum(['PENDING', 'APPLIED', 'ASSESSMENT', 'ACCREDITED', 'SUSPENDED', 'EXPIRED', 'WITHDRAWN']),
    certificateNumber: z.string().max(80).optional(),
    validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    documentVerified: z.boolean().optional(),
  }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid scope status update required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [existing] = await tx.select().from(nablScopeRecords).where(eq(nablScopeRecords.id, id)).limit(1);
      if (!existing) return { code: 404 as const, error: 'NABL scope record not found.' };
      const [br] = await tx.select().from(branches).where(eq(branches.id, existing.branchId)).limit(1);

      const certNo = parsed.data.certificateNumber ?? existing.certificateNumber;
      const vFrom = parsed.data.validFrom ?? existing.validFrom;
      const vUntil = parsed.data.validUntil ?? existing.validUntil;
      const docVer = parsed.data.documentVerified ?? existing.documentVerified;

      const guard = evaluateNablAccreditationGuard({
        actorRole: user.role,
        requestedStatus: parsed.data.status,
        centreApproved: Boolean(br && br.status === 'ACTIVE'),
        certificateNumber: certNo,
        validFrom: vFrom,
        validUntil: vUntil,
        documentVerified: docVer,
      });
      if (!guard.allowed) return { code: 403 as const, error: guard.reason };

      const [updated] = await tx
        .update(nablScopeRecords)
        .set({
          status: parsed.data.status,
          certificateNumber: certNo,
          validFrom: vFrom,
          validUntil: vUntil,
          documentVerified: docVer,
          approvedByUid: parsed.data.status === 'ACCREDITED' ? user.uid : existing.approvedByUid,
          approvedByName: parsed.data.status === 'ACCREDITED' ? user.displayName : existing.approvedByName,
          approvedAt: parsed.data.status === 'ACCREDITED' ? new Date() : existing.approvedAt,
          updatedAt: new Date(),
        })
        .where(eq(nablScopeRecords.id, id))
        .returning();
      return { code: 200 as const, scope: updated };
    });
    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }
    res.json({ ok: true, scope: out.scope });
  } catch (err) {
    handleErr(res, err, 'Failed to update NABL scope status.');
  }
});

phase07Router.post('/qms/cc-quality', requireAuth, requireRoles(QUALITY_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = z.object({
    branchId: z.string().min(2).max(40),
    auditDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    checklistScore: z.number().int().min(0).max(100),
    coldChainCompliant: z.boolean(),
    phlebotomyHygieneOk: z.boolean(),
    bmwSegregationOk: z.boolean(),
    rejectionRatePct: z.number().min(0).max(100),
    correctiveNotes: z.string().max(400).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid collection centre audit details are required.' });
    return;
  }
  const status = !parsed.data.coldChainCompliant || parsed.data.checklistScore < 60
    ? 'CRITICAL'
    : parsed.data.checklistScore < 80 || !parsed.data.bmwSegregationOk
      ? 'NEEDS_IMPROVEMENT'
      : 'SATISFACTORY';
  try {
    const user = req.dbUser!;
    const row = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(ccQualityMonitoring)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          auditDate: parsed.data.auditDate,
          auditorName: user.displayName,
          checklistScore: parsed.data.checklistScore,
          coldChainCompliant: parsed.data.coldChainCompliant,
          phlebotomyHygieneOk: parsed.data.phlebotomyHygieneOk,
          bmwSegregationOk: parsed.data.bmwSegregationOk,
          rejectionRatePct: parsed.data.rejectionRatePct.toFixed(2),
          status,
          correctiveNotes: parsed.data.correctiveNotes || null,
          createdByUid: user.uid,
        })
        .returning();
      return inserted;
    });
    res.status(201).json({ ok: true, audit: row });
  } catch (err) {
    handleErr(res, err, 'Failed to record collection centre quality audit.');
  }
});
