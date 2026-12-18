import { describe, expect, it } from 'vitest';
import {
  HealthPackageInputSchema,
  RoleInviteInputSchema,
  TestCatalogInputSchema,
  TrfInputSchema,
  evaluateReportReleaseGate,
  evaluateSpecimenRejectionPolicy,
  inviteKeyFromEmail,
  maskPatientTrfForPublicTracking,
  resolvePerformingLabNablScope,
} from '../src/lib/validation';
import {
  ROLE_DEFINITIONS,
  ROLE_PERMISSIONS,
  canAccessBranch,
  canAccessModule,
  canSignOffReport,
  hasPermission,
  isGlobalRole,
} from '../src/lib/permissions';
import type { UserRole } from '../src/types/domain';
import {
  buildInvoicePdfBuffer,
  classifyDueAgingBucket,
  computeFranchiseSettlement,
  evaluateExpiringAccessToken,
  evaluateFinancialClearance,
} from '../src/lib/financeCommsLogic';
import {
  classifyRenewalAlert,
  computeRiskMatrix,
  evaluateEqasScore,
  evaluateFranchiseActivationGate,
  evaluateFranchiseApprovalGate,
  evaluateIqcRun,
  evaluateNablAccreditationGuard,
} from '../src/lib/phase07Logic';
import {
  buildPublicJsonLd,
  buildWhatsAppLink,
  isValidEnquiryTransition,
  isVerifiedPublicAccreditation,
  sanitizeExternalHttpsUrl,
  slugifyPostTitle,
} from '../src/lib/phase08Logic';
import {
  ACCREDITED_SCOPES,
  DEMO_TRFS,
  NETWORK_BRANCHES,
} from '../src/data/networkCatalog';
import type { UserAccount } from '../src/types/domain';
import {
  computeInvoiceLedger,
  formatUniquePatientId,
  normalizePhoneDigits,
  resolveInitialPaymentStatus,
  sanitizeUploadFileName,
  scoreDuplicatePatient,
  verifyFileMagicBytes,
} from '../src/lib/trfLogic';
import {
  encodeCode128B,
  evaluateRecollectionEligibility,
  evaluateTemperatureExcursion,
  groupTestsIntoContainers,
  validateSpecimenBarcodeScan,
} from '../src/lib/specimenLogic';
import {
  LIS_DEPARTMENTS,
  buildEmptyStructuredPayload,
  evaluateParameterFlag,
  evaluatePathologistSignOffGuard,
  isSafeExternalTileUrl,
  mapSpecialtyDeckToDepartment,
  parseAnalyzerPayload,
  summarizeResultFlags,
} from '../src/lib/lisLogic';

describe('Specimen Safety & Non-Repeatable Guard', () => {
  it('blocks routine repeat collection for NON_REPEATABLE biopsy/CSF specimens', () => {
    const decision = evaluateSpecimenRejectionPolicy('NON_REPEATABLE');
    expect(decision.repeatAllowed).toBe(false);
    expect(decision.requiresClinicianEscalation).toBe(true);
  });

  it('requires escalation for LIMITED_REPEAT specimens', () => {
    const decision = evaluateSpecimenRejectionPolicy('LIMITED_REPEAT');
    expect(decision.repeatAllowed).toBe(false);
    expect(decision.requiresClinicianEscalation).toBe(true);
  });

  it('allows standard re-collection for REPEATABLE blood/urine specimens', () => {
    const decision = evaluateSpecimenRejectionPolicy('REPEATABLE');
    expect(decision.repeatAllowed).toBe(true);
    expect(decision.requiresClinicianEscalation).toBe(false);
  });
});

describe('Billing Integrity & Financial Release Gate', () => {
  it('never treats uploaded payment screenshot / PENDING_VERIFICATION as settled', () => {
    const gate = evaluateReportReleaseGate({
      sourceType: 'RETAIL',
      settlementStatus: 'PENDING_VERIFICATION',
      gatewayVerified: false,
      emergencyOverride: false,
      netPayableInr: 1200,
      paidInr: 0,
    });
    expect(gate.canReleaseReport).toBe(false);
    expect(gate.requiresAccountsApproval).toBe(true);
  });

  it('blocks unapproved credit with unpaid balance', () => {
    const gate = evaluateReportReleaseGate({
      sourceType: 'UNAPPROVED_CREDIT',
      settlementStatus: 'UNPAID',
      gatewayVerified: false,
      emergencyOverride: false,
      netPayableInr: 2500,
      paidInr: 0,
    });
    expect(gate.canReleaseReport).toBe(false);
  });

  it('allows report release when payment gateway webhook settlement is verified', () => {
    const gate = evaluateReportReleaseGate({
      sourceType: 'RETAIL',
      settlementStatus: 'PAID',
      gatewayVerified: true,
      emergencyOverride: false,
      netPayableInr: 1200,
      paidInr: 1200,
    });
    expect(gate.canReleaseReport).toBe(true);
  });

  it('allows report release under emergency medical / critical value override', () => {
    const gate = evaluateReportReleaseGate(
      {
        sourceType: 'UNAPPROVED_CREDIT',
        settlementStatus: 'UNPAID',
        gatewayVerified: false,
        emergencyOverride: false,
        netPayableInr: 1800,
        paidInr: 0,
      },
      true,
    );
    expect(gate.canReleaseReport).toBe(true);
  });
});

