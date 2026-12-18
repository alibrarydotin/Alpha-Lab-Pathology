/**
 * Pure Phase 06 Finance & Communication domain logic:
 * - Configurable Financial Clearance Rule engine (critical medical alerts NEVER blocked!)
 * - Due Aging bucket classifier
 * - Franchise royalty & net settlement math
 * - Expiring report link token validation
 * - Zero-dependency RFC-compliant binary PDF 1.4 invoice generator
 */

export type ClearanceMode = 'FULL_PAYMENT' | 'PARTIAL_PERCENT' | 'CREDIT_ALLOWED' | 'ALWAYS_RELEASE';

export interface ClearanceRuleInput {
  mode: ClearanceMode;
  minPaidPercent: number;
  allowB2bCredit?: boolean;
  requireManagerOverride?: boolean;
}

export interface ClearanceDecision {
  allowed: boolean;
  bypassedForCritical: boolean;
  reason: string;
  paidPercent: number;
  dueAmountInr: number;
}

/**
 * Evaluates whether a report can be released/notified under financial clearance rules.
 * INVARIANT: Critical/panic medical communication is NEVER blocked by unpaid bills.
 */
export function evaluateFinancialClearance(params: {
  rule: ClearanceRuleInput;
  netPayableInr: number;
  verifiedPaidInr: number;
  creditNotesInr?: number;
  refundsInr?: number;
  isCriticalMedical: boolean;
  isB2bCredit?: boolean;
  managerOverride?: boolean;
}): ClearanceDecision {
  const credits = Math.max(0, params.creditNotesInr ?? 0);
  const refunds = Math.max(0, params.refundsInr ?? 0);
  const effectivePayable = Math.max(0, params.netPayableInr - credits);
  const effectivePaid = Math.max(0, params.verifiedPaidInr - refunds);
  const due = Math.max(0, Number((effectivePayable - effectivePaid).toFixed(2)));
  const paidPercent = effectivePayable <= 0 ? 100 : Math.min(100, Math.round((effectivePaid / effectivePayable) * 100));

  // HARD INVARIANT: Critical medical findings ALWAYS bypass billing clearance!
  if (params.isCriticalMedical) {
    return {
      allowed: true,
      bypassedForCritical: true,
      reason: 'Critical medical alert/report unconditionally bypasses unpaid billing restrictions.',
      paidPercent,
      dueAmountInr: due,
    };
  }

  if (due <= 0 || params.rule.mode === 'ALWAYS_RELEASE') {
    return {
      allowed: true,
      bypassedForCritical: false,
      reason: due <= 0 ? 'Invoice cleared in full.' : 'Branch rule permits release without prepayment hold.',
      paidPercent,
      dueAmountInr: due,
    };
  }

  if (params.isB2bCredit && (params.rule.allowB2bCredit ?? true)) {
    return {
      allowed: true,
      bypassedForCritical: false,
      reason: 'Approved B2B credit account permitted under clearance policy.',
      paidPercent,
      dueAmountInr: due,
    };
  }

  if (params.rule.mode === 'CREDIT_ALLOWED') {
    return {
      allowed: true,
      bypassedForCritical: false,
      reason: 'Credit release permitted by branch financial policy.',
      paidPercent,
      dueAmountInr: due,
    };
  }

  if (params.managerOverride && params.rule.requireManagerOverride !== false) {
    return {
      allowed: true,
      bypassedForCritical: false,
      reason: 'Authorized manager override recorded.',
      paidPercent,
      dueAmountInr: due,
    };
  }

  if (params.rule.mode === 'PARTIAL_PERCENT') {
    const reqPct = Math.max(1, Math.min(100, params.rule.minPaidPercent));
    if (paidPercent >= reqPct) {
      return {
        allowed: true,
        bypassedForCritical: false,
        reason: `Partial clearance satisfied (${paidPercent}% paid >= ${reqPct}% threshold).`,
        paidPercent,
        dueAmountInr: due,
      };
    }
    return {
      allowed: false,
      bypassedForCritical: false,
      reason: `Financial clearance hold: ${paidPercent}% paid; requires at least ${reqPct}% (Due INR ${due.toFixed(2)}).`,
      paidPercent,
      dueAmountInr: due,
    };
  }

  return {
    allowed: false,
    bypassedForCritical: false,
    reason: `Financial clearance hold: Full verified payment required before non-critical release (Due INR ${due.toFixed(2)}).`,
    paidPercent,
    dueAmountInr: due,
  };
}

export function classifyDueAgingBucket(createdAt: Date | string, now: Date = new Date()): '0-7d' | '8-30d' | '31-60d' | '60+d' {
  const dt = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
  const days = Math.max(0, Math.floor((now.getTime() - dt.getTime()) / (1000 * 60 * 60 * 24)));
  if (days <= 7) return '0-7d';
  if (days <= 30) return '8-30d';
  if (days <= 60) return '31-60d';
  return '60+d';
}

export function computeFranchiseSettlement(params: {
  collectedInr: number;
  royaltyPercent: number;
  adjustmentsInr?: number;
}): { labShareInr: number; franchiseNetPayableInr: number } {
  const collected = Math.max(0, params.collectedInr);
  const pct = Math.max(0, Math.min(100, params.royaltyPercent));
  const adj = params.adjustmentsInr ?? 0;
  const labShareInr = Number(((collected * pct) / 100).toFixed(2));
  const franchiseNetPayableInr = Number((collected - labShareInr + adj).toFixed(2));
  return { labShareInr, franchiseNetPayableInr };
}

