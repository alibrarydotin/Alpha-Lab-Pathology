import crypto from 'node:crypto';
import express, { Router } from 'express';
import { and, desc, eq, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import {
  bankAccounts,
  branches,
  cashRegisterEntries,
  cashRegisters,
  creditNotes,
  financialClearanceRules,
  franchiseSettlements,
  franchises,
  invoices,
  lisCases,
  lisResultVersions,
  notificationLogs,
  organizations,
  patients,
  payments,
  refundsReversals,
  reportAccessTokens,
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
import { computeInvoiceLedger, formatCodeWithDate } from '../../src/lib/trfLogic.ts';
import {
  buildInvoicePdfBuffer,
  classifyDueAgingBucket,
  computeFranchiseSettlement,
  evaluateExpiringAccessToken,
  evaluateFinancialClearance,
  type ClearanceMode,
} from '../../src/lib/financeCommsLogic.ts';
import type { UserRole } from '../../src/types/domain.ts';

export const financeCommsRouter = Router();

const FINANCE_READ_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'ACCOUNTS',
  'FRANCHISE_OWNER',
  'RECEPTION',
  'COLLECTION_CENTRE',
  'COMPLIANCE',
];

const FINANCE_ADMIN_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'ACCOUNTS',
];

const COMMS_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'ACCOUNTS',
  'RECEPTION',
  'COLLECTION_CENTRE',
  'LAB_TECHNICIAN',
  'PATHOLOGIST',
  'CONSULTING_PATHOLOGIST',
  'DOCTOR',
];

