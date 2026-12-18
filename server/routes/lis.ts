import crypto from 'node:crypto';
import express, { Router } from 'express';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import {
  healthPackages,
  invoices,
  lisAnalyzerBatches,
  lisCases,
  lisCriticalAlerts,
  lisHistoBlocksSlides,
  lisMicroscopyImages,
  lisResultVersions,
  lisSecondOpinions,
  lisSlideAnnotations,
  pathologists,
  patientDocuments,
  patients,
  specimens,
  staffMembers,
  testCatalog,
  trfItems,
  trfs,
} from '../../src/db/schema.ts';
import {
  requireAuth,
  requireRoles,
  withRlsTransaction,
  writeAuditLog,
  type AuthRequest,
} from '../../src/middleware/auth.ts';
import { formatCodeWithDate, sanitizeUploadFileName, verifyFileMagicBytes } from '../../src/lib/trfLogic.ts';
import {
  LIS_DEPARTMENTS,
  buildEmptyStructuredPayload,
  evaluatePathologistSignOffGuard,
  isSafeExternalTileUrl,
  mapSpecialtyDeckToDepartment,
  parseAnalyzerPayload,
  summarizeResultFlags,
  type LisDepartment,
  type ResultParameterRow,
  type StructuredLisPayload,
} from '../../src/lib/lisLogic.ts';

export const lisRouter = Router();

const LIS_READ_ROLES = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'LAB_TECHNICIAN',
  'PATHOLOGIST',
  'CONSULTING_PATHOLOGIST',
  'QUALITY_MANAGER',
  'SAMPLE_ACCESSION',
] as const;

const LIS_WORK_ROLES = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'LAB_TECHNICIAN',
  'PATHOLOGIST',
  'CONSULTING_PATHOLOGIST',
] as const;

const SIGNATORY_ROLES = ['PATHOLOGIST', 'CONSULTING_PATHOLOGIST'] as const;

const ALLOWED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function handleErr(res: express.Response, err: unknown, fallback: string) {
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  const pgCode = e?.code || e?.cause?.code;
  if (pgCode === '23505') {
    res.status(409).json({ ok: false, error: 'Duplicate LIS case or version conflict.' });
    return;
  }
  if (pgCode === '23503') {
    res.status(400).json({ ok: false, error: 'Referenced case, patient, or pathologist record not found.' });
    return;
  }
  console.error(fallback, e?.message || err);
  res.status(500).json({ ok: false, error: fallback });
}

async function resolveVerifiedSignatory(
  tx: Parameters<Parameters<typeof withRlsTransaction>[1]>[0],
  user: NonNullable<AuthRequest['dbUser']>,
) {
  const [master] = await tx
    .select()
    .from(pathologists)
    .where(and(eq(pathologists.organizationId, user.organizationId), eq(pathologists.userId, user.id)))
    .limit(1);

  const councilRegNo = (master?.councilRegNo || user.councilRegNo || '').trim();
  const guard = evaluatePathologistSignOffGuard({
    role: user.role,
    status: user.status,
    councilRegNo,
    hasActiveMasterRecord: Boolean(master),
    signingAuthority: master ? master.signingAuthority && master.status === 'ACTIVE' : undefined,
    isAiActor: false,
  });

  return {
    guard,
    name: master?.fullName || user.displayName,
    qualification: master?.qualification || 'MD Pathology',
    councilRegNo,
    masterId: master?.id ?? null,
  };
}

// ---------------------------------------------------------------------------
// 1. BOOTSTRAP — 9-Department Worklist, Counts, Assignees, Alerts & Batches
// ---------------------------------------------------------------------------
lisRouter.get('/lis/bootstrap', requireAuth, requireRoles([...LIS_READ_ROLES]), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const deptFilter = typeof req.query.department === 'string' && LIS_DEPARTMENTS.includes(req.query.department as LisDepartment)
      ? (req.query.department as LisDepartment)
      : null;

    const payload = await withRlsTransaction(user, async (tx) => {
      const allCases = await tx
        .select({
          id: lisCases.id,
          caseNumber: lisCases.caseNumber,
          trfId: lisCases.trfId,
          specimenId: lisCases.specimenId,
          barcodeValue: lisCases.barcodeValue,
          orderNumber: lisCases.orderNumber,
          patientRecordId: lisCases.patientRecordId,
          patientUidCode: lisCases.patientUidCode,
          patientName: patients.fullName,
          patientAge: patients.ageYears,
          patientGender: patients.gender,
          sourceBranchId: lisCases.sourceBranchId,
          performingLabId: lisCases.performingLabId,
          issuingLabId: lisCases.issuingLabId,
          department: lisCases.department,
          testCode: lisCases.testCode,
          testName: lisCases.testName,
          sampleType: lisCases.sampleType,
          priority: lisCases.priority,
          status: lisCases.status,
          assignedTechName: lisCases.assignedTechName,
          assignedPathologistId: lisCases.assignedPathologistId,
          assignedPathologistName: lisCases.assignedPathologistName,
          currentVersionNo: lisCases.currentVersionNo,
          hasAbnormalFlag: lisCases.hasAbnormalFlag,
          hasCriticalFlag: lisCases.hasCriticalFlag,
          criticalAcknowledged: lisCases.criticalAcknowledged,
          isAmended: lisCases.isAmended,
          hasAddendum: lisCases.hasAddendum,
          secondOpinionPending: lisCases.secondOpinionPending,
          approvedByName: lisCases.approvedByName,
          releasedAt: lisCases.releasedAt,
          createdAt: lisCases.createdAt,
          updatedAt: lisCases.updatedAt,
        })
        .from(lisCases)
        .innerJoin(patients, eq(lisCases.patientRecordId, patients.id))
        .orderBy(desc(lisCases.updatedAt))
        .limit(300);

      const deptCounts: Record<string, number> = {};
      for (const d of LIS_DEPARTMENTS) deptCounts[d] = 0;
      for (const c of allCases) {
        deptCounts[c.department] = (deptCounts[c.department] || 0) + 1;
      }

      const cases = deptFilter ? allCases.filter((c) => c.department === deptFilter) : allCases;

      const availableTrfs = await tx
        .select({
          id: trfs.id,
          orderNumber: trfs.orderNumber,
          patientUidCode: trfs.patientUidCode,
          patientName: patients.fullName,
          branchId: trfs.branchId,
          createdAt: trfs.createdAt,
        })
        .from(trfs)
        .innerJoin(patients, eq(trfs.patientRecordId, patients.id))
        .orderBy(desc(trfs.createdAt))
        .limit(40);

      const pathList = await tx
        .select({
          id: pathologists.id,
          fullName: pathologists.fullName,
          qualification: pathologists.qualification,
          specialty: pathologists.specialty,
          councilRegNo: pathologists.councilRegNo,
          signingAuthority: pathologists.signingAuthority,
          primaryBranchId: pathologists.primaryBranchId,
          userId: pathologists.userId,
        })
        .from(pathologists)
        .where(eq(pathologists.status, 'ACTIVE'));

      const techList = await tx
        .select({
          id: staffMembers.id,
          fullName: staffMembers.fullName,
          roleCode: staffMembers.roleCode,
          department: staffMembers.department,
          primaryBranchId: staffMembers.primaryBranchId,
        })
        .from(staffMembers)
        .where(eq(staffMembers.status, 'ACTIVE'));

      const openAlerts = await tx
        .select()
        .from(lisCriticalAlerts)
        .orderBy(desc(lisCriticalAlerts.createdAt))
        .limit(50);

      const secondOpinions = await tx
        .select()
        .from(lisSecondOpinions)
        .orderBy(desc(lisSecondOpinions.createdAt))
        .limit(60);

      const analyzerBatches = await tx
        .select({
          id: lisAnalyzerBatches.id,
          batchNumber: lisAnalyzerBatches.batchNumber,
          analyzerName: lisAnalyzerBatches.analyzerName,
          protocol: lisAnalyzerBatches.protocol,
          parsedCount: lisAnalyzerBatches.parsedCount,
          matchedCount: lisAnalyzerBatches.matchedCount,
          unmatchedCount: lisAnalyzerBatches.unmatchedCount,
          importedByName: lisAnalyzerBatches.importedByName,
          createdAt: lisAnalyzerBatches.createdAt,
        })
        .from(lisAnalyzerBatches)
        .orderBy(desc(lisAnalyzerBatches.createdAt))
        .limit(30);

      return {
        cases,
        deptCounts,
        availableTrfs,
        pathologists: pathList,
        staff: techList,
        criticalAlerts: openAlerts,
        secondOpinions,
        analyzerBatches,
      };
    });

    res.json({ ok: true, ...payload });
  } catch (err) {
    handleErr(res, err, 'Failed to load LIS worklist.');
  }
});

