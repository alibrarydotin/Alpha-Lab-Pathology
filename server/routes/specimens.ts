import crypto from 'node:crypto';
import express, { Router } from 'express';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import {
  branches,
  containers,
  dispatchManifestItems,
  dispatchManifests,
  healthPackages,
  patients,
  sampleRequirements,
  specimenAlerts,
  specimenChainOfCustody,
  specimens,
  temperatureLogs,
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
import { formatCodeWithDate } from '../../src/lib/trfLogic.ts';
import {
  REJECTION_REASONS,
  evaluateRecollectionEligibility,
  evaluateTemperatureExcursion,
  groupTestsIntoContainers,
  validateSpecimenBarcodeScan,
  type RepeatabilityType,
} from '../../src/lib/specimenLogic.ts';

export const specimensRouter = Router();

const LAB_OPS_ROLES = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'RECEPTION',
  'COLLECTION_CENTRE',
  'FRANCHISE_OWNER',
  'PHLEBOTOMIST',
  'SAMPLE_ACCESSION',
  'LOGISTICS',
  'LAB_TECHNICIAN',
  'PATHOLOGIST',
  'QUALITY_MANAGER',
] as const;

const ESCALATION_ROLES = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'PATHOLOGIST',
  'CONSULTING_PATHOLOGIST',
  'QUALITY_MANAGER',
] as const;

const EPHEMERAL_SPECIMEN_SECRET = crypto.randomBytes(32).toString('hex');

function makeBarcode(branchCode: string): string {
  const clean = branchCode.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'ALP';
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ALP-${clean}-${rand}`;
}

function makeIntegrityToken(barcodeValue: string, orderNumber: string, patientUid: string): string {
  const secret = process.env.SESSION_SIGNING_SECRET || EPHEMERAL_SPECIMEN_SECRET;
  return crypto
    .createHmac('sha256', secret)
    .update(`${barcodeValue}|${orderNumber}|${patientUid}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
}

function makeQrPayload(
  barcodeValue: string,
  orderNumber: string,
  patientUid: string,
  integrityToken: string,
): string {
  return `ALP|${barcodeValue}|${orderNumber}|${patientUid}|${integrityToken}`;
}

function handleErr(res: express.Response, err: unknown, fallback: string) {
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  const pgCode = e?.code || e?.cause?.code;
  if (pgCode === '23505') {
    res.status(409).json({ ok: false, error: 'Duplicate specimen barcode or manifest entry.' });
    return;
  }
  if (pgCode === '23503') {
    res.status(400).json({ ok: false, error: 'Referenced TRF, branch, or container was not found.' });
    return;
  }
  console.error(fallback, e?.message || err);
  res.status(500).json({ ok: false, error: fallback });
}

async function appendCustody(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  params: {
    user: NonNullable<AuthRequest['dbUser']>;
    specimenId: number;
    barcodeValue: string;
    branchId: string;
    eventType: string;
    locationName: string;
    temperatureC?: number | null;
    manifestNumber?: string | null;
    notes?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  await tx.insert(specimenChainOfCustody).values({
    organizationId: params.user.organizationId,
    specimenId: params.specimenId,
    barcodeValue: params.barcodeValue,
    branchId: params.branchId,
    eventType: params.eventType,
    actorUid: params.user.uid,
    actorName: params.user.displayName,
    actorRole: params.user.role,
    locationName: params.locationName,
    temperatureC:
      typeof params.temperatureC === 'number' ? params.temperatureC.toFixed(2) : null,
    manifestNumber: params.manifestNumber ?? null,
    notes: params.notes ?? null,
    metadata: params.metadata ?? {},
  });
}

// ---------------------------------------------------------------------------
// 1. BOOTSTRAP: TRFs awaiting tubes, specimens, branches, manifests, alerts
// ---------------------------------------------------------------------------
specimensRouter.get('/specimens/bootstrap', requireAuth, requireRoles([...LAB_OPS_ROLES]), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const data = await withRlsTransaction(user, async (tx) => {
      const [branchRows, trfRows, specRows, alertRows, manifestRows, containerRows, reqRows] =
        await Promise.all([
          tx.select({ id: branches.id, branchCode: branches.branchCode, name: branches.name, city: branches.city, branchType: branches.branchType, isProcessingLab: branches.isProcessingLab }).from(branches).where(eq(branches.status, 'ACTIVE')).orderBy(branches.name),
          tx.select().from(trfs).orderBy(desc(trfs.createdAt)).limit(60),
          tx.select().from(specimens).orderBy(desc(specimens.createdAt)).limit(150),
          tx.select().from(specimenAlerts).orderBy(desc(specimenAlerts.createdAt)).limit(100),
          tx.select().from(dispatchManifests).orderBy(desc(dispatchManifests.createdAt)).limit(60),
          tx.select().from(containers).where(eq(containers.active, true)).orderBy(containers.drawOrder),
          tx.select().from(sampleRequirements).where(eq(sampleRequirements.active, true)),
        ]);

      const patIds = Array.from(
        new Set([...trfRows.map((t) => t.patientRecordId), ...specRows.map((s) => s.patientRecordId)]),
      );
      const patRows =
        patIds.length > 0
          ? await tx
              .select({ id: patients.id, patientId: patients.patientId, fullName: patients.fullName, ageYears: patients.ageYears, gender: patients.gender })
              .from(patients)
              .where(inArray(patients.id, patIds))
          : [];

      const trfIdsWithSpecs = new Set(specRows.map((s) => s.trfId));

      return {
        branches: branchRows,
        containers: containerRows,
        sampleRequirements: reqRows,
        rejectionReasons: REJECTION_REASONS,
        pendingTrfs: trfRows
          .filter((t) => !trfIdsWithSpecs.has(t.id))
          .map((t) => ({
            ...t,
            patient: patRows.find((p) => p.id === t.patientRecordId) || null,
          })),
        specimens: specRows.map((s) => ({
          ...s,
          patient: patRows.find((p) => p.id === s.patientRecordId) || null,
          destinationLabCode: branchRows.find((b) => b.id === s.destinationLabId)?.branchCode || s.destinationLabId,
        })),
        alerts: alertRows,
        manifests: manifestRows,
      };
    });

    res.json({ ok: true, ...data });
  } catch (err) {
    handleErr(res, err, 'Failed to load specimen management workspace.');
  }
});