function sha256Hex(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function getProviderReadiness() {
  return {
    paymentGatewayConfigured: Boolean(process.env.PAYMENT_GATEWAY_KEY_ID && process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET),
    smsConfigured: Boolean(process.env.SMS_PROVIDER_URL && process.env.SMS_API_KEY),
    whatsappConfigured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
    emailConfigured: Boolean(process.env.EMAIL_PROVIDER_URL && process.env.EMAIL_API_KEY),
  };
}

function handleErr(res: express.Response, err: unknown, fallback: string) {
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  const pgCode = e?.code || e?.cause?.code;
  if (pgCode === '23505') {
    res.status(409).json({ ok: false, error: 'Duplicate financial record or date register already exists.' });
    return;
  }
  if (pgCode === '23503') {
    res.status(400).json({ ok: false, error: 'Referenced branch, invoice, or case was not found.' });
    return;
  }
  console.error(fallback, e?.message || err);
  res.status(500).json({ ok: false, error: fallback });
}

async function recomputeInvoiceBalances(
  tx: Parameters<Parameters<typeof withRlsTransaction>[1]>[0],
  invoiceId: number,
) {
  const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  if (!inv) return null;

  const invPayments = await tx.select().from(payments).where(eq(payments.invoiceId, invoiceId));
  const invCredits = await tx.select().from(creditNotes).where(and(eq(creditNotes.invoiceId, invoiceId), eq(creditNotes.status, 'ISSUED')));
  const invRefunds = await tx.select().from(refundsReversals).where(and(eq(refundsReversals.invoiceId, invoiceId), or(eq(refundsReversals.status, 'APPROVED'), eq(refundsReversals.status, 'PROCESSED'))));

  const creditTotal = invCredits.reduce((s, c) => s + Number(c.amountInr), 0);
  const refundTotal = invRefunds.reduce((s, r) => s + Number(r.amountInr), 0);

  const ledger = computeInvoiceLedger({
    grossMrpInr: Number(inv.grossMrpInr),
    offerDiscountInr: Number(inv.offerDiscountInr),
    approvedExtraDiscountInr: Number(inv.extraDiscountInr) + creditTotal,
    payments: invPayments.map((p) => ({
      amountInr: Number(p.amountInr),
      status: p.status as 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED' | 'REFUNDED',
    })),
  });

  const paidClamped = Math.max(0, Number((ledger.paidInr - refundTotal).toFixed(2)));
  const dueClamped = Math.max(0, Number((ledger.netPayableInr - paidClamped).toFixed(2)));
  let finalStatus = ledger.settlementStatus;
  if (refundTotal > 0 && paidClamped === 0) {
    finalStatus = 'REFUNDED';
  } else if (paidClamped >= ledger.netPayableInr && ledger.netPayableInr > 0) {
    finalStatus = 'PAID';
  } else if (paidClamped > 0 && dueClamped > 0) {
    finalStatus = 'PARTIAL';
  } else if (ledger.pendingInr > 0) {
    finalStatus = 'PENDING_VERIFICATION';
  } else if (ledger.netPayableInr === 0) {
    finalStatus = 'PAID';
  } else {
    finalStatus = 'UNPAID';
  }

  const [updated] = await tx
    .update(invoices)
    .set({
      netPayableInr: ledger.netPayableInr.toFixed(2),
      paidInr: paidClamped.toFixed(2),
      pendingInr: ledger.pendingInr.toFixed(2),
      dueAmountInr: dueClamped.toFixed(2),
      settlementStatus: finalStatus,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId))
    .returning();

  await tx
    .update(trfs)
    .set({ billingStatus: finalStatus, updatedAt: new Date() })
    .where(eq(trfs.id, inv.trfId));

  return updated;
}

async function resolveBranchClearanceRule(
  tx: Parameters<Parameters<typeof withRlsTransaction>[1]>[0],
  orgId: number,
  branchId: string,
) {
  const rules = await tx
    .select()
    .from(financialClearanceRules)
    .where(and(eq(financialClearanceRules.organizationId, orgId), or(eq(financialClearanceRules.branchId, branchId), eq(financialClearanceRules.branchId, 'DEFAULT'))));
  const specific = rules.find((r) => r.branchId === branchId && r.active);
  const fallback = rules.find((r) => r.branchId === 'DEFAULT' && r.active);
  const chosen = specific || fallback;
  return {
    mode: (chosen?.mode || 'FULL_PAYMENT') as ClearanceMode,
    minPaidPercent: chosen?.minPaidPercent ?? 100,
    allowB2bCredit: chosen?.allowB2bCredit ?? true,
    requireManagerOverride: chosen?.requireManagerOverride ?? true,
    ruleName: chosen?.ruleName || 'Default Full Payment Clearance',
  };
}

// ---------------------------------------------------------------------------
// 1. FINANCE BOOTSTRAP (Dashboards, Ledgers, Branch Summary, Monthly P&L)
// ---------------------------------------------------------------------------
financeCommsRouter.get('/finance/bootstrap', requireAuth, requireRoles(FINANCE_READ_ROLES), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const data = await withRlsTransaction(user, async (tx) => {
      const invRows = await tx
        .select({
          id: invoices.id,
          invoiceNumber: invoices.invoiceNumber,
          trfId: invoices.trfId,
          orderNumber: trfs.orderNumber,
          branchId: invoices.branchId,
          patientName: patients.fullName,
          patientUidCode: patients.patientId,
          grossMrpInr: invoices.grossMrpInr,
          offerDiscountInr: invoices.offerDiscountInr,
          extraDiscountInr: invoices.extraDiscountInr,
          netPayableInr: invoices.netPayableInr,
          paidInr: invoices.paidInr,
          pendingInr: invoices.pendingInr,
          dueAmountInr: invoices.dueAmountInr,
          settlementStatus: invoices.settlementStatus,
          emergencyOverride: invoices.emergencyOverride,
          createdAt: invoices.createdAt,
        })
        .from(invoices)
        .innerJoin(patients, eq(invoices.patientRecordId, patients.id))
        .innerJoin(trfs, eq(invoices.trfId, trfs.id))
        .orderBy(desc(invoices.createdAt))
        .limit(250);

      const invoicesWithAging = invRows.map((i) => ({
        ...i,
        agingBucket: Number(i.dueAmountInr) > 0 ? classifyDueAgingBucket(i.createdAt) : 'CLEARED',
      }));

      // Branch-wise summary + Monthly statements
      const branchSummaryMap = new Map<string, { branchId: string; billed: number; verifiedPaid: number; pending: number; due: number; invoicesCount: number }>();
      const monthlyMap = new Map<string, { month: string; grossMrp: number; discounts: number; netBilled: number; verifiedCollected: number; due: number; invoicesCount: number }>();

      for (const inv of invRows) {
        const bs = branchSummaryMap.get(inv.branchId) || { branchId: inv.branchId, billed: 0, verifiedPaid: 0, pending: 0, due: 0, invoicesCount: 0 };
        bs.billed += Number(inv.netPayableInr);
        bs.verifiedPaid += Number(inv.paidInr);
        bs.pending += Number(inv.pendingInr);
        bs.due += Number(inv.dueAmountInr);
        bs.invoicesCount += 1;
        branchSummaryMap.set(inv.branchId, bs);

        const month = new Date(inv.createdAt).toISOString().slice(0, 7);
        const ms = monthlyMap.get(month) || { month, grossMrp: 0, discounts: 0, netBilled: 0, verifiedCollected: 0, due: 0, invoicesCount: 0 };
        ms.grossMrp += Number(inv.grossMrpInr);
        ms.discounts += Number(inv.offerDiscountInr) + Number(inv.extraDiscountInr);
        ms.netBilled += Number(inv.netPayableInr);
        ms.verifiedCollected += Number(inv.paidInr);
        ms.due += Number(inv.dueAmountInr);
        ms.invoicesCount += 1;
        monthlyMap.set(month, ms);
      }

      const payRows = await tx
        .select()
        .from(payments)
        .orderBy(desc(payments.createdAt))
        .limit(200);

      const accounts = await tx.select().from(bankAccounts).orderBy(desc(bankAccounts.isPrimary), desc(bankAccounts.id));
      const registers = await tx.select().from(cashRegisters).orderBy(desc(cashRegisters.registerDate)).limit(30);
      const regEntries = await tx.select().from(cashRegisterEntries).orderBy(desc(cashRegisterEntries.createdAt)).limit(100);
      const refunds = await tx.select().from(refundsReversals).orderBy(desc(refundsReversals.createdAt)).limit(100);
      const credits = await tx.select().from(creditNotes).orderBy(desc(creditNotes.createdAt)).limit(100);
      const settlements = await tx.select().from(franchiseSettlements).orderBy(desc(franchiseSettlements.createdAt)).limit(60);
      const clearanceRules = await tx.select().from(financialClearanceRules).orderBy(financialClearanceRules.branchId);
      const branchList = await tx.select({ id: branches.id, name: branches.name, branchCode: branches.branchCode, isFranchise: branches.isFranchise }).from(branches);
      const franchiseList = await tx.select({ id: franchises.id, code: franchises.code, applicantName: franchises.applicantName, branchId: franchises.branchId, royaltyPercent: franchises.royaltyPercent }).from(franchises);

      return {
        invoices: invoicesWithAging,
        payments: payRows,
        bankAccounts: accounts,
        cashRegisters: registers,
        cashRegisterEntries: regEntries,
        refunds,
        creditNotes: credits,
        franchiseSettlements: settlements,
        clearanceRules,
        branchSummary: Array.from(branchSummaryMap.values()),
        monthlyStatements: Array.from(monthlyMap.values()).sort((a, b) => b.month.localeCompare(a.month)),
        branches: branchList,
        franchises: franchiseList,
        providers: getProviderReadiness(),
      };
    });

    res.json({ ok: true, ...data });
  } catch (err) {
    handleErr(res, err, 'Failed to load finance dashboard.');
  }
});

// ---------------------------------------------------------------------------
// 2. BANK ACCOUNTS
// ---------------------------------------------------------------------------
const BankAccountSchema = z.object({
  branchId: z.string().min(2).max(40),
  accountName: z.string().min(2).max(120),
  bankName: z.string().min(2).max(120),
  accountNumberLast4: z.string().regex(/^[0-9]{4,6}$/),
  ifscCode: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/i),
  upiId: z.string().max(120).optional(),
  accountType: z.enum(['CURRENT', 'ESCROW', 'NODAL', 'COLLECTION']).default('CURRENT'),
  isPrimary: z.boolean().default(false),
});

