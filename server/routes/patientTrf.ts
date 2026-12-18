import crypto from 'node:crypto';
import express, { Router } from 'express';
import { and, desc, eq, gt, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import {
  branches,
  discountApprovals,
  doctorQrTokens,
  doctors,
  favoriteTests,
  healthPackages,
  invoices,
  patientDocuments,
  patients,
  payments,
  testCatalog,
  testCategories,
  testSubcategories,
  trfItems,
  trfs,
} from '../../src/db/schema.ts';
import {
  requireAuth,
  requirePermission,
  requireRoles,
  withRlsTransaction,
  writeAuditLog,
  type AuthRequest,
} from '../../src/middleware/auth.ts';
import { hasPermission } from '../../src/lib/permissions.ts';
import {
  ALLOWED_DOC_MIMES,
  DOC_CATEGORIES,
  MAX_DOCUMENT_BYTES,
  computeInvoiceLedger,
  formatCodeWithDate,
  formatUniquePatientId,
  normalizePhoneDigits,
  resolveInitialPaymentStatus,
  roundInr,
  sanitizeUploadFileName,
  scoreDuplicatePatient,
  verifyFileMagicBytes,
  type Phase03PaymentMode,
  type Phase03PaymentStatus,
} from '../../src/lib/trfLogic.ts';

export const patientTrfRouter = Router();

const APPROVER_ROLES = ['SUPER_ADMIN', 'CENTRAL_ADMIN', 'ACCOUNTS'] as const;
const INTAKE_ROLES = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'RECEPTION',
  'COLLECTION_CENTRE',
  'FRANCHISE_OWNER',
  'ACCOUNTS',
  'PHLEBOTOMIST',
  'DOCTOR',
] as const;
const PATIENT_TRF_READ_ROLES = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'RECEPTION',
  'COLLECTION_CENTRE',
  'FRANCHISE_OWNER',
  'ACCOUNTS',
  'PHLEBOTOMIST',
  'SAMPLE_ACCESSION',
  'LAB_TECHNICIAN',
  'PATHOLOGIST',
  'CONSULTING_PATHOLOGIST',
  'QUALITY_MANAGER',
  'COMPLIANCE',
  'DOCTOR',
] as const;

function num(v: string | number | null | undefined): number {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function handleError(
  res: express.Response,
  err: unknown,
  fallback: string,
): void {
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  const pgCode = e?.code || e?.cause?.code;
  if (pgCode === '23505') {
    res.status(409).json({ ok: false, error: 'A record with this unique identifier already exists.' });
    return;
  }
  if (pgCode === '23503') {
    res.status(400).json({ ok: false, error: 'Referenced parent record was not found.' });
    return;
  }
  console.error(fallback, e?.message || err);
  res.status(500).json({ ok: false, error: fallback });
}

function canApproveFinancials(role: string): boolean {
  return (APPROVER_ROLES as readonly string[]).includes(role);
}

// Recompute and persist authoritative invoice + TRF financial ledger inside transaction
async function recomputeInvoiceInsideTx(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  invoiceId: number,
) {
  const invRows = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  const inv = invRows[0];
  if (!inv) return null;

  const approvedDiscounts = await tx
    .select({ requestedAmountInr: discountApprovals.requestedAmountInr })
    .from(discountApprovals)
    .where(and(eq(discountApprovals.invoiceId, invoiceId), eq(discountApprovals.status, 'APPROVED')));

  const extraFromApprovals = approvedDiscounts.reduce(
    (sum, d) => roundInr(sum + num(d.requestedAmountInr)),
    0,
  );
  const effectiveExtra = Math.max(num(inv.extraDiscountInr), extraFromApprovals);

  const payRows = await tx
    .select({ amountInr: payments.amountInr, status: payments.status })
    .from(payments)
    .where(eq(payments.invoiceId, invoiceId));

  const ledger = computeInvoiceLedger({
    grossMrpInr: num(inv.grossMrpInr),
    offerDiscountInr: num(inv.offerDiscountInr),
    approvedExtraDiscountInr: effectiveExtra,
    payments: payRows.map((p) => ({
      amountInr: num(p.amountInr),
      status: p.status as Phase03PaymentStatus,
    })),
  });

  const [updatedInv] = await tx
    .update(invoices)
    .set({
      extraDiscountInr: ledger.extraDiscountInr.toFixed(2),
      netPayableInr: ledger.netPayableInr.toFixed(2),
      paidInr: ledger.paidInr.toFixed(2),
      pendingInr: ledger.pendingInr.toFixed(2),
      dueAmountInr: ledger.dueAmountInr.toFixed(2),
      settlementStatus: ledger.settlementStatus,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId))
    .returning();

  await tx
    .update(trfs)
    .set({
      extraDiscountInr: ledger.extraDiscountInr.toFixed(2),
      netPayableInr: ledger.netPayableInr.toFixed(2),
      billingStatus: ledger.settlementStatus,
      updatedAt: new Date(),
    })
    .where(eq(trfs.id, inv.trfId));

  return updatedInv;
}

/**
 * Webhook helper called strictly by HMAC-SHA256 verified /api/payments/webhook in server.ts.
 * Never exposed directly to browser clients.
 */
export async function settleGatewayPaymentByWebhook(params: {
  gatewayOrderId: string;
  referenceNo: string;
  amountInr?: number;
}): Promise<{ matched: boolean; receiptNumber?: string; invoiceNumber?: string }> {
  return db.transaction(async (tx) => {
    const payRows = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.gatewayOrderId, params.gatewayOrderId),
          eq(payments.paymentMode, 'GATEWAY'),
        ),
      )
      .limit(1);

    const pay = payRows[0];
    if (!pay) return { matched: false };

    if (pay.status !== 'VERIFIED') {
      if (typeof params.amountInr === 'number' && Math.abs(params.amountInr - num(pay.amountInr)) > 0.01) {
        return { matched: false };
      }
      await tx
        .update(payments)
        .set({
          status: 'VERIFIED',
          gatewayVerified: true,
          referenceNo: params.referenceNo.slice(0, 80),
          verifiedByUid: 'WEBHOOK_HMAC',
          verifiedByName: 'Payment Gateway (HMAC Verified)',
          verifiedAt: new Date(),
        })
        .where(eq(payments.id, pay.id));
    }

    const updatedInv = await recomputeInvoiceInsideTx(tx, pay.invoiceId);
    return {
      matched: true,
      receiptNumber: pay.receiptNumber,
      invoiceNumber: updatedInv?.invoiceNumber,
    };
  });
}

// ---------------------------------------------------------------------------
// 1. BOOTSTRAP FOR FAST REGISTRATION UI
// ---------------------------------------------------------------------------
patientTrfRouter.get('/trf/bootstrap', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const data = await withRlsTransaction(user, async (tx) => {
      const [cats, subcats, tests, pkgs, branchRows, docRows, qrRows, favRows] = await Promise.all([
        tx.select().from(testCategories).where(and(eq(testCategories.organizationId, user.organizationId), eq(testCategories.active, true))).orderBy(testCategories.sortOrder, testCategories.name),
        tx.select().from(testSubcategories).where(and(eq(testSubcategories.organizationId, user.organizationId), eq(testSubcategories.active, true))).orderBy(testSubcategories.sortOrder, testSubcategories.name),
        tx.select().from(testCatalog).where(and(eq(testCatalog.organizationId, user.organizationId), eq(testCatalog.active, true))).orderBy(testCatalog.name),
        tx.select().from(healthPackages).where(and(eq(healthPackages.organizationId, user.organizationId), eq(healthPackages.active, true))).orderBy(healthPackages.name),
        tx.select().from(branches).where(eq(branches.status, 'ACTIVE')).orderBy(branches.name),
        tx.select({
          id: doctors.id,
          fullName: doctors.fullName,
          qualification: doctors.qualification,
          specialty: doctors.specialty,
          clinicName: doctors.clinicName,
          primaryBranchId: doctors.primaryBranchId,
          qrTrfToken: doctors.qrTrfToken,
          verified: doctors.verified,
        }).from(doctors).where(eq(doctors.status, 'ACTIVE')).orderBy(doctors.fullName),
        tx.select().from(doctorQrTokens).where(eq(doctorQrTokens.active, true)).orderBy(desc(doctorQrTokens.createdAt)),
        tx.select({ testCode: favoriteTests.testCode }).from(favoriteTests).where(and(eq(favoriteTests.organizationId, user.organizationId), eq(favoriteTests.userUid, user.uid))),
      ]);

      return {
        categories: cats,
        subcategories: subcats,
        tests,
        packages: pkgs,
        branches: branchRows,
        doctors: docRows,
        doctorQrTokens: qrRows,
        favoriteTestCodes: favRows.map((f) => f.testCode),
      };
    });

    res.json({ ok: true, ...data });
  } catch (err) {
    handleError(res, err, 'Failed to load TRF registration bootstrap data.');
  }
});