// ---------------------------------------------------------------------------
// 2. AUTO-GENERATE MULTI-CONTAINER SPECIMENS FOR A TRF (idempotent)
// ---------------------------------------------------------------------------
specimensRouter.post(
  '/specimens/generate-for-trf/:trfId',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const trfId = Number(req.params.trfId);
    if (!Number.isInteger(trfId) || trfId <= 0) {
      res.status(400).json({ ok: false, error: 'Invalid TRF ID.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const outcome = await withRlsTransaction(user, async (tx) => {
        const [trf] = await tx.select().from(trfs).where(eq(trfs.id, trfId)).limit(1);
        if (!trf) return { error: 'TRF order not found or outside authorized branch.' as const, code: 404 };

        const existingSpecs = await tx.select().from(specimens).where(eq(specimens.trfId, trf.id));
        if (existingSpecs.length > 0) {
          return { specimens: existingSpecs, reused: true, orderNumber: trf.orderNumber };
        }

        const items = await tx.select().from(trfItems).where(eq(trfItems.trfId, trf.id));
        const directCodes = items.filter((i) => i.testCode).map((i) => i.testCode!);
        const pkgIds = items.filter((i) => i.packageId).map((i) => i.packageId!);

        let expandedCodes = [...directCodes];
        if (pkgIds.length > 0) {
          const pkgRows = await tx
            .select({ testCodes: healthPackages.testCodes })
            .from(healthPackages)
            .where(inArray(healthPackages.id, pkgIds));
          for (const p of pkgRows) {
            expandedCodes.push(...(p.testCodes || []));
          }
        }
        expandedCodes = Array.from(new Set(expandedCodes));

        const [testRows, containerRows, branchRows] = await Promise.all([
          expandedCodes.length > 0
            ? tx.select().from(testCatalog).where(inArray(testCatalog.testCode, expandedCodes))
            : Promise.resolve([]),
          tx.select().from(containers),
          tx.select({ id: branches.id, branchCode: branches.branchCode, name: branches.name }).from(branches),
        ]);

        const sourceBranch = branchRows.find((b) => b.id === trf.branchId);
        const containerInputs = testRows.map((t) => {
          const matchedCont = containerRows.find((c) => c.id === t.containerId);
          return {
            testCode: t.testCode,
            sampleType: t.sampleType,
            containerType: matchedCont?.name || t.containerType,
            performingLabId: t.defaultPerformingLabId || trf.branchId,
            repeatability: (t.specimenRepeatability as RepeatabilityType) || 'REPEATABLE',
            isOutsourced: t.isOutsourced,
            volumeRequired: t.volumeRequired || '3.0 mL',
            tubeInstructions:
              t.collectionInstructions ||
              (matchedCont ? `Draw order #${matchedCont.drawOrder}; ${matchedCont.additive}` : 'Verify patient ID & label at bedside.'),
            capColor: matchedCont?.capColor,
          };
        });

        const plans = groupTestsIntoContainers(
          containerInputs.length > 0
            ? containerInputs
            : [
                {
                  testCode: 'PANEL',
                  sampleType: 'Whole Blood',
                  containerType: 'Lavender Top K2-EDTA',
                  performingLabId: trf.branchId,
                  repeatability: 'REPEATABLE',
                  isOutsourced: false,
                  volumeRequired: '3.0 mL',
                },
              ],
        );

        const created = [];
        for (const plan of plans) {
          const barcodeValue = makeBarcode(sourceBranch?.branchCode || 'ALP');
          const integrityToken = makeIntegrityToken(barcodeValue, trf.orderNumber, trf.patientUidCode);
          const qrPayload = makeQrPayload(barcodeValue, trf.orderNumber, trf.patientUidCode, integrityToken);
          const matchedCont = containerRows.find((c) => c.name === plan.containerType);
          const validDest = branchRows.some((b) => b.id === plan.destinationLabId)
            ? plan.destinationLabId
            : trf.branchId;

          const [spec] = await tx
            .insert(specimens)
            .values({
              specimenUid: formatCodeWithDate('SMP'),
              barcodeValue,
              qrPayload,
              integrityToken,
              organizationId: user.organizationId,
              trfId: trf.id,
              orderNumber: trf.orderNumber,
              patientRecordId: trf.patientRecordId,
              patientUidCode: trf.patientUidCode,
              sourceBranchId: trf.branchId,
              destinationLabId: validDest,
              containerId: matchedCont?.id ?? null,
              containerName: plan.containerType,
              containerCapColor: plan.capColor,
              sampleType: plan.sampleType,
              volumeRequired: plan.volumeRequired,
              tubeInstructions: plan.tubeInstructions,
              testCodes: plan.testCodes,
              repeatability: plan.repeatability,
              repeatBlocked: plan.repeatability === 'NON_REPEATABLE',
              isOutsourced: plan.isOutsourced,
              status: 'REGISTERED',
            })
            .returning();

          await appendCustody(tx, {
            user,
            specimenId: spec.id,
            barcodeValue: spec.barcodeValue,
            branchId: trf.branchId,
            eventType: 'REGISTERED',
            locationName: sourceBranch?.name || trf.branchId,
            notes: `Generated ${spec.containerName} (${spec.volumeRequired}) for ${plan.testCodes.join(', ')}.`,
          });

          created.push(spec);
        }

        return { specimens: created, reused: false, orderNumber: trf.orderNumber };
      });

      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }

      if (!outcome.reused) {
        await writeAuditLog({
          user,
          branchId: outcome.specimens[0]?.sourceBranchId || user.primaryBranchId,
          action: 'SPECIMENS_GENERATED',
          entityType: 'TrfOrder',
          entityId: outcome.orderNumber,
          summary: `Generated ${outcome.specimens.length} barcoded container(s) for TRF ${outcome.orderNumber}.`,
          ipAddress: req.ip,
        });
      }

      res.status(outcome.reused ? 200 : 201).json({ ok: true, ...outcome });
    } catch (err) {
      handleErr(res, err, 'Failed to generate specimen containers.');
    }
  },
);

