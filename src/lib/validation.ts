import { z } from 'zod';
import type {
  AccreditedScope,
  Branch,
  Invoice,
  SpecimenRepeatability,
  TrfOrder,
} from '../types/domain';

export const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
export const CODE_REGEX = /^[A-Z0-9_-]{2,32}$/;
export const PINCODE_REGEX = /^[0-9]{6}$/;

export const TrfInputSchema = z.object({
  branchId: z.string().regex(ID_REGEX, 'Invalid branch identifier'),
  patientName: z.string().trim().min(2).max(120),
  patientAge: z.number().min(0).max(125),
  patientGender: z.enum(['M', 'F', 'O']),
  clinicalHistory: z.string().trim().max(1000).optional().default(''),
  testCodes: z.array(z.string().regex(CODE_REGEX)).min(1).max(30),
  collectionMode: z.enum(['WALK_IN', 'HOME_COLLECTION', 'B2B_PICKUP']),
  dpdpConsentAccepted: z.literal(true, {
    message: 'DPDP privacy consent is mandatory before registration.',
  }),
});

export const PublicEnquirySchema = z.object({
  enquiryType: z.enum([
    'HOME_COLLECTION',
    'CORPORATE_CHECKUP',
    'HEALTH_CAMP',
    'DOCTOR_REG',
    'CONTACT',
    'FEEDBACK',
  ]),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  phone: z.string().trim().min(7, 'Enter a valid phone number').max(24),
  city: z.string().trim().min(2, 'Enter city').max(80),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const FranchiseEnquirySchema = z.object({
  applicantName: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  stateCode: z.string().trim().min(2).max(10),
  phone: z.string().trim().min(7).max(24),
  email: z.string().trim().email().max(140),
});

export function inviteKeyFromEmail(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export const RoleInviteInputSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid Google email address').max(160),
  displayName: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  role: z.enum([
    'SUPER_ADMIN',
    'CENTRAL_ADMIN',
    'FRANCHISE_OWNER',
    'COLLECTION_CENTRE',
    'DOCTOR',
    'PATIENT',
    'RECEPTION',
    'PHLEBOTOMIST',
    'SAMPLE_ACCESSION',
    'LAB_TECHNICIAN',
    'PATHOLOGIST',
    'CONSULTING_PATHOLOGIST',
    'QUALITY_MANAGER',
    'ACCOUNTS',
    'LOGISTICS',
    'HR',
    'COMPLIANCE',
  ]),
  primaryBranchId: z.string().regex(ID_REGEX, 'Invalid primary branch'),
  assignedBranchIds: z.array(z.string().regex(ID_REGEX)).max(25),
  mfaRequired: z.boolean(),
  councilRegNo: z.string().trim().max(48).optional(),
});

export const TestCatalogInputSchema = z
  .object({
    testCode: z.string().trim().toUpperCase().regex(CODE_REGEX, 'Test code must be 2–32 chars (A-Z, 0-9, _, -)'),
    name: z.string().trim().min(2).max(140),
    category: z.string().trim().min(2).max(64),
    method: z.string().trim().min(2).max(120),
    sampleType: z.string().trim().min(2).max(80),
    containerType: z.string().trim().min(2).max(80),
    volumeRequired: z.string().trim().min(1).max(64),
    fastingRequired: z.boolean(),
    collectionInstructions: z.string().trim().max(320),
    specimenRepeatability: z.enum(['REPEATABLE', 'LIMITED_REPEAT', 'NON_REPEATABLE']),
    specialtyDeck: z.enum([
      'HEMATOLOGY',
      'CLINICAL_PATHOLOGY',
      'CYTOPATHOLOGY',
      'HISTOPATHOLOGY',
      'MICROBIOLOGY',
      'BIOCHEMISTRY',
      'IMMUNOLOGY',
    ]),
    tatHours: z.number().min(1).max(720),
    mrpInr: z.number().min(0),
    offerPriceInr: z.number().min(0),
    defaultPerformingLabId: z.string().regex(ID_REGEX),
    isOutsourced: z.boolean(),
  })
  .refine((data) => data.offerPriceInr <= data.mrpInr, {
    message: 'Offer price cannot exceed MRP.',
    path: ['offerPriceInr'],
  });

export const HealthPackageInputSchema = z
  .object({
    id: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,48}$/, 'Package code must be 2–48 chars (A-Z, 0-9, _, -)'),
    name: z.string().trim().min(2).max(140),
    tagline: z.string().trim().min(2).max(240),
    testCodes: z.array(z.string().regex(CODE_REGEX)).min(1, 'Select at least 1 test').max(40),
    mrpInr: z.number().min(0),
    offerPriceInr: z.number().min(0),
    fastingRequired: z.boolean(),
    idealFor: z.string().trim().min(2).max(160),
    applicableStates: z.array(z.string().trim().min(2).max(10)).min(1).max(36),
  })
  .refine((data) => data.offerPriceInr <= data.mrpInr, {
    message: 'Offer price cannot exceed MRP.',
    path: ['offerPriceInr'],
  });

export interface RepeatabilityGuardResult {
  repeatAllowed: boolean;
  requiresClinicianEscalation: boolean;
  message: string;
}