// ---------------------------------------------------------------------------
// 2. ALLOCATE WORKLIST CASES FROM A TRF (idempotent per testCode)
// ---------------------------------------------------------------------------
lisRouter.post('/lis/allocate-from-trf/:trfId', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const trfId = Number(req.params.trfId);
  if (!Number.isInteger(trfId) || trfId <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid TRF ID.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const result = await withRlsTransaction(user, async (tx) => {
      const [trf] = await tx.select().from(trfs).where(eq(trfs.id, trfId)).limit(1);
      if (!trf) return { status: 404 as const, error: 'TRF not found in your branch scope.' };

      const existing = await tx.select().from(lisCases).where(eq(lisCases.trfId, trfId));
      const existingCodes = new Set(existing.map((c) => c.testCode));

      const items = await tx.select().from(trfItems).where(eq(trfItems.trfId, trfId));
      const trfSpecimens = await tx.select().from(specimens).where(eq(specimens.trfId, trfId));

      // Expand both direct tests and health packages
      const expandedCodes: string[] = [];
      for (const item of items) {
        if (item.itemType === 'TEST' && item.testCode) {
          expandedCodes.push(item.testCode);
        } else if (item.itemType === 'PACKAGE' && item.packageId) {
          const [pkg] = await tx.select().from(healthPackages).where(eq(healthPackages.id, item.packageId)).limit(1);
          if (pkg?.testCodes) expandedCodes.push(...pkg.testCodes);
        }
      }

      const uniqueCodes = Array.from(new Set(expandedCodes)).filter((c) => !existingCodes.has(c));
      if (uniqueCodes.length === 0) {
        return { status: 200 as const, created: 0, cases: existing };
      }

      const catalogRows = await tx
        .select()
        .from(testCatalog)
        .where(inArray(testCatalog.testCode, uniqueCodes));
      const catalogMap = new Map(catalogRows.map((t) => [t.testCode, t]));

      const createdCases = [];
      for (const code of uniqueCodes) {
        const meta = catalogMap.get(code);
        const dept = mapSpecialtyDeckToDepartment(meta?.specialtyDeck, meta?.categoryName);
        const matchedSpec = trfSpecimens.find((s) => (s.testCodes || []).includes(code));
        const caseNumber = formatCodeWithDate('LIS');

        const [inserted] = await tx
          .insert(lisCases)
          .values({
            caseNumber,
            organizationId: user.organizationId,
            trfId: trf.id,
            specimenId: matchedSpec?.id ?? null,
            barcodeValue: matchedSpec?.barcodeValue ?? null,
            orderNumber: trf.orderNumber,
            patientRecordId: trf.patientRecordId,
            patientUidCode: trf.patientUidCode,
            sourceBranchId: trf.branchId,
            performingLabId: meta?.defaultPerformingLabId || matchedSpec?.destinationLabId || trf.branchId,
            issuingLabId: meta?.defaultIssuingLabId || trf.branchId,
            department: dept,
            testCode: code,
            testName: meta?.name || code,
            sampleType: meta?.sampleType || matchedSpec?.sampleType || 'Serum',
            priority: trf.biopsySite ? 'URGENT' : 'ROUTINE',
            status: 'ALLOCATED',
            clinicalHistorySnapshot: trf.clinicalHistory || '',
          })
          .returning();

        // Seed initial empty template version so department fields are ready immediately
        const tpl = buildEmptyStructuredPayload(dept);
        const contentHash = sha256Hex(JSON.stringify(tpl));
        await tx.insert(lisResultVersions).values({
          organizationId: user.organizationId,
          caseId: inserted.id,
          branchId: inserted.performingLabId,
          versionNo: 1,
          versionType: 'DRAFT',
          structuredData: tpl as unknown as Record<string, unknown>,
          summaryImpression: '',
          interpretation: '',
          changeReason: 'Case allocated from TRF',
          authoredByUid: user.uid,
          authoredByName: user.displayName,
          authoredByRole: user.role,
          contentHash,
        });

        await tx
          .update(lisCases)
          .set({ currentVersionNo: 1 })
          .where(eq(lisCases.id, inserted.id));

        createdCases.push(inserted);
      }

      await writeAuditLog({ user,
        action: 'LIS_CASES_ALLOCATED',
        entityType: 'trf',
        entityId: String(trf.id),
        branchId: trf.branchId,
        summary: `Allocated ${createdCases.length} LIS test case(s) for TRF ${trf.orderNumber}.`,
      });

      return { status: 201 as const, created: createdCases.length, cases: [...existing, ...createdCases] };
    });

    if ('error' in result) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.status(result.status).json({ ok: true, created: result.created, cases: result.cases });
  } catch (err) {
    handleErr(res, err, 'Failed to allocate LIS cases from TRF.');
  }
});