describe('Test-Specific & Performing-Lab NABL Scope Truthfulness', () => {
  it('returns accredited true ONLY when performing lab AND specific testCode have active NABL scope', () => {
    const delhiLab = NETWORK_BRANCHES.find((b) => b.id === 'LAB-DEL-01');
    const cbcScope = resolvePerformingLabNablScope(
      delhiLab,
      'CBC-01',
      ACCREDITED_SCOPES,
      '2026-06-01',
    );
    expect(cbcScope.isNablAccreditedForTest).toBe(true);
    expect(cbcScope.nablCertNo).toBe('MC-4821');
  });

  it('returns accredited false for collection centres and non-scoped regional labs', () => {
    const jaipurCc = NETWORK_BRANCHES.find((b) => b.id === 'CC-JAI-01');
    const blrLab = NETWORK_BRANCHES.find((b) => b.id === 'LAB-BLR-01');
    expect(
      resolvePerformingLabNablScope(jaipurCc, 'CBC-01', ACCREDITED_SCOPES, '2026-06-01')
        .isNablAccreditedForTest,
    ).toBe(false);
    expect(
      resolvePerformingLabNablScope(blrLab, 'HISTO-BX-01', ACCREDITED_SCOPES, '2026-06-01')
        .isNablAccreditedForTest,
    ).toBe(false);
  });
});

describe('RBAC, Branch Isolation & Medical Sign-Off Guards', () => {
  const techUser: UserAccount = {
    uid: 'U-TECH-1',
    displayName: 'Branch Lab Tech',
    role: 'LAB_TECHNICIAN',
    primaryBranchId: 'LAB-DEL-01',
    assignedBranchIds: ['LAB-DEL-01'],
    mfaRequired: true,
    mfaEnrolled: true,
    status: 'ACTIVE',
  };

  const pathUser: UserAccount = {
    uid: 'U-PATH-1',
    displayName: 'Dr. Meera Iyer',
    role: 'PATHOLOGIST',
    primaryBranchId: 'LAB-DEL-01',
    assignedBranchIds: ['LAB-DEL-01'],
    mfaRequired: true,
    mfaEnrolled: true,
    councilRegNo: 'DMC-41892',
    status: 'ACTIVE',
  };

  it('prevents Lab Technician from accessing unauthorized branches or signing off clinical reports', () => {
    expect(canAccessBranch(techUser, 'LAB-DEL-01')).toBe(true);
    expect(canAccessBranch(techUser, 'LAB-MUM-01')).toBe(false);
    expect(canAccessModule(techUser, 'billing')).toBe(false);
    expect(canSignOffReport(techUser)).toBe(false);
  });

  it('permits qualified council-registered Pathologist to sign off reports', () => {
    expect(canSignOffReport(pathUser)).toBe(true);
    expect(canSignOffReport({ ...pathUser, councilRegNo: '' })).toBe(false);
  });
});

describe('Dirty Dozen Validation & DPDP Privacy Masking', () => {
  it('rejects TRF registration without explicit DPDP consent or invalid branch IDs', () => {
    const res = TrfInputSchema.safeParse({
      branchId: '../../etc/passwd',
      patientName: 'Aarav Sharma',
      patientAge: 34,
      patientGender: 'M',
      testCodes: ['CBC-01'],
      collectionMode: 'WALK_IN',
      dpdpConsentAccepted: false,
    });
    expect(res.success).toBe(false);
  });

  it('masks full patient name for public sample tracking', () => {
    const masked = maskPatientTrfForPublicTracking(DEMO_TRFS[0]);
    expect(masked.initials).not.toContain(DEMO_TRFS[0].patientName);
    expect(masked.initials).toContain('***');
  });
});

describe('Admin Role Invites, Test Catalogue & Health Package Validation', () => {
  it('normalizes Google emails identically to Firestore rule inviteKeyFromEmail()', () => {
    expect(inviteKeyFromEmail('Dr.Meera+Lab@AlphaLab.IN')).toBe('dr_meera_lab_alphalab_in');
  });

  it('validates role invites and blocks invalid branch paths', () => {
    const ok = RoleInviteInputSchema.safeParse({
      email: 'admin.ops@alphalabpathology.in',
      displayName: 'Operations Head',
      role: 'CENTRAL_ADMIN',
      primaryBranchId: 'LAB-DEL-01',
      assignedBranchIds: ['LAB-DEL-01', 'LAB-MUM-01'],
      mfaRequired: true,
    });
    expect(ok.success).toBe(true);

    const bad = RoleInviteInputSchema.safeParse({
      email: 'not-an-email',
      displayName: 'X',
      role: 'CENTRAL_ADMIN',
      primaryBranchId: '../root',
      assignedBranchIds: [],
      mfaRequired: true,
    });
    expect(bad.success).toBe(false);
  });

  it('rejects test and package pricing where offer price exceeds MRP', () => {
    const badTest = TestCatalogInputSchema.safeParse({
      testCode: 'VITD-01',
      name: '25-OH Vitamin D',
      category: 'Biochemistry',
      method: 'CLIA',
      sampleType: 'Serum',
      containerType: 'SST Yellow Top',
      volumeRequired: '3 mL',
      fastingRequired: false,
      collectionInstructions: 'Standard collection',
      specimenRepeatability: 'REPEATABLE',
      specialtyDeck: 'BIOCHEMISTRY',
      tatHours: 12,
      mrpInr: 1000,
      offerPriceInr: 1200,
      defaultPerformingLabId: 'LAB-DEL-01',
      isOutsourced: false,
    });
    expect(badTest.success).toBe(false);

    const badPkg = HealthPackageInputSchema.safeParse({
      id: 'PKG-TEST',
      name: 'Wellness Panel',
      tagline: 'Routine screening',
      testCodes: ['CBC-01'],
      mrpInr: 1000,
      offerPriceInr: 1500,
      fastingRequired: true,
      idealFor: 'Adults',
      applicableStates: ['DL'],
    });
    expect(badPkg.success).toBe(false);
  });
});