financeCommsRouter.post('/finance/bank-accounts', requireAuth, requireRoles(FINANCE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = BankAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Provide valid bank name, IFSC code, and last 4 digits of account number.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const acc = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(bankAccounts)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          accountName: parsed.data.accountName,
          bankName: parsed.data.bankName,
          accountNumberMasked: `XXXX-XXXX-${parsed.data.accountNumberLast4}`,
          ifscCode: parsed.data.ifscCode.toUpperCase(),
          upiId: parsed.data.upiId || null,
          accountType: parsed.data.accountType,
          isPrimary: parsed.data.isPrimary,
          createdByUid: user.uid,
        })
        .returning();
      return inserted;
    });
    await writeAuditLog({ user, branchId: acc.branchId, action: 'BANK_ACCOUNT_ADDED', entityType: 'bank_account', entityId: String(acc.id), summary: `Added bank account ${acc.bankName} (${acc.accountNumberMasked}) for ${acc.branchId}.` });
    res.status(201).json({ ok: true, bankAccount: acc });
  } catch (err) {
    handleErr(res, err, 'Failed to add bank account.');
  }
});

// ---------------------------------------------------------------------------
// 3. CASH REGISTER (Open, Entries, Close w/ Variance)
// ---------------------------------------------------------------------------
const OpenRegisterSchema = z.object({
  branchId: z.string().min(2).max(40),
  registerDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  openingBalanceInr: z.number().min(0).max(5000000),
});

financeCommsRouter.post('/finance/cash-registers/open', requireAuth, requireRoles(FINANCE_READ_ROLES), async (req: AuthRequest, res) => {
  const parsed = OpenRegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid branch, date (YYYY-MM-DD), and opening balance required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const reg = await withRlsTransaction(user, async (tx) => {
      const [inserted] = await tx
        .insert(cashRegisters)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          registerDate: parsed.data.registerDate,
          openingBalanceInr: parsed.data.openingBalanceInr.toFixed(2),
          expectedClosingInr: parsed.data.openingBalanceInr.toFixed(2),
          status: 'OPEN',
          openedByUid: user.uid,
          openedByName: user.displayName,
        })
        .returning();
      return inserted;
    });
    await writeAuditLog({ user, branchId: reg.branchId, action: 'CASH_REGISTER_OPENED', entityType: 'cash_register', entityId: String(reg.id), summary: `Opened cash register for ${reg.branchId} on ${reg.registerDate} (Opening INR ${reg.openingBalanceInr}).` });
    res.status(201).json({ ok: true, register: reg });
  } catch (err) {
    handleErr(res, err, 'Failed to open cash register.');
  }
});

const RegisterEntrySchema = z.object({
  entryType: z.enum(['CASH_IN', 'CASH_OUT', 'BANK_DROP', 'REFUND_CASH', 'EXPENSE']),
  amountInr: z.number().positive().max(2000000),
  referenceNo: z.string().max(80).optional(),
  description: z.string().min(2).max(240),
});

financeCommsRouter.post('/finance/cash-registers/:id/entries', requireAuth, requireRoles(FINANCE_READ_ROLES), async (req: AuthRequest, res) => {
  const regId = Number(req.params.id);
  const parsed = RegisterEntrySchema.safeParse(req.body);
  if (!Number.isInteger(regId) || regId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid entry type, positive amount, and description are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [reg] = await tx.select().from(cashRegisters).where(eq(cashRegisters.id, regId)).limit(1);
      if (!reg) return { code: 404 as const, error: 'Cash register not found.' };
      if (reg.status === 'CLOSED') return { code: 409 as const, error: 'Closed cash register cannot accept new entries.' };

      const [entry] = await tx
        .insert(cashRegisterEntries)
        .values({
          registerId: reg.id,
          organizationId: user.organizationId,
          branchId: reg.branchId,
          entryType: parsed.data.entryType,
          amountInr: parsed.data.amountInr.toFixed(2),
          referenceNo: parsed.data.referenceNo || null,
          description: parsed.data.description,
          recordedByUid: user.uid,
          recordedByName: user.displayName,
        })
        .returning();

      const cashIn = Number(reg.cashInInr) + (parsed.data.entryType === 'CASH_IN' ? parsed.data.amountInr : 0);
      const cashOut = Number(reg.cashOutInr) + (parsed.data.entryType !== 'CASH_IN' ? parsed.data.amountInr : 0);
      const expected = Number(reg.openingBalanceInr) + cashIn - cashOut;

      const [updated] = await tx
        .update(cashRegisters)
        .set({
          cashInInr: cashIn.toFixed(2),
          cashOutInr: cashOut.toFixed(2),
          expectedClosingInr: expected.toFixed(2),
        })
        .where(eq(cashRegisters.id, reg.id))
        .returning();

      return { code: 201 as const, entry, register: updated };
    });
    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }
    res.status(201).json({ ok: true, entry: out.entry, register: out.register });
  } catch (err) {
    handleErr(res, err, 'Failed to record cash register entry.');
  }
});

const CloseRegisterSchema = z.object({
  actualClosingInr: z.number().min(0).max(5000000),
  notes: z.string().max(400).optional(),
});

financeCommsRouter.post('/finance/cash-registers/:id/close', requireAuth, requireRoles(FINANCE_READ_ROLES), async (req: AuthRequest, res) => {
  const regId = Number(req.params.id);
  const parsed = CloseRegisterSchema.safeParse(req.body);
  if (!Number.isInteger(regId) || regId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid actual closing cash count is required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [reg] = await tx.select().from(cashRegisters).where(eq(cashRegisters.id, regId)).limit(1);
      if (!reg) return null;
      const variance = Number((parsed.data.actualClosingInr - Number(reg.expectedClosingInr)).toFixed(2));
      const [updated] = await tx
        .update(cashRegisters)
        .set({
          actualClosingInr: parsed.data.actualClosingInr.toFixed(2),
          varianceInr: variance.toFixed(2),
          status: 'CLOSED',
          closedByUid: user.uid,
          closedByName: user.displayName,
          closedAt: new Date(),
          notes: parsed.data.notes || reg.notes,
        })
        .where(eq(cashRegisters.id, reg.id))
        .returning();
      return updated;
    });
    if (!out) {
      res.status(404).json({ ok: false, error: 'Cash register not found.' });
      return;
    }
    await writeAuditLog({ user, branchId: out.branchId, action: 'CASH_REGISTER_CLOSED', entityType: 'cash_register', entityId: String(out.id), summary: `Closed register ${out.registerDate}: Expected INR ${out.expectedClosingInr}, Actual INR ${out.actualClosingInr}, Variance INR ${out.varianceInr}.` });
    res.json({ ok: true, register: out });
  } catch (err) {
    handleErr(res, err, 'Failed to close cash register.');
  }
});