// ---------------------------------------------------------------------------
// 3. MANUAL EXTRA CONTAINER / ALIQUOT SUPPORT
// ---------------------------------------------------------------------------
const AddContainerSchema = z.object({
  trfId: z.number().int().positive(),
  sampleType: z.string().trim().min(2).max(80),
  containerName: z.string().trim().min(2).max(100),
  volumeRequired: z.string().trim().min(1).max(40).default('2.0 mL'),
  tubeInstructions: z.string().trim().max(240).default('Secondary/aliquot container'),
  destinationLabId: z.string().trim().min(2).max(64),
  repeatability: z.enum(['REPEATABLE', 'LIMITED_REPEAT', 'NON_REPEATABLE']).default('REPEATABLE'),
  testCodes: z.array(z.string().trim().toUpperCase().min(2).max(32)).default([]),
});

specimensRouter.post(
  '/specimens/add-container',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const parsed = AddContainerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid container data.' });
      return;
    }
    try {
      const user = req.dbUser!;
      const d = parsed.data;
      const spec = await withRlsTransaction(user, async (tx) => {
        const [trf] = await tx.select().from(trfs).where(eq(trfs.id, d.trfId)).limit(1);
        if (!trf) return null;
        const [srcBranch] = await tx.select({ branchCode: branches.branchCode, name: branches.name }).from(branches).where(eq(branches.id, trf.branchId)).limit(1);
        const barcodeValue = makeBarcode(srcBranch?.branchCode || 'ALP');
        const integrityToken = makeIntegrityToken(barcodeValue, trf.orderNumber, trf.patientUidCode);
        const [created] = await tx
          .insert(specimens)
          .values({
            specimenUid: formatCodeWithDate('SMP'),
            barcodeValue,
            qrPayload: makeQrPayload(barcodeValue, trf.orderNumber, trf.patientUidCode, integrityToken),
            integrityToken,
            organizationId: user.organizationId,
            trfId: trf.id,
            orderNumber: trf.orderNumber,
            patientRecordId: trf.patientRecordId,
            patientUidCode: trf.patientUidCode,
            sourceBranchId: trf.branchId,
            destinationLabId: d.destinationLabId,
            containerName: d.containerName,
            sampleType: d.sampleType,
            volumeRequired: d.volumeRequired,
            tubeInstructions: d.tubeInstructions,
            testCodes: d.testCodes,
            repeatability: d.repeatability,
            repeatBlocked: d.repeatability === 'NON_REPEATABLE',
            status: 'REGISTERED',
          })
          .returning();

        await appendCustody(tx, {
          user,
          specimenId: created.id,
          barcodeValue: created.barcodeValue,
          branchId: trf.branchId,
          eventType: 'REGISTERED',
          locationName: srcBranch?.name || trf.branchId,
          notes: `Added extra container: ${created.containerName} (${created.volumeRequired}).`,
        });
        return created;
      });
      if (!spec) {
        res.status(404).json({ ok: false, error: 'TRF order not found.' });
        return;
      }
      res.status(201).json({ ok: true, specimen: spec });
    } catch (err) {
      handleErr(res, err, 'Failed to add specimen container.');
    }
  },
);

// ---------------------------------------------------------------------------
// 4. LOG LABEL PRINT EVENT
// ---------------------------------------------------------------------------
specimensRouter.post('/specimens/:id/label-printed', requireAuth, requireRoles([...LAB_OPS_ROLES]), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid specimen ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const updated = await withRlsTransaction(user, async (tx) => {
      const [existing] = await tx.select().from(specimens).where(eq(specimens.id, id)).limit(1);
      if (!existing) return null;
      const [row] = await tx
        .update(specimens)
        .set({
          labelPrintCount: existing.labelPrintCount + 1,
          lastPrintedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(specimens.id, id))
        .returning();
      await appendCustody(tx, {
        user,
        specimenId: row.id,
        barcodeValue: row.barcodeValue,
        branchId: row.sourceBranchId,
        eventType: 'LABEL_PRINTED',
        locationName: row.sourceBranchId,
        notes: `Code 128 + QR label print #${row.labelPrintCount}.`,
      });
      return row;
    });
    if (!updated) {
      res.status(404).json({ ok: false, error: 'Specimen not found.' });
      return;
    }
    res.json({ ok: true, specimen: updated });
  } catch (err) {
    handleErr(res, err, 'Failed to log label print.');
  }
});

// ---------------------------------------------------------------------------
// 5. EVERY BARCODE SCAN VALIDATES SPECIMEN AGAINST PATIENT & TEST ORDER
// ---------------------------------------------------------------------------
const ScanValidateSchema = z.object({
  rawScan: z.string().trim().min(3).max(200),
  expectedOrderNumber: z.string().trim().max(40).optional().nullable(),
  expectedPatientId: z.string().trim().max(40).optional().nullable(),
  scanContext: z.enum(['VIEW', 'COLLECT', 'DISPATCH', 'RECEIVE', 'ACCEPT', 'PROCESS']).default('VIEW'),
});