describe('All 17 Roles Access Control Matrix & Sign-Off Integrity', () => {
  const allRoles = Object.keys(ROLE_DEFINITIONS) as UserRole[];

  it('defines exactly 17 distinct portal roles with least-privilege module access', () => {
    expect(allRoles.length).toBe(17);

    for (const role of allRoles) {
      const account: UserAccount = {
        uid: `TEST-${role}`,
        displayName: ROLE_DEFINITIONS[role].label,
        role,
        primaryBranchId: 'LAB-DEL-01',
        assignedBranchIds: ROLE_DEFINITIONS[role].globalScope ? ['LAB-DEL-01', 'LAB-MUM-01'] : ['LAB-DEL-01'],
        mfaRequired: ROLE_DEFINITIONS[role].mfaRecommended,
        mfaEnrolled: true,
        councilRegNo: role === 'PATHOLOGIST' || role === 'CONSULTING_PATHOLOGIST' ? 'DMC-99100' : undefined,
        status: 'ACTIVE',
      };

      expect(canAccessModule(account, 'overview')).toBe(true);
      expect(canAccessModule({ ...account, status: 'SUSPENDED' }, 'overview')).toBe(false);
      expect(canAccessBranch({ ...account, status: 'SUSPENDED' }, 'LAB-DEL-01')).toBe(false);

      const expectedSigner = role === 'PATHOLOGIST' || role === 'CONSULTING_PATHOLOGIST';
      expect(canSignOffReport(account)).toBe(expectedSigner);
      expect(canAccessBranch(account, 'LAB-BLR-01')).toBe(ROLE_DEFINITIONS[role].globalScope);

      const expectedAdmin = role === 'SUPER_ADMIN' || role === 'CENTRAL_ADMIN';
      expect(canAccessModule(account, 'admin')).toBe(expectedAdmin);
    }
  });
});

describe('Phase 01 PBAC Permissions, Multi-Org & Master Data Security', () => {
  it('restricts org:manage strictly to SUPER_ADMIN and blocks suspended users from every permission', () => {
    expect(hasPermission({ role: 'SUPER_ADMIN', status: 'ACTIVE' }, 'org:manage')).toBe(true);
    expect(hasPermission({ role: 'CENTRAL_ADMIN', status: 'ACTIVE' }, 'org:manage')).toBe(false);
    expect(hasPermission({ role: 'SUPER_ADMIN', status: 'SUSPENDED' }, 'org:manage')).toBe(false);
    expect(hasPermission({ role: 'PATIENT', status: 'ACTIVE' }, 'master:read')).toBe(false);
    expect(hasPermission({ role: 'QUALITY_MANAGER', status: 'ACTIVE' }, 'mapping:write')).toBe(true);
    expect(hasPermission({ role: 'RECEPTION', status: 'ACTIVE' }, 'pricing:write')).toBe(false);
  });

  it('defines explicit PBAC permissions for all 17 roles and aligns global scope flags', () => {
    const roles = Object.keys(ROLE_DEFINITIONS) as UserRole[];
    expect(roles.length).toBe(17);
    for (const r of roles) {
      expect(Array.isArray(ROLE_PERMISSIONS[r])).toBe(true);
      expect(isGlobalRole(r)).toBe(ROLE_DEFINITIONS[r].globalScope);
    }
  });

  it('enforces report:sign strictly on PATHOLOGIST and CONSULTING_PATHOLOGIST', () => {
    const signers = (Object.keys(ROLE_PERMISSIONS) as UserRole[]).filter((r) =>
      ROLE_PERMISSIONS[r].includes('report:sign'),
    );
    expect(signers.sort()).toEqual(['CONSULTING_PATHOLOGIST', 'PATHOLOGIST']);
  });
});

describe('Phase 03 Patient, Private Documents, Discount & Payment Verification Guards', () => {
  it('generates readable unique patient IDs and normalizes Indian mobile digits', () => {
    expect(formatUniquePatientId(42, 2026)).toBe('ALP-P-2026-00042');
    expect(normalizePhoneDigits('+91 98765-43210')).toBe('9876543210');
  });

  it('detects duplicate patients on exact phone/name and ignores unrelated records', () => {
    const cand = {
      id: 1,
      patientId: 'ALP-P-2026-00001',
      fullName: 'Priya Verma',
      phone: '+91-9876543210',
      phoneDigits: '9876543210',
      ageYears: 32,
      gender: 'F',
      dob: '1994-05-12',
    };
    const strong = scoreDuplicatePatient(
      { fullName: 'priya verma', phone: '98765 43210', ageYears: 32 },
      cand,
    );
    expect(strong).not.toBeNull();
    expect(strong?.isStrongMatch).toBe(true);

    const none = scoreDuplicatePatient(
      { fullName: 'Rohan Mehta', phone: '9123456789', ageYears: 58 },
      cand,
    );
    expect(none).toBeNull();
  });

  it('verifies file magic bytes and sanitizes private upload filenames against path traversal', () => {
    const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj', 'ascii');
    const htmlFake = Buffer.from('<html><script>alert(1)</script></html>', 'ascii');
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

    expect(verifyFileMagicBytes(pdfBuf, 'application/pdf')).toBe(true);
    expect(verifyFileMagicBytes(htmlFake, 'application/pdf')).toBe(false);
    expect(verifyFileMagicBytes(pngBuf, 'image/png')).toBe(true);
    expect(verifyFileMagicBytes(jpgBuf, 'image/jpeg')).toBe(true);
    expect(sanitizeUploadFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeUploadFileName('C:\\fakepath\\usg report (1).pdf')).toBe('usg_report__1_.pdf');
  });

  it('never allows unverified UPI/Bank/Gateway payments to mark an invoice PAID or reduce due balance', () => {
    expect(resolveInitialPaymentStatus('UPI', false, true)).toBe('PENDING_VERIFICATION');
    expect(resolveInitialPaymentStatus('BANK_TRANSFER', true, true)).toBe('PENDING_VERIFICATION');
    expect(resolveInitialPaymentStatus('GATEWAY', true, true)).toBe('PENDING_VERIFICATION');
    expect(resolveInitialPaymentStatus('CASH', false, true)).toBe('PENDING_VERIFICATION');
    expect(resolveInitialPaymentStatus('CASH', true, false)).toBe('PENDING_VERIFICATION');
    expect(resolveInitialPaymentStatus('CASH', true, true)).toBe('VERIFIED');

    const unverifiedLedger = computeInvoiceLedger({
      grossMrpInr: 1000,
      offerDiscountInr: 200,
      approvedExtraDiscountInr: 0,
      payments: [{ amountInr: 800, status: 'PENDING_VERIFICATION' }],
    });
    expect(unverifiedLedger.netPayableInr).toBe(800);
    expect(unverifiedLedger.paidInr).toBe(0);
    expect(unverifiedLedger.pendingInr).toBe(800);
    expect(unverifiedLedger.dueAmountInr).toBe(800);
    expect(unverifiedLedger.settlementStatus).toBe('PENDING_VERIFICATION');
  });

  it('tracks partial verified payments, approved extra discounts, and full settlement accurately', () => {
    const partial = computeInvoiceLedger({
      grossMrpInr: 2000,
      offerDiscountInr: 500,
      approvedExtraDiscountInr: 100,
      payments: [
        { amountInr: 600, status: 'VERIFIED' },
        { amountInr: 300, status: 'PENDING_VERIFICATION' },
      ],
    });
    expect(partial.netPayableInr).toBe(1400);
    expect(partial.paidInr).toBe(600);
    expect(partial.pendingInr).toBe(300);
    expect(partial.dueAmountInr).toBe(800);
    expect(partial.settlementStatus).toBe('PARTIAL');

    const full = computeInvoiceLedger({
      grossMrpInr: 2000,
      offerDiscountInr: 500,
      approvedExtraDiscountInr: 100,
      payments: [
        { amountInr: 600, status: 'VERIFIED' },
        { amountInr: 800, status: 'VERIFIED' },
      ],
    });
    expect(full.dueAmountInr).toBe(0);
    expect(full.settlementStatus).toBe('PAID');
  });
});