export function evaluateExpiringAccessToken(record: {
  expiresAt: Date | string;
  revoked: boolean;
  accessCount: number;
  maxAccesses: number;
}, now: Date = new Date()): { valid: boolean; reason: string } {
  if (record.revoked) return { valid: false, reason: 'Access link has been revoked.' };
  const exp = typeof record.expiresAt === 'string' ? new Date(record.expiresAt) : record.expiresAt;
  if (exp.getTime() <= now.getTime()) return { valid: false, reason: 'Access link has expired.' };
  if (record.accessCount >= record.maxAccesses) return { valid: false, reason: 'Maximum view limit reached for this link.' };
  return { valid: true, reason: 'Valid access token.' };
}

function pdfEscape(text: string): string {
  return text
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export interface PdfInvoiceInput {
  orgName: string;
  orgLegalName: string;
  branchName: string;
  invoiceNumber: string;
  orderNumber: string;
  invoiceDate: string;
  patientName: string;
  patientId: string;
  settlementStatus: string;
  items: Array<{ name: string; mrpInr: number; offerInr: number }>;
  grossMrpInr: number;
  offerDiscountInr: number;
  extraDiscountInr: number;
  creditNotesInr: number;
  netPayableInr: number;
  verifiedPaidInr: number;
  dueAmountInr: number;
}

/**
 * Generates a real, RFC-compliant single-page PDF 1.4 binary invoice using built-in
 * Helvetica Type1 fonts (zero external font/library dependencies, fast & deterministic).
 */
export function buildInvoicePdfBuffer(data: PdfInvoiceInput): Buffer {
  const lines: string[] = [];
  const pushText = (x: number, y: number, size: number, bold: boolean, txt: string) => {
    lines.push('BT');
    lines.push(`/${bold ? 'F2' : 'F1'} ${size} Tf`);
    lines.push(`${x} ${y} Td`);
    lines.push(`(${pdfEscape(txt)}) Tj`);
    lines.push('ET');
  };
  const pushLine = (x1: number, y1: number, x2: number, y2: number) => {
    lines.push(`${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // Header band
  lines.push('0.01 0.52 0.78 rg');
  lines.push('40 765 515 48 re f');
  lines.push('1 1 1 rg');
  pushText(54, 792, 16, true, data.orgName);
  pushText(54, 775, 9, false, `${data.orgLegalName}  |  ${data.branchName}`);
  pushText(440, 788, 12, true, 'TAX INVOICE');

  lines.push('0.06 0.09 0.16 rg');
  pushText(44, 738, 10, true, `Invoice No: ${data.invoiceNumber}`);
  pushText(44, 723, 9, false, `TRF / Order No: ${data.orderNumber}`);
  pushText(44, 708, 9, false, `Patient: ${data.patientName} (${data.patientId})`);

  pushText(365, 738, 9, false, `Date: ${data.invoiceDate}`);
  pushText(365, 723, 9, true, `Status: ${data.settlementStatus}`);

  lines.push('0.8 0.84 0.88 RG 0.8 w');
  pushLine(40, 695, 555, 695);

  // Table header
  lines.push('0.94 0.96 0.98 rg');
  lines.push('40 670 515 20 re f');
  lines.push('0.2 0.25 0.33 rg');
  pushText(48, 677, 9, true, 'ITEM / INVESTIGATION');
  pushText(370, 677, 9, true, 'MRP (INR)');
  pushText(465, 677, 9, true, 'OFFER (INR)');

  let y = 650;
  for (const item of data.items.slice(0, 18)) {
    lines.push('0.06 0.09 0.16 rg');
    pushText(48, y, 9, false, item.name.slice(0, 56));
    pushText(375, y, 9, false, item.mrpInr.toFixed(2));
    pushText(470, y, 9, false, item.offerInr.toFixed(2));
    y -= 18;
  }

  pushLine(40, y + 6, 555, y + 6);
  y -= 14;

  const totals: Array<[string, number, boolean]> = [
    ['Gross MRP Total', data.grossMrpInr, false],
    ['Catalogue Offer Discount', -data.offerDiscountInr, false],
    ['Approved Extra Discount', -data.extraDiscountInr, false],
    ['Credit Notes Applied', -data.creditNotesInr, false],
    ['Net Payable Amount', data.netPayableInr, true],
    ['Verified Payments Received', data.verifiedPaidInr, false],
    ['Balance Due (INR)', data.dueAmountInr, true],
  ];

  for (const [label, amt, isBold] of totals) {
    lines.push(isBold ? '0.06 0.09 0.16 rg' : '0.35 0.4 0.47 rg');
    pushText(300, y, isBold ? 10 : 9, isBold, label);
    pushText(468, y, isBold ? 10 : 9, isBold, `INR ${amt.toFixed(2)}`);
    y -= 16;
  }

  lines.push('0.4 0.45 0.52 rg');
  pushText(44, 72, 8, false, 'Computer-generated invoice. Unverified UPI/bank screenshots are not treated as paid until reconciled.');
  pushText(44, 58, 8, false, 'Critical medical alerts are never delayed by pending dues. Keep patient reports strictly private.');

  const stream = lines.join('\n') + '\n';
  const objects: string[] = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n',
    `6 0 obj << /Length ${Buffer.byteLength(stream, 'ascii')} >> stream\n${stream}endstream endobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, 'ascii');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(body, 'ascii');
}