specimensRouter.post('/specimens/scan-validate', requireAuth, requireRoles([...LAB_OPS_ROLES]), async (req: AuthRequest, res) => {
  const parsed = ScanValidateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid barcode or QR scan value is required.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const raw = parsed.data.rawScan.trim();
    // Accept either raw Code 128 barcode OR QR payload "ALP|BARCODE|ORDER|PATIENT|TOKEN"
    const barcodeValue = raw.startsWith('ALP|') ? (raw.split('|')[1] || raw).toUpperCase() : raw.toUpperCase();

    const outcome = await withRlsTransaction(user, async (tx) => {
      const [spec] = await tx
        .select()
        .from(specimens)
        .where(eq(specimens.barcodeValue, barcodeValue))
        .limit(1);

      if (!spec) return { notFound: true as const };

      const [pat] = await tx
        .select({ id: patients.id, patientId: patients.patientId, fullName: patients.fullName, ageYears: patients.ageYears, gender: patients.gender })
        .from(patients)
        .where(eq(patients.id, spec.patientRecordId))
        .limit(1);

      const validation = validateSpecimenBarcodeScan(
        {
          barcodeValue: spec.barcodeValue,
          orderNumber: spec.orderNumber,
          patientUidCode: spec.patientUidCode,
          status: spec.status,
          repeatability: spec.repeatability as RepeatabilityType,
        },
        {
          expectedOrderNumber: parsed.data.expectedOrderNumber,
          expectedPatientId: parsed.data.expectedPatientId,
          scanContext: parsed.data.scanContext,
        },
      );

      await appendCustody(tx, {
        user,
        specimenId: spec.id,
        barcodeValue: spec.barcodeValue,
        branchId: user.primaryBranchId,
        eventType: validation.valid
          ? 'SCAN_VERIFIED'
          : validation.alertType === 'DUPLICATE_SCAN'
            ? 'DUPLICATE_SCAN_BLOCKED'
            : 'SCAN_MISMATCH_BLOCKED',
        locationName: user.primaryBranchId,
        notes: validation.message,
      });

      if (!validation.valid && validation.alertType) {
        await tx.insert(specimenAlerts).values({
          organizationId: user.organizationId,
          branchId: spec.sourceBranchId,
          specimenId: spec.id,
          alertType: validation.alertType,
          severity: 'CRITICAL',
          message: validation.message,
          status: 'OPEN',
          createdByUid: user.uid,
          createdByName: user.displayName,
        });
      }

      return { spec, patient: pat || null, validation };
    });

    if ('notFound' in outcome) {
      res.status(404).json({ ok: false, error: `Barcode '${barcodeValue}' was not found in authorized branches.` });
      return;
    }

    if (!outcome.validation.valid) {
      res.status(409).json({ ok: false, ...outcome.validation, specimen: outcome.spec, patient: outcome.patient });
      return;
    }

    res.json({ ok: true, ...outcome.validation, specimen: outcome.spec, patient: outcome.patient });
  } catch (err) {
    handleErr(res, err, 'Failed to validate scanned barcode.');
  }
});

// ---------------------------------------------------------------------------
// 6. PHLEBOTOMY COLLECTION CHECKLIST + COLLECTOR ID + TIMESTAMP
// ---------------------------------------------------------------------------
const CollectSchema = z.object({
  checklist: z.object({
    twoIdentifiersVerified: z.literal(true, { message: 'Two patient identifiers must be verified.' }),
    correctTubeSelected: z.literal(true, { message: 'Correct tube/container must be confirmed.' }),
    minimumVolumeDrawn: z.literal(true, { message: 'Minimum sample volume must be confirmed.' }),
    fastingVerified: z.boolean().default(true),
    labelAppliedAtBedside: z.literal(true, { message: 'Barcode label must be applied at bedside.' }),
    invertedProperly: z.boolean().default(true),
  }),
  collectedAt: z.string().datetime().optional(),
  notes: z.string().trim().max(240).optional(),
});

specimensRouter.post(
  '/specimens/:id/collect',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const parsed = CollectSchema.safeParse(req.body);
    if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error?.issues[0]?.message || 'Complete the mandatory phlebotomy checklist.' });
      return;
    }
    try {
      const user = req.dbUser!;
      const outcome = await withRlsTransaction(user, async (tx) => {
        const [existing] = await tx.select().from(specimens).where(eq(specimens.id, id)).limit(1);
        if (!existing) return { error: 'Specimen not found.' as const, code: 404 };
        if (existing.status !== 'REGISTERED') {
          return { error: `Duplicate collection blocked: specimen is already ${existing.status}.` as const, code: 409 };
        }
        const collectedAt = parsed.data.collectedAt ? new Date(parsed.data.collectedAt) : new Date();
        const [updated] = await tx
          .update(specimens)
          .set({
            status: 'COLLECTED',
            phlebotomyChecklist: parsed.data.checklist,
            collectorUid: user.uid,
            collectorName: user.displayName,
            collectedAt,
            updatedAt: new Date(),
          })
          .where(eq(specimens.id, id))
          .returning();

        await appendCustody(tx, {
          user,
          specimenId: updated.id,
          barcodeValue: updated.barcodeValue,
          branchId: updated.sourceBranchId,
          eventType: 'COLLECTED',
          locationName: updated.sourceBranchId,
          notes: parsed.data.notes || `Collected by ${user.displayName} (${user.role}). Checklist complete.`,
        });
        return { specimen: updated };
      });
      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }
      res.json({ ok: true, specimen: outcome.specimen });
    } catch (err) {
      handleErr(res, err, 'Failed to record sample collection.');
    }
  },
);

// ---------------------------------------------------------------------------
// 7. SAMPLE ACCEPTANCE / REJECTION & NON-REPEATABLE RECOLLECTION GUARD
// ---------------------------------------------------------------------------
specimensRouter.post(
  '/specimens/:id/accept',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const body = z.object({
      expectedOrderNumber: z.string().trim().max(40).optional(),
      temperatureC: z.number().min(-80).max(50).optional().nullable(),
      notes: z.string().trim().max(240).optional(),
    }).safeParse(req.body ?? {});
    if (!Number.isInteger(id) || id <= 0 || !body.success) {
      res.status(400).json({ ok: false, error: 'Invalid acceptance request.' });
      return;
    }
    try {
      const user = req.dbUser!;
      const outcome = await withRlsTransaction(user, async (tx) => {
        const [existing] = await tx.select().from(specimens).where(eq(specimens.id, id)).limit(1);
        if (!existing) return { error: 'Specimen not found.' as const, code: 404 };

        const guard = validateSpecimenBarcodeScan(
          {
            barcodeValue: existing.barcodeValue,
            orderNumber: existing.orderNumber,
            patientUidCode: existing.patientUidCode,
            status: existing.status,
            repeatability: existing.repeatability as RepeatabilityType,
          },
          { expectedOrderNumber: body.data.expectedOrderNumber, scanContext: 'ACCEPT' },
        );
        if (!guard.valid) {
          await appendCustody(tx, {
            user,
            specimenId: existing.id,
            barcodeValue: existing.barcodeValue,
            branchId: existing.destinationLabId,
            eventType: guard.alertType === 'DUPLICATE_SCAN' ? 'DUPLICATE_SCAN_BLOCKED' : 'SCAN_MISMATCH_BLOCKED',
            locationName: existing.destinationLabId,
            notes: guard.message,
          });
          return { error: guard.message, code: 409 as const };
        }

        const [updated] = await tx
          .update(specimens)
          .set({
            status: 'ACCEPTED',
            acceptedByUid: user.uid,
            acceptedByName: user.displayName,
            acceptedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(specimens.id, id))
          .returning();

        await appendCustody(tx, {
          user,
          specimenId: updated.id,
          barcodeValue: updated.barcodeValue,
          branchId: updated.destinationLabId,
          eventType: 'ACCEPTED',
          locationName: updated.destinationLabId,
          temperatureC: body.data.temperatureC ?? null,
          notes: body.data.notes || 'Specimen verified against patient/order and accepted for processing.',
        });
        return { specimen: updated };
      });
      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }
      res.json({ ok: true, specimen: outcome.specimen });
    } catch (err) {
      handleErr(res, err, 'Failed to accept specimen.');
    }
  },
);