// ---------------------------------------------------------------------------
// 3. GET CASE DETAIL (incl. Clinical History, Prescriptions, Prior Reports, WSI, Second Opinions)
// ---------------------------------------------------------------------------
lisRouter.get('/lis/cases/:id', requireAuth, requireRoles([...LIS_READ_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  if (!Number.isInteger(caseId) || caseId <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid case ID.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const data = await withRlsTransaction(user, async (tx) => {
      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return null;

      const [patient] = await tx.select().from(patients).where(eq(patients.id, c.patientRecordId)).limit(1);
      const [trf] = await tx.select().from(trfs).where(eq(trfs.id, c.trfId)).limit(1);
      const [inv] = await tx
        .select({
          invoiceNumber: invoices.invoiceNumber,
          settlementStatus: invoices.settlementStatus,
          dueAmountInr: invoices.dueAmountInr,
          paidInr: invoices.paidInr,
          netPayableInr: invoices.netPayableInr,
        })
        .from(invoices)
        .where(eq(invoices.trfId, c.trfId))
        .limit(1);

      const docs = await tx
        .select({
          id: patientDocuments.id,
          docCategory: patientDocuments.docCategory,
          fileName: patientDocuments.fileName,
          mimeType: patientDocuments.mimeType,
          fileSizeBytes: patientDocuments.fileSizeBytes,
          notes: patientDocuments.notes,
          trfId: patientDocuments.trfId,
          createdAt: patientDocuments.createdAt,
        })
        .from(patientDocuments)
        .where(eq(patientDocuments.patientRecordId, c.patientRecordId))
        .orderBy(desc(patientDocuments.createdAt))
        .limit(30);

      const previousReports = await tx
        .select({
          id: lisCases.id,
          caseNumber: lisCases.caseNumber,
          orderNumber: lisCases.orderNumber,
          department: lisCases.department,
          testCode: lisCases.testCode,
          testName: lisCases.testName,
          status: lisCases.status,
          approvedByName: lisCases.approvedByName,
          approvedByCouncilRegNo: lisCases.approvedByCouncilRegNo,
          releasedAt: lisCases.releasedAt,
          hasCriticalFlag: lisCases.hasCriticalFlag,
        })
        .from(lisCases)
        .where(and(eq(lisCases.patientRecordId, c.patientRecordId), ne(lisCases.id, c.id)))
        .orderBy(desc(lisCases.createdAt))
        .limit(20);

      const versions = await tx
        .select()
        .from(lisResultVersions)
        .where(eq(lisResultVersions.caseId, c.id))
        .orderBy(desc(lisResultVersions.versionNo));

      const images = await tx
        .select({
          id: lisMicroscopyImages.id,
          caseId: lisMicroscopyImages.caseId,
          imageKind: lisMicroscopyImages.imageKind,
          slideLabel: lisMicroscopyImages.slideLabel,
          stain: lisMicroscopyImages.stain,
          magnification: lisMicroscopyImages.magnification,
          scannerVendor: lisMicroscopyImages.scannerVendor,
          tileFormat: lisMicroscopyImages.tileFormat,
          externalTileManifestUrl: lisMicroscopyImages.externalTileManifestUrl,
          fileName: lisMicroscopyImages.fileName,
          mimeType: lisMicroscopyImages.mimeType,
          widthPx: lisMicroscopyImages.widthPx,
          heightPx: lisMicroscopyImages.heightPx,
          fileSizeBytes: lisMicroscopyImages.fileSizeBytes,
          caption: lisMicroscopyImages.caption,
          uploadedByName: lisMicroscopyImages.uploadedByName,
          createdAt: lisMicroscopyImages.createdAt,
        })
        .from(lisMicroscopyImages)
        .where(eq(lisMicroscopyImages.caseId, c.id))
        .orderBy(desc(lisMicroscopyImages.createdAt));

      const annotations = await tx
        .select()
        .from(lisSlideAnnotations)
        .where(eq(lisSlideAnnotations.caseId, c.id))
        .orderBy(desc(lisSlideAnnotations.createdAt));

      const secondOpinions = await tx
        .select()
        .from(lisSecondOpinions)
        .where(eq(lisSecondOpinions.caseId, c.id))
        .orderBy(desc(lisSecondOpinions.createdAt));

      const blocksSlides = await tx
        .select()
        .from(lisHistoBlocksSlides)
        .where(eq(lisHistoBlocksSlides.caseId, c.id))
        .orderBy(desc(lisHistoBlocksSlides.createdAt));

      const alerts = await tx
        .select()
        .from(lisCriticalAlerts)
        .where(eq(lisCriticalAlerts.caseId, c.id))
        .orderBy(desc(lisCriticalAlerts.createdAt));

      return {
        caseRecord: c,
        patient,
        trf,
        invoice: inv || null,
        documents: docs,
        previousReports,
        versions,
        images,
        annotations,
        secondOpinions,
        blocksSlides,
        criticalAlerts: alerts,
      };
    });

    if (!data) {
      res.status(404).json({ ok: false, error: 'LIS case not found in your branch scope.' });
      return;
    }
    res.json({ ok: true, ...data });
  } catch (err) {
    handleErr(res, err, 'Failed to load LIS case details.');
  }
});

// ---------------------------------------------------------------------------
// 4. TEST ALLOCATION / ASSIGNMENT (Technician, Pathologist, Priority)
// ---------------------------------------------------------------------------
const AssignSchema = z.object({
  priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).optional(),
  assignedTechName: z.string().max(120).optional(),
  assignedPathologistId: z.number().int().positive().nullable().optional(),
});

lisRouter.post('/lis/cases/:id/assign', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  const parsed = AssignSchema.safeParse(req.body);
  if (!Number.isInteger(caseId) || caseId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid assignment payload.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return null;

      let pathName = c.assignedPathologistName;
      let pathId = c.assignedPathologistId;
      if (parsed.data.assignedPathologistId !== undefined) {
        if (parsed.data.assignedPathologistId === null) {
          pathId = null;
          pathName = null;
        } else {
          const [p] = await tx
            .select()
            .from(pathologists)
            .where(eq(pathologists.id, parsed.data.assignedPathologistId))
            .limit(1);
          if (!p) throw new Error('PATH_NOT_FOUND');
          pathId = p.id;
          pathName = `${p.fullName} (${p.councilRegNo})`;
        }
      }

      const [updated] = await tx
        .update(lisCases)
        .set({
          priority: parsed.data.priority ?? c.priority,
          assignedTechName: parsed.data.assignedTechName ?? c.assignedTechName,
          assignedPathologistId: pathId,
          assignedPathologistName: pathName,
          updatedAt: new Date(),
        })
        .where(eq(lisCases.id, c.id))
        .returning();

      await writeAuditLog({ user,
        action: 'LIS_CASE_ASSIGNED',
        entityType: 'lis_case',
        entityId: String(c.id),
        branchId: c.performingLabId,
        summary: `Assigned ${c.caseNumber} (Priority: ${updated.priority}, Pathologist: ${updated.assignedPathologistName || 'Unassigned'}).`,
      });
      return updated;
    });

    if (!out) {
      res.status(404).json({ ok: false, error: 'LIS case not found.' });
      return;
    }
    res.json({ ok: true, caseRecord: out });
  } catch (err) {
    if ((err as Error).message === 'PATH_NOT_FOUND') {
      res.status(404).json({ ok: false, error: 'Selected pathologist not found.' });
      return;
    }
    handleErr(res, err, 'Failed to update case assignment.');
  }
});

// ---------------------------------------------------------------------------
// 5. START SAMPLE PROCESSING
// ---------------------------------------------------------------------------
lisRouter.post('/lis/cases/:id/start-processing', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  if (!Number.isInteger(caseId) || caseId <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid case ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return null;

      const [updated] = await tx
        .update(lisCases)
        .set({
          status: c.status === 'ALLOCATED' ? 'PROCESSING' : c.status,
          assignedTechUid: c.assignedTechUid || user.uid,
          assignedTechName: c.assignedTechName || user.displayName,
          processingStartedAt: c.processingStartedAt || new Date(),
          updatedAt: new Date(),
        })
        .where(eq(lisCases.id, c.id))
        .returning();

      if (c.specimenId) {
        await tx
          .update(specimens)
          .set({ status: 'PROCESSING', updatedAt: new Date() })
          .where(and(eq(specimens.id, c.specimenId), eq(specimens.status, 'ACCEPTED')));
      }

      await writeAuditLog({ user,
        action: 'LIS_PROCESSING_STARTED',
        entityType: 'lis_case',
        entityId: String(c.id),
        branchId: c.performingLabId,
        summary: `Started processing ${c.caseNumber} (${c.department}).`,
      });
      return updated;
    });
    if (!out) {
      res.status(404).json({ ok: false, error: 'LIS case not found.' });
      return;
    }
    res.json({ ok: true, caseRecord: out });
  } catch (err) {
    handleErr(res, err, 'Failed to start sample processing.');
  }
});

// ---------------------------------------------------------------------------
// 6. SAVE DRAFT / TECH VALIDATION (Creates new immutable version + auto-flags criticals)
// ---------------------------------------------------------------------------
const SaveDraftSchema = z.object({
  mode: z.enum(['DRAFT', 'TECH_VALIDATION']).default('DRAFT'),
  structuredData: z.record(z.string(), z.unknown()),
  summaryImpression: z.string().max(4000).default(''),
  interpretation: z.string().max(4000).default(''),
  changeReason: z.string().max(300).default('Result entry update'),
});