// ---------------------------------------------------------------------------
// 4. PAYMENT RECONCILIATION (Verify or Reject PENDING_VERIFICATION)
// ---------------------------------------------------------------------------
const ReconcileSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  referenceNo: z.string().max(100).optional(),
  notes: z.string().max(300).optional(),
});

financeCommsRouter.post('/finance/payments/:id/reconcile', requireAuth, requireRoles(FINANCE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const payId = Number(req.params.id);
  const parsed = ReconcileSchema.safeParse(req.body);
  if (!Number.isInteger(payId) || payId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid reconciliation decision (VERIFIED/REJECTED) required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [pay] = await tx.select().from(payments).where(eq(payments.id, payId)).limit(1);
      if (!pay) return null;

      const [updatedPay] = await tx
        .update(payments)
        .set({
          status: parsed.data.decision,
          referenceNo: parsed.data.referenceNo || pay.referenceNo,
          notes: parsed.data.notes || pay.notes,
          verifiedByUid: user.uid,
          verifiedByName: user.displayName,
          verifiedAt: new Date(),
        })
        .where(eq(payments.id, pay.id))
        .returning();

      const inv = await recomputeInvoiceBalances(tx, pay.invoiceId);
      return { payment: updatedPay, invoice: inv };
    });
    if (!out) {
      res.status(404).json({ ok: false, error: 'Payment not found.' });
      return;
    }
    await writeAuditLog({ user, branchId: out.payment.branchId, action: `PAYMENT_${parsed.data.decision}`, entityType: 'payment', entityId: String(out.payment.id), summary: `Payment ${out.payment.receiptNumber} (${out.payment.paymentMode} INR ${out.payment.amountInr}) marked ${parsed.data.decision}.` });
    res.json({ ok: true, ...out });
  } catch (err) {
    handleErr(res, err, 'Failed to reconcile payment.');
  }
});

// ---------------------------------------------------------------------------
// 5. REFUNDS & REVERSALS
// ---------------------------------------------------------------------------
const RefundSchema = z.object({
  invoiceId: z.number().int().positive(),
  paymentId: z.number().int().positive().optional(),
  entryKind: z.enum(['REFUND', 'REVERSAL']).default('REFUND'),
  amountInr: z.number().positive().max(1000000),
  refundMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'GATEWAY_REVERSAL']).default('BANK_TRANSFER'),
  reason: z.string().min(4).max(400),
});

financeCommsRouter.post('/finance/refunds', requireAuth, requireRoles(FINANCE_READ_ROLES), async (req: AuthRequest, res) => {
  const parsed = RefundSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid invoice, positive amount, and refund reason are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const refund = await withRlsTransaction(user, async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, parsed.data.invoiceId)).limit(1);
      if (!inv) return null;
      const refundNumber = formatCodeWithDate('RFD');
      const [inserted] = await tx
        .insert(refundsReversals)
        .values({
          refundNumber,
          organizationId: user.organizationId,
          branchId: inv.branchId,
          invoiceId: inv.id,
          paymentId: parsed.data.paymentId ?? null,
          entryKind: parsed.data.entryKind,
          amountInr: parsed.data.amountInr.toFixed(2),
          refundMode: parsed.data.refundMode,
          reason: parsed.data.reason,
          status: 'PENDING',
          requestedByUid: user.uid,
          requestedByName: user.displayName,
        })
        .returning();
      return inserted;
    });
    if (!refund) {
      res.status(404).json({ ok: false, error: 'Invoice not found.' });
      return;
    }
    await writeAuditLog({ user, branchId: refund.branchId, action: 'REFUND_REQUESTED', entityType: 'refund', entityId: String(refund.id), summary: `Requested ${refund.entryKind} ${refund.refundNumber} for INR ${refund.amountInr}.` });
    res.status(201).json({ ok: true, refund });
  } catch (err) {
    handleErr(res, err, 'Failed to request refund/reversal.');
  }
});

const RefundDecisionSchema = z.object({
  status: z.enum(['APPROVED', 'PROCESSED', 'REJECTED']),
  referenceNo: z.string().max(100).optional(),
});

financeCommsRouter.post('/finance/refunds/:id/decide', requireAuth, requireRoles(FINANCE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const refundId = Number(req.params.id);
  const parsed = RefundDecisionSchema.safeParse(req.body);
  if (!Number.isInteger(refundId) || refundId <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid refund decision.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [rf] = await tx.select().from(refundsReversals).where(eq(refundsReversals.id, refundId)).limit(1);
      if (!rf) return null;
      const [updated] = await tx
        .update(refundsReversals)
        .set({
          status: parsed.data.status,
          referenceNo: parsed.data.referenceNo || rf.referenceNo,
          decidedByUid: user.uid,
          decidedByName: user.displayName,
          decidedAt: new Date(),
        })
        .where(eq(refundsReversals.id, rf.id))
        .returning();
      const inv = await recomputeInvoiceBalances(tx, rf.invoiceId);
      return { refund: updated, invoice: inv };
    });
    if (!out) {
      res.status(404).json({ ok: false, error: 'Refund record not found.' });
      return;
    }
    await writeAuditLog({ user, branchId: out.refund.branchId, action: `REFUND_${parsed.data.status}`, entityType: 'refund', entityId: String(out.refund.id), summary: `Refund ${out.refund.refundNumber} marked ${parsed.data.status}.` });
    res.json({ ok: true, ...out });
  } catch (err) {
    handleErr(res, err, 'Failed to process refund decision.');
  }
});

// ---------------------------------------------------------------------------
// 6. CREDIT NOTES
// ---------------------------------------------------------------------------
const CreditNoteSchema = z.object({
  invoiceId: z.number().int().positive(),
  amountInr: z.number().positive().max(1000000),
  gstAmountInr: z.number().min(0).max(200000).default(0),
  reason: z.string().min(4).max(400),
});