describe('Phase 04 Specimen Management, Barcode Guards & Cold-Chain Logic', () => {
  it('encodes ISO/IEC 15417 Code 128B barcodes with Mod-103 checksum and safe fallbacks', () => {
    const encoded = encodeCode128B('SMP-261218-0001');
    expect(encoded.bars.length).toBeGreaterThan(30);
    expect(encoded.totalWidth).toBeGreaterThan(100);
    expect(encoded.checksum).toBeGreaterThanOrEqual(0);
    expect(encoded.checksum).toBeLessThan(103);

    const emptyFallback = encodeCode128B('   \n\t'.replace(/ /g, ''));
    expect(emptyFallback.bars.length).toBeGreaterThan(10);
    expect(emptyFallback.totalWidth).toBeGreaterThan(40);

    const unicodeSafe = encodeCode128B('ALP✓123');
    expect(unicodeSafe.bars.length).toBeGreaterThan(10);
  });

  it('groups compatible tests into minimum containers while separating labs and escalating repeatability', () => {
    const plans = groupTestsIntoContainers([
      {
        testCode: 'CBC-01',
        sampleType: 'Whole Blood',
        containerType: 'Lavender EDTA',
        performingLabId: 'LAB-DEL-01',
        repeatability: 'REPEATABLE',
        isOutsourced: false,
      },
      {
        testCode: 'HBA1C-01',
        sampleType: 'Whole Blood',
        containerType: 'Lavender EDTA',
        performingLabId: 'LAB-DEL-01',
        repeatability: 'LIMITED_REPEAT',
        isOutsourced: false,
      },
      {
        testCode: 'HISTO-BX-01',
        sampleType: 'Whole Blood',
        containerType: 'Lavender EDTA',
        performingLabId: 'LAB-DEL-01',
        repeatability: 'NON_REPEATABLE',
        isOutsourced: true,
      },
      {
        testCode: 'LIPID-01',
        sampleType: 'Serum',
        containerType: 'SST Yellow Top',
        performingLabId: 'LAB-DEL-01',
        repeatability: 'REPEATABLE',
        isOutsourced: false,
      },
      {
        testCode: 'CBC-REF',
        sampleType: 'Whole Blood',
        containerType: 'Lavender EDTA',
        performingLabId: 'LAB-MUM-01',
        repeatability: 'REPEATABLE',
        isOutsourced: false,
      },
    ]);

    expect(plans.length).toBe(3);
    const delhiEdta = plans.find(
      (p) => p.containerType === 'Lavender EDTA' && p.destinationLabId === 'LAB-DEL-01',
    );
    expect(delhiEdta?.testCodes).toEqual(['CBC-01', 'HBA1C-01', 'HISTO-BX-01']);
    expect(delhiEdta?.repeatability).toBe('NON_REPEATABLE');
    expect(delhiEdta?.isOutsourced).toBe(true);
  });

  it('blocks mismatched order/patient scans, duplicate processing, and invalid specimen statuses', () => {
    const registered = {
      barcodeValue: 'SMP-261218-0001',
      orderNumber: 'TRF-2026-0001',
      patientUidCode: 'ALP-P-2026-00001',
      status: 'REGISTERED',
      repeatability: 'REPEATABLE' as const,
    };

    expect(
      validateSpecimenBarcodeScan(registered, {
        expectedOrderNumber: 'TRF-2026-0001',
        expectedPatientId: 'ALP-P-2026-00001',
        scanContext: 'COLLECT',
      }).code,
    ).toBe('OK');

    expect(
      validateSpecimenBarcodeScan(registered, {
        expectedOrderNumber: 'TRF-2026-9999',
        scanContext: 'COLLECT',
      }).code,
    ).toBe('MISMATCH_ORDER');

    expect(
      validateSpecimenBarcodeScan(registered, {
        expectedPatientId: 'ALP-P-2026-99999',
        scanContext: 'VIEW',
      }).code,
    ).toBe('MISMATCH_PATIENT');

    expect(
      validateSpecimenBarcodeScan({ ...registered, status: 'COLLECTED' }, { scanContext: 'COLLECT' }).code,
    ).toBe('DUPLICATE_PROCESSING');

    expect(
      validateSpecimenBarcodeScan({ ...registered, status: 'ACCEPTED' }, { scanContext: 'ACCEPT' }).code,
    ).toBe('DUPLICATE_PROCESSING');

    expect(
      validateSpecimenBarcodeScan({ ...registered, status: 'PROCESSING' }, { scanContext: 'PROCESS' }).code,
    ).toBe('DUPLICATE_PROCESSING');

    expect(
      validateSpecimenBarcodeScan({ ...registered, status: 'REJECTED' }, { scanContext: 'ACCEPT' }).code,
    ).toBe('BLOCKED_STATUS');

    expect(
      validateSpecimenBarcodeScan({ ...registered, status: 'MISSING' }, { scanContext: 'DISPATCH' }).code,
    ).toBe('BLOCKED_STATUS');
  });

  it('strictly blocks routine recollection for NON_REPEATABLE and unauthorized LIMITED_REPEAT specimens', () => {
    const nonRep = evaluateRecollectionEligibility('NON_REPEATABLE', true);
    expect(nonRep.allowed).toBe(false);
    expect(nonRep.targetStatusOnReject).toBe('ESCALATED_CLINICIAN');

    const limUnauth = evaluateRecollectionEligibility('LIMITED_REPEAT', false);
    expect(limUnauth.allowed).toBe(false);
    expect(limUnauth.targetStatusOnReject).toBe('ESCALATED_CLINICIAN');

    const limAuth = evaluateRecollectionEligibility('LIMITED_REPEAT', true);
    expect(limAuth.allowed).toBe(true);

    const rep = evaluateRecollectionEligibility('REPEATABLE', false);
    expect(rep.allowed).toBe(true);
    expect(rep.targetStatusOnReject).toBe('REJECTED');
  });

  it('detects cold-chain temperature excursions with warning vs critical severity', () => {
    expect(evaluateTemperatureExcursion(4.5, 2, 8)).toMatchObject({
      isExcursion: false,
      severity: 'OK',
    });
    expect(evaluateTemperatureExcursion(10.0, 2, 8)).toMatchObject({
      isExcursion: true,
      severity: 'WARNING',
    });
    expect(evaluateTemperatureExcursion(14.5, 2, 8)).toMatchObject({
      isExcursion: true,
      severity: 'CRITICAL',
    });
    expect(evaluateTemperatureExcursion(-3.0, 2, 8)).toMatchObject({
      isExcursion: true,
      severity: 'CRITICAL',
    });
  });
});