const RejectSchema = z.object({
  reason: z.string().trim().min(3).max(160),
  notes: z.string().trim().max(300).optional().default(''),
});

specimensRouter.post(
  '/specimens/:id/reject',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const parsed = RejectSchema.safeParse(req.body);
    if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
      res.status(400).json({ ok: false, error: 'Rejection reason is required.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const outcome = await withRlsTransaction(user, async (tx) => {
        const [existing] = await tx.select().from(specimens).where(eq(specimens.id, id)).limit(1);
        if (!existing) return { error: 'Specimen not found.' as const, code: 404 };

        const policy = evaluateRecollectionEligibility(
          existing.repeatability as RepeatabilityType,
          false,
        );

        const [updated] = await tx
          .update(specimens)
          .set({
            status: policy.targetStatusOnReject,
            repeatBlocked: !policy.allowed,
            rejectionReason: parsed.data.reason,
            rejectionNotes: parsed.data.notes || null,
            rejectedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(specimens.id, id))
          .returning();

        await appendCustody(tx, {
          user,
          specimenId: updated.id,
          barcodeValue: updated.barcodeValue,
          branchId: updated.destinationLabId,
          eventType: policy.allowed ? 'REJECTED' : 'CLINICIAN_ESCALATED',
          locationName: updated.destinationLabId,
          notes: `Rejected (${parsed.data.reason}). ${policy.message}`,
        });

        if (!policy.allowed) {
          await tx.insert(specimenAlerts).values({
            organizationId: user.organizationId,
            branchId: updated.destinationLabId,
            specimenId: updated.id,
            alertType: 'NON_REPEATABLE_ESCALATION',
            severity: 'CRITICAL',
            message: `${updated.barcodeValue} (${updated.repeatability}) rejected: ${parsed.data.reason}. ${policy.message}`,
            status: 'OPEN',
            createdByUid: user.uid,
            createdByName: user.displayName,
          });
        }

        return { specimen: updated, policy };
      });
      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }

      await writeAuditLog({
        user,
        branchId: outcome.specimen.destinationLabId,
        action: outcome.policy.allowed ? 'SPECIMEN_REJECTED' : 'NON_REPEATABLE_ESCALATED',
        entityType: 'Specimen',
        entityId: outcome.specimen.barcodeValue,
        summary: `Specimen ${outcome.specimen.barcodeValue} rejected (${parsed.data.reason}). Repeat allowed: ${outcome.policy.allowed}.`,
        ipAddress: req.ip,
      });

      res.json({ ok: true, ...outcome });
    } catch (err) {
      handleErr(res, err, 'Failed to reject specimen.');
    }
  },
);

// Medically Appropriate Recollection (Strictly blocks NON_REPEATABLE!)
specimensRouter.post(
  '/specimens/:id/recollect',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const body = z.object({
      clinicianAuthorizationNote: z.string().trim().max(240).optional(),
    }).safeParse(req.body ?? {});
    if (!Number.isInteger(id) || id <= 0 || !body.success) {
      res.status(400).json({ ok: false, error: 'Invalid recollection request.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const canAuthorizeLimited = (ESCALATION_ROLES as readonly string[]).includes(user.role);

      const outcome = await withRlsTransaction(user, async (tx) => {
        const [orig] = await tx.select().from(specimens).where(eq(specimens.id, id)).limit(1);
        if (!orig) return { error: 'Specimen not found.' as const, code: 404 };

        const authorized =
          orig.repeatability === 'LIMITED_REPEAT' &&
          canAuthorizeLimited &&
          Boolean(body.data.clinicianAuthorizationNote?.trim());

        const policy = evaluateRecollectionEligibility(
          orig.repeatability as RepeatabilityType,
          authorized,
        );
        if (!policy.allowed) {
          return { error: policy.message, code: 403 as const };
        }

        const [srcBranch] = await tx.select({ branchCode: branches.branchCode }).from(branches).where(eq(branches.id, orig.sourceBranchId)).limit(1);
        const newBarcode = makeBarcode(srcBranch?.branchCode || 'ALP');
        const token = makeIntegrityToken(newBarcode, orig.orderNumber, orig.patientUidCode);

        const [child] = await tx
          .insert(specimens)
          .values({
            specimenUid: formatCodeWithDate('SMP'),
            barcodeValue: newBarcode,
            qrPayload: makeQrPayload(newBarcode, orig.orderNumber, orig.patientUidCode, token),
            integrityToken: token,
            organizationId: user.organizationId,
            trfId: orig.trfId,
            orderNumber: orig.orderNumber,
            patientRecordId: orig.patientRecordId,
            patientUidCode: orig.patientUidCode,
            sourceBranchId: orig.sourceBranchId,
            destinationLabId: orig.destinationLabId,
            containerId: orig.containerId,
            containerName: orig.containerName,
            containerCapColor: orig.containerCapColor,
            sampleType: orig.sampleType,
            volumeRequired: orig.volumeRequired,
            tubeInstructions: orig.tubeInstructions,
            testCodes: orig.testCodes,
            repeatability: orig.repeatability,
            repeatBlocked: false,
            parentSpecimenId: orig.id,
            isRecollection: true,
            isOutsourced: orig.isOutsourced,
            status: 'REGISTERED',
          })
          .returning();

        await tx
          .update(specimens)
          .set({ status: 'RECOLLECTION_REQUESTED', updatedAt: new Date() })
          .where(eq(specimens.id, orig.id));

        await appendCustody(tx, {
          user,
          specimenId: orig.id,
          barcodeValue: orig.barcodeValue,
          branchId: orig.sourceBranchId,
          eventType: 'RECOLLECTION_CREATED',
          locationName: orig.sourceBranchId,
          notes: `Recollection specimen ${child.barcodeValue} issued.${body.data.clinicianAuthorizationNote ? ` Auth: ${body.data.clinicianAuthorizationNote}` : ''}`,
        });

        await appendCustody(tx, {
          user,
          specimenId: child.id,
          barcodeValue: child.barcodeValue,
          branchId: child.sourceBranchId,
          eventType: 'REGISTERED',
          locationName: child.sourceBranchId,
          notes: `Linked recollection of rejected specimen ${orig.barcodeValue}.`,
        });

        return { parent: orig, recollection: child };
      });
      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }

      res.status(201).json({ ok: true, ...outcome });
    } catch (err) {
      handleErr(res, err, 'Failed to issue recollection specimen.');
    }
  },
);