financeCommsRouter.post('/finance/credit-notes', requireAuth, requireRoles(FINANCE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = CreditNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invoice, amount, and credit note reason are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, parsed.data.invoiceId)).limit(1);
      if (!inv) return null;
      const creditNoteNumber = formatCodeWithDate('CN');
      const [cn] = await tx
        .insert(creditNotes)
        .values({
          creditNoteNumber,
          organizationId: user.organizationId,
          branchId: inv.branchId,
          invoiceId: inv.id,
          amountInr: parsed.data.amountInr.toFixed(2),
          gstAmountInr: parsed.data.gstAmountInr.toFixed(2),
          reason: parsed.data.reason,
          status: 'ISSUED',
          issuedByUid: user.uid,
          issuedByName: user.displayName,
        })
        .returning();
      const updatedInv = await recomputeInvoiceBalances(tx, inv.id);
      return { creditNote: cn, invoice: updatedInv };
    });
    if (!out) {
      res.status(404).json({ ok: false, error: 'Invoice not found.' });
      return;
    }
    await writeAuditLog({ user, branchId: out.creditNote.branchId, action: 'CREDIT_NOTE_ISSUED', entityType: 'credit_note', entityId: String(out.creditNote.id), summary: `Issued Credit Note ${out.creditNote.creditNoteNumber} for INR ${out.creditNote.amountInr}.` });
    res.status(201).json({ ok: true, ...out });
  } catch (err) {
    handleErr(res, err, 'Failed to issue credit note.');
  }
});

// ---------------------------------------------------------------------------
// 7. FRANCHISE SETTLEMENTS
// ---------------------------------------------------------------------------
const SettlementSchema = z.object({
  branchId: z.string().min(2).max(40),
  franchiseId: z.number().int().positive().optional(),
  periodLabel: z.string().regex(/^\d{4}-\d{2}$/),
  grossBilledInr: z.number().min(0),
  collectedInr: z.number().min(0),
  royaltyPercent: z.number().min(0).max(100).default(15),
  adjustmentsInr: z.number().default(0),
  notes: z.string().max(400).optional(),
});

financeCommsRouter.post('/finance/franchise-settlements', requireAuth, requireRoles(FINANCE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = SettlementSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid branch, period (YYYY-MM), and amounts are required.' });
    return;
  }
  const calc = computeFranchiseSettlement(parsed.data);
  try {
    const user = req.dbUser!;
    const s = await withRlsTransaction(user, async (tx) => {
      const settlementNumber = formatCodeWithDate('FST');
      const [row] = await tx
        .insert(franchiseSettlements)
        .values({
          settlementNumber,
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          franchiseId: parsed.data.franchiseId ?? null,
          periodLabel: parsed.data.periodLabel,
          grossBilledInr: parsed.data.grossBilledInr.toFixed(2),
          collectedInr: parsed.data.collectedInr.toFixed(2),
          royaltyPercent: parsed.data.royaltyPercent.toFixed(2),
          labShareInr: calc.labShareInr.toFixed(2),
          franchiseNetPayableInr: calc.franchiseNetPayableInr.toFixed(2),
          adjustmentsInr: parsed.data.adjustmentsInr.toFixed(2),
          status: 'DRAFT',
          notes: parsed.data.notes || null,
          createdByUid: user.uid,
          createdByName: user.displayName,
        })
        .returning();
      return row;
    });
    res.status(201).json({ ok: true, settlement: s });
  } catch (err) {
    handleErr(res, err, 'Failed to create franchise settlement.');
  }
});

financeCommsRouter.post('/finance/franchise-settlements/:id/status', requireAuth, requireRoles(FINANCE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z.object({ status: z.enum(['APPROVED', 'PAID']), payoutReference: z.string().max(100).optional() }).safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid settlement update.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const out = await withRlsTransaction(user, async (tx) => {
      const [updated] = await tx
        .update(franchiseSettlements)
        .set({
          status: parsed.data.status,
          payoutReference: parsed.data.payoutReference || null,
          paidAt: parsed.data.status === 'PAID' ? new Date() : null,
        })
        .where(eq(franchiseSettlements.id, id))
        .returning();
      return updated ?? null;
    });
    if (!out) {
      res.status(404).json({ ok: false, error: 'Settlement not found.' });
      return;
    }
    res.json({ ok: true, settlement: out });
  } catch (err) {
    handleErr(res, err, 'Failed to update settlement status.');
  }
});

// ---------------------------------------------------------------------------
// 8. CONFIGURABLE FINANCIAL CLEARANCE RULES (Critical medical NEVER blocked!)
// ---------------------------------------------------------------------------
const ClearanceRuleSchema = z.object({
  branchId: z.string().min(2).max(40).default('DEFAULT'),
  ruleName: z.string().min(2).max(120),
  mode: z.enum(['FULL_PAYMENT', 'PARTIAL_PERCENT', 'CREDIT_ALLOWED', 'ALWAYS_RELEASE']),
  minPaidPercent: z.number().int().min(1).max(100).default(100),
  allowB2bCredit: z.boolean().default(true),
  requireManagerOverride: z.boolean().default(true),
});

financeCommsRouter.post('/finance/clearance-rules', requireAuth, requireRoles(FINANCE_ADMIN_ROLES), async (req: AuthRequest, res) => {
  const parsed = ClearanceRuleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid clearance mode and parameters are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const rule = await withRlsTransaction(user, async (tx) => {
      const [row] = await tx
        .insert(financialClearanceRules)
        .values({
          organizationId: user.organizationId,
          branchId: parsed.data.branchId,
          ruleName: parsed.data.ruleName,
          mode: parsed.data.mode,
          minPaidPercent: parsed.data.minPaidPercent,
          allowB2bCredit: parsed.data.allowB2bCredit,
          allowCriticalBypass: true, // Hard-enforced invariant
          requireManagerOverride: parsed.data.requireManagerOverride,
          active: true,
          updatedByUid: user.uid,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [financialClearanceRules.organizationId, financialClearanceRules.branchId],
          set: {
            ruleName: parsed.data.ruleName,
            mode: parsed.data.mode,
            minPaidPercent: parsed.data.minPaidPercent,
            allowB2bCredit: parsed.data.allowB2bCredit,
            allowCriticalBypass: true,
            requireManagerOverride: parsed.data.requireManagerOverride,
            updatedByUid: user.uid,
            updatedAt: new Date(),
          },
        })
        .returning();
      return row;
    });
    await writeAuditLog({ user, branchId: rule.branchId === 'DEFAULT' ? 'GLOBAL' : rule.branchId, action: 'CLEARANCE_RULE_UPDATED', entityType: 'financial_clearance_rule', entityId: String(rule.id), summary: `Set clearance rule for ${rule.branchId}: ${rule.mode} (${rule.minPaidPercent}%). Critical medical bypass remains ON.` });
    res.json({ ok: true, rule });
  } catch (err) {
    handleErr(res, err, 'Failed to save financial clearance rule.');
  }
});

