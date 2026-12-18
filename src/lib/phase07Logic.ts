/**
 * Pure Phase 07 Franchise, Compliance & NABL/QMS domain logic:
 * - Franchise lifecycle approval & activation gates (no skipping verification/inspection/licence/agreement!)
 * - Renewal alert classifier (EXPIRED / CRITICAL <=30d / WARNING <=60d / UPCOMING <=90d / VALID)
 * - IQC Z-score & Westgard rule evaluator (1-2s, 1-3s)
 * - EQAS / PT Z-score evaluator
 * - Risk Register 5x5 matrix scorer
 * - HARD ACCREDITATION GUARD: Never automatically declare an unapproved centre or test NABL accredited!
 */

export type FranchiseStage =
  | 'APPLIED'
  | 'UNDER_VERIFICATION'
  | 'SITE_INSPECTED'
  | 'LICENCE_VERIFIED'
  | 'AGREEMENT_SIGNED'
  | 'APPROVED'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'CLOSED'
  | 'REJECTED';

export interface FranchiseGateState {
  applicantVerified: boolean;
  siteInspectionScore: number | null;
  licenceVerified: boolean;
  agreementSigned: boolean;
  agreementExpiryDate: string | null;
  trainingCompletedCount: number;
}

export function evaluateFranchiseApprovalGate(state: FranchiseGateState): {
  allowed: boolean;
  missing: string[];
} {
  const missing: string[] = [];
  if (!state.applicantVerified) missing.push('Applicant verification');
  if (state.siteInspectionScore === null || state.siteInspectionScore < 70) {
    missing.push('Site inspection score >= 70%');
  }
  if (!state.licenceVerified) missing.push('Verified licence documents');
  if (!state.agreementSigned) missing.push('Signed franchise agreement');
  return { allowed: missing.length === 0, missing };
}

export function evaluateFranchiseActivationGate(
  state: FranchiseGateState & { stage: FranchiseStage },
  now: Date = new Date(),
): { allowed: boolean; missing: string[] } {
  const missing: string[] = [];
  if (state.stage !== 'APPROVED' && state.stage !== 'SUSPENDED') {
    missing.push('Centre approval required before activation');
  }
  const approval = evaluateFranchiseApprovalGate(state);
  missing.push(...approval.missing);
  if (state.trainingCompletedCount < 1) {
    missing.push('At least 1 completed staff training record');
  }
  if (!state.agreementExpiryDate || new Date(state.agreementExpiryDate).getTime() <= now.getTime()) {
    missing.push('Valid unexpired agreement expiry date');
  }
  return { allowed: missing.length === 0, missing };
}

export type RenewalAlertLevel = 'EXPIRED' | 'DUE_30' | 'DUE_60' | 'DUE_90' | 'VALID' | 'NO_EXPIRY';

export function classifyRenewalAlert(
  expiryDate: string | Date | null | undefined,
  now: Date = new Date(),
): { level: RenewalAlertLevel; daysRemaining: number | null } {
  if (!expiryDate) return { level: 'NO_EXPIRY', daysRemaining: null };
  const exp = typeof expiryDate === 'string' ? new Date(expiryDate) : expiryDate;
  if (Number.isNaN(exp.getTime())) return { level: 'NO_EXPIRY', daysRemaining: null };
  const daysRemaining = Math.floor((exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  if (daysRemaining < 0) return { level: 'EXPIRED', daysRemaining };
  if (daysRemaining <= 30) return { level: 'DUE_30', daysRemaining };
  if (daysRemaining <= 60) return { level: 'DUE_60', daysRemaining };
  if (daysRemaining <= 90) return { level: 'DUE_90', daysRemaining };
  return { level: 'VALID', daysRemaining };
}

export function evaluateIqcRun(params: {
  observedValue: number;
  targetMean: number;
  targetSd: number;
}): { zScore: number; westgardFlag: 'OK' | 'WARNING_1_2S' | 'REJECT_1_3S'; status: 'PASS' | 'WARNING' | 'FAIL' } {
  const sd = Math.max(0.0001, Math.abs(params.targetSd));
  const zScore = Number(((params.observedValue - params.targetMean) / sd).toFixed(2));
  const absZ = Math.abs(zScore);
  if (absZ > 3) return { zScore, westgardFlag: 'REJECT_1_3S', status: 'FAIL' };
  if (absZ > 2) return { zScore, westgardFlag: 'WARNING_1_2S', status: 'WARNING' };
  return { zScore, westgardFlag: 'OK', status: 'PASS' };
}

export function evaluateEqasScore(zScore: number): 'SATISFACTORY' | 'QUESTIONABLE' | 'UNSATISFACTORY' {
  const absZ = Math.abs(zScore);
  if (absZ <= 2) return 'SATISFACTORY';
  if (absZ < 3) return 'QUESTIONABLE';
  return 'UNSATISFACTORY';
}

export function computeRiskMatrix(likelihood: number, impact: number): {
  score: number;
  level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
} {
  const l = Math.max(1, Math.min(5, Math.round(likelihood)));
  const i = Math.max(1, Math.min(5, Math.round(impact)));
  const score = l * i;
  if (score >= 16) return { score, level: 'CRITICAL' };
  if (score >= 10) return { score, level: 'HIGH' };
  if (score >= 5) return { score, level: 'MEDIUM' };
  return { score, level: 'LOW' };
}

/**
 * HARD GUARD: Never automatically declare an unapproved centre or test as NABL accredited.
 * Explicit Quality Manager / Admin approval with valid certificate, dates, verified evidence,
 * and active centre/lab status is mandatory before status === 'ACCREDITED'.
 */
export function evaluateNablAccreditationGuard(params: {
  actorRole: string;
  requestedStatus: 'PENDING' | 'APPLIED' | 'ASSESSMENT' | 'ACCREDITED' | 'SUSPENDED' | 'EXPIRED' | 'WITHDRAWN';
  centreApproved: boolean;
  certificateNumber: string | null | undefined;
  validFrom: string | null | undefined;
  validUntil: string | null | undefined;
  documentVerified: boolean;
  now?: Date;
}): { allowed: boolean; reason: string } {
  if (params.requestedStatus !== 'ACCREDITED') {
    return { allowed: true, reason: 'Non-accredited lifecycle state permitted.' };
  }

  const allowedRoles = ['SUPER_ADMIN', 'CENTRAL_ADMIN', 'QUALITY_MANAGER'];
  if (!allowedRoles.includes(params.actorRole)) {
    return {
      allowed: false,
      reason: 'Only Quality Manager or Network Admin can mark a centre/test as NABL ACCREDITED.',
    };
  }
  if (!params.centreApproved) {
    return {
      allowed: false,
      reason: 'Unapproved centre/branch cannot be declared NABL accredited.',
    };
  }
  if (!params.certificateNumber || params.certificateNumber.trim().length < 4) {
    return {
      allowed: false,
      reason: 'Valid NABL certificate number is mandatory before accreditation approval.',
    };
  }
  if (!params.documentVerified) {
    return {
      allowed: false,
      reason: 'Supporting accreditation certificate document must be verified first.',
    };
  }
  if (!params.validFrom || !params.validUntil) {
    return {
      allowed: false,
      reason: 'Certificate valid-from and valid-until dates are required.',
    };
  }
  const now = params.now ?? new Date();
  const exp = new Date(params.validUntil);
  if (Number.isNaN(exp.getTime()) || exp.getTime() <= now.getTime()) {
    return {
      allowed: false,
      reason: 'Expired NABL certificate cannot be marked ACCREDITED.',
    };
  }
  return { allowed: true, reason: 'Accreditation evidence and authority verified.' };
}