// ---------------------------------------------------------------------------
// 8. CHAIN OF CUSTODY TIMELINE
// ---------------------------------------------------------------------------
specimensRouter.get('/specimens/:id/custody', requireAuth, requireRoles([...LAB_OPS_ROLES]), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid specimen ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const events = await withRlsTransaction(user, async (tx) => {
      return tx
        .select()
        .from(specimenChainOfCustody)
        .where(eq(specimenChainOfCustody.specimenId, id))
        .orderBy(desc(specimenChainOfCustody.createdAt));
    });
    res.json({ ok: true, events });
  } catch (err) {
    handleErr(res, err, 'Failed to load chain of custody.');
  }
});

// ---------------------------------------------------------------------------
// 9. DISPATCH MANIFESTS, COURIER/BUS TRACKING, TEMPERATURE & RECEIVING
// ---------------------------------------------------------------------------
const CreateManifestSchema = z.object({
  originBranchId: z.string().trim().min(2).max(64),
  destinationLabId: z.string().trim().min(2).max(64),
  transportMode: z.enum(['COURIER', 'BUS', 'DEDICATED_VAN', 'BIKE_RUNNER', 'AIR_CARGO']),
  carrierName: z.string().trim().min(2).max(120),
  vehicleOrBusNo: z.string().trim().max(48).optional().nullable(),
  driverOrRunnerName: z.string().trim().max(80).optional().nullable(),
  driverPhone: z.string().trim().max(24).optional().nullable(),
  waybillNo: z.string().trim().max(64).optional().nullable(),
  dispatchTempC: z.number().min(-80).max(50),
  specimenIds: z.array(z.number().int().positive()).min(1).max(100),
  notes: z.string().trim().max(300).optional().nullable(),
});

specimensRouter.get('/logistics/manifests', requireAuth, requireRoles([...LAB_OPS_ROLES]), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const rows = await withRlsTransaction(user, async (tx) => {
      const manifests = await tx.select().from(dispatchManifests).orderBy(desc(dispatchManifests.createdAt)).limit(80);
      if (manifests.length === 0) return [];
      const ids = manifests.map((m) => m.id);
      const [items, temps, branchRows] = await Promise.all([
        tx.select().from(dispatchManifestItems).where(inArray(dispatchManifestItems.manifestId, ids)),
        tx.select().from(temperatureLogs).where(inArray(temperatureLogs.manifestId, ids)).orderBy(desc(temperatureLogs.recordedAt)),
        tx.select({ id: branches.id, branchCode: branches.branchCode, name: branches.name, city: branches.city }).from(branches),
      ]);
      return manifests.map((m) => ({
        ...m,
        originBranch: branchRows.find((b) => b.id === m.originBranchId) || null,
        destinationLab: branchRows.find((b) => b.id === m.destinationLabId) || null,
        items: items.filter((i) => i.manifestId === m.id),
        temperatureLogs: temps.filter((t) => t.manifestId === m.id),
      }));
    });
    res.json({ ok: true, manifests: rows });
  } catch (err) {
    handleErr(res, err, 'Failed to load dispatch manifests.');
  }
});