/**
 * Enforces medical safety for rejected specimens:
 * Routine re-collection is strictly prohibited for NON_REPEATABLE specimens (e.g., biopsy, CSF, bone marrow).
 */
export function evaluateSpecimenRejectionPolicy(
  repeatability: SpecimenRepeatability,
): RepeatabilityGuardResult {
  if (repeatability === 'NON_REPEATABLE') {
    return {
      repeatAllowed: false,
      requiresClinicianEscalation: true,
      message:
        'Routine repeat collection is prohibited for non-repeatable specimens (Biopsy/CSF/FNAC). Escalated to Pathologist and Ordering Clinician.',
    };
  }
  if (repeatability === 'LIMITED_REPEAT') {
    return {
      repeatAllowed: false,
      requiresClinicianEscalation: true,
      message:
        'Limited-repeat specimen requires Pathologist and Doctor review before re-collection can be authorized.',
    };
  }
  return {
    repeatAllowed: true,
    requiresClinicianEscalation: false,
    message: 'Standard repeatable specimen: Phlebotomy re-collection request authorized.',
  };
}

export interface FinancialReleaseDecision {
  canReleaseReport: boolean;
  reason: string;
  requiresAccountsApproval: boolean;
}

/**
 * Enforces report release financial rules:
 * - Uploaded payment screenshots NEVER count as settlement.
 * - Unapproved credit requires verified online prepayment or Accounts UTR settlement.
 * - Critical/emergency medical escalation overrides billing hold for patient safety.
 */
export function evaluateReportReleaseGate(
  invoice: Pick<
    Invoice,
    'sourceType' | 'settlementStatus' | 'gatewayVerified' | 'emergencyOverride' | 'netPayableInr' | 'paidInr'
  >,
  hasUnacknowledgedCriticalAlert = false,
): FinancialReleaseDecision {
  if (invoice.emergencyOverride || hasUnacknowledgedCriticalAlert) {
    return {
      canReleaseReport: true,
      reason: 'Emergency medical / critical-value release exception active (accounts follow-up flagged).',
      requiresAccountsApproval: false,
    };
  }

  if (invoice.sourceType === 'APPROVED_CREDIT') {
    return {
      canReleaseReport: true,
      reason: 'Approved institutional B2B credit account within sanctioned terms.',
      requiresAccountsApproval: false,
    };
  }

  if (invoice.settlementStatus === 'PAID' && (invoice.gatewayVerified || invoice.paidInr >= invoice.netPayableInr)) {
    return {
      canReleaseReport: true,
      reason: invoice.gatewayVerified
        ? 'Verified payment gateway settlement confirmed.'
        : 'Full settlement reconciled by Accounts.',
      requiresAccountsApproval: false,
    };
  }

  if (invoice.settlementStatus === 'PENDING_VERIFICATION') {
    return {
      canReleaseReport: false,
      reason:
        'Payment reference/screenshot is pending Accounts UTR verification and cannot unlock report release.',
      requiresAccountsApproval: true,
    };
  }

  return {
    canReleaseReport: false,
    reason: 'Outstanding balance due. Verified online prepayment or Accounts reconciliation required before report download.',
    requiresAccountsApproval: true,
  };
}

export interface PerformingLabScopeResult {
  performingLabId: string;
  performingLabName: string;
  performingLabAddress: string;
  isNablAccreditedForTest: boolean;
  nablCertNo?: string;
}

/**
 * Never implies network-wide NABL accreditation: resolves actual performing lab
 * and checks test-specific active NABL scope for that exact lab + testCode.
 */
export function resolvePerformingLabNablScope(
  performingLab: Branch | undefined,
  testCode: string,
  scopes: AccreditedScope[],
  referenceDateIso = new Date().toISOString().slice(0, 10),
): PerformingLabScopeResult {
  if (!performingLab) {
    return {
      performingLabId: 'UNKNOWN',
      performingLabName: 'Unassigned Processing Laboratory',
      performingLabAddress: 'Address pending assignment',
      isNablAccreditedForTest: false,
    };
  }

  const matchingScope = scopes.find(
    (s) =>
      s.branchId === performingLab.id &&
      s.testCode === testCode &&
      s.active &&
      s.validUntil >= referenceDateIso,
  );

  const accredited = Boolean(performingLab.isNablAccredited && matchingScope);

  return {
    performingLabId: performingLab.id,
    performingLabName: performingLab.name,
    performingLabAddress: `${performingLab.address}, ${performingLab.city}, ${performingLab.stateCode} - ${performingLab.pincode}`,
    isNablAccreditedForTest: accredited,
    nablCertNo: accredited ? matchingScope?.nablCertNo ?? performingLab.nablCertNo : undefined,
  };
}

export function maskPatientTrfForPublicTracking(trf: TrfOrder): {
  orderNumber: string;
  initials: string;
  status: string;
  collectionMode: string;
  testCount: number;
  createdAt: string;
} {
  const parts = trf.patientName.trim().split(/\s+/);
  const initials = parts.map((p) => `${p[0]?.toUpperCase() ?? ''}***`).join(' ');
  return {
    orderNumber: trf.orderNumber,
    initials,
    status: trf.status,
    collectionMode: trf.collectionMode,
    testCount: trf.testCodes.length,
    createdAt: trf.createdAt,
  };
}