// ---------------------------------------------------------------------------
// 2. FAVOURITE TESTS TOGGLE
// ---------------------------------------------------------------------------
patientTrfRouter.post('/trf/favorites/toggle', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z.object({ testCode: z.string().trim().toUpperCase().min(2).max(32) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid testCode is required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const { testCode } = parsed.data;
    const existing = await db
      .select()
      .from(favoriteTests)
      .where(
        and(
          eq(favoriteTests.organizationId, user.organizationId),
          eq(favoriteTests.userUid, user.uid),
          eq(favoriteTests.testCode, testCode),
        ),
      )
      .limit(1);

    if (existing[0]) {
      await db.delete(favoriteTests).where(eq(favoriteTests.id, existing[0].id));
      res.json({ ok: true, testCode, favorited: false });
      return;
    }

    await db.insert(favoriteTests).values({
      organizationId: user.organizationId,
      userUid: user.uid,
      testCode,
    });
    res.json({ ok: true, testCode, favorited: true });
  } catch (err) {
    handleError(res, err, 'Failed to toggle favourite test.');
  }
});

// ---------------------------------------------------------------------------
// 3. DOCTOR QR-BASED TRF LOOKUP & GENERATION
// ---------------------------------------------------------------------------
patientTrfRouter.get('/trf/doctor-qr/:token', requireAuth, async (req: AuthRequest, res) => {
  const token = String(req.params.token || '').trim().toUpperCase().slice(0, 64);
  if (token.length < 4) {
    res.status(400).json({ ok: false, error: 'Enter a valid Doctor QR token.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const result = await withRlsTransaction(user, async (tx) => {
      const qrRows = await tx
        .select()
        .from(doctorQrTokens)
        .where(and(eq(doctorQrTokens.token, token), eq(doctorQrTokens.active, true)))
        .limit(1);

      const qr = qrRows[0];
      if (qr) {
        if (qr.expiresAt && qr.expiresAt < new Date()) return { expired: true as const };
        const [doc] = await tx
          .select({
            id: doctors.id,
            fullName: doctors.fullName,
            qualification: doctors.qualification,
            clinicName: doctors.clinicName,
            primaryBranchId: doctors.primaryBranchId,
            qrTrfToken: doctors.qrTrfToken,
          })
          .from(doctors)
          .where(eq(doctors.id, qr.doctorId))
          .limit(1);
        if (!doc) return null;
        return {
          token: qr.token,
          label: qr.label,
          doctor: doc,
          defaultBranchId: qr.defaultBranchId || doc.primaryBranchId,
          suggestedTestCodes: qr.suggestedTestCodes ?? [],
        };
      }

      // Fallback: match doctor's base qrTrfToken directly
      const [doc] = await tx
        .select({
          id: doctors.id,
          fullName: doctors.fullName,
          qualification: doctors.qualification,
          clinicName: doctors.clinicName,
          primaryBranchId: doctors.primaryBranchId,
          qrTrfToken: doctors.qrTrfToken,
        })
        .from(doctors)
        .where(eq(doctors.qrTrfToken, token))
        .limit(1);
      if (!doc) return null;
      return {
        token: doc.qrTrfToken,
        label: `${doc.fullName} — Clinic TRF QR`,
        doctor: doc,
        defaultBranchId: doc.primaryBranchId,
        suggestedTestCodes: [] as string[],
      };
    });

    if (!result) {
      res.status(404).json({ ok: false, error: `Doctor QR token '${token}' not found.` });
      return;
    }
    if ('expired' in result) {
      res.status(410).json({ ok: false, error: 'Doctor QR token has expired.' });
      return;
    }
    res.json({ ok: true, qr: result });
  } catch (err) {
    handleError(res, err, 'Failed to resolve Doctor QR token.');
  }
});

const CreateDoctorQrSchema = z.object({
  doctorId: z.number().int().positive(),
  defaultBranchId: z.string().min(2).max(64).optional().nullable(),
  suggestedTestCodes: z.array(z.string().trim().toUpperCase().min(2).max(32)).max(25).default([]),
  label: z.string().trim().min(2).max(120).default('Clinic Standard TRF QR'),
});

patientTrfRouter.post(
  '/trf/doctor-qr',
  requireAuth,
  requireRoles([...INTAKE_ROLES]),
  async (req: AuthRequest, res) => {
    const parsed = CreateDoctorQrSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid QR request.' });
      return;
    }
    try {
      const user = req.dbUser!;
      const token = `QR-DOC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const [created] = await withRlsTransaction(user, async (tx) => {
        return tx
          .insert(doctorQrTokens)
          .values({
            organizationId: user.organizationId,
            doctorId: parsed.data.doctorId,
            token,
            defaultBranchId: parsed.data.defaultBranchId || user.primaryBranchId,
            suggestedTestCodes: parsed.data.suggestedTestCodes,
            label: parsed.data.label,
            active: true,
            createdByUid: user.uid,
          })
          .returning();
      });

      await writeAuditLog({
        user,
        branchId: created.defaultBranchId || user.primaryBranchId,
        action: 'DOCTOR_QR_CREATED',
        entityType: 'DoctorQrToken',
        entityId: created.token,
        summary: `Issued Doctor QR TRF token ${created.token} for doctor #${created.doctorId}.`,
        ipAddress: req.ip,
      });

      res.status(201).json({ ok: true, qr: created });
    } catch (err) {
      handleError(res, err, 'Failed to generate Doctor QR token.');
    }
  },
);

// ---------------------------------------------------------------------------
// 4. PATIENTS, UNIQUE PATIENT ID, DUPLICATE DETECTION & VISIT HISTORY
// ---------------------------------------------------------------------------
const PatientCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(20),
  ageYears: z.number().int().min(0).max(125),
  gender: z.enum(['M', 'F', 'O']),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  email: z.string().trim().email().max(140).optional().nullable(),
  address: z.string().trim().max(260).optional().nullable(),
  city: z.string().trim().max(80).optional().nullable(),
  stateCode: z.string().trim().max(10).optional().nullable(),
  pincode: z.string().trim().regex(/^\d{6}$/).optional().nullable(),
  abhaId: z.string().trim().max(32).optional().nullable(),
  primaryBranchId: z.string().trim().min(2).max(64).optional(),
  dpdpConsentAccepted: z.literal(true, { message: 'DPDP consent is required.' }),
});

patientTrfRouter.get('/patients', requireAuth, requireRoles([...PATIENT_TRF_READ_ROLES]), async (req: AuthRequest, res) => {
  const q = String(req.query.q || '').trim();
  const qDigits = normalizePhoneDigits(q);
  try {
    const user = req.dbUser!;
    const rows = await withRlsTransaction(user, async (tx) => {
      if (!q) {
        return tx.select().from(patients).orderBy(desc(patients.createdAt)).limit(100);
      }
      const conditions = [
        ilike(patients.fullName, `%${q}%`),
        ilike(patients.patientId, `%${q}%`),
      ];
      if (qDigits.length >= 4) {
        conditions.push(ilike(patients.phoneDigits, `%${qDigits}%`));
      }
      return tx
        .select()
        .from(patients)
        .where(or(...conditions))
        .orderBy(desc(patients.createdAt))
        .limit(50);
    });
    res.json({ ok: true, patients: rows });
  } catch (err) {
    handleError(res, err, 'Failed to search patients.');
  }
});