specimensRouter.post(
  '/logistics/manifests',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const parsed = CreateManifestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid manifest data.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const d = parsed.data;
      const manifestNumber = formatCodeWithDate('MAN');
      const tempCheck = evaluateTemperatureExcursion(d.dispatchTempC, 2, 8);

      const outcome = await withRlsTransaction(user, async (tx) => {
        const specRows = await tx
          .select()
          .from(specimens)
          .where(inArray(specimens.id, d.specimenIds));

        if (specRows.length === 0) {
          return { error: 'No matching collected specimens found.' as const, code: 404 };
        }
        const blocked = specRows.find((s) =>
          ['REJECTED', 'ESCALATED_CLINICIAN', 'MISSING', 'DAMAGED'].includes(s.status),
        );
        if (blocked) {
          return {
            error: `Cannot dispatch blocked specimen ${blocked.barcodeValue} (${blocked.status}).`,
            code: 409 as const,
          };
        }

        const [manifest] = await tx
          .insert(dispatchManifests)
          .values({
            manifestNumber,
            organizationId: user.organizationId,
            originBranchId: d.originBranchId,
            destinationLabId: d.destinationLabId,
            transportMode: d.transportMode,
            carrierName: d.carrierName,
            vehicleOrBusNo: d.vehicleOrBusNo || null,
            driverOrRunnerName: d.driverOrRunnerName || null,
            driverPhone: d.driverPhone || null,
            waybillNo: d.waybillNo || null,
            dispatchTempC: d.dispatchTempC.toFixed(2),
            currentLocation: `Dispatched from ${d.originBranchId}`,
            status: 'DISPATCHED',
            dispatchedByUid: user.uid,
            dispatchedByName: user.displayName,
            dispatchedAt: new Date(),
            notes: d.notes || null,
          })
          .returning();

        await tx.insert(dispatchManifestItems).values(
          specRows.map((s) => ({
            manifestId: manifest.id,
            specimenId: s.id,
            barcodeValue: s.barcodeValue,
            receiveStatus: 'PENDING',
          })),
        );

        await tx.insert(temperatureLogs).values({
          organizationId: user.organizationId,
          branchId: d.originBranchId,
          manifestId: manifest.id,
          temperatureC: d.dispatchTempC.toFixed(2),
          minAllowedC: '2.00',
          maxAllowedC: '8.00',
          isExcursion: tempCheck.isExcursion,
          checkpointLocation: `Dispatch (${d.originBranchId})`,
          recordedByUid: user.uid,
          recordedByName: user.displayName,
        });

        if (tempCheck.isExcursion) {
          await tx.insert(specimenAlerts).values({
            organizationId: user.organizationId,
            branchId: d.originBranchId,
            manifestId: manifest.id,
            alertType: 'TEMP_EXCURSION',
            severity: tempCheck.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
            message: `Manifest ${manifest.manifestNumber}: ${tempCheck.message}`,
            status: 'OPEN',
            createdByUid: user.uid,
            createdByName: user.displayName,
          });
        }

        for (const s of specRows) {
          await tx
            .update(specimens)
            .set({ status: 'IN_TRANSIT', updatedAt: new Date() })
            .where(eq(specimens.id, s.id));

          await appendCustody(tx, {
            user,
            specimenId: s.id,
            barcodeValue: s.barcodeValue,
            branchId: d.originBranchId,
            eventType: 'MANIFEST_DISPATCHED',
            locationName: `${d.originBranchId} -> ${d.destinationLabId}`,
            temperatureC: d.dispatchTempC,
            manifestNumber: manifest.manifestNumber,
            notes: `${d.transportMode} · ${d.carrierName}${d.vehicleOrBusNo ? ` (${d.vehicleOrBusNo})` : ''}`,
          });
        }

        return { manifest, count: specRows.length, tempCheck };
      });

      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }

      await writeAuditLog({
        user,
        branchId: d.originBranchId,
        action: 'MANIFEST_DISPATCHED',
        entityType: 'DispatchManifest',
        entityId: outcome.manifest.manifestNumber,
        summary: `Dispatched ${outcome.count} specimen(s) via ${d.transportMode} (${d.carrierName}) at ${d.dispatchTempC}°C.`,
        ipAddress: req.ip,
      });

      res.status(201).json({ ok: true, ...outcome });
    } catch (err) {
      handleErr(res, err, 'Failed to create dispatch manifest.');
    }
  },
);

// Transit Checkpoint & Temperature Log
const TempCheckpointSchema = z.object({
  temperatureC: z.number().min(-80).max(50),
  checkpointLocation: z.string().trim().min(2).max(120),
  minAllowedC: z.number().min(-80).max(40).default(2),
  maxAllowedC: z.number().min(-60).max(50).default(8),
});

