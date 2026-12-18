import crypto from 'node:crypto';

export type Phase03PaymentMode = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'GATEWAY';
export type Phase03PaymentStatus = 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED' | 'REFUNDED';
export type Phase03SettlementStatus =
  | 'UNPAID'
  | 'PENDING_VERIFICATION'
  | 'PARTIAL'
  | 'PAID'
  | 'REFUNDED';

export const ALLOWED_DOC_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedDocMime = (typeof ALLOWED_DOC_MIMES)[number];

export const DOC_CATEGORIES = [
  'PRESCRIPTION',
  'USG',
  'CT',
  'MRI',
  'PREVIOUS_REPORT',
  'PAYMENT_PROOF',
  'ID_PROOF',
  'OTHER',
] as const;

export type PatientDocCategory = (typeof DOC_CATEGORIES)[number];

export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024; // 4 MB strict cap per private upload

export function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export function roundInr(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

export function formatCodeWithDate(prefix: string): string {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${yy}${mm}${dd}-${rand}`;
}

export function formatUniquePatientId(seqId: number, year = new Date().getUTCFullYear()): string {
  return `ALP-P-${year}-${String(seqId).padStart(5, '0')}`;
}

export interface DuplicateCandidate {
  id: number;
  patientId: string;
  fullName: string;
  phone: string;
  phoneDigits: string;
  ageYears: number;
  gender: string;
  dob: string | null;
}

export interface DuplicateMatchResult {
  candidate: DuplicateCandidate;
  score: number;
  reason: string;
  isStrongMatch: boolean;
}

/**
 * Pure duplicate detection scorer for fast intake warnings.
 */
export function scoreDuplicatePatient(
  input: { fullName: string; phone: string; dob?: string | null; ageYears?: number },
  candidate: DuplicateCandidate,
): DuplicateMatchResult | null {
  const inputDigits = normalizePhoneDigits(input.phone);
  const inputName = input.fullName.trim().toLowerCase();
  const candName = candidate.fullName.trim().toLowerCase();

  let score = 0;
  const reasons: string[] = [];

  if (inputDigits.length === 10 && candidate.phoneDigits === inputDigits) {
    score += 55;
    reasons.push('Exact mobile number');
  }

  if (inputName.length >= 3 && candName === inputName) {
    score += 40;
    reasons.push('Exact full name');
  } else if (
    inputName.length >= 3 &&
    (candName.includes(inputName) || inputName.includes(candName))
  ) {
    score += 20;
    reasons.push('Similar name');
  }

  if (input.dob && candidate.dob && input.dob === candidate.dob) {
    score += 25;
    reasons.push('Same date of birth');
  } else if (
    typeof input.ageYears === 'number' &&
    Math.abs(candidate.ageYears - input.ageYears) <= 1 &&
    reasons.length > 0
  ) {
    score += 10;
    reasons.push('Matching age');
  }

  if (score < 45) return null;
  return {
    candidate,
    score: Math.min(100, score),
    reason: reasons.join(' + '),
    isStrongMatch: score >= 80,
  };
}

/**
 * Validates uploaded binary file magic bytes against declared MIME type.
 * Prevents disguised executable or HTML uploads inside private patient document storage.
 */
export function verifyFileMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === 'application/pdf') {
    return (
      buffer[0] === 0x25 && // %
      buffer[1] === 0x50 && // P
      buffer[2] === 0x44 && // D
      buffer[3] === 0x46    // F
    );
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    const riff = buffer.subarray(0, 4).toString('ascii');
    const webp = buffer.subarray(8, 12).toString('ascii');
    return riff === 'RIFF' && webp === 'WEBP';
  }
  return false;
}

/**
 * Computes sanitized filename (no directory separators, control chars, or length overflow).
 */
export function sanitizeUploadFileName(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() || 'document';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : 'document';
}

/**
 * Computes authoritative invoice totals strictly from VERIFIED payments.
 * Unverified payments (UPI/Bank/Gateway awaiting confirmation) stay in pendingInr
 * and NEVER reduce dueAmountInr or mark an invoice as PAID / PARTIAL.
 */
export function computeInvoiceLedger(params: {
  grossMrpInr: number;
  offerDiscountInr: number;
  approvedExtraDiscountInr: number;
  payments: Array<{ amountInr: number; status: Phase03PaymentStatus }>;
}): {
  grossMrpInr: number;
  offerDiscountInr: number;
  extraDiscountInr: number;
  netPayableInr: number;
  paidInr: number;
  pendingInr: number;
  dueAmountInr: number;
  settlementStatus: Phase03SettlementStatus;
} {
  const grossMrp = roundInr(Math.max(0, params.grossMrpInr));
  const offerDisc = roundInr(Math.min(grossMrp, Math.max(0, params.offerDiscountInr)));
  const maxExtra = roundInr(Math.max(0, grossMrp - offerDisc));
  const extraDisc = roundInr(Math.min(maxExtra, Math.max(0, params.approvedExtraDiscountInr)));
  const netPayable = roundInr(Math.max(0, grossMrp - offerDisc - extraDisc));

  let paidInr = 0;
  let pendingInr = 0;
  let hasRefund = false;

  for (const p of params.payments) {
    const amt = roundInr(Math.max(0, p.amountInr));
    if (p.status === 'VERIFIED') paidInr = roundInr(paidInr + amt);
    else if (p.status === 'PENDING_VERIFICATION') pendingInr = roundInr(pendingInr + amt);
    else if (p.status === 'REFUNDED') hasRefund = true;
  }

  const dueAmountInr = roundInr(Math.max(0, netPayable - paidInr));

  let settlementStatus: Phase03SettlementStatus = 'UNPAID';
  if (paidInr >= netPayable && netPayable > 0) {
    settlementStatus = 'PAID';
  } else if (paidInr > 0 && dueAmountInr > 0) {
    settlementStatus = 'PARTIAL';
  } else if (pendingInr > 0) {
    settlementStatus = 'PENDING_VERIFICATION';
  } else if (hasRefund && paidInr === 0) {
    settlementStatus = 'REFUNDED';
  } else if (netPayable === 0) {
    settlementStatus = 'PAID';
  }

  return {
    grossMrpInr: grossMrp,
    offerDiscountInr: offerDisc,
    extraDiscountInr: extraDisc,
    netPayableInr: netPayable,
    paidInr,
    pendingInr,
    dueAmountInr,
    settlementStatus,
  };
}

/**
 * Determines whether a newly recorded payment is allowed to be immediately VERIFIED
 * or MUST wait in PENDING_VERIFICATION until Accounts / Gateway HMAC verification.
 */
export function resolveInitialPaymentStatus(
  mode: Phase03PaymentMode,
  cashConfirmedInDrawer: boolean,
  canCollectCash: boolean,
): Phase03PaymentStatus {
  if (mode === 'CASH' && cashConfirmedInDrawer && canCollectCash) {
    return 'VERIFIED';
  }
  // UPI, BANK_TRANSFER, and GATEWAY can NEVER self-verify on client submission.
  return 'PENDING_VERIFICATION';
}