lisRouter.post('/lis/cases/:id/save-draft', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  const parsed = SaveDraftSchema.safeParse(req.body);
  if (!Number.isInteger(caseId) || caseId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid result draft payload.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return { code: 404 as const, error: 'LIS case not found.' };
      if (c.status === 'RELEASED' || c.status === 'AMENDED') {
        return {
          code: 409 as const,
          error: 'Released reports cannot be overwritten. Use Amendment or Addendum to preserve versioning.',
        };
      }

      const rawParams = Array.isArray((parsed.data.structuredData as { parameters?: unknown }).parameters)
        ? ((parsed.data.structuredData as { parameters: ResultParameterRow[] }).parameters)
        : [];
      const summary = summarizeResultFlags(rawParams);
      const nextStructured: StructuredLisPayload = {
        ...(parsed.data.structuredData as unknown as StructuredLisPayload),
        parameters: summary.flaggedParams,
      };

      const nextVerNo = c.currentVersionNo + 1;
      const contentHash = sha256Hex(
        JSON.stringify({ nextStructured, summaryImpression: parsed.data.summaryImpression, interpretation: parsed.data.interpretation }),
      );

      const [ver] = await tx
        .insert(lisResultVersions)
        .values({
          organizationId: user.organizationId,
          caseId: c.id,
          branchId: c.performingLabId,
          versionNo: nextVerNo,
          versionType: parsed.data.mode,
          structuredData: nextStructured as unknown as Record<string, unknown>,
          summaryImpression: parsed.data.summaryImpression,
          interpretation: parsed.data.interpretation,
          abnormalCount: summary.abnormalCount,
          criticalCount: summary.criticalCount,
          isCritical: summary.hasCritical,
          changeReason: parsed.data.changeReason,
          authoredByUid: user.uid,
          authoredByName: user.displayName,
          authoredByRole: user.role,
          contentHash,
        })
        .returning();

      // Auto-raise critical alerts for any critical/panic value
      for (const p of summary.flaggedParams) {
        if (p.flag === 'CRITICAL_LOW' || p.flag === 'CRITICAL_HIGH') {
          await tx.insert(lisCriticalAlerts).values({
            organizationId: user.organizationId,
            branchId: c.performingLabId,
            caseId: c.id,
            parameterLabel: p.label,
            observedValue: `${p.value} ${p.unit}`.trim(),
            flag: p.flag,
            notifiedTo: 'Ordering Clinician',
            status: 'OPEN',
          });
        }
      }

      const nextStatus = parsed.data.mode === 'TECH_VALIDATION' ? 'TECH_VALIDATED' : 'DRAFT';
      const [updated] = await tx
        .update(lisCases)
        .set({
          currentVersionNo: nextVerNo,
          status: nextStatus,
          hasAbnormalFlag: summary.hasAbnormal,
          hasCriticalFlag: summary.hasCritical || c.hasCriticalFlag,
          criticalAcknowledged: summary.hasCritical ? false : c.criticalAcknowledged,
          validatedByUid: parsed.data.mode === 'TECH_VALIDATION' ? user.uid : c.validatedByUid,
          validatedByName: parsed.data.mode === 'TECH_VALIDATION' ? user.displayName : c.validatedByName,
          validatedAt: parsed.data.mode === 'TECH_VALIDATION' ? new Date() : c.validatedAt,
          updatedAt: new Date(),
        })
        .where(eq(lisCases.id, c.id))
        .returning();

      await writeAuditLog({ user,
        action: parsed.data.mode === 'TECH_VALIDATION' ? 'LIS_TECH_VALIDATED' : 'LIS_DRAFT_SAVED',
        entityType: 'lis_case',
        entityId: String(c.id),
        branchId: c.performingLabId,
                summary: `Saved v${nextVerNo} (${parsed.data.mode}) for ${c.caseNumber}. Abnormal: ${summary.abnormalCount}, Critical: ${summary.criticalCount}.`,
      });

      return { code: 200 as const, caseRecord: updated, version: ver };
    });

    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }
    res.json({ ok: true, caseRecord: out.caseRecord, version: out.version });
  } catch (err) {
    handleErr(res, err, 'Failed to save LIS result draft.');
  }
});

// ---------------------------------------------------------------------------
// 7. SUBMIT TO PATHOLOGIST REVIEW
// ---------------------------------------------------------------------------
lisRouter.post('/lis/cases/:id/submit-review', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  if (!Number.isInteger(caseId) || caseId <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid case ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return null;
      const [updated] = await tx
        .update(lisCases)
        .set({ status: 'PATHOLOGIST_REVIEW', updatedAt: new Date() })
        .where(eq(lisCases.id, c.id))
        .returning();

      await writeAuditLog({ user,
        action: 'LIS_SUBMITTED_FOR_REVIEW',
        entityType: 'lis_case',
        entityId: String(c.id),
        branchId: c.performingLabId,
        summary: `Submitted ${c.caseNumber} to Pathologist review queue.`,
      });
      return updated;
    });
    if (!out) {
      res.status(404).json({ ok: false, error: 'LIS case not found.' });
      return;
    }
    res.json({ ok: true, caseRecord: out });
  } catch (err) {
    handleErr(res, err, 'Failed to submit case for review.');
  }
});

// ---------------------------------------------------------------------------
// 8. DIGITAL SIGNATURE & APPROVAL (STRICTLY Qualified Pathologists Only)
// ---------------------------------------------------------------------------
const SignSchema = z.object({
  releaseNow: z.boolean().default(true),
  signNote: z.string().max(400).default('Reviewed and digitally signed by Pathologist'),
  summaryImpression: z.string().max(4000).optional(),
  interpretation: z.string().max(4000).optional(),
});

lisRouter.post('/lis/cases/:id/sign-approve', requireAuth, requireRoles([...SIGNATORY_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  const parsed = SignSchema.safeParse(req.body ?? {});
  if (!Number.isInteger(caseId) || caseId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid sign-off request.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const sigInfo = await resolveVerifiedSignatory(tx, user);
      if (!sigInfo.guard.allowed) {
        return { code: 403 as const, error: sigInfo.guard.reason };
      }

      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return { code: 404 as const, error: 'LIS case not found.' };

      const [latestVer] = await tx
        .select()
        .from(lisResultVersions)
        .where(eq(lisResultVersions.caseId, c.id))
        .orderBy(desc(lisResultVersions.versionNo))
        .limit(1);

      if (!latestVer) return { code: 400 as const, error: 'No draft result version exists to sign.' };

      // Check critical alert read-back acknowledgment before final release
      if (parsed.data.releaseNow && c.hasCriticalFlag) {
        const openCrit = await tx
          .select()
          .from(lisCriticalAlerts)
          .where(and(eq(lisCriticalAlerts.caseId, c.id), eq(lisCriticalAlerts.status, 'OPEN')));
        if (openCrit.length > 0) {
          return {
            code: 409 as const,
            error: `Cannot release final report while ${openCrit.length} critical alert(s) await clinician notification & read-back acknowledgment.`,
          };
        }
      }

      const nextVerNo = c.currentVersionNo + 1;
      const now = new Date();
      const finalImpression = parsed.data.summaryImpression ?? latestVer.summaryImpression;
      const finalInterp = parsed.data.interpretation ?? latestVer.interpretation;
      const contentHash = sha256Hex(
        JSON.stringify({ data: latestVer.structuredData, summaryImpression: finalImpression, interpretation: finalInterp }),
      );
      const signatureHash = sha256Hex(
        `${c.caseNumber}|v${nextVerNo}|${contentHash}|${user.uid}|${sigInfo.councilRegNo}|${now.toISOString()}`,
      );

      const [signedVer] = await tx
        .insert(lisResultVersions)
        .values({
          organizationId: user.organizationId,
          caseId: c.id,
          branchId: c.performingLabId,
          versionNo: nextVerNo,
          versionType: 'FINAL_SIGNED',
          structuredData: latestVer.structuredData,
          summaryImpression: finalImpression,
          interpretation: finalInterp,
          abnormalCount: latestVer.abnormalCount,
          criticalCount: latestVer.criticalCount,
          isCritical: latestVer.isCritical,
          changeReason: parsed.data.signNote,
          authoredByUid: user.uid,
          authoredByName: sigInfo.name,
          authoredByRole: user.role,
          signedByUid: user.uid,
          signedByName: sigInfo.name,
          signedByQualification: sigInfo.qualification,
          signedByCouncilRegNo: sigInfo.councilRegNo,
          signatureHash,
          signedAt: now,
          contentHash,
        })
        .returning();

      const nextStatus = parsed.data.releaseNow ? 'RELEASED' : 'APPROVED';
      const [updated] = await tx
        .update(lisCases)
        .set({
          currentVersionNo: nextVerNo,
          status: nextStatus,
          assignedPathologistId: sigInfo.masterId ?? c.assignedPathologistId,
          assignedPathologistUid: user.uid,
          assignedPathologistName: `${sigInfo.name} (${sigInfo.councilRegNo})`,
          approvedByUid: user.uid,
          approvedByName: sigInfo.name,
          approvedByQualification: sigInfo.qualification,
          approvedByCouncilRegNo: sigInfo.councilRegNo,
          approvedAt: now,
          releasedByUid: parsed.data.releaseNow ? user.uid : c.releasedByUid,
          releasedByName: parsed.data.releaseNow ? sigInfo.name : c.releasedByName,
          releasedAt: parsed.data.releaseNow ? now : c.releasedAt,
          latestSignatureHash: signatureHash,
          updatedAt: now,
        })
        .where(eq(lisCases.id, c.id))
        .returning();

      await writeAuditLog({ user,
        action: parsed.data.releaseNow ? 'LIS_REPORT_SIGNED_RELEASED' : 'LIS_REPORT_APPROVED',
        entityType: 'lis_case',
        entityId: String(c.id),
        branchId: c.performingLabId,
                summary: `Digitally signed v${nextVerNo} of ${c.caseNumber} by ${sigInfo.name} (${sigInfo.councilRegNo}). Status: ${nextStatus}.`,
      });

      return { code: 200 as const, caseRecord: updated, version: signedVer };
    });

    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }
    res.json({ ok: true, caseRecord: out.caseRecord, version: out.version });
  } catch (err) {
    handleErr(res, err, 'Failed to digitally sign and approve report.');
  }
});