specimensRouter.post(
  '/logistics/manifests/:id/temperature',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const manifestId = Number(req.params.id);
    const parsed = TempCheckpointSchema.safeParse(req.body);
    if (!Number.isInteger(manifestId) || manifestId <= 0 || !parsed.success) {
      res.status(400).json({ ok: false, error: 'Valid temperature and checkpoint location are required.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const d = parsed.data;
      const check = evaluateTemperatureExcursion(d.temperatureC, d.minAllowedC, d.maxAllowedC);

      const outcome = await withRlsTransaction(user, async (tx) => {
        const [manifest] = await tx.select().from(dispatchManifests).where(eq(dispatchManifests.id, manifestId)).limit(1);
        if (!manifest) return null;

        const [log] = await tx
          .insert(temperatureLogs)
          .values({
            organizationId: user.organizationId,
            branchId: manifest.originBranchId,
            manifestId: manifest.id,
            temperatureC: d.temperatureC.toFixed(2),
            minAllowedC: d.minAllowedC.toFixed(2),
            maxAllowedC: d.maxAllowedC.toFixed(2),
            isExcursion: check.isExcursion,
            checkpointLocation: d.checkpointLocation,
            recordedByUid: user.uid,
            recordedByName: user.displayName,
          })
          .returning();

        await tx
          .update(dispatchManifests)
          .set({
            currentLocation: d.checkpointLocation,
            status: manifest.status === 'DISPATCHED' ? 'IN_TRANSIT' : manifest.status,
            updatedAt: new Date(),
          })
          .where(eq(dispatchManifests.id, manifest.id));

        if (check.isExcursion) {
          await tx.insert(specimenAlerts).values({
            organizationId: user.organizationId,
            branchId: manifest.destinationLabId,
            manifestId: manifest.id,
            alertType: 'TEMP_EXCURSION',
            severity: check.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
            message: `Manifest ${manifest.manifestNumber} at ${d.checkpointLocation}: ${check.message}`,
            status: 'OPEN',
            createdByUid: user.uid,
            createdByName: user.displayName,
          });
        }
        return { log, check };
      });
      if (!outcome) {
        res.status(404).json({ ok: false, error: 'Manifest not found.' });
        return;
      }
      res.status(201).json({ ok: true, ...outcome });
    } catch (err) {
      handleErr(res, err, 'Failed to record temperature checkpoint.');
    }
  },
);

// Receiving Confirmation per specimen (supports RECEIVED / MISSING / DAMAGED alerts)
const ReceiveItemSchema = z.object({
  barcodeValue: z.string().trim().min(3).max(60),
  receiveStatus: z.enum(['RECEIVED', 'MISSING', 'DAMAGED']),
  receivedTempC: z.number().min(-80).max(50).optional().nullable(),
  conditionNotes: z.string().trim().max(240).optional().default(''),
});

specimensRouter.post(
  '/logistics/manifests/:id/receive-item',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const manifestId = Number(req.params.id);
    const parsed = ReceiveItemSchema.safeParse(req.body);
    if (!Number.isInteger(manifestId) || manifestId <= 0 || !parsed.success) {
      res.status(400).json({ ok: false, error: 'Valid barcode and receive status are required.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const d = parsed.data;
      const cleanBarcode = d.barcodeValue.startsWith('ALP|')
        ? (d.barcodeValue.split('|')[1] || d.barcodeValue).toUpperCase()
        : d.barcodeValue.toUpperCase();

      const outcome = await withRlsTransaction(user, async (tx) => {
        const [manifest] = await tx.select().from(dispatchManifests).where(eq(dispatchManifests.id, manifestId)).limit(1);
        if (!manifest) return { error: 'Manifest not found.' as const, code: 404 };

        const [item] = await tx
          .select()
          .from(dispatchManifestItems)
          .where(
            and(
              eq(dispatchManifestItems.manifestId, manifest.id),
              eq(dispatchManifestItems.barcodeValue, cleanBarcode),
            ),
          )
          .limit(1);
        if (!item) {
          return {
            error: `Specimen ${cleanBarcode} does NOT belong to manifest ${manifest.manifestNumber}. Mismatch blocked.`,
            code: 409 as const,
          };
        }

        const [updatedItem] = await tx
          .update(dispatchManifestItems)
          .set({
            receiveStatus: d.receiveStatus,
            receivedTempC: typeof d.receivedTempC === 'number' ? d.receivedTempC.toFixed(2) : null,
            conditionNotes: d.conditionNotes || null,
            scannedByUid: user.uid,
            scannedByName: user.displayName,
            scannedAt: new Date(),
          })
          .where(eq(dispatchManifestItems.id, item.id))
          .returning();

        await tx
          .update(specimens)
          .set({ status: d.receiveStatus, updatedAt: new Date() })
          .where(eq(specimens.id, item.specimenId));

        await appendCustody(tx, {
          user,
          specimenId: item.specimenId,
          barcodeValue: cleanBarcode,
          branchId: manifest.destinationLabId,
          eventType: d.receiveStatus === 'RECEIVED' ? 'RECEIVED' : 'ALERT_RAISED',
          locationName: manifest.destinationLabId,
          temperatureC: d.receivedTempC ?? null,
          manifestNumber: manifest.manifestNumber,
          notes: d.conditionNotes || `Receiving scan marked ${d.receiveStatus}.`,
        });

        if (d.receiveStatus === 'MISSING' || d.receiveStatus === 'DAMAGED') {
          await tx.insert(specimenAlerts).values({
            organizationId: user.organizationId,
            branchId: manifest.destinationLabId,
            specimenId: item.specimenId,
            manifestId: manifest.id,
            alertType: d.receiveStatus,
            severity: 'CRITICAL',
            message: `${d.receiveStatus} sample ${cleanBarcode} on manifest ${manifest.manifestNumber}. ${d.conditionNotes || ''}`.trim(),
            status: 'OPEN',
            createdByUid: user.uid,
            createdByName: user.displayName,
          });
        }

        const allItems = await tx
          .select()
          .from(dispatchManifestItems)
          .where(eq(dispatchManifestItems.manifestId, manifest.id));
        const pendingCount = allItems.filter((x) => x.receiveStatus === 'PENDING').length;
        const alertCount = allItems.filter(
          (x) => x.receiveStatus === 'MISSING' || x.receiveStatus === 'DAMAGED',
        ).length;
        const nextStatus =
          pendingCount === 0
            ? alertCount > 0
              ? 'CLOSED_WITH_ALERT'
              : 'RECEIVED'
            : 'PARTIALLY_RECEIVED';

        const [updatedManifest] = await tx
          .update(dispatchManifests)
          .set({
            status: nextStatus,
            currentLocation: `Received at ${manifest.destinationLabId}`,
            receivedByUid: pendingCount === 0 ? user.uid : manifest.receivedByUid,
            receivedByName: pendingCount === 0 ? user.displayName : manifest.receivedByName,
            receivedAt: pendingCount === 0 ? new Date() : manifest.receivedAt,
            updatedAt: new Date(),
          })
          .where(eq(dispatchManifests.id, manifest.id))
          .returning();

        return { item: updatedItem, manifest: updatedManifest };
      });

      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }

      res.json({ ok: true, ...outcome });
    } catch (err) {
      handleErr(res, err, 'Failed to confirm specimen receiving.');
    }
  },
);

// ---------------------------------------------------------------------------
// 10. MISSING / DAMAGED / EXCURSION / ESCALATION ALERTS
// ---------------------------------------------------------------------------
specimensRouter.post(
  '/specimens/alerts/:id/resolve',
  requireAuth,
  requireRoles([...LAB_OPS_ROLES]),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ resolutionNote: z.string().trim().min(3).max(300) }).safeParse(req.body);
    if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
      res.status(400).json({ ok: false, error: 'Resolution note is required.' });
      return;
    }
    try {
      const user = req.dbUser!;
      const [updated] = await withRlsTransaction(user, async (tx) => {
        return tx
          .update(specimenAlerts)
          .set({
            status: 'RESOLVED',
            resolutionNote: parsed.data.resolutionNote,
            resolvedByUid: user.uid,
            resolvedByName: user.displayName,
            resolvedAt: new Date(),
          })
          .where(eq(specimenAlerts.id, id))
          .returning();
      });
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Alert not found.' });
        return;
      }
      await writeAuditLog({
        user,
        branchId: updated.branchId,
        action: 'SPECIMEN_ALERT_RESOLVED',
        entityType: 'SpecimenAlert',
        entityId: String(updated.id),
        summary: `Resolved ${updated.alertType} alert: ${parsed.data.resolutionNote}`,
        ipAddress: req.ip,
      });
      res.json({ ok: true, alert: updated });
    } catch (err) {
      handleErr(res, err, 'Failed to resolve alert.');
    }
  },
);