describe('Phase 05 Advanced LIS Workstations, Sign-Off Guard, Analyzer & WSI Safety', () => {
  it('defines all 9 distinct LIS departments with structured GBP/Cyto/Histo/IHC/Micro templates', () => {
    expect(LIS_DEPARTMENTS.length).toBe(9);
    expect(buildEmptyStructuredPayload('HAEMATOLOGY').gbp).toBeDefined();
    expect(buildEmptyStructuredPayload('CYTOPATHOLOGY').cyto).toBeDefined();
    expect(buildEmptyStructuredPayload('HISTOPATHOLOGY').histo).toBeDefined();
    expect(buildEmptyStructuredPayload('IMMUNOHISTOCHEMISTRY').ihc?.markers.length).toBeGreaterThan(0);
    expect(buildEmptyStructuredPayload('MICROBIOLOGY').micro?.astPanel.length).toBeGreaterThan(0);

    expect(mapSpecialtyDeckToDepartment('HISTOPATHOLOGY', '')).toBe('HISTOPATHOLOGY');
    expect(mapSpecialtyDeckToDepartment('', 'Peripheral Smear GBP')).toBe('HAEMATOLOGY');
    expect(mapSpecialtyDeckToDepartment('IHC', 'Pathology')).toBe('IMMUNOHISTOCHEMISTRY');
  });

  it('auto-flags low, high, abnormal, and critical/panic values accurately', () => {
    expect(evaluateParameterFlag({ value: '4.2', refLow: '3.5', refHigh: '5.1', panicLow: '2.8', panicHigh: '6.2' })).toBe('NORMAL');
    expect(evaluateParameterFlag({ value: '3.1', refLow: '3.5', refHigh: '5.1', panicLow: '2.8', panicHigh: '6.2' })).toBe('LOW');
    expect(evaluateParameterFlag({ value: '5.8', refLow: '3.5', refHigh: '5.1', panicLow: '2.8', panicHigh: '6.2' })).toBe('HIGH');
    expect(evaluateParameterFlag({ value: '2.5', refLow: '3.5', refHigh: '5.1', panicLow: '2.8', panicHigh: '6.2' })).toBe('CRITICAL_LOW');
    expect(evaluateParameterFlag({ value: '6.9', refLow: '3.5', refHigh: '5.1', panicLow: '2.8', panicHigh: '6.2' })).toBe('CRITICAL_HIGH');
    expect(evaluateParameterFlag({ value: 'Blasts present' })).toBe('ABNORMAL');
    expect(evaluateParameterFlag({ value: 'Non-Reactive' })).toBe('NORMAL');

    const summary = summarizeResultFlags([
      { code: 'K', label: 'Potassium', value: '6.8', unit: 'mmol/L', refLow: '3.5', refHigh: '5.1', panicHigh: '6.2', refText: '3.5-5.1', flag: 'NORMAL' },
      { code: 'HB', label: 'Hb', value: '10.2', unit: 'g/dL', refLow: '12', refHigh: '16.5', refText: '12-16.5', flag: 'NORMAL' },
    ]);
    expect(summary.criticalCount).toBe(1);
    expect(summary.abnormalCount).toBe(1);
    expect(summary.hasCritical).toBe(true);
  });

  it('strictly blocks unqualified staff, admins, missing reg numbers, and AI actors from signing reports', () => {
    expect(evaluatePathologistSignOffGuard({ role: 'LAB_TECHNICIAN', status: 'ACTIVE', councilRegNo: 'DMC-1111' }).allowed).toBe(false);
    expect(evaluatePathologistSignOffGuard({ role: 'SUPER_ADMIN', status: 'ACTIVE', councilRegNo: 'DMC-1111' }).allowed).toBe(false);
    expect(evaluatePathologistSignOffGuard({ role: 'RECEPTION', status: 'ACTIVE', councilRegNo: 'DMC-1111' }).allowed).toBe(false);
    expect(evaluatePathologistSignOffGuard({ role: 'PATHOLOGIST', status: 'ACTIVE', councilRegNo: '', isAiActor: false }).allowed).toBe(false);
    expect(evaluatePathologistSignOffGuard({ role: 'PATHOLOGIST', status: 'ACTIVE', councilRegNo: 'DMC-41892', isAiActor: true }).allowed).toBe(false);
    expect(evaluatePathologistSignOffGuard({ role: 'PATHOLOGIST', status: 'ACTIVE', councilRegNo: 'DMC-41892', hasActiveMasterRecord: true, signingAuthority: false }).allowed).toBe(false);
    expect(evaluatePathologistSignOffGuard({ role: 'CONSULTING_PATHOLOGIST', status: 'ACTIVE', councilRegNo: 'MMC-20291', hasActiveMasterRecord: true, signingAuthority: true }).allowed).toBe(true);
  });

  it('parses CSV, HL7 OBX, and ASTM R| analyzer messages accurately', () => {
    const csv = parseAnalyzerPayload('CSV', 'barcode,analyteCode,value,unit,flag\nALP-1,HB,13.4,g/dL,NORMAL\nALP-1,K,6.5,mmol/L,CRITICAL');
    expect(csv.length).toBe(2);
    expect(csv[1].flag).toBe('CRITICAL');

    const hl7 = parseAnalyzerPayload('HL7', 'OBX|1|ALP-2|GLU^Glucose||410|mg/dL||HH');
    expect(hl7[0]).toMatchObject({ barcode: 'ALP-2', analyteCode: 'GLU', value: '410', flag: 'CRITICAL' });

    const astm = parseAnalyzerPayload('ASTM', 'R|1|^^^CREAT|1.8|mg/dL||H');
    expect(astm[0]).toMatchObject({ analyteCode: 'CREAT', value: '1.8', flag: 'HIGH' });
  });

  it('validates external WSI DZI/IIIF manifest URLs against unsafe schemes and private network targets', () => {
    expect(isSafeExternalTileUrl('https://slides.alphalabpathology.in/case1/slide.dzi')).toBe(true);
    expect(isSafeExternalTileUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalTileUrl('http://127.0.0.1:8080/slide.dzi')).toBe(false);
    expect(isSafeExternalTileUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isSafeExternalTileUrl('http://10.0.0.5/internal.json')).toBe(false);
    expect(isSafeExternalTileUrl('http://192.168.1.20/slide')).toBe(false);
    expect(isSafeExternalTileUrl('')).toBe(true);
  });
});