// ---------------------------------------------------------------------------
// 9. FINAL RELEASE (for previously APPROVED cases)
// ---------------------------------------------------------------------------
lisRouter.post('/lis/cases/:id/release', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  if (!Number.isInteger(caseId) || caseId <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid case ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const sigInfo = await resolveVerifiedSignatory(tx, user);
      if (!sigInfo.guard.allowed) return { code: 403 as const, error: sigInfo.guard.reason };

      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return { code: 404 as const, error: 'LIS case not found.' };
      if (c.status !== 'APPROVED') return { code: 400 as const, error: 'Only digitally approved cases can be released.' };

      const openCrit = await tx
        .select()
        .from(lisCriticalAlerts)
        .where(and(eq(lisCriticalAlerts.caseId, c.id), eq(lisCriticalAlerts.status, 'OPEN')));
      if (openCrit.length > 0) {
        return { code: 409 as const, error: 'Acknowledge open critical alerts with read-back note before final release.' };
      }

      const [updated] = await tx
        .update(lisCases)
        .set({
          status: 'RELEASED',
          releasedByUid: user.uid,
          releasedByName: sigInfo.name,
          releasedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(lisCases.id, c.id))
        .returning();

      await writeAuditLog({ user,
        action: 'LIS_REPORT_RELEASED',
        entityType: 'lis_case',
        entityId: String(c.id),
        branchId: c.performingLabId,
        summary: `Final report released for ${c.caseNumber} by ${sigInfo.name}.`,
      });
      return { code: 200 as const, caseRecord: updated };
    });

    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }
    res.json({ ok: true, caseRecord: out.caseRecord });
  } catch (err) {
    handleErr(res, err, 'Failed to release report.');
  }
});

// ---------------------------------------------------------------------------
// 10. REPORT AMENDMENT / ADDENDUM (Preserves prior signed versions immutably)
// ---------------------------------------------------------------------------
const AmendSchema = z.object({
  versionType: z.enum(['AMENDMENT', 'ADDENDUM']),
  changeReason: z.string().min(5).max(500),
  summaryImpression: z.string().min(2).max(4000),
  interpretation: z.string().max(4000).default(''),
  structuredData: z.record(z.string(), z.unknown()).optional(),
});

lisRouter.post('/lis/cases/:id/amend', requireAuth, requireRoles([...SIGNATORY_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  const parsed = AmendSchema.safeParse(req.body);
  if (!Number.isInteger(caseId) || caseId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Amendment reason and updated impression are required.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const sigInfo = await resolveVerifiedSignatory(tx, user);
      if (!sigInfo.guard.allowed) return { code: 403 as const, error: sigInfo.guard.reason };

      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return { code: 404 as const, error: 'LIS case not found.' };

      const [latestVer] = await tx
        .select()
        .from(lisResultVersions)
        .where(eq(lisResultVersions.caseId, c.id))
        .orderBy(desc(lisResultVersions.versionNo))
        .limit(1);

      const nextVerNo = c.currentVersionNo + 1;
      const now = new Date();
      const mergedData = parsed.data.structuredData ?? latestVer?.structuredData ?? {};
      const contentHash = sha256Hex(
        JSON.stringify({ data: mergedData, summaryImpression: parsed.data.summaryImpression, interpretation: parsed.data.interpretation }),
      );
      const signatureHash = sha256Hex(
        `${c.caseNumber}|v${nextVerNo}|${parsed.data.versionType}|${contentHash}|${user.uid}|${sigInfo.councilRegNo}|${now.toISOString()}`,
      );

      const [ver] = await tx
        .insert(lisResultVersions)
        .values({
          organizationId: user.organizationId,
          caseId: c.id,
          branchId: c.performingLabId,
          versionNo: nextVerNo,
          versionType: parsed.data.versionType,
          structuredData: mergedData,
          summaryImpression: parsed.data.summaryImpression,
          interpretation: parsed.data.interpretation,
          abnormalCount: latestVer?.abnormalCount ?? 0,
          criticalCount: latestVer?.criticalCount ?? 0,
          isCritical: latestVer?.isCritical ?? false,
          changeReason: parsed.data.changeReason,
          authoredByUid: user.uid,
          authoredByName: sigInfo.name,
          authoredByRole: user.role,
          signedByUid: user.uid,
          signedByName: sigInfo.name,
          signedByQualification: sigInfo.qualification,
          signedByCouncilRegNo: sigInfo.councilRegNo,
          signatureHash,
          signedAt: now,
          contentHash,
        })
        .returning();

      const [updated] = await tx
        .update(lisCases)
        .set({
          currentVersionNo: nextVerNo,
          status: parsed.data.versionType === 'AMENDMENT' ? 'AMENDED' : c.status,
          isAmended: parsed.data.versionType === 'AMENDMENT' ? true : c.isAmended,
          hasAddendum: parsed.data.versionType === 'ADDENDUM' ? true : c.hasAddendum,
          latestSignatureHash: signatureHash,
          updatedAt: now,
        })
        .where(eq(lisCases.id, c.id))
        .returning();

      await writeAuditLog({ user,
        action: `LIS_${parsed.data.versionType}_SIGNED`,
        entityType: 'lis_case',
        entityId: String(c.id),
        branchId: c.performingLabId,
                summary: `Issued ${parsed.data.versionType} v${nextVerNo} for ${c.caseNumber}: ${parsed.data.changeReason}`,
      });

      return { code: 201 as const, caseRecord: updated, version: ver };
    });

    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }
    res.status(201).json({ ok: true, caseRecord: out.caseRecord, version: out.version });
  } catch (err) {
    handleErr(res, err, 'Failed to issue report amendment/addendum.');
  }
});

// ---------------------------------------------------------------------------
// 11. CRITICAL ALERT ACKNOWLEDGMENT (Read-Back Verification)
// ---------------------------------------------------------------------------
const CritAckSchema = z.object({
  notifiedTo: z.string().min(2).max(120),
  readbackNote: z.string().min(5).max(500),
});