patientTrfRouter.get('/patients/duplicates', requireAuth, requireRoles([...PATIENT_TRF_READ_ROLES]), async (req: AuthRequest, res) => {
  const fullName = String(req.query.fullName || '').trim();
  const phone = String(req.query.phone || '').trim();
  const dob = req.query.dob ? String(req.query.dob).trim() : null;
  const ageYears = req.query.ageYears !== undefined ? Number(req.query.ageYears) : undefined;
  const phoneDigits = normalizePhoneDigits(phone);

  if (phoneDigits.length < 7 && fullName.length < 3) {
    res.json({ ok: true, matches: [] });
    return;
  }

  try {
    const user = req.dbUser!;
    const candidates = await withRlsTransaction(user, async (tx) => {
      const conds = [];
      if (phoneDigits.length >= 7) conds.push(eq(patients.phoneDigits, phoneDigits));
      if (fullName.length >= 3) conds.push(ilike(patients.fullName, `%${fullName.split(/\s+/)[0]}%`));
      if (dob && /^\d{4}-\d{2}-\d{2}$/.test(dob)) conds.push(eq(patients.dob, dob));
      if (conds.length === 0) return [];
      return tx.select().from(patients).where(or(...conds)).limit(30);
    });

    const matches = candidates
      .map((c) =>
        scoreDuplicatePatient(
          { fullName, phone, dob, ageYears: Number.isFinite(ageYears) ? ageYears : undefined },
          {
            id: c.id,
            patientId: c.patientId,
            fullName: c.fullName,
            phone: c.phone,
            phoneDigits: c.phoneDigits,
            ageYears: c.ageYears,
            gender: c.gender,
            dob: c.dob,
          },
        ),
      )
      .filter((m): m is NonNullable<typeof m> => m !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    res.json({ ok: true, matches });
  } catch (err) {
    handleError(res, err, 'Failed to check duplicate patients.');
  }
});

patientTrfRouter.post(
  '/patients',
  requireAuth,
  requireRoles([...INTAKE_ROLES]),
  async (req: AuthRequest, res) => {
    const parsed = PatientCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid patient details.' });
      return;
    }
    try {
      const user = req.dbUser!;
      const d = parsed.data;
      const phoneDigits = normalizePhoneDigits(d.phone);
      const branchId = d.primaryBranchId || user.primaryBranchId;

      const created = await withRlsTransaction(user, async (tx) => {
        const tempId = `TMP-${crypto.randomBytes(6).toString('hex')}`;
        const [inserted] = await tx
          .insert(patients)
          .values({
            patientId: tempId,
            organizationId: user.organizationId,
            primaryBranchId: branchId,
            fullName: d.fullName,
            phone: d.phone,
            phoneDigits,
            ageYears: d.ageYears,
            gender: d.gender,
            dob: d.dob || null,
            email: d.email || null,
            address: d.address || null,
            city: d.city || null,
            stateCode: d.stateCode || null,
            pincode: d.pincode || null,
            abhaId: d.abhaId || null,
            dpdpConsentAccepted: true,
            createdByUid: user.uid,
          })
          .returning();

        const finalPatientId = formatUniquePatientId(inserted.id);
        const [updated] = await tx
          .update(patients)
          .set({ patientId: finalPatientId })
          .where(eq(patients.id, inserted.id))
          .returning();
        return updated;
      });

      await writeAuditLog({
        user,
        branchId,
        action: 'PATIENT_REGISTERED',
        entityType: 'Patient',
        entityId: created.patientId,
        summary: `Registered patient ${created.fullName} (${created.patientId}).`,
        ipAddress: req.ip,
      });

      res.status(201).json({ ok: true, patient: created });
    } catch (err) {
      handleError(res, err, 'Failed to register patient.');
    }
  },
);

patientTrfRouter.get('/patients/:id/history', requireAuth, requireRoles([...PATIENT_TRF_READ_ROLES]), async (req: AuthRequest, res) => {
  const patientRecordId = Number(req.params.id);
  if (!Number.isInteger(patientRecordId) || patientRecordId <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid patient ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const result = await withRlsTransaction(user, async (tx) => {
      const [patient] = await tx
        .select()
        .from(patients)
        .where(eq(patients.id, patientRecordId))
        .limit(1);
      if (!patient) return null;

      const [orderRows, invoiceRows, docRows] = await Promise.all([
        tx.select().from(trfs).where(eq(trfs.patientRecordId, patientRecordId)).orderBy(desc(trfs.createdAt)),
        tx.select().from(invoices).where(eq(invoices.patientRecordId, patientRecordId)).orderBy(desc(invoices.createdAt)),
        tx
          .select({
            id: patientDocuments.id,
            trfId: patientDocuments.trfId,
            docCategory: patientDocuments.docCategory,
            fileName: patientDocuments.fileName,
            mimeType: patientDocuments.mimeType,
            fileSizeBytes: patientDocuments.fileSizeBytes,
            notes: patientDocuments.notes,
            uploadedByName: patientDocuments.uploadedByName,
            createdAt: patientDocuments.createdAt,
          })
          .from(patientDocuments)
          .where(eq(patientDocuments.patientRecordId, patientRecordId))
          .orderBy(desc(patientDocuments.createdAt)),
      ]);

      const orderIds = orderRows.map((o) => o.id);
      const items =
        orderIds.length > 0
          ? await tx.select().from(trfItems).where(inArray(trfItems.trfId, orderIds))
          : [];
      const invIds = invoiceRows.map((i) => i.id);
      const payRows =
        invIds.length > 0
          ? await tx.select().from(payments).where(inArray(payments.invoiceId, invIds)).orderBy(desc(payments.createdAt))
          : [];

      const totalDue = invoiceRows.reduce((s, i) => roundInr(s + num(i.dueAmountInr)), 0);
      const totalPaid = invoiceRows.reduce((s, i) => roundInr(s + num(i.paidInr)), 0);

      return {
        patient,
        summary: {
          visitCount: orderRows.length,
          totalPaidInr: totalPaid,
          totalDueInr: totalDue,
          documentCount: docRows.length,
        },
        visits: orderRows.map((o) => ({
          ...o,
          items: items.filter((it) => it.trfId === o.id),
          invoice: invoiceRows.find((inv) => inv.trfId === o.id) || null,
          payments: payRows.filter((p) => p.trfId === o.id),
          documents: docRows.filter((d) => d.trfId === o.id),
        })),
        documents: docRows,
      };
    });

    if (!result) {
      res.status(404).json({ ok: false, error: 'Patient not found or outside authorized branch.' });
      return;
    }
    res.json({ ok: true, ...result });
  } catch (err) {
    handleError(res, err, 'Failed to load patient visit history.');
  }
});

// ---------------------------------------------------------------------------
// 5. PRIVATE PATIENT DOCUMENTS (Rx, USG, CT, MRI, Previous Report, Payment Proof)
//    Stored privately in PostgreSQL bytea, magic-byte verified, served with auth & RLS.
// ---------------------------------------------------------------------------
const UploadDocSchema = z.object({
  patientRecordId: z.number().int().positive(),
  trfId: z.number().int().positive().optional().nullable(),
  docCategory: z.enum(DOC_CATEGORIES),
  fileName: z.string().trim().min(1).max(160),
  mimeType: z.enum(ALLOWED_DOC_MIMES),
  contentBase64: z.string().min(16).max(Math.ceil((MAX_DOCUMENT_BYTES * 4) / 3) + 64),
  notes: z.string().trim().max(300).optional().nullable(),
});