// ---------------------------------------------------------------------------
// 9. AUTOMATED BINARY PDF INVOICE DOWNLOAD
// ---------------------------------------------------------------------------
financeCommsRouter.get('/finance/invoices/:id/pdf', requireAuth, requireRoles(FINANCE_READ_ROLES), async (req: AuthRequest, res) => {
  const invoiceId = Number(req.params.id);
  if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid invoice ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const bundle = await withRlsTransaction(user, async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
      if (!inv) return null;
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, inv.organizationId)).limit(1);
      const [br] = await tx.select().from(branches).where(eq(branches.id, inv.branchId)).limit(1);
      const [pat] = await tx.select().from(patients).where(eq(patients.id, inv.patientRecordId)).limit(1);
      const [trf] = await tx.select().from(trfs).where(eq(trfs.id, inv.trfId)).limit(1);
      const items = await tx.select().from(trfItems).where(eq(trfItems.trfId, inv.trfId));
      const creds = await tx.select().from(creditNotes).where(and(eq(creditNotes.invoiceId, inv.id), eq(creditNotes.status, 'ISSUED')));
      return { inv, org, br, pat, trf, items, creditTotal: creds.reduce((s, c) => s + Number(c.amountInr), 0) };
    });

    if (!bundle) {
      res.status(404).json({ ok: false, error: 'Invoice not found in your branch scope.' });
      return;
    }

    const pdf = buildInvoicePdfBuffer({
      orgName: bundle.org?.name || 'ALPHA LAB PATHOLOGY',
      orgLegalName: bundle.org?.legalName || 'Alpha Lab Pathology Diagnostics Pvt. Ltd.',
      branchName: bundle.br?.name || bundle.inv.branchId,
      invoiceNumber: bundle.inv.invoiceNumber,
      orderNumber: bundle.trf?.orderNumber || String(bundle.inv.trfId),
      invoiceDate: new Date(bundle.inv.createdAt).toISOString().slice(0, 10),
      patientName: bundle.pat?.fullName || 'Patient',
      patientId: bundle.pat?.patientId || '',
      settlementStatus: bundle.inv.settlementStatus,
      items: bundle.items.map((it) => ({ name: it.itemName, mrpInr: Number(it.mrpInr), offerInr: Number(it.offerPriceInr) })),
      grossMrpInr: Number(bundle.inv.grossMrpInr),
      offerDiscountInr: Number(bundle.inv.offerDiscountInr),
      extraDiscountInr: Number(bundle.inv.extraDiscountInr),
      creditNotesInr: bundle.creditTotal,
      netPayableInr: Number(bundle.inv.netPayableInr),
      verifiedPaidInr: Number(bundle.inv.paidInr),
      dueAmountInr: Number(bundle.inv.dueAmountInr),
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${bundle.inv.invoiceNumber}.pdf"`);
    res.send(pdf);
  } catch (err) {
    handleErr(res, err, 'Failed to generate invoice PDF.');
  }
});

// ---------------------------------------------------------------------------
// 10. COMMUNICATIONS BOOTSTRAP, EXPIRING REPORT TOKENS & NOTIFICATIONS
// ---------------------------------------------------------------------------
financeCommsRouter.get('/comms/bootstrap', requireAuth, requireRoles(COMMS_ROLES), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const data = await withRlsTransaction(user, async (tx) => {
      const logs = await tx.select().from(notificationLogs).orderBy(desc(notificationLogs.createdAt)).limit(120);
      const tokens = await tx
        .select({
          id: reportAccessTokens.id,
          caseId: reportAccessTokens.caseId,
          purpose: reportAccessTokens.purpose,
          recipientHint: reportAccessTokens.recipientHint,
          expiresAt: reportAccessTokens.expiresAt,
          maxAccesses: reportAccessTokens.maxAccesses,
          accessCount: reportAccessTokens.accessCount,
          revoked: reportAccessTokens.revoked,
          createdByName: reportAccessTokens.createdByName,
          createdAt: reportAccessTokens.createdAt,
        })
        .from(reportAccessTokens)
        .orderBy(desc(reportAccessTokens.createdAt))
        .limit(60);

      const cases = await tx
        .select({
          id: lisCases.id,
          caseNumber: lisCases.caseNumber,
          testName: lisCases.testName,
          status: lisCases.status,
          hasCriticalFlag: lisCases.hasCriticalFlag,
          trfId: lisCases.trfId,
          branchId: lisCases.issuingLabId,
          patientName: patients.fullName,
          patientPhone: patients.phone,
          patientEmail: patients.email,
        })
        .from(lisCases)
        .innerJoin(patients, eq(lisCases.patientRecordId, patients.id))
        .orderBy(desc(lisCases.updatedAt))
        .limit(60);

      return { logs, accessTokens: tokens, cases, providers: getProviderReadiness() };
    });
    res.json({ ok: true, ...data });
  } catch (err) {
    handleErr(res, err, 'Failed to load communications hub.');
  }
});

const CreateTokenSchema = z.object({
  caseId: z.number().int().positive(),
  purpose: z.enum(['PATIENT_REPORT', 'DOCTOR_REPORT', 'CRITICAL_ALERT']).default('PATIENT_REPORT'),
  recipientHint: z.string().min(2).max(120),
  ttlHours: z.number().int().min(1).max(168).default(48),
  maxAccesses: z.number().int().min(1).max(20).default(5),
});