lisRouter.post('/lis/critical-alerts/:alertId/ack', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const alertId = Number(req.params.alertId);
  const parsed = CritAckSchema.safeParse(req.body);
  if (!Number.isInteger(alertId) || alertId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Recipient name and read-back confirmation note are required.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [alert] = await tx.select().from(lisCriticalAlerts).where(eq(lisCriticalAlerts.id, alertId)).limit(1);
      if (!alert) return null;

      const [updated] = await tx
        .update(lisCriticalAlerts)
        .set({
          status: 'ACKNOWLEDGED',
          notifiedTo: parsed.data.notifiedTo,
          readbackNote: parsed.data.readbackNote,
          acknowledgedByUid: user.uid,
          acknowledgedByName: user.displayName,
          acknowledgedAt: new Date(),
        })
        .where(eq(lisCriticalAlerts.id, alertId))
        .returning();

      const remaining = await tx
        .select()
        .from(lisCriticalAlerts)
        .where(and(eq(lisCriticalAlerts.caseId, alert.caseId), eq(lisCriticalAlerts.status, 'OPEN')));

      if (remaining.length === 0) {
        await tx
          .update(lisCases)
          .set({ criticalAcknowledged: true, updatedAt: new Date() })
          .where(eq(lisCases.id, alert.caseId));
      }

      await writeAuditLog({ user,
        action: 'LIS_CRITICAL_READBACK_ACK',
        entityType: 'lis_critical_alert',
        entityId: String(alertId),
        branchId: alert.branchId,
        summary: `Critical alert ${alert.parameterLabel} (${alert.observedValue}) read back by ${parsed.data.notifiedTo}.`,
      });
      return updated;
    });

    if (!out) {
      res.status(404).json({ ok: false, error: 'Critical alert not found.' });
      return;
    }
    res.json({ ok: true, alert: out });
  } catch (err) {
    handleErr(res, err, 'Failed to acknowledge critical alert.');
  }
});

// ---------------------------------------------------------------------------
// 12. HISTOPATHOLOGY / IHC / CYTO GROSSING BLOCKS & SLIDES
// ---------------------------------------------------------------------------
const HistoBlockSchema = z.object({
  blockCode: z.string().min(1).max(24),
  specimenPart: z.string().min(2).max(160),
  grossDescription: z.string().max(1500).default(''),
  fixative: z.string().max(80).default('10% NBF'),
  slideCode: z.string().min(1).max(32),
  stain: z.string().max(80).default('H&E'),
  sectionThicknessUm: z.string().max(24).default('4 um'),
  status: z.enum(['GROSSED', 'EMBEDDED', 'SECTIONED', 'STAINED', 'ISSUED', 'ARCHIVED']).default('GROSSED'),
});

lisRouter.post('/lis/cases/:id/histo-blocks', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  const parsed = HistoBlockSchema.safeParse(req.body);
  if (!Number.isInteger(caseId) || caseId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Block code, specimen part, and slide code are required.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const block = await withRlsTransaction(user, async (tx) => {
      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return null;

      const [inserted] = await tx
        .insert(lisHistoBlocksSlides)
        .values({
          organizationId: user.organizationId,
          branchId: c.performingLabId,
          caseId: c.id,
          ...parsed.data,
          createdByUid: user.uid,
          createdByName: user.displayName,
        })
        .returning();

      await writeAuditLog({ user,
        action: 'LIS_HISTO_BLOCK_ADDED',
        entityType: 'lis_case',
        entityId: String(c.id),
        branchId: c.performingLabId,
        summary: `Added block ${inserted.blockCode} / slide ${inserted.slideCode} (${inserted.stain}) for ${c.caseNumber}.`,
      });
      return inserted;
    });

    if (!block) {
      res.status(404).json({ ok: false, error: 'LIS case not found.' });
      return;
    }
    res.status(201).json({ ok: true, block });
  } catch (err) {
    handleErr(res, err, 'Failed to add tissue block / slide record.');
  }
});

// ---------------------------------------------------------------------------
// 13. MICROSCOPY / WSI IMAGE UPLOAD & PRIVATE STREAMING (Magic Bytes + SSRF Guard)
// ---------------------------------------------------------------------------
const UploadImageSchema = z.object({
  imageKind: z.enum(['MICROSCOPY', 'SMEAR', 'GROSS', 'SLIDE_WSI']).default('MICROSCOPY'),
  slideLabel: z.string().min(1).max(120),
  stain: z.string().max(80).default('H&E'),
  magnification: z.string().max(32).default('40x'),
  scannerVendor: z.string().max(80).optional(),
  tileFormat: z.enum(['SINGLE_IMAGE', 'DZI_TILES', 'IIIF_COMPATIBLE']).default('SINGLE_IMAGE'),
  externalTileManifestUrl: z.string().max(400).optional(),
  fileName: z.string().min(1).max(160),
  mimeType: z.enum(ALLOWED_IMAGE_MIME),
  base64Content: z.string().min(16),
  widthPx: z.number().int().positive().optional(),
  heightPx: z.number().int().positive().optional(),
  caption: z.string().max(400).optional(),
});

lisRouter.post(
  '/lis/cases/:id/images',
  requireAuth,
  requireRoles([...LIS_WORK_ROLES]),
  express.json({ limit: '10mb' }),
  async (req: AuthRequest, res) => {
    const caseId = Number(req.params.id);
    const parsed = UploadImageSchema.safeParse(req.body);
    if (!Number.isInteger(caseId) || caseId <= 0 || !parsed.success) {
      res.status(400).json({ ok: false, error: 'Valid slide label, MIME type (JPEG/PNG/WEBP), and image payload are required.' });
      return;
    }

    if (!isSafeExternalTileUrl(parsed.data.externalTileManifestUrl)) {
      res.status(400).json({ ok: false, error: 'External WSI manifest URL must be a safe public http/https address.' });
      return;
    }

    const stripped = parsed.data.base64Content.includes(',')
      ? parsed.data.base64Content.split(',')[1]
      : parsed.data.base64Content;
    const buffer = Buffer.from(stripped, 'base64');

    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      res.status(413).json({ ok: false, error: 'Image size must be between 1 byte and 6 MB.' });
      return;
    }
    if (!verifyFileMagicBytes(buffer, parsed.data.mimeType)) {
      res.status(400).json({ ok: false, error: 'Uploaded file header does not match declared image format (PNG/JPEG/WEBP).' });
      return;
    }

    try {
      const user = req.dbUser!;
      const safeName = sanitizeUploadFileName(parsed.data.fileName);
      const hash = sha256Hex(buffer);

      const saved = await withRlsTransaction(user, async (tx) => {
        const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
        if (!c) return null;

        const [img] = await tx
          .insert(lisMicroscopyImages)
          .values({
            organizationId: user.organizationId,
            branchId: c.performingLabId,
            caseId: c.id,
            imageKind: parsed.data.imageKind,
            slideLabel: parsed.data.slideLabel,
            stain: parsed.data.stain,
            magnification: parsed.data.magnification,
            scannerVendor: parsed.data.scannerVendor || null,
            tileFormat: parsed.data.tileFormat,
            externalTileManifestUrl: parsed.data.externalTileManifestUrl?.trim() || null,
            fileName: safeName,
            mimeType: parsed.data.mimeType,
            widthPx: parsed.data.widthPx ?? null,
            heightPx: parsed.data.heightPx ?? null,
            fileSizeBytes: buffer.length,
            sha256Hash: hash,
            contentBytes: buffer,
            caption: parsed.data.caption || null,
            uploadedByUid: user.uid,
            uploadedByName: user.displayName,
          })
          .returning({
            id: lisMicroscopyImages.id,
            caseId: lisMicroscopyImages.caseId,
            imageKind: lisMicroscopyImages.imageKind,
            slideLabel: lisMicroscopyImages.slideLabel,
            stain: lisMicroscopyImages.stain,
            magnification: lisMicroscopyImages.magnification,
            tileFormat: lisMicroscopyImages.tileFormat,
            fileName: lisMicroscopyImages.fileName,
            mimeType: lisMicroscopyImages.mimeType,
            fileSizeBytes: lisMicroscopyImages.fileSizeBytes,
            caption: lisMicroscopyImages.caption,
            uploadedByName: lisMicroscopyImages.uploadedByName,
            createdAt: lisMicroscopyImages.createdAt,
          });

        await writeAuditLog({ user,
          action: 'LIS_MICROSCOPY_UPLOADED',
          entityType: 'lis_case',
          entityId: String(c.id),
          branchId: c.performingLabId,
                    summary: `Uploaded ${parsed.data.imageKind} slide "${parsed.data.slideLabel}" (${parsed.data.stain}, ${parsed.data.magnification}) to ${c.caseNumber}.`,
        });
        return img;
      });

      if (!saved) {
        res.status(404).json({ ok: false, error: 'LIS case not found.' });
        return;
      }
      res.status(201).json({ ok: true, image: saved });
    } catch (err) {
      handleErr(res, err, 'Failed to store microscopy / WSI slide image.');
    }
  },
);