patientTrfRouter.post(
  '/patients/documents',
  requireAuth,
  requireRoles([...INTAKE_ROLES]),
  express.json({ limit: '7mb' }),
  async (req: AuthRequest, res) => {
    const parsed = UploadDocSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid document payload.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const d = parsed.data;
      const base64Clean = d.contentBase64.includes(',')
        ? d.contentBase64.split(',').pop() || ''
        : d.contentBase64;
      const buffer = Buffer.from(base64Clean, 'base64');

      if (buffer.length === 0 || buffer.length > MAX_DOCUMENT_BYTES) {
        res.status(400).json({
          ok: false,
          error: `Document size must be between 1 byte and ${MAX_DOCUMENT_BYTES / (1024 * 1024)} MB.`,
        });
        return;
      }

      if (!verifyFileMagicBytes(buffer, d.mimeType)) {
        res.status(400).json({
          ok: false,
          error: 'File content does not match the declared PDF/JPEG/PNG/WEBP format.',
        });
        return;
      }

      const safeName = sanitizeUploadFileName(d.fileName);
      const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');

      const doc = await withRlsTransaction(user, async (tx) => {
        const [pat] = await tx
          .select({ id: patients.id, primaryBranchId: patients.primaryBranchId })
          .from(patients)
          .where(eq(patients.id, d.patientRecordId))
          .limit(1);
        if (!pat) return { error: 'Patient not found or unauthorized.' as const };

        if (d.trfId) {
          const [ord] = await tx
            .select({ id: trfs.id, patientRecordId: trfs.patientRecordId })
            .from(trfs)
            .where(eq(trfs.id, d.trfId))
            .limit(1);
          if (!ord || ord.patientRecordId !== pat.id) {
            return { error: 'Order does not belong to this patient.' as const };
          }
        }

        const [saved] = await tx
          .insert(patientDocuments)
          .values({
            organizationId: user.organizationId,
            branchId: pat.primaryBranchId,
            patientRecordId: pat.id,
            trfId: d.trfId ?? null,
            docCategory: d.docCategory,
            fileName: safeName,
            mimeType: d.mimeType,
            fileSizeBytes: buffer.length,
            sha256Hash,
            contentBytes: buffer,
            notes: d.notes || null,
            uploadedByUid: user.uid,
            uploadedByName: user.displayName,
          })
          .returning({
            id: patientDocuments.id,
            patientRecordId: patientDocuments.patientRecordId,
            trfId: patientDocuments.trfId,
            docCategory: patientDocuments.docCategory,
            fileName: patientDocuments.fileName,
            mimeType: patientDocuments.mimeType,
            fileSizeBytes: patientDocuments.fileSizeBytes,
            sha256Hash: patientDocuments.sha256Hash,
            notes: patientDocuments.notes,
            uploadedByName: patientDocuments.uploadedByName,
            createdAt: patientDocuments.createdAt,
          });
        return { saved, branchId: pat.primaryBranchId };
      });

      if ('error' in doc) {
        res.status(400).json({ ok: false, error: doc.error });
        return;
      }

      await writeAuditLog({
        user,
        branchId: doc.branchId,
        action: 'PATIENT_DOCUMENT_UPLOADED',
        entityType: 'PatientDocument',
        entityId: String(doc.saved.id),
        summary: `Uploaded private ${doc.saved.docCategory} document (${doc.saved.fileName}) for patient #${doc.saved.patientRecordId}.`,
        metadata: { trfId: doc.saved.trfId, sha256Hash: doc.saved.sha256Hash, bytes: doc.saved.fileSizeBytes },
        ipAddress: req.ip,
      });

      res.status(201).json({ ok: true, document: doc.saved });
    } catch (err) {
      handleError(res, err, 'Failed to store private patient document.');
    }
  },
);

patientTrfRouter.get('/patients/documents/:id/download', requireAuth, requireRoles([...PATIENT_TRF_READ_ROLES]), async (req: AuthRequest, res) => {
  const docId = Number(req.params.id);
  if (!Number.isInteger(docId) || docId <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid document ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const doc = await withRlsTransaction(user, async (tx) => {
      const [row] = await tx
        .select()
        .from(patientDocuments)
        .where(eq(patientDocuments.id, docId))
        .limit(1);
      return row ?? null;
    });

    if (!doc) {
      res.status(404).json({ ok: false, error: 'Document not found or access denied.' });
      return;
    }

    await writeAuditLog({
      user,
      branchId: doc.branchId,
      action: 'PATIENT_DOCUMENT_DOWNLOADED',
      entityType: 'PatientDocument',
      entityId: String(doc.id),
      summary: `Accessed private ${doc.docCategory} document (${doc.fileName}).`,
      ipAddress: req.ip,
    });

    const safeDownloadName = sanitizeUploadFileName(doc.fileName);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(doc.contentBytes);
  } catch (err) {
    handleError(res, err, 'Failed to retrieve private document.');
  }
});

// ---------------------------------------------------------------------------
// 6. DIGITAL TRF CREATION (Atomic Patient + TRF + Items + Docs + Discount + Invoice + Payment)
// ---------------------------------------------------------------------------
const InlineDocSchema = z.object({
  docCategory: z.enum(DOC_CATEGORIES),
  fileName: z.string().trim().min(1).max(160),
  mimeType: z.enum(ALLOWED_DOC_MIMES),
  contentBase64: z.string().min(16).max(Math.ceil((MAX_DOCUMENT_BYTES * 4) / 3) + 64),
  notes: z.string().trim().max(300).optional().nullable(),
});

const CreateTrfOrderSchema = z.object({
  existingPatientId: z.number().int().positive().optional().nullable(),
  newPatient: PatientCreateSchema.optional().nullable(),
  collectionCentreId: z.string().trim().min(2).max(64),
  doctorId: z.number().int().positive().optional().nullable(),
  doctorName: z.string().trim().max(120).optional().nullable(),
  doctorQrToken: z.string().trim().max(64).optional().nullable(),
  collectionMode: z.enum(['WALK_IN', 'HOME_COLLECTION', 'B2B_PICKUP']).default('WALK_IN'),
  clinicalHistory: z.string().trim().max(1500).default(''),
  fastingStatus: z.enum(['FASTING', 'NON_FASTING', 'POST_PRANDIAL', 'NOT_SPECIFIED']).default('NOT_SPECIFIED'),
  biopsySite: z.string().trim().max(160).optional().nullable(),
  anticoagulantsNote: z.string().trim().max(260).optional().nullable(),
  priorReportRef: z.string().trim().max(80).optional().nullable(),
  testCodes: z.array(z.string().trim().toUpperCase().min(2).max(32)).max(40).default([]),
  packageIds: z.array(z.string().trim().toUpperCase().min(2).max(48)).max(15).default([]),
  extraDiscountInr: z.number().min(0).max(100000).default(0),
  extraDiscountReason: z.string().trim().max(240).optional().nullable(),
  dpdpConsentAccepted: z.literal(true, { message: 'DPDP privacy consent is mandatory.' }),
  initialPayment: z
    .object({
      mode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'GATEWAY']),
      amountInr: z.number().positive().max(1000000),
      referenceNo: z.string().trim().max(80).optional().nullable(),
      cashConfirmedInDrawer: z.boolean().optional().default(false),
      notes: z.string().trim().max(240).optional().nullable(),
    })
    .optional()
    .nullable(),
  documents: z.array(InlineDocSchema).max(6).default([]),
});