describe('Phase 06 Finance Clearance, Aging, Settlements, Tokens & PDF Invoices', () => {
  it('enforces configurable clearance rules while NEVER blocking critical medical communication', () => {
    const unpaidFullHold = evaluateFinancialClearance({
      rule: { mode: 'FULL_PAYMENT', minPaidPercent: 100 },
      netPayableInr: 1000,
      verifiedPaidInr: 0,
      isCriticalMedical: false,
    });
    expect(unpaidFullHold.allowed).toBe(false);
    expect(unpaidFullHold.bypassedForCritical).toBe(false);

    // HARD INVARIANT: Critical medical alert/report bypasses 0% paid hold unconditionally
    const criticalBypass = evaluateFinancialClearance({
      rule: { mode: 'FULL_PAYMENT', minPaidPercent: 100 },
      netPayableInr: 5000,
      verifiedPaidInr: 0,
      isCriticalMedical: true,
    });
    expect(criticalBypass.allowed).toBe(true);
    expect(criticalBypass.bypassedForCritical).toBe(true);

    const partialPass = evaluateFinancialClearance({
      rule: { mode: 'PARTIAL_PERCENT', minPaidPercent: 50 },
      netPayableInr: 1000,
      verifiedPaidInr: 500,
      isCriticalMedical: false,
    });
    expect(partialPass.allowed).toBe(true);

    const partialFail = evaluateFinancialClearance({
      rule: { mode: 'PARTIAL_PERCENT', minPaidPercent: 50 },
      netPayableInr: 1000,
      verifiedPaidInr: 400,
      isCriticalMedical: false,
    });
    expect(partialFail.allowed).toBe(false);

    const b2bCredit = evaluateFinancialClearance({
      rule: { mode: 'FULL_PAYMENT', minPaidPercent: 100, allowB2bCredit: true },
      netPayableInr: 2000,
      verifiedPaidInr: 0,
      isCriticalMedical: false,
      isB2bCredit: true,
    });
    expect(b2bCredit.allowed).toBe(true);

    const override = evaluateFinancialClearance({
      rule: { mode: 'FULL_PAYMENT', minPaidPercent: 100, requireManagerOverride: true },
      netPayableInr: 2000,
      verifiedPaidInr: 0,
      isCriticalMedical: false,
      managerOverride: true,
    });
    expect(override.allowed).toBe(true);

    // Credit note clears invoice; refund re-opens due
    const creditClears = evaluateFinancialClearance({
      rule: { mode: 'FULL_PAYMENT', minPaidPercent: 100 },
      netPayableInr: 1000,
      verifiedPaidInr: 600,
      creditNotesInr: 400,
      isCriticalMedical: false,
    });
    expect(creditClears.allowed).toBe(true);
    expect(creditClears.dueAmountInr).toBe(0);

    const refundReopens = evaluateFinancialClearance({
      rule: { mode: 'FULL_PAYMENT', minPaidPercent: 100 },
      netPayableInr: 1000,
      verifiedPaidInr: 1000,
      refundsInr: 300,
      isCriticalMedical: false,
    });
    expect(refundReopens.allowed).toBe(false);
    expect(refundReopens.dueAmountInr).toBe(300);
  });

  it('classifies due aging buckets accurately', () => {
    const now = new Date('2026-12-18T00:00:00Z');
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86400_000);
    expect(classifyDueAgingBucket(daysAgo(2), now)).toBe('0-7d');
    expect(classifyDueAgingBucket(daysAgo(15), now)).toBe('8-30d');
    expect(classifyDueAgingBucket(daysAgo(45), now)).toBe('31-60d');
    expect(classifyDueAgingBucket(daysAgo(90), now)).toBe('60+d');
  });

  it('computes franchise royalty lab share and net settlement accurately', () => {
    const res = computeFranchiseSettlement({
      collectedInr: 100000,
      royaltyPercent: 15,
      adjustmentsInr: -2500,
    });
    expect(res.labShareInr).toBe(15000);
    expect(res.franchiseNetPayableInr).toBe(82500);
  });

  it('enforces expiring access token validity, revocation, expiry, and view caps', () => {
    const now = new Date('2026-12-18T00:00:00Z');
    const future = new Date(now.getTime() + 3600_000);
    const past = new Date(now.getTime() - 3600_000);

    expect(evaluateExpiringAccessToken({ expiresAt: future, revoked: false, accessCount: 1, maxAccesses: 5 }, now).valid).toBe(true);
    expect(evaluateExpiringAccessToken({ expiresAt: future, revoked: true, accessCount: 0, maxAccesses: 5 }, now).valid).toBe(false);
    expect(evaluateExpiringAccessToken({ expiresAt: past, revoked: false, accessCount: 0, maxAccesses: 5 }, now).valid).toBe(false);
    expect(evaluateExpiringAccessToken({ expiresAt: future, revoked: false, accessCount: 5, maxAccesses: 5 }, now).valid).toBe(false);
  });

  it('generates a valid binary PDF 1.4 invoice buffer containing invoice details', () => {
    const pdf = buildInvoicePdfBuffer({
      orgName: 'ALPHA LAB PATHOLOGY',
      orgLegalName: 'Alpha Lab Pathology Diagnostics Pvt. Ltd.',
      branchName: 'Delhi Central Lab',
      invoiceNumber: 'INV-261218-TEST',
      orderNumber: 'TRF-261218-0001',
      invoiceDate: '2026-12-18',
      patientName: 'Priya Verma',
      patientId: 'ALP-P-2026-00001',
      settlementStatus: 'PARTIAL',
      items: [{ name: 'Complete Blood Count (CBC)', mrpInr: 500, offerInr: 350 }],
      grossMrpInr: 500,
      offerDiscountInr: 150,
      extraDiscountInr: 0,
      creditNotesInr: 0,
      netPayableInr: 350,
      verifiedPaidInr: 200,
      dueAmountInr: 150,
    });
    const text = pdf.toString('ascii');
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.includes('INV-261218-TEST')).toBe(true);
    expect(text.includes('%%EOF')).toBe(true);
  });
});