financeCommsRouter.post('/comms/access-tokens', requireAuth, requireRoles(COMMS_ROLES), async (req: AuthRequest, res) => {
  const parsed = CreateTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid case, recipient hint, and expiry TTL are required.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + parsed.data.ttlHours * 3600_000);

    const out = await withRlsTransaction(user, async (tx) => {
      const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, parsed.data.caseId)).limit(1);
      if (!c) return { code: 404 as const, error: 'LIS case not found.' };

      const [inv] = await tx.select().from(invoices).where(eq(invoices.trfId, c.trfId)).limit(1);
      const rule = await resolveBranchClearanceRule(tx, user.organizationId, c.sourceBranchId);
      const isCrit = parsed.data.purpose === 'CRITICAL_ALERT' || c.hasCriticalFlag;
      const clearance = evaluateFinancialClearance({
        rule,
        netPayableInr: Number(inv?.netPayableInr ?? 0),
        verifiedPaidInr: Number(inv?.paidInr ?? 0),
        isCriticalMedical: isCrit,
      });

      if (!clearance.allowed) {
        return { code: 402 as const, error: clearance.reason };
      }

      const [row] = await tx
        .insert(reportAccessTokens)
        .values({
          organizationId: user.organizationId,
          branchId: c.issuingLabId,
          caseId: c.id,
          patientRecordId: c.patientRecordId,
          tokenHash,
          purpose: parsed.data.purpose,
          recipientHint: parsed.data.recipientHint,
          expiresAt,
          maxAccesses: parsed.data.maxAccesses,
          createdByUid: user.uid,
          createdByName: user.displayName,
        })
        .returning({
          id: reportAccessTokens.id,
          caseId: reportAccessTokens.caseId,
          purpose: reportAccessTokens.purpose,
          expiresAt: reportAccessTokens.expiresAt,
          maxAccesses: reportAccessTokens.maxAccesses,
        });

      return { code: 201 as const, tokenRecord: row, bypassedForCritical: clearance.bypassedForCritical };
    });

    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }

    res.status(201).json({
      ok: true,
      accessToken: out.tokenRecord,
      // Returned once upon generation; only SHA-256 hash is stored in DB
      rawToken,
      securePath: `/api/comms/secure-report/${rawToken}`,
      bypassedForCritical: out.bypassedForCritical,
    });
  } catch (err) {
    handleErr(res, err, 'Failed to generate expiring report access token.');
  }
});

financeCommsRouter.post('/comms/access-tokens/:id/revoke', requireAuth, requireRoles(COMMS_ROLES), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ ok: false, error: 'Invalid token ID.' });
    return;
  }
  try {
    const user = req.dbUser!;
    const updated = await withRlsTransaction(user, async (tx) => {
      const [row] = await tx
        .update(reportAccessTokens)
        .set({ revoked: true })
        .where(eq(reportAccessTokens.id, id))
        .returning({ id: reportAccessTokens.id, revoked: reportAccessTokens.revoked });
      return row ?? null;
    });
    if (!updated) {
      res.status(404).json({ ok: false, error: 'Access token not found.' });
      return;
    }
    res.json({ ok: true, token: updated });
  } catch (err) {
    handleErr(res, err, 'Failed to revoke access token.');
  }
});

// Secure expiring report retrieval — NO public listing, requires unguessable SHA-256-hashed token
financeCommsRouter.get('/comms/secure-report/:token', async (req, res) => {
  const rawToken = String(req.params.token || '').trim();
  if (rawToken.length < 20) {
    res.status(401).json({ ok: false, error: 'Invalid report access token.' });
    return;
  }
  try {
    const hash = sha256Hex(rawToken);
    const [tok] = await db
      .select()
      .from(reportAccessTokens)
      .where(eq(reportAccessTokens.tokenHash, hash))
      .limit(1);

    if (!tok) {
      res.status(404).json({ ok: false, error: 'Report link not found or expired.' });
      return;
    }

    const check = evaluateExpiringAccessToken(tok);
    if (!check.valid) {
      res.status(403).json({ ok: false, error: check.reason });
      return;
    }

    const [c] = await db.select().from(lisCases).where(eq(lisCases.id, tok.caseId)).limit(1);
    const [pat] = await db.select({ patientId: patients.patientId, fullName: patients.fullName, ageYears: patients.ageYears, gender: patients.gender }).from(patients).where(eq(patients.id, tok.patientRecordId)).limit(1);
    const [ver] = await db
      .select({
        versionNo: lisResultVersions.versionNo,
        versionType: lisResultVersions.versionType,
        summaryImpression: lisResultVersions.summaryImpression,
        interpretation: lisResultVersions.interpretation,
        signedByName: lisResultVersions.signedByName,
        signedByQualification: lisResultVersions.signedByQualification,
        signedByCouncilRegNo: lisResultVersions.signedByCouncilRegNo,
        signedAt: lisResultVersions.signedAt,
        signatureHash: lisResultVersions.signatureHash,
      })
      .from(lisResultVersions)
      .where(eq(lisResultVersions.caseId, tok.caseId))
      .orderBy(desc(lisResultVersions.versionNo))
      .limit(1);

    await db
      .update(reportAccessTokens)
      .set({ accessCount: tok.accessCount + 1, lastAccessedAt: new Date() })
      .where(eq(reportAccessTokens.id, tok.id));

    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json({
      ok: true,
      report: {
        caseNumber: c?.caseNumber,
        testName: c?.testName,
        department: c?.department,
        status: c?.status,
        hasCriticalFlag: c?.hasCriticalFlag,
        patient: pat,
        latestVersion: ver || null,
        expiresAt: tok.expiresAt,
        remainingViews: Math.max(0, tok.maxAccesses - (tok.accessCount + 1)),
      },
    });
  } catch (err) {
    handleErr(res, err, 'Failed to verify secure report link.');
  }
});

// Send or schedule notification (SMS / WhatsApp / Email / In-App)
const SendNotificationSchema = z.object({
  recipientType: z.enum(['PATIENT', 'DOCTOR', 'STAFF', 'CLINICIAN']),
  recipientName: z.string().min(2).max(120),
  recipientContact: z.string().min(3).max(140),
  channel: z.enum(['SMS', 'WHATSAPP', 'EMAIL', 'IN_APP']),
  eventType: z.enum(['REPORT_READY', 'CRITICAL_ALERT', 'INVOICE_RECEIPT', 'DUE_REMINDER', 'APPOINTMENT']),
  subject: z.string().min(2).max(160),
  messageBody: z.string().min(4).max(2000),
  isCriticalMedical: z.boolean().default(false),
  caseId: z.number().int().positive().optional(),
  invoiceId: z.number().int().positive().optional(),
  scheduledFor: z.string().datetime().optional(),
  generateExpiringLink: z.boolean().default(false),
});