patientTrfRouter.post(
  '/trf/orders',
  requireAuth,
  requireRoles([...INTAKE_ROLES]),
  express.json({ limit: '16mb' }),
  async (req: AuthRequest, res) => {
    const parsed = CreateTrfOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid TRF registration payload.' });
      return;
    }

    const d = parsed.data;
    if (!d.existingPatientId && !d.newPatient) {
      res.status(400).json({ ok: false, error: 'Select an existing patient or enter new patient details.' });
      return;
    }
    if (d.testCodes.length === 0 && d.packageIds.length === 0) {
      res.status(400).json({ ok: false, error: 'Select at least one test or health package.' });
      return;
    }

    // Validate inline documents before opening DB transaction
    const preparedDocs: Array<{
      docCategory: (typeof DOC_CATEGORIES)[number];
      fileName: string;
      mimeType: (typeof ALLOWED_DOC_MIMES)[number];
      buffer: Buffer;
      sha256Hash: string;
      notes: string | null;
    }> = [];

    for (const rawDoc of d.documents) {
      const cleanB64 = rawDoc.contentBase64.includes(',')
        ? rawDoc.contentBase64.split(',').pop() || ''
        : rawDoc.contentBase64;
      const buf = Buffer.from(cleanB64, 'base64');
      if (buf.length === 0 || buf.length > MAX_DOCUMENT_BYTES) {
        res.status(400).json({ ok: false, error: `Document ${rawDoc.fileName} exceeds 4 MB limit.` });
        return;
      }
      if (!verifyFileMagicBytes(buf, rawDoc.mimeType)) {
        res.status(400).json({
          ok: false,
          error: `Document ${rawDoc.fileName} content does not match declared ${rawDoc.mimeType} format.`,
        });
        return;
      }
      preparedDocs.push({
        docCategory: rawDoc.docCategory,
        fileName: sanitizeUploadFileName(rawDoc.fileName),
        mimeType: rawDoc.mimeType,
        buffer: buf,
        sha256Hash: crypto.createHash('sha256').update(buf).digest('hex'),
        notes: rawDoc.notes || null,
      });
    }

    try {
      const user = req.dbUser!;
      const branchId = d.collectionCentreId || user.primaryBranchId;

      const outcome = await withRlsTransaction(user, async (tx) => {
        // 1. Resolve or create patient
        let pat;
        if (d.existingPatientId) {
          const rows = await tx.select().from(patients).where(eq(patients.id, d.existingPatientId)).limit(1);
          pat = rows[0];
          if (!pat) return { error: 'Selected patient was not found or is outside your branch scope.' as const };
        } else if (d.newPatient) {
          const np = d.newPatient;
          const [inserted] = await tx
            .insert(patients)
            .values({
              patientId: `TMP-${crypto.randomBytes(6).toString('hex')}`,
              organizationId: user.organizationId,
              primaryBranchId: branchId,
              fullName: np.fullName,
              phone: np.phone,
              phoneDigits: normalizePhoneDigits(np.phone),
              ageYears: np.ageYears,
              gender: np.gender,
              dob: np.dob || null,
              email: np.email || null,
              address: np.address || null,
              city: np.city || null,
              stateCode: np.stateCode || null,
              pincode: np.pincode || null,
              abhaId: np.abhaId || null,
              dpdpConsentAccepted: true,
              createdByUid: user.uid,
            })
            .returning();
          const finalId = formatUniquePatientId(inserted.id);
          const [updated] = await tx
            .update(patients)
            .set({ patientId: finalId })
            .where(eq(patients.id, inserted.id))
            .returning();
          pat = updated;
        }
        if (!pat) return { error: 'Could not resolve patient.' as const };

        // 2. Authoritative server-side pricing lookup (never trust client amounts)
        const uniqueTestCodes = Array.from(new Set(d.testCodes));
        const uniquePkgIds = Array.from(new Set(d.packageIds));

        const [testRows, pkgRows] = await Promise.all([
          uniqueTestCodes.length > 0
            ? tx.select().from(testCatalog).where(and(inArray(testCatalog.testCode, uniqueTestCodes), eq(testCatalog.active, true)))
            : Promise.resolve([]),
          uniquePkgIds.length > 0
            ? tx.select().from(healthPackages).where(and(inArray(healthPackages.id, uniquePkgIds), eq(healthPackages.active, true)))
            : Promise.resolve([]),
        ]);

        if (testRows.length === 0 && pkgRows.length === 0) {
          return { error: 'None of the selected tests or health packages are active.' as const };
        }

        const grossMrpInr = roundInr(
          testRows.reduce((s, t) => s + num(t.mrpInr), 0) +
            pkgRows.reduce((s, p) => s + num(p.mrpInr), 0),
        );
        const totalOfferPriceInr = roundInr(
          testRows.reduce((s, t) => s + num(t.offerPriceInr), 0) +
            pkgRows.reduce((s, p) => s + num(p.offerPriceInr), 0),
        );
        const offerDiscountInr = roundInr(Math.max(0, grossMrpInr - totalOfferPriceInr));

        // Extra discount governance: only APPROVER_ROLES can auto-approve; others create PENDING request
        const requestedExtra = roundInr(Math.min(totalOfferPriceInr, Math.max(0, d.extraDiscountInr)));
        const autoApproveDiscount = requestedExtra > 0 && canApproveFinancials(user.role);
        const appliedExtraDiscountInr = autoApproveDiscount ? requestedExtra : 0;

        // Resolve doctor name snapshot if doctorId supplied
        let resolvedDoctorName = d.doctorName || null;
        if (d.doctorId) {
          const [docRow] = await tx
            .select({ fullName: doctors.fullName })
            .from(doctors)
            .where(eq(doctors.id, d.doctorId))
            .limit(1);
          if (docRow) resolvedDoctorName = docRow.fullName;
        }

        const orderNumber = formatCodeWithDate('ALP');
        const netPayableInitial = roundInr(Math.max(0, grossMrpInr - offerDiscountInr - appliedExtraDiscountInr));

        // 3. Create Digital TRF
        const [trf] = await tx
          .insert(trfs)
          .values({
            orderNumber,
            organizationId: user.organizationId,
            patientRecordId: pat.id,
            patientUidCode: pat.patientId,
            branchId,
            collectionCentreId: d.collectionCentreId,
            doctorId: d.doctorId ?? null,
            doctorName: resolvedDoctorName,
            doctorQrToken: d.doctorQrToken ? d.doctorQrToken.toUpperCase() : null,
            collectionMode: d.collectionMode,
            clinicalHistory: d.clinicalHistory,
            fastingStatus: d.fastingStatus,
            biopsySite: d.biopsySite || null,
            anticoagulantsNote: d.anticoagulantsNote || null,
            priorReportRef: d.priorReportRef || null,
            status: 'REGISTERED',
            billingStatus: 'UNPAID',
            grossMrpInr: grossMrpInr.toFixed(2),
            offerDiscountInr: offerDiscountInr.toFixed(2),
            extraDiscountInr: appliedExtraDiscountInr.toFixed(2),
            netPayableInr: netPayableInitial.toFixed(2),
            dpdpConsentAccepted: true,
            createdByUid: user.uid,
            createdByName: user.displayName,
          })
          .returning();

        // 4. Insert TRF line items
        const lineItemsToInsert = [
          ...testRows.map((t) => ({
            trfId: trf.id,
            itemType: 'TEST' as const,
            testCode: t.testCode,
            packageId: null,
            itemName: t.name,
            mrpInr: num(t.mrpInr).toFixed(2),
            offerPriceInr: num(t.offerPriceInr).toFixed(2),
            performingLabId: t.defaultPerformingLabId,
            issuingLabId: t.defaultIssuingLabId,
            tatHours: t.tatHours,
            sampleType: t.sampleType,
            containerType: t.containerType,
          })),
          ...pkgRows.map((p) => ({
            trfId: trf.id,
            itemType: 'PACKAGE' as const,
            testCode: null,
            packageId: p.id,
            itemName: p.name,
            mrpInr: num(p.mrpInr).toFixed(2),
            offerPriceInr: num(p.offerPriceInr).toFixed(2),
            performingLabId: branchId,
            issuingLabId: branchId,
            tatHours: 24,
            sampleType: 'Multiple (Package)',
            containerType: 'Package Kit',
          })),
        ];

        const insertedItems = await tx.insert(trfItems).values(lineItemsToInsert).returning();

        // 5. Link private patient documents directly to this patient & TRF order
        const savedDocs = [];
        for (const docItem of preparedDocs) {
          const [savedDoc] = await tx
            .insert(patientDocuments)
            .values({
              organizationId: user.organizationId,
              branchId,
              patientRecordId: pat.id,
              trfId: trf.id,
              docCategory: docItem.docCategory,
              fileName: docItem.fileName,
              mimeType: docItem.mimeType,
              fileSizeBytes: docItem.buffer.length,
              sha256Hash: docItem.sha256Hash,
              contentBytes: docItem.buffer,
              notes: docItem.notes,
              uploadedByUid: user.uid,
              uploadedByName: user.displayName,
            })
            .returning({
              id: patientDocuments.id,
              docCategory: patientDocuments.docCategory,
              fileName: patientDocuments.fileName,
              mimeType: patientDocuments.mimeType,
              fileSizeBytes: patientDocuments.fileSizeBytes,
              createdAt: patientDocuments.createdAt,
            });
          savedDocs.push(savedDoc);
        }

        // 6. Generate Invoice
        const invoiceNumber = formatCodeWithDate('INV');
        const [invoice] = await tx
          .insert(invoices)
          .values({
            invoiceNumber,
            organizationId: user.organizationId,
            branchId,
            trfId: trf.id,
            patientRecordId: pat.id,
            grossMrpInr: grossMrpInr.toFixed(2),
            offerDiscountInr: offerDiscountInr.toFixed(2),
            extraDiscountInr: appliedExtraDiscountInr.toFixed(2),
            netPayableInr: netPayableInitial.toFixed(2),
            paidInr: '0.00',
            pendingInr: '0.00',
            dueAmountInr: netPayableInitial.toFixed(2),
            settlementStatus: netPayableInitial === 0 ? 'PAID' : 'UNPAID',
            createdByUid: user.uid,
          })
          .returning();

        // 7. Create Discount Approval Record if extra discount requested
        let discountApproval = null;
        if (requestedExtra > 0) {
          const [da] = await tx
            .insert(discountApprovals)
            .values({
              organizationId: user.organizationId,
              branchId,
              trfId: trf.id,
              invoiceId: invoice.id,
              requestedAmountInr: requestedExtra.toFixed(2),
              reason: (d.extraDiscountReason || 'Concession requested at registration').slice(0, 240),
              status: autoApproveDiscount ? 'APPROVED' : 'PENDING',
              requestedByUid: user.uid,
              requestedByName: user.displayName,
              decidedByUid: autoApproveDiscount ? user.uid : null,
              decidedByName: autoApproveDiscount ? user.displayName : null,
              decisionNote: autoApproveDiscount ? 'Auto-approved by authorized role' : null,
              decidedAt: autoApproveDiscount ? new Date() : null,
            })
            .returning();
          discountApproval = da;
        }

        // 8. Record Optional Initial Payment (NEVER mark unverified payment PAID!)
        let paymentRecord = null;
        if (d.initialPayment && d.initialPayment.amountInr > 0) {
          const mode = d.initialPayment.mode as Phase03PaymentMode;
          const amount = roundInr(Math.min(netPayableInitial, d.initialPayment.amountInr));
          const initialStatus = resolveInitialPaymentStatus(
            mode,
            Boolean(d.initialPayment.cashConfirmedInDrawer),
            hasPermission(user, 'billing:manage'),
          );
          const gatewayOrderId =
            mode === 'GATEWAY'
              ? `ORD-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
              : null;

          if (amount > 0) {
            const [pay] = await tx
              .insert(payments)
              .values({
                receiptNumber: formatCodeWithDate('RCP'),
                organizationId: user.organizationId,
                branchId,
                invoiceId: invoice.id,
                trfId: trf.id,
                amountInr: amount.toFixed(2),
                paymentMode: mode,
                status: initialStatus,
                referenceNo: d.initialPayment.referenceNo || null,
                gatewayOrderId,
                gatewayVerified: false,
                notes: d.initialPayment.notes || null,
                collectedByUid: user.uid,
                collectedByName: user.displayName,
                verifiedByUid: initialStatus === 'VERIFIED' ? user.uid : null,
                verifiedByName: initialStatus === 'VERIFIED' ? user.displayName : null,
                verifiedAt: initialStatus === 'VERIFIED' ? new Date() : null,
              })
              .returning();
            paymentRecord = pay;
          }
        }

        const finalInvoice = await recomputeInvoiceInsideTx(tx, invoice.id);
        return {
          patient: pat,
          trf: { ...trf, billingStatus: finalInvoice?.settlementStatus || trf.billingStatus },
          items: insertedItems,
          documents: savedDocs,
          invoice: finalInvoice || invoice,
          discountApproval,
          payment: paymentRecord,
        };
      });

      if ('error' in outcome) {
        res.status(400).json({ ok: false, error: outcome.error });
        return;
      }

      await writeAuditLog({
        user,
        branchId,
        action: 'TRF_REGISTERED',
        entityType: 'TrfOrder',
        entityId: outcome.trf.orderNumber,
        summary: `Registered Digital TRF ${outcome.trf.orderNumber} for ${outcome.patient.patientId}, Invoice ${outcome.invoice.invoiceNumber} (Net ₹${outcome.invoice.netPayableInr}, Paid ₹${outcome.invoice.paidInr}, Pending ₹${outcome.invoice.pendingInr}).`,
        metadata: {
          patientId: outcome.patient.patientId,
          invoiceNumber: outcome.invoice.invoiceNumber,
          itemCount: outcome.items.length,
          docCount: outcome.documents.length,
          discountStatus: outcome.discountApproval?.status ?? null,
          paymentStatus: outcome.payment?.status ?? null,
        },
        ipAddress: req.ip,
      });

      res.status(201).json({ ok: true, ...outcome });
    } catch (err) {
      handleError(res, err, 'Failed to register Digital TRF order.');
    }
  },
);

// ---------------------------------------------------------------------------
// 7. LIST & VIEW TRF ORDERS
// ---------------------------------------------------------------------------
patientTrfRouter.get('/trf/orders', requireAuth, requireRoles([...PATIENT_TRF_READ_ROLES]), async (req: AuthRequest, res) => {
  const q = String(req.query.q || '').trim();
  try {
    const user = req.dbUser!;
    const result = await withRlsTransaction(user, async (tx) => {
      const orderRows = q
        ? await tx
            .select()
            .from(trfs)
            .where(or(ilike(trfs.orderNumber, `%${q}%`), ilike(trfs.patientUidCode, `%${q}%`), ilike(trfs.doctorName, `%${q}%`)))
            .orderBy(desc(trfs.createdAt))
            .limit(100)
        : await tx.select().from(trfs).orderBy(desc(trfs.createdAt)).limit(100);

      if (orderRows.length === 0) return [];
      const orderIds = orderRows.map((o) => o.id);
      const patientIds = Array.from(new Set(orderRows.map((o) => o.patientRecordId)));

      const [patRows, itemRows, invRows, docRows, discRows] = await Promise.all([
        tx.select({ id: patients.id, patientId: patients.patientId, fullName: patients.fullName, phone: patients.phone, ageYears: patients.ageYears, gender: patients.gender }).from(patients).where(inArray(patients.id, patientIds)),
        tx.select().from(trfItems).where(inArray(trfItems.trfId, orderIds)),
        tx.select().from(invoices).where(inArray(invoices.trfId, orderIds)),
        tx.select({ id: patientDocuments.id, trfId: patientDocuments.trfId, docCategory: patientDocuments.docCategory, fileName: patientDocuments.fileName, mimeType: patientDocuments.mimeType, fileSizeBytes: patientDocuments.fileSizeBytes, createdAt: patientDocuments.createdAt }).from(patientDocuments).where(inArray(patientDocuments.trfId, orderIds)),
        tx.select().from(discountApprovals).where(inArray(discountApprovals.trfId, orderIds)),
      ]);

      return orderRows.map((o) => ({
        ...o,
        patient: patRows.find((p) => p.id === o.patientRecordId) || null,
        items: itemRows.filter((i) => i.trfId === o.id),
        invoice: invRows.find((inv) => inv.trfId === o.id) || null,
        documents: docRows.filter((doc) => doc.trfId === o.id),
        discountApprovals: discRows.filter((da) => da.trfId === o.id),
      }));
    });

    res.json({ ok: true, orders: result });
  } catch (err) {
    handleError(res, err, 'Failed to load TRF orders.');
  }
});

// ---------------------------------------------------------------------------
// 8. DISCOUNT APPROVAL WORKFLOW
// ---------------------------------------------------------------------------
patientTrfRouter.get('/trf/discounts', requireAuth, requireRoles([...APPROVER_ROLES, 'FRANCHISE_OWNER', 'RECEPTION', 'COLLECTION_CENTRE']), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const rows = await withRlsTransaction(user, async (tx) => {
      const approvals = await tx.select().from(discountApprovals).orderBy(desc(discountApprovals.createdAt)).limit(100);
      if (approvals.length === 0) return [];
      const invIds = Array.from(new Set(approvals.map((a) => a.invoiceId)));
      const invRows = await tx.select().from(invoices).where(inArray(invoices.id, invIds));
      const trfIds = Array.from(new Set(approvals.map((a) => a.trfId)));
      const trfRows = await tx.select({ id: trfs.id, orderNumber: trfs.orderNumber, patientUidCode: trfs.patientUidCode }).from(trfs).where(inArray(trfs.id, trfIds));

      return approvals.map((a) => ({
        ...a,
        invoiceNumber: invRows.find((i) => i.id === a.invoiceId)?.invoiceNumber || null,
        orderNumber: trfRows.find((t) => t.id === a.trfId)?.orderNumber || null,
        patientUidCode: trfRows.find((t) => t.id === a.trfId)?.patientUidCode || null,
      }));
    });
    res.json({ ok: true, approvals: rows });
  } catch (err) {
    handleError(res, err, 'Failed to load discount approval queue.');
  }
});

const DecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  decisionNote: z.string().trim().max(240).optional().default(''),
});

patientTrfRouter.post(
  '/trf/discounts/:id/decision',
  requireAuth,
  requireRoles([...APPROVER_ROLES]),
  async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ ok: false, error: 'Invalid discount approval ID.' });
      return;
    }
    const parsed = DecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Valid decision (APPROVED or REJECTED) is required.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const outcome = await withRlsTransaction(user, async (tx) => {
        const [da] = await tx.select().from(discountApprovals).where(eq(discountApprovals.id, id)).limit(1);
        if (!da) return { error: 'Discount request not found.' as const, code: 404 };
        if (da.status !== 'PENDING') {
          return { error: `Discount request is already ${da.status}.` as const, code: 409 };
        }

        const [updatedDa] = await tx
          .update(discountApprovals)
          .set({
            status: parsed.data.decision,
            decidedByUid: user.uid,
            decidedByName: user.displayName,
            decisionNote: parsed.data.decisionNote || null,
            decidedAt: new Date(),
          })
          .where(eq(discountApprovals.id, id))
          .returning();

        const updatedInv = await recomputeInvoiceInsideTx(tx, da.invoiceId);
        return { approval: updatedDa, invoice: updatedInv };
      });

      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }

      await writeAuditLog({
        user,
        branchId: outcome.approval.branchId,
        action: `DISCOUNT_${parsed.data.decision}`,
        entityType: 'DiscountApproval',
        entityId: String(outcome.approval.id),
        summary: `${parsed.data.decision} extra discount of ₹${outcome.approval.requestedAmountInr} on invoice #${outcome.approval.invoiceId}.`,
        ipAddress: req.ip,
      });

      res.json({ ok: true, ...outcome });
    } catch (err) {
      handleError(res, err, 'Failed to process discount decision.');
    }
  },
);