describe('Phase 07 Franchise Gates, Compliance Renewals, QMS QC & NABL Guard', () => {
  it('blocks franchise approval and activation when verification, inspection, licence, agreement, or training are incomplete', () => {
    const incomplete = evaluateFranchiseApprovalGate({
      applicantVerified: true,
      siteInspectionScore: 60,
      licenceVerified: false,
      agreementSigned: false,
      agreementExpiryDate: '2028-01-01',
      trainingCompletedCount: 0,
    });
    expect(incomplete.allowed).toBe(false);
    expect(incomplete.missing.length).toBeGreaterThanOrEqual(3);

    const readyApprove = evaluateFranchiseApprovalGate({
      applicantVerified: true,
      siteInspectionScore: 85,
      licenceVerified: true,
      agreementSigned: true,
      agreementExpiryDate: '2028-01-01',
      trainingCompletedCount: 0,
    });
    expect(readyApprove.allowed).toBe(true);

    const noTrainingActivate = evaluateFranchiseActivationGate(
      {
        stage: 'APPROVED',
        applicantVerified: true,
        siteInspectionScore: 85,
        licenceVerified: true,
        agreementSigned: true,
        agreementExpiryDate: '2028-01-01',
        trainingCompletedCount: 0,
      },
      new Date('2026-12-18T00:00:00Z'),
    );
    expect(noTrainingActivate.allowed).toBe(false);

    const readyActivate = evaluateFranchiseActivationGate(
      {
        stage: 'APPROVED',
        applicantVerified: true,
        siteInspectionScore: 85,
        licenceVerified: true,
        agreementSigned: true,
        agreementExpiryDate: '2028-01-01',
        trainingCompletedCount: 2,
      },
      new Date('2026-12-18T00:00:00Z'),
    );
    expect(readyActivate.allowed).toBe(true);
  });

  it('classifies compliance renewal alerts correctly', () => {
    const now = new Date('2026-12-18T00:00:00Z');
    expect(classifyRenewalAlert('2026-12-01', now).level).toBe('EXPIRED');
    expect(classifyRenewalAlert('2027-01-10', now).level).toBe('DUE_30');
    expect(classifyRenewalAlert('2027-02-05', now).level).toBe('DUE_60');
    expect(classifyRenewalAlert('2027-03-10', now).level).toBe('DUE_90');
    expect(classifyRenewalAlert('2027-09-01', now).level).toBe('VALID');
  });

  it('evaluates IQC Westgard Z-scores, EQAS outcomes, and 5x5 Risk Matrix accurately', () => {
    expect(evaluateIqcRun({ observedValue: 101, targetMean: 100, targetSd: 2 })).toMatchObject({ westgardFlag: 'OK', status: 'PASS' });
    expect(evaluateIqcRun({ observedValue: 105, targetMean: 100, targetSd: 2 })).toMatchObject({ westgardFlag: 'WARNING_1_2S', status: 'WARNING' });
    expect(evaluateIqcRun({ observedValue: 108, targetMean: 100, targetSd: 2 })).toMatchObject({ westgardFlag: 'REJECT_1_3S', status: 'FAIL' });

    expect(evaluateEqasScore(1.5)).toBe('SATISFACTORY');
    expect(evaluateEqasScore(-2.4)).toBe('QUESTIONABLE');
    expect(evaluateEqasScore(3.2)).toBe('UNSATISFACTORY');

    expect(computeRiskMatrix(1, 3)).toEqual({ score: 3, level: 'LOW' });
    expect(computeRiskMatrix(2, 3)).toEqual({ score: 6, level: 'MEDIUM' });
    expect(computeRiskMatrix(3, 4)).toEqual({ score: 12, level: 'HIGH' });
    expect(computeRiskMatrix(4, 5)).toEqual({ score: 20, level: 'CRITICAL' });
  });

  it('strictly prevents unapproved centres, missing certificates, unverified docs, expired certs, or unauthorized roles from claiming NABL accreditation', () => {
    const now = new Date('2026-12-18T00:00:00Z');
    const valid = {
      actorRole: 'QUALITY_MANAGER',
      requestedStatus: 'ACCREDITED' as const,
      centreApproved: true,
      certificateNumber: 'MC-4812',
      validFrom: '2026-01-01',
      validUntil: '2028-01-01',
      documentVerified: true,
      now,
    };
    expect(evaluateNablAccreditationGuard(valid).allowed).toBe(true);
    expect(evaluateNablAccreditationGuard({ ...valid, actorRole: 'FRANCHISE_OWNER' }).allowed).toBe(false);
    expect(evaluateNablAccreditationGuard({ ...valid, centreApproved: false }).allowed).toBe(false);
    expect(evaluateNablAccreditationGuard({ ...valid, certificateNumber: '' }).allowed).toBe(false);
    expect(evaluateNablAccreditationGuard({ ...valid, documentVerified: false }).allowed).toBe(false);
    expect(evaluateNablAccreditationGuard({ ...valid, validUntil: '2026-06-01' }).allowed).toBe(false);
  });
});