lisRouter.get('/lis/images/:imageId/file', requireAuth, requireRoles([...LIS_READ_ROLES]), async (req: AuthRequest, res) => {
  const imageId = Number(req.params.imageId);
  if (!Number.isInteger(imageId) || imageId <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid image ID.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const img = await withRlsTransaction(user, async (tx) => {
      const [row] = await tx.select().from(lisMicroscopyImages).where(eq(lisMicroscopyImages.id, imageId)).limit(1);
      return row ?? null;
    });

    if (!img) {
      res.status(404).json({ ok: false, error: 'Slide image not found in your branch scope.' });
      return;
    }

    res.setHeader('Content-Type', img.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="${sanitizeUploadFileName(img.fileName)}"`);
    res.send(img.contentBytes);
  } catch (err) {
    handleErr(res, err, 'Failed to stream microscopy slide image.');
  }
});

// ---------------------------------------------------------------------------
// 14. WSI SLIDE ANNOTATIONS
// ---------------------------------------------------------------------------
const AnnotationSchema = z.object({
  shape: z.enum(['PIN', 'RECT', 'CIRCLE']).default('PIN'),
  xNorm: z.number().min(0).max(1),
  yNorm: z.number().min(0).max(1),
  widthNorm: z.number().min(0.01).max(1).default(0.08),
  heightNorm: z.number().min(0.01).max(1).default(0.08),
  zoomLevel: z.number().min(0.25).max(80).default(1),
  label: z.string().min(1).max(100),
  note: z.string().max(400).default(''),
  color: z.enum(['#DC2626', '#0284C7', '#0F766E', '#D97706', '#7C3AED']).default('#DC2626'),
});

lisRouter.post('/lis/images/:imageId/annotations', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const imageId = Number(req.params.imageId);
  const parsed = AnnotationSchema.safeParse(req.body);
  if (!Number.isInteger(imageId) || imageId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid slide annotation payload.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const ann = await withRlsTransaction(user, async (tx) => {
      const [img] = await tx.select().from(lisMicroscopyImages).where(eq(lisMicroscopyImages.id, imageId)).limit(1);
      if (!img) return null;

      const [inserted] = await tx
        .insert(lisSlideAnnotations)
        .values({
          organizationId: user.organizationId,
          branchId: img.branchId,
          imageId: img.id,
          caseId: img.caseId,
          ...parsed.data,
          createdByUid: user.uid,
          createdByName: user.displayName,
          createdByRole: user.role,
        })
        .returning();
      return inserted;
    });

    if (!ann) {
      res.status(404).json({ ok: false, error: 'Slide image not found.' });
      return;
    }
    res.status(201).json({ ok: true, annotation: ann });
  } catch (err) {
    handleErr(res, err, 'Failed to save slide annotation.');
  }
});

// ---------------------------------------------------------------------------
// 15. SECOND OPINION & CONSULTANT REVIEW (Preserves independent identity & credentials)
// ---------------------------------------------------------------------------
const RequestSecondOpinionSchema = z.object({
  consultantPathologistId: z.number().int().positive(),
  requestReason: z.string().min(5).max(500),
});

lisRouter.post('/lis/cases/:id/second-opinion', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const caseId = Number(req.params.id);
  const parsed = RequestSecondOpinionSchema.safeParse(req.body);
  if (!Number.isInteger(caseId) || caseId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Authorized consultant pathologist and clinical reason are required.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, caseId)).limit(1);
      if (!c) return { code: 404 as const, error: 'LIS case not found.' };

      const [cons] = await tx
        .select()
        .from(pathologists)
        .where(and(eq(pathologists.id, parsed.data.consultantPathologistId), eq(pathologists.status, 'ACTIVE')))
        .limit(1);
      if (!cons) return { code: 404 as const, error: 'Selected consultant pathologist is not active.' };

      const [opinion] = await tx
        .insert(lisSecondOpinions)
        .values({
          organizationId: user.organizationId,
          branchId: c.performingLabId,
          caseId: c.id,
          requestedByUid: user.uid,
          requestedByName: user.displayName,
          requestedByRole: user.role,
          requestReason: parsed.data.requestReason,
          consultantPathologistId: cons.id,
          consultantName: cons.fullName,
          consultantQualification: cons.qualification,
          consultantCouncilRegNo: cons.councilRegNo,
          status: 'REQUESTED',
        })
        .returning();

      await tx
        .update(lisCases)
        .set({
          secondOpinionPending: true,
          status: c.status === 'RELEASED' || c.status === 'AMENDED' ? c.status : 'SECOND_OPINION',
          updatedAt: new Date(),
        })
        .where(eq(lisCases.id, c.id));

      await writeAuditLog({ user,
        action: 'LIS_SECOND_OPINION_REQUESTED',
        entityType: 'lis_case',
        entityId: String(c.id),
        branchId: c.performingLabId,
        summary: `Assigned ${c.caseNumber} for second opinion to ${cons.fullName} (${cons.councilRegNo}).`,
      });
      return { code: 201 as const, opinion };
    });

    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }
    res.status(201).json({ ok: true, opinion: out.opinion });
  } catch (err) {
    handleErr(res, err, 'Failed to request second opinion.');
  }
});

const RespondSecondOpinionSchema = z.object({
  status: z.enum(['COMPLETED', 'DECLINED']).default('COMPLETED'),
  agreesWithPrimary: z.boolean().optional(),
  consultantComments: z.string().min(5).max(2000),
  diagnosticOpinion: z.string().min(3).max(2000),
});

lisRouter.post(
  '/lis/second-opinions/:opinionId/respond',
  requireAuth,
  requireRoles([...SIGNATORY_ROLES]),
  async (req: AuthRequest, res) => {
    const opinionId = Number(req.params.opinionId);
    const parsed = RespondSecondOpinionSchema.safeParse(req.body);
    if (!Number.isInteger(opinionId) || opinionId <= 0 || !parsed.success) {
      res.status(400).json({ ok: false, error: 'Consultant comments and diagnostic opinion are required.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const out = await withRlsTransaction(user, async (tx) => {
        const sigInfo = await resolveVerifiedSignatory(tx, user);
        if (!sigInfo.guard.allowed) return { code: 403 as const, error: sigInfo.guard.reason };

        const [existing] = await tx.select().from(lisSecondOpinions).where(eq(lisSecondOpinions.id, opinionId)).limit(1);
        if (!existing) return { code: 404 as const, error: 'Second opinion assignment not found.' };

        const now = new Date();
        const sigHash = sha256Hex(
          `SECOP|${existing.id}|${user.uid}|${sigInfo.councilRegNo}|${parsed.data.diagnosticOpinion}|${now.toISOString()}`,
        );

        const [updated] = await tx
          .update(lisSecondOpinions)
          .set({
            status: parsed.data.status,
            consultantUid: user.uid,
            consultantName: sigInfo.name,
            consultantQualification: sigInfo.qualification,
            consultantCouncilRegNo: sigInfo.councilRegNo,
            consultantComments: parsed.data.consultantComments,
            diagnosticOpinion: parsed.data.diagnosticOpinion,
            agreesWithPrimary: parsed.data.agreesWithPrimary ?? null,
            signatureHash: sigHash,
            respondedByUid: user.uid,
            respondedAt: now,
            updatedAt: now,
          })
          .where(eq(lisSecondOpinions.id, opinionId))
          .returning();

        const stillOpen = await tx
          .select()
          .from(lisSecondOpinions)
          .where(and(eq(lisSecondOpinions.caseId, existing.caseId), eq(lisSecondOpinions.status, 'REQUESTED')));

        if (stillOpen.length === 0) {
          await tx
            .update(lisCases)
            .set({ secondOpinionPending: false, updatedAt: now })
            .where(eq(lisCases.id, existing.caseId));
        }

        await writeAuditLog({ user,
          action: 'LIS_SECOND_OPINION_SIGNED',
          entityType: 'lis_second_opinion',
          entityId: String(opinionId),
          branchId: existing.branchId,
                    summary: `Second opinion signed by ${sigInfo.name} (${sigInfo.qualification}, ${sigInfo.councilRegNo}).`,
        });
        return { code: 200 as const, opinion: updated };
      });

      if ('error' in out) {
        res.status(out.code ?? 400).json({ ok: false, error: out.error });
        return;
      }
      res.json({ ok: true, opinion: out.opinion });
    } catch (err) {
      handleErr(res, err, 'Failed to submit consultant second opinion.');
    }
  },
);

// ---------------------------------------------------------------------------
// 16. ANALYZER RESULT IMPORT BATCH (CSV / HL7 / ASTM -> Draft Only, Human Validates)
// ---------------------------------------------------------------------------
const AnalyzerImportSchema = z.object({
  analyzerName: z.string().min(2).max(120),
  protocol: z.enum(['CSV', 'HL7', 'ASTM']),
  rawPayload: z.string().min(5).max(50000),
  applyToDrafts: z.boolean().default(true),
});

lisRouter.post('/lis/analyzer/import', requireAuth, requireRoles([...LIS_WORK_ROLES]), async (req: AuthRequest, res) => {
  const parsed = AnalyzerImportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Analyzer name, protocol (CSV/HL7/ASTM), and payload are required.' });
    return;
  }

  const rows = parseAnalyzerPayload(parsed.data.protocol, parsed.data.rawPayload);
  if (rows.length === 0) {
    res.status(400).json({ ok: false, error: 'No valid analyte result rows could be parsed from payload.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const rawHash = sha256Hex(parsed.data.rawPayload);
    const batchNumber = formatCodeWithDate('ANL');

    const result = await withRlsTransaction(user, async (tx) => {
      const openCases = await tx
        .select()
        .from(lisCases)
        .where(ne(lisCases.status, 'RELEASED'));

      const byBarcode = new Map<string, typeof openCases[number]>();
      const byCaseNum = new Map<string, typeof openCases[number]>();
      for (const c of openCases) {
        if (c.barcodeValue) byBarcode.set(c.barcodeValue.toUpperCase(), c);
        byCaseNum.set(c.caseNumber.toUpperCase(), c);
      }

      let matchedCount = 0;
      const enrichedRows = rows.map((r) => {
        const key = r.barcode.toUpperCase();
        const match = byBarcode.get(key) || byCaseNum.get(key);
        if (match) matchedCount += 1;
        return { ...r, matchedCaseId: match?.id };
      });

      // Group matched rows by caseId and write DRAFT versions (never auto-approve/release)
      if (parsed.data.applyToDrafts) {
        const grouped = new Map<number, typeof enrichedRows>();
        for (const row of enrichedRows) {
          if (!row.matchedCaseId) continue;
          const list = grouped.get(row.matchedCaseId) || [];
          list.push(row);
          grouped.set(row.matchedCaseId, list);
        }

        for (const [cid, items] of grouped.entries()) {
          const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, cid)).limit(1);
          if (!c) continue;
          const [latestVer] = await tx
            .select()
            .from(lisResultVersions)
            .where(eq(lisResultVersions.caseId, c.id))
            .orderBy(desc(lisResultVersions.versionNo))
            .limit(1);

          const baseData = (latestVer?.structuredData || buildEmptyStructuredPayload(c.department as LisDepartment)) as unknown as StructuredLisPayload;
          const params = Array.isArray(baseData.parameters) ? [...baseData.parameters] : [];

          for (const it of items) {
            const idx = params.findIndex((p) => p.code.toUpperCase() === it.analyteCode.toUpperCase());
            if (idx >= 0) {
              params[idx] = { ...params[idx], value: it.value, unit: it.unit || params[idx].unit };
            } else {
              params.push({
                code: it.analyteCode,
                label: it.analyteCode,
                value: it.value,
                unit: it.unit,
                refText: 'Verify against lab ref range',
                flag: it.flag === 'CRITICAL' ? 'CRITICAL_HIGH' : it.flag === 'HIGH' ? 'HIGH' : it.flag === 'LOW' ? 'LOW' : 'NORMAL',
              });
            }
          }

          const flagged = summarizeResultFlags(params);
          const nextData: StructuredLisPayload = { ...baseData, parameters: flagged.flaggedParams };
          const nextVerNo = c.currentVersionNo + 1;
          const hash = sha256Hex(JSON.stringify(nextData));

          await tx.insert(lisResultVersions).values({
            organizationId: user.organizationId,
            caseId: c.id,
            branchId: c.performingLabId,
            versionNo: nextVerNo,
            versionType: 'DRAFT',
            structuredData: nextData as unknown as Record<string, unknown>,
            summaryImpression: latestVer?.summaryImpression || '',
            interpretation: latestVer?.interpretation || '',
            abnormalCount: flagged.abnormalCount,
            criticalCount: flagged.criticalCount,
            isCritical: flagged.hasCritical,
            changeReason: `Analyzer import ${batchNumber} (${parsed.data.analyzerName} / ${parsed.data.protocol})`,
            authoredByUid: user.uid,
            authoredByName: user.displayName,
            authoredByRole: user.role,
            contentHash: hash,
          });

          await tx
            .update(lisCases)
            .set({
              currentVersionNo: nextVerNo,
              status: 'DRAFT',
              hasAbnormalFlag: flagged.hasAbnormal,
              hasCriticalFlag: flagged.hasCritical || c.hasCriticalFlag,
              updatedAt: new Date(),
            })
            .where(eq(lisCases.id, c.id));
        }
      }

      const [batch] = await tx
        .insert(lisAnalyzerBatches)
        .values({
          batchNumber,
          organizationId: user.organizationId,
          branchId: user.primaryBranchId,
          analyzerName: parsed.data.analyzerName,
          protocol: parsed.data.protocol,
          rawPayloadHash: rawHash,
          parsedCount: enrichedRows.length,
          matchedCount,
          unmatchedCount: enrichedRows.length - matchedCount,
          parsedRows: enrichedRows,
          importedByUid: user.uid,
          importedByName: user.displayName,
        })
        .returning();

      await writeAuditLog({ user,
        action: 'LIS_ANALYZER_BATCH_IMPORTED',
        entityType: 'lis_analyzer_batch',
        entityId: String(batch.id),
        branchId: user.primaryBranchId,
                summary: `Imported ${batch.parsedCount} row(s) (${matchedCount} matched) from ${parsed.data.analyzerName} (${parsed.data.protocol}).`,
      });
      return batch;
    });

    res.status(201).json({ ok: true, batch: result });
  } catch (err) {
    handleErr(res, err, 'Failed to import analyzer batch.');
  }
});