// ---------------------------------------------------------------------------
// 9. INVOICES, DUES, PARTIAL/FULL PAYMENTS & STRICT VERIFICATION GUARD
// ---------------------------------------------------------------------------
patientTrfRouter.get('/trf/invoices', requireAuth, requireRoles([...APPROVER_ROLES, 'FRANCHISE_OWNER', 'RECEPTION', 'COLLECTION_CENTRE', 'COMPLIANCE']), async (req: AuthRequest, res) => {
  const statusFilter = String(req.query.status || '').trim().toUpperCase();
  const duesOnly = req.query.duesOnly === 'true';

  try {
    const user = req.dbUser!;
    const rows = await withRlsTransaction(user, async (tx) => {
      const conds = [];
      if (statusFilter && ['UNPAID', 'PENDING_VERIFICATION', 'PARTIAL', 'PAID', 'REFUNDED'].includes(statusFilter)) {
        conds.push(eq(invoices.settlementStatus, statusFilter));
      }
      if (duesOnly) {
        conds.push(gt(invoices.dueAmountInr, '0.00'));
      }

      const invRows =
        conds.length > 0
          ? await tx.select().from(invoices).where(and(...conds)).orderBy(desc(invoices.createdAt)).limit(150)
          : await tx.select().from(invoices).orderBy(desc(invoices.createdAt)).limit(150);

      if (invRows.length === 0) return [];
      const invIds = invRows.map((i) => i.id);
      const trfIds = invRows.map((i) => i.trfId);
      const patIds = Array.from(new Set(invRows.map((i) => i.patientRecordId)));

      const [payRows, trfRows, patRows] = await Promise.all([
        tx.select().from(payments).where(inArray(payments.invoiceId, invIds)).orderBy(desc(payments.createdAt)),
        tx.select({ id: trfs.id, orderNumber: trfs.orderNumber, doctorName: trfs.doctorName }).from(trfs).where(inArray(trfs.id, trfIds)),
        tx.select({ id: patients.id, patientId: patients.patientId, fullName: patients.fullName, phone: patients.phone }).from(patients).where(inArray(patients.id, patIds)),
      ]);

      return invRows.map((inv) => {
        const ageDays = Math.max(
          0,
          Math.floor((Date.now() - new Date(inv.createdAt).getTime()) / (24 * 60 * 60 * 1000)),
        );
        return {
          ...inv,
          agingDays: ageDays,
          orderNumber: trfRows.find((t) => t.id === inv.trfId)?.orderNumber || null,
          doctorName: trfRows.find((t) => t.id === inv.trfId)?.doctorName || null,
          patient: patRows.find((p) => p.id === inv.patientRecordId) || null,
          payments: payRows.filter((p) => p.invoiceId === inv.id),
        };
      });
    });

    const summary = {
      totalInvoices: rows.length,
      totalNetBilledInr: roundInr(rows.reduce((s, r) => s + num(r.netPayableInr), 0)),
      totalVerifiedPaidInr: roundInr(rows.reduce((s, r) => s + num(r.paidInr), 0)),
      totalPendingVerificationInr: roundInr(rows.reduce((s, r) => s + num(r.pendingInr), 0)),
      totalDueInr: roundInr(rows.reduce((s, r) => s + num(r.dueAmountInr), 0)),
    };

    res.json({ ok: true, summary, invoices: rows });
  } catch (err) {
    handleError(res, err, 'Failed to load invoices.');
  }
});