describe('Phase 08 Public Website Truthfulness, URL Safety & SEO Helpers', () => {
  it('only publishes verified, active, non-expired NABL scopes publicly', () => {
    const now = new Date('2026-12-18T00:00:00Z');
    expect(
      isVerifiedPublicAccreditation(
        { status: 'ACCREDITED', documentVerified: true, certificateNumber: 'MC-4812', validUntil: '2028-01-01' },
        now,
      ),
    ).toBe(true);
    expect(
      isVerifiedPublicAccreditation(
        { status: 'PENDING', documentVerified: true, certificateNumber: 'MC-4812', validUntil: '2028-01-01' },
        now,
      ),
    ).toBe(false);
    expect(
      isVerifiedPublicAccreditation(
        { status: 'ACCREDITED', documentVerified: false, certificateNumber: 'MC-4812', validUntil: '2028-01-01' },
        now,
      ),
    ).toBe(false);
    expect(
      isVerifiedPublicAccreditation(
        { status: 'ACCREDITED', documentVerified: true, certificateNumber: 'MC-4812', validUntil: '2025-12-31' },
        now,
      ),
    ).toBe(false);
  });

  it('sanitizes outbound social/GBP URLs and builds safe WhatsApp links', () => {
    expect(sanitizeExternalHttpsUrl('https://g.page/r/alpha-lab')).toBe('https://g.page/r/alpha-lab');
    expect(sanitizeExternalHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalHttpsUrl('data:text/html,hi')).toBeNull();
    expect(buildWhatsAppLink('+91 98111-22334', 'Hello')).toBe('https://wa.me/919811122334?text=Hello');
    expect(slugifyPostTitle('Why NABL Scope Matters!')).toBe('why-nabl-scope-matters');
  });

  it('validates enquiry workflow transitions and builds Schema.org JSON-LD graph', () => {
    expect(isValidEnquiryTransition('NEW', 'CONTACTED')).toBe(true);
    expect(isValidEnquiryTransition('CONVERTED', 'NEW')).toBe(false);

    const ld = buildPublicJsonLd({
      orgName: 'ALPHA LAB PATHOLOGY',
      verifiedBranches: [
        { name: 'Delhi Lab', address: 'Sector 10', city: 'New Delhi', stateCode: 'DL', pincode: '110075' },
      ],
      faqs: [{ question: 'How to book?', answer: 'Book online.' }],
    });
    expect(ld['@context']).toBe('https://schema.org');
    expect(ld['@graph'].length).toBe(2);
  });
});