financeCommsRouter.post('/comms/notifications', requireAuth, requireRoles(COMMS_ROLES), async (req: AuthRequest, res) => {
  const parsed = SendNotificationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Valid recipient, channel, subject, and message body are required.' });
    return;
  }

  try {
    const user = req.dbUser!;
    const providers = getProviderReadiness();
    const isCrit = parsed.data.isCriticalMedical || parsed.data.eventType === 'CRITICAL_ALERT';

    const out = await withRlsTransaction(user, async (tx) => {
      let branchId = user.primaryBranchId;
      let bypassedBillingGate = false;
      let accessTokenId: number | null = null;
      let securePathNote = '';

      if (parsed.data.caseId) {
        const [c] = await tx.select().from(lisCases).where(eq(lisCases.id, parsed.data.caseId)).limit(1);
        if (c) {
          branchId = c.sourceBranchId;
          const [inv] = await tx.select().from(invoices).where(eq(invoices.trfId, c.trfId)).limit(1);
          const rule = await resolveBranchClearanceRule(tx, user.organizationId, c.sourceBranchId);
          const clearance = evaluateFinancialClearance({
            rule,
            netPayableInr: Number(inv?.netPayableInr ?? 0),
            verifiedPaidInr: Number(inv?.paidInr ?? 0),
            isCriticalMedical: isCrit || c.hasCriticalFlag,
          });
          bypassedBillingGate = clearance.bypassedForCritical;

          if (!clearance.allowed && parsed.data.eventType === 'REPORT_READY') {
            return { code: 402 as const, error: clearance.reason };
          }

          if (parsed.data.generateExpiringLink) {
            const rawToken = crypto.randomBytes(24).toString('base64url');
            const [tok] = await tx
              .insert(reportAccessTokens)
              .values({
                organizationId: user.organizationId,
                branchId: c.issuingLabId,
                caseId: c.id,
                patientRecordId: c.patientRecordId,
                tokenHash: sha256Hex(rawToken),
                purpose: isCrit ? 'CRITICAL_ALERT' : 'PATIENT_REPORT',
                recipientHint: parsed.data.recipientName,
                expiresAt: new Date(Date.now() + 48 * 3600_000),
                maxAccesses: 5,
                createdByUid: user.uid,
                createdByName: user.displayName,
              })
              .returning({ id: reportAccessTokens.id });
            accessTokenId = tok.id;
            securePathNote = `\nSecure expiring report link (valid 48h): /api/comms/secure-report/${rawToken}`;
          }
        }
      }

      const isScheduled = Boolean(parsed.data.scheduledFor && new Date(parsed.data.scheduledFor) > new Date());
      let status: 'SCHEDULED' | 'SENT' | 'CONFIG_PENDING' | 'QUEUED' = isScheduled ? 'SCHEDULED' : 'QUEUED';
      let errorDetail: string | null = null;
      let providerMessageId: string | null = null;
      let sentAt: Date | null = null;

      if (!isScheduled) {
        if (parsed.data.channel === 'IN_APP') {
          status = 'SENT';
          providerMessageId = `INAPP-${Date.now()}`;
          sentAt = new Date();
        } else if (parsed.data.channel === 'SMS' && !providers.smsConfigured) {
          status = 'CONFIG_PENDING';
          errorDetail = 'SMS_PROVIDER_URL and SMS_API_KEY not configured on server; message logged safely in delivery queue.';
        } else if (parsed.data.channel === 'WHATSAPP' && !providers.whatsappConfigured) {
          status = 'CONFIG_PENDING';
          errorDetail = 'WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID not configured on server; logged in delivery queue.';
        } else if (parsed.data.channel === 'EMAIL' && !providers.emailConfigured) {
          status = 'CONFIG_PENDING';
          errorDetail = 'EMAIL_PROVIDER_URL and EMAIL_API_KEY not configured on server; logged in delivery queue.';
        } else {
          status = 'QUEUED';
          providerMessageId = `Q-${parsed.data.channel}-${Date.now()}`;
        }
      }

      const [log] = await tx
        .insert(notificationLogs)
        .values({
          organizationId: user.organizationId,
          branchId,
          recipientType: parsed.data.recipientType,
          recipientName: parsed.data.recipientName,
          recipientContact: parsed.data.recipientContact,
          channel: parsed.data.channel,
          eventType: parsed.data.eventType,
          subject: parsed.data.subject,
          messageBody: `${parsed.data.messageBody}${securePathNote}`,
          isCriticalMedical: isCrit,
          bypassedBillingGate,
          caseId: parsed.data.caseId ?? null,
          invoiceId: parsed.data.invoiceId ?? null,
          accessTokenId,
          scheduledFor: parsed.data.scheduledFor ? new Date(parsed.data.scheduledFor) : null,
          status,
          providerMessageId,
          errorDetail,
          sentAt,
          createdByUid: user.uid,
          createdByName: user.displayName,
        })
        .returning();

      return { code: 201 as const, log };
    });

    if ('error' in out) {
      res.status(out.code ?? 400).json({ ok: false, error: out.error });
      return;
    }

    await writeAuditLog({
      user,
      branchId: out.log.branchId,
      action: isCrit ? 'CRITICAL_MEDICAL_NOTIFICATION_LOGGED' : 'NOTIFICATION_LOGGED',
      entityType: 'notification_log',
      entityId: String(out.log.id),
      summary: `${out.log.channel} ${out.log.eventType} to ${out.log.recipientName} (${out.log.status}${out.log.bypassedBillingGate ? ' · billing gate bypassed for critical care' : ''}).`,
    });
    res.status(201).json({ ok: true, notification: out.log });
  } catch (err) {
    handleErr(res, err, 'Failed to queue notification.');
  }
});

// Scheduled queue flush endpoint (authenticated)
financeCommsRouter.post('/comms/notifications/dispatch-due', requireAuth, requireRoles(FINANCE_READ_ROLES), async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const providers = getProviderReadiness();
    const result = await withRlsTransaction(user, async (tx) => {
      const due = await tx
        .select()
        .from(notificationLogs)
        .where(and(eq(notificationLogs.status, 'SCHEDULED'), lte(notificationLogs.scheduledFor, new Date())));
      let dispatched = 0;
      for (const row of due) {
        const ready =
          row.channel === 'IN_APP' ||
          (row.channel === 'SMS' && providers.smsConfigured) ||
          (row.channel === 'WHATSAPP' && providers.whatsappConfigured) ||
          (row.channel === 'EMAIL' && providers.emailConfigured);
        await tx
          .update(notificationLogs)
          .set({
            status: ready ? 'SENT' : 'CONFIG_PENDING',
            sentAt: ready ? new Date() : null,
            errorDetail: ready ? null : `${row.channel} credentials not configured in server environment.`,
          })
          .where(eq(notificationLogs.id, row.id));
        dispatched += 1;
      }
      return { dispatched };
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    handleErr(res, err, 'Failed to dispatch scheduled notifications.');
  }
});