patientTrfRouter.get('/trf/dues', requireAuth, requireRoles([...APPROVER_ROLES, 'FRANCHISE_OWNER', 'RECEPTION', 'COLLECTION_CENTRE', 'COMPLIANCE']), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const rows = await withRlsTransaction(user, async (tx) => {
      const invRows = await tx
        .select()
        .from(invoices)
        .where(gt(invoices.dueAmountInr, '0.00'))
        .orderBy(desc(invoices.createdAt))
        .limit(150);
      if (invRows.length === 0) return [];
      const patIds = Array.from(new Set(invRows.map((i) => i.patientRecordId)));
      const trfIds = invRows.map((i) => i.trfId);
      const [patRows, trfRows] = await Promise.all([
        tx.select({ id: patients.id, patientId: patients.patientId, fullName: patients.fullName, phone: patients.phone }).from(patients).where(inArray(patients.id, patIds)),
        tx.select({ id: trfs.id, orderNumber: trfs.orderNumber }).from(trfs).where(inArray(trfs.id, trfIds)),
      ]);
      return invRows.map((inv) => ({
        ...inv,
        agingDays: Math.max(0, Math.floor((Date.now() - new Date(inv.createdAt).getTime()) / (24 * 60 * 60 * 1000))),
        orderNumber: trfRows.find((t) => t.id === inv.trfId)?.orderNumber || null,
        patient: patRows.find((p) => p.id === inv.patientRecordId) || null,
      }));
    });
    res.json({
      ok: true,
      totalDueInr: roundInr(rows.reduce((s, r) => s + num(r.dueAmountInr), 0)),
      dues: rows,
    });
  } catch (err) {
    handleError(res, err, 'Failed to load due amounts.');
  }
});

const RecordPaymentSchema = z.object({
  paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'GATEWAY']),
  amountInr: z.number().positive().max(1000000),
  referenceNo: z.string().trim().max(80).optional().nullable(),
  cashConfirmedInDrawer: z.boolean().optional().default(false),
  proofDocumentId: z.number().int().positive().optional().nullable(),
  notes: z.string().trim().max(240).optional().nullable(),
});

patientTrfRouter.post(
  '/trf/invoices/:id/payments',
  requireAuth,
  requirePermission('billing:manage'),
  async (req: AuthRequest, res) => {
    const invoiceId = Number(req.params.id);
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
      res.status(400).json({ ok: false, error: 'Invalid invoice ID.' });
      return;
    }
    const parsed = RecordPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid payment payload.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const d = parsed.data;
      const outcome = await withRlsTransaction(user, async (tx) => {
        const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
        if (!inv) return { error: 'Invoice not found or outside authorized branch.' as const, code: 404 };

        const due = num(inv.dueAmountInr);
        if (due <= 0) return { error: 'Invoice has no remaining balance due.' as const, code: 400 };
        if (roundInr(d.amountInr) > roundInr(due)) {
          return { error: `Payment amount ₹${d.amountInr} exceeds current due balance ₹${due}.` as const, code: 400 };
        }

        // STRICT RULE: Unverified UPI/Bank/Gateway payments NEVER auto-settle as PAID.
        const initialStatus = resolveInitialPaymentStatus(
          d.paymentMode as Phase03PaymentMode,
          Boolean(d.cashConfirmedInDrawer),
          hasPermission(user, 'billing:manage'),
        );

        const gatewayOrderId =
          d.paymentMode === 'GATEWAY'
            ? `ORD-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
            : null;

        const [pay] = await tx
          .insert(payments)
          .values({
            receiptNumber: formatCodeWithDate('RCP'),
            organizationId: user.organizationId,
            branchId: inv.branchId,
            invoiceId: inv.id,
            trfId: inv.trfId,
            amountInr: roundInr(d.amountInr).toFixed(2),
            paymentMode: d.paymentMode,
            status: initialStatus,
            referenceNo: d.referenceNo || null,
            gatewayOrderId,
            gatewayVerified: false,
            proofDocumentId: d.proofDocumentId ?? null,
            notes: d.notes || null,
            collectedByUid: user.uid,
            collectedByName: user.displayName,
            verifiedByUid: initialStatus === 'VERIFIED' ? user.uid : null,
            verifiedByName: initialStatus === 'VERIFIED' ? user.displayName : null,
            verifiedAt: initialStatus === 'VERIFIED' ? new Date() : null,
          })
          .returning();

        const updatedInv = await recomputeInvoiceInsideTx(tx, inv.id);
        return { payment: pay, invoice: updatedInv };
      });

      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }

      await writeAuditLog({
        user,
        branchId: outcome.payment.branchId,
        action: outcome.payment.status === 'VERIFIED' ? 'PAYMENT_VERIFIED_CASH' : 'PAYMENT_RECORDED_PENDING',
        entityType: 'Payment',
        entityId: outcome.payment.receiptNumber,
        summary: `Recorded ${outcome.payment.paymentMode} payment ₹${outcome.payment.amountInr} (${outcome.payment.status}) for invoice #${outcome.payment.invoiceId}.`,
        ipAddress: req.ip,
      });

      res.status(201).json({
        ok: true,
        ...outcome,
        gatewayConfigured:
          outcome.payment.paymentMode === 'GATEWAY'
            ? Boolean(process.env.PAYMENT_GATEWAY_KEY_ID && process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET)
            : undefined,
      });
    } catch (err) {
      handleError(res, err, 'Failed to record payment.');
    }
  },
);

const VerifyPaymentSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  referenceNo: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().max(240).optional().nullable(),
});

patientTrfRouter.post(
  '/trf/payments/:id/verify',
  requireAuth,
  requireRoles([...APPROVER_ROLES]),
  async (req: AuthRequest, res) => {
    const payId = Number(req.params.id);
    if (!Number.isInteger(payId) || payId <= 0) {
      res.status(400).json({ ok: false, error: 'Invalid payment ID.' });
      return;
    }
    const parsed = VerifyPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Valid verification decision is required.' });
      return;
    }

    try {
      const user = req.dbUser!;
      const d = parsed.data;

      const outcome = await withRlsTransaction(user, async (tx) => {
        const [pay] = await tx.select().from(payments).where(eq(payments.id, payId)).limit(1);
        if (!pay) return { error: 'Payment record not found.' as const, code: 404 };
        if (pay.status !== 'PENDING_VERIFICATION') {
          return { error: `Payment is already ${pay.status}.` as const, code: 409 };
        }
        if (d.decision === 'VERIFIED' && pay.paymentMode !== 'CASH') {
          const ref = (d.referenceNo || pay.referenceNo || '').trim();
          if (ref.length < 4) {
            return {
              error: 'A valid bank UTR / transaction reference (min 4 chars) is required to verify non-cash payments.' as const,
              code: 400,
            };
          }
        }

        const [updatedPay] = await tx
          .update(payments)
          .set({
            status: d.decision,
            referenceNo: d.referenceNo ? d.referenceNo.trim() : pay.referenceNo,
            notes: d.notes || pay.notes,
            verifiedByUid: user.uid,
            verifiedByName: user.displayName,
            verifiedAt: new Date(),
          })
          .where(eq(payments.id, payId))
          .returning();

        const updatedInv = await recomputeInvoiceInsideTx(tx, pay.invoiceId);
        return { payment: updatedPay, invoice: updatedInv };
      });

      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ ok: false, error: outcome.error });
        return;
      }

      await writeAuditLog({
        user,
        branchId: outcome.payment.branchId,
        action: `PAYMENT_${d.decision}`,
        entityType: 'Payment',
        entityId: outcome.payment.receiptNumber,
        summary: `Accounts marked payment ${outcome.payment.receiptNumber} (₹${outcome.payment.amountInr}, ${outcome.payment.paymentMode}) as ${d.decision}.`,
        metadata: { referenceNo: outcome.payment.referenceNo },
        ipAddress: req.ip,
      });

      res.json({ ok: true, ...outcome });
    } catch (err) {
      handleError(res, err, 'Failed to verify payment.');
    }
  },
);

patientTrfRouter.post(
  '/trf/invoices/:id/emergency-override',
  requireAuth,
  requireRoles(['SUPER_ADMIN', 'CENTRAL_ADMIN', 'ACCOUNTS', 'PATHOLOGIST']),
  async (req: AuthRequest, res) => {
    const invoiceId = Number(req.params.id);
    const parsed = z.object({ reason: z.string().trim().min(5).max(240) }).safeParse(req.body);
    if (!Number.isInteger(invoiceId) || invoiceId <= 0 || !parsed.success) {
      res.status(400).json({ ok: false, error: 'Valid invoice ID and override reason are required.' });
      return;
    }
    try {
      const user = req.dbUser!;
      const updated = await withRlsTransaction(user, async (tx) => {
        const [inv] = await tx
          .update(invoices)
          .set({
            emergencyOverride: true,
            emergencyOverrideReason: parsed.data.reason,
            updatedAt: new Date(),
          })
          .where(eq(invoices.id, invoiceId))
          .returning();
        return inv ?? null;
      });
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Invoice not found.' });
        return;
      }
      await writeAuditLog({
        user,
        branchId: updated.branchId,
        action: 'EMERGENCY_RELEASE_OVERRIDE',
        entityType: 'Invoice',
        entityId: updated.invoiceNumber,
        summary: `Activated emergency report-release override on ${updated.invoiceNumber}: ${parsed.data.reason}`,
        ipAddress: req.ip,
      });
      res.json({ ok: true, invoice: updated });
    } catch (err) {
      handleError(res, err, 'Failed to apply emergency override.');
    }
  },
);
