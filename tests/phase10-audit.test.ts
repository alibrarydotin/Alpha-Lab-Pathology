import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeInvoiceLedger,
  formatUniquePatientId,
  normalizePhoneDigits,
  resolveInitialPaymentStatus,
  scoreDuplicatePatient,
} from '../src/lib/trfLogic';
import {
  encodeCode128B,
  evaluateTemperatureExcursion,
  groupTestsIntoContainers,
  validateSpecimenBarcodeScan,
} from '../src/lib/specimenLogic';
import {
  buildEmptyStructuredPayload,
  evaluatePathologistSignOffGuard,
  isSafeExternalTileUrl,
  mapSpecialtyDeckToDepartment,
  summarizeResultFlags,
} from '../src/lib/lisLogic';
import {
  buildClinicalReportPdfBuffer,
  buildHl7Ack,
  buildThermalBarcodeCommand,
  computeReportIntegrityHash,
  parseHl7Message,
} from '../src/lib/phase09Logic';
import {
  evaluateExpiringAccessToken,
  evaluateFinancialClearance,
} from '../src/lib/financeCommsLogic';

describe('Phase 10 Audit — Complete Synthetic Patient Workflow (Domain End-to-End)', () => {
  it('executes Registration -> TRF -> Billing -> Payment -> Barcode -> Collection -> HL7 -> Sign-Off -> PDF -> Release', () => {
    // 1. Registration & Duplicate Check
    const phoneDigits = normalizePhoneDigits('+91 98100-55443');
    const patientId = formatUniquePatientId(1001, 2026);
    expect(phoneDigits).toBe('9810055443');
    expect(patientId).toBe('ALP-P-2026-01001');

    const dup = scoreDuplicatePatient(
      { fullName: 'Synthetic Audit Patient', phone: phoneDigits, ageYears: 41 },
      {
        id: 1001,
        patientId,
        fullName: 'Synthetic Audit Patient',
        phone: '+91-9810055443',
        phoneDigits,
        ageYears: 41,
        gender: 'M',
        dob: '1985-04-02',
      },
    );
    expect(dup?.isStrongMatch).toBe(true);

    // 2. Billing & Payment Verification (unverified screenshot cannot settle)
    expect(resolveInitialPaymentStatus('UPI', false, true)).toBe('PENDING_VERIFICATION');
    const partialLedger = computeInvoiceLedger({
      grossMrpInr: 1800,
      offerDiscountInr: 300,
      approvedExtraDiscountInr: 0,
      payments: [{ amountInr: 750, status: 'VERIFIED' }],
    });
    expect(partialLedger.netPayableInr).toBe(1500);
    expect(partialLedger.dueAmountInr).toBe(750);
    expect(partialLedger.settlementStatus).toBe('PARTIAL');

    // Non-critical hold on full-payment rule
    expect(
      evaluateFinancialClearance({
        rule: { mode: 'FULL_PAYMENT', minPaidPercent: 100 },
        netPayableInr: partialLedger.netPayableInr,
        verifiedPaidInr: partialLedger.paidInr,
        isCriticalMedical: false,
      }).allowed,
    ).toBe(false);

    // Critical value unconditionally bypasses billing hold
    expect(
      evaluateFinancialClearance({
        rule: { mode: 'FULL_PAYMENT', minPaidPercent: 100 },
        netPayableInr: partialLedger.netPayableInr,
        verifiedPaidInr: 0,
        isCriticalMedical: true,
      }).allowed,
    ).toBe(true);

    // Full verified settlement clears release
    const fullLedger = computeInvoiceLedger({
      grossMrpInr: 1800,
      offerDiscountInr: 300,
      approvedExtraDiscountInr: 0,
      payments: [
        { amountInr: 750, status: 'VERIFIED' },
        { amountInr: 750, status: 'VERIFIED' },
      ],
    });
    expect(fullLedger.settlementStatus).toBe('PAID');

    // 3. Multi-Container Barcode & Thermal Printer Command
    const plans = groupTestsIntoContainers([
      { testCode: 'CBC-01', sampleType: 'Whole Blood', containerType: 'Lavender EDTA', performingLabId: 'LAB-DEL-01', repeatability: 'REPEATABLE', isOutsourced: false },
      { testCode: 'GLU-F', sampleType: 'Plasma', containerType: 'Grey Fluoride', performingLabId: 'LAB-DEL-01', repeatability: 'REPEATABLE', isOutsourced: false },
    ]);
    expect(plans.length).toBe(2);

    const barcode = 'SMP-261218-1001';
    expect(encodeCode128B(barcode).bars.length).toBeGreaterThan(20);
    const zpl = buildThermalBarcodeCommand({
      barcodeValue: barcode,
      patientName: 'Synthetic Audit Patient',
      patientId,
      orderNumber: 'TRF-261218-1001',
      containerType: 'Lavender EDTA',
      sampleType: 'Whole Blood',
      collectedDate: '2026-12-18',
      branchCode: 'LAB-DEL-01',
      language: 'ZPL',
    });
    expect(zpl).toContain(`^FD${barcode}^FS`);

    // 4. Sample Collection -> Dispatch -> Receiving -> Cold-Chain
    expect(
      validateSpecimenBarcodeScan(
        { barcodeValue: barcode, orderNumber: 'TRF-261218-1001', patientUidCode: patientId, status: 'REGISTERED', repeatability: 'REPEATABLE' },
        { expectedOrderNumber: 'TRF-261218-1001', expectedPatientId: patientId, scanContext: 'COLLECT' },
      ).valid,
    ).toBe(true);
    expect(evaluateTemperatureExcursion(4.2, 2, 8).isExcursion).toBe(false);
    expect(evaluateTemperatureExcursion(13.0, 2, 8).severity).toBe('CRITICAL');

    // 5. Analyzer HL7 Result Ingestion & Flagging
    const hl7 = parseHl7Message(
      `MSH|^~\\&|COBAS|LAB-DEL-01|ALPHA-LIS|ALPHA-LAB|20261218||ORU^R01|AUDIT1|P|2.5\rPID|1||${patientId}\rOBR|1|TRF-261218-1001|${barcode}\rOBX|1|NM|K^Potassium||6.7|mmol/L|3.5-5.1|HH|||F`,
    );
    expect(hl7.ok).toBe(true);
    expect(buildHl7Ack({ originalControlId: 'AUDIT1', accepted: true })).toContain('MSA|AA|AUDIT1');

    const flags = summarizeResultFlags([
      { code: 'K', label: 'Potassium', value: '6.7', unit: 'mmol/L', refLow: '3.5', refHigh: '5.1', panicHigh: '6.2', refText: '3.5-5.1', flag: 'NORMAL' },
    ]);
    expect(flags.hasCritical).toBe(true);

    // 6. Pathologist Sign-Off Guard (AI & Tech blocked, Council-Registered Pathologist allowed)
    expect(evaluatePathologistSignOffGuard({ role: 'LAB_TECHNICIAN', status: 'ACTIVE', councilRegNo: 'DMC-1' }).allowed).toBe(false);
    expect(evaluatePathologistSignOffGuard({ role: 'PATHOLOGIST', status: 'ACTIVE', councilRegNo: 'DMC-41892', isAiActor: true }).allowed).toBe(false);
    expect(evaluatePathologistSignOffGuard({ role: 'PATHOLOGIST', status: 'ACTIVE', councilRegNo: 'DMC-41892', hasActiveMasterRecord: true, signingAuthority: true }).allowed).toBe(true);

    // 7. Signed PDF 1.4 Generation & Expiring Release Link
    const pdf = buildClinicalReportPdfBuffer({
      orgName: 'ALPHA LAB PATHOLOGY',
      orgLegalName: 'Alpha Lab Pathology Diagnostics Pvt. Ltd.',
      performingLabName: 'Delhi Central Lab',
      performingLabAddress: 'Dwarka Sector 10, New Delhi',
      isNablAccreditedVerified: false,
      reportNumber: 'RPT-261218-1001',
      orderNumber: 'TRF-261218-1001',
      barcodeValue: barcode,
      department: 'BIOCHEMISTRY',
      testName: 'Serum Electrolytes',
      sampleType: 'Serum',
      patientName: 'Synthetic Audit Patient',
      patientId,
      patientAgeSex: '41 Y / M',
      referredBy: 'Dr. Test',
      collectedAt: '2026-12-18 08:00',
      receivedAt: '2026-12-18 09:00',
      reportedAt: '2026-12-18 11:00',
      parameters: [{ code: 'K', label: 'Potassium', value: '6.7', unit: 'mmol/L', referenceRange: '3.5-5.1', flag: 'CRITICAL_HIGH' }],
      pathologistName: 'Dr. Meera Iyer',
      pathologistQualification: 'MD Pathology',
      councilRegNo: 'DMC-41892',
    });
    expect(pdf.buffer.toString('ascii')).toContain(pdf.sha256);
    expect(computeReportIntegrityHash({
      reportNumber: 'RPT-261218-1001',
      patientId,
      parameters: [{ code: 'K', label: 'Potassium', value: '6.7', unit: 'mmol/L', flag: 'CRITICAL_HIGH' }],
      pathologistName: 'Dr. Meera Iyer',
      councilRegNo: 'DMC-41892',
      reportedAt: '2026-12-18 11:00',
    })).toBe(pdf.sha256);

    expect(
      evaluateExpiringAccessToken({
        expiresAt: new Date(Date.now() + 3600_000),
        revoked: false,
        accessCount: 0,
        maxAccesses: 3,
      }).valid,
    ).toBe(true);
  });
});

describe('Phase 10 Audit — All 7 Specialty Pathology Workflows', () => {
  it('maps and initializes structured templates for all 7 required specialty areas', () => {
    expect(mapSpecialtyDeckToDepartment('HAEMATOLOGY', 'CBC & Peripheral Smear GBP')).toBe('HAEMATOLOGY');
    expect(buildEmptyStructuredPayload('HAEMATOLOGY').gbp).toBeDefined();

    expect(mapSpecialtyDeckToDepartment('', 'Urine Routine & Body Fluids')).toBe('CLINICAL_PATHOLOGY');
    expect(buildEmptyStructuredPayload('CLINICAL_PATHOLOGY')).toBeDefined();

    expect(mapSpecialtyDeckToDepartment('CYTOPATHOLOGY', 'PAP Smear')).toBe('CYTOPATHOLOGY');
    expect(buildEmptyStructuredPayload('CYTOPATHOLOGY').cyto).toBeDefined();

    expect(mapSpecialtyDeckToDepartment('HISTOPATHOLOGY', 'Biopsy')).toBe('HISTOPATHOLOGY');
    expect(buildEmptyStructuredPayload('HISTOPATHOLOGY').histo).toBeDefined();

    expect(mapSpecialtyDeckToDepartment('IHC', 'ER/PR/HER2')).toBe('IMMUNOHISTOCHEMISTRY');
    expect(buildEmptyStructuredPayload('IMMUNOHISTOCHEMISTRY').ihc?.markers.length).toBeGreaterThan(0);

    expect(mapSpecialtyDeckToDepartment('MICROBIOLOGY', 'Culture & Sensitivity')).toBe('MICROBIOLOGY');
    expect(buildEmptyStructuredPayload('MICROBIOLOGY').micro?.astPanel.length).toBeGreaterThan(0);

    expect(mapSpecialtyDeckToDepartment('BIOCHEMISTRY', 'LFT / KFT')).toBe('BIOCHEMISTRY');
    expect(buildEmptyStructuredPayload('BIOCHEMISTRY')).toBeDefined();
  });
});

describe('Phase 10 Audit — Security Fix Regression Guards', () => {
  it('enforces PATIENT exclusion from staff PHI/TRF/document/specimen routes and RLS default branch', () => {
    const authSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/middleware/auth.ts'), 'utf8');
    expect(authSrc).toContain("user.role === 'PATIENT'");
    expect(authSrc).toContain('user.assignedBranchIds.join');

    const trfSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/routes/patientTrf.ts'), 'utf8');
    expect(trfSrc).toContain("patientTrfRouter.get('/patients', requireAuth, requireRoles([...PATIENT_TRF_READ_ROLES])");
    expect(trfSrc).toContain("patientTrfRouter.get('/patients/documents/:id/download', requireAuth, requireRoles([...PATIENT_TRF_READ_ROLES])");
    expect(trfSrc).toContain("patientTrfRouter.get('/trf/orders', requireAuth, requireRoles([...PATIENT_TRF_READ_ROLES])");
    expect(trfSrc).toContain("patientTrfRouter.get('/trf/invoices', requireAuth, requireRoles(");
    expect(trfSrc).toContain("patientTrfRouter.get('/trf/dues', requireAuth, requireRoles(");

    const specSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/routes/specimens.ts'), 'utf8');
    expect(specSrc).toContain("specimensRouter.get('/specimens/bootstrap', requireAuth, requireRoles([...LAB_OPS_ROLES])");
    expect(specSrc).toContain("specimensRouter.get('/specimens/:id/custody', requireAuth, requireRoles([...LAB_OPS_ROLES])");
    expect(specSrc).toContain("specimensRouter.get('/logistics/manifests', requireAuth, requireRoles([...LAB_OPS_ROLES])");
    expect(specSrc).toContain("specimensRouter.post('/specimens/scan-validate', requireAuth, requireRoles([...LAB_OPS_ROLES])");
  });

  it('guards external WSI manifest href against unsafe URL schemes in WsiViewer', () => {
    const wsiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/lis/WsiViewer.tsx'), 'utf8');
    expect(wsiSrc).toContain('isSafeExternalTileUrl(primaryImg.externalTileManifestUrl)');
    expect(isSafeExternalTileUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalTileUrl('https://slides.alphalabpathology.in/case/slide.dzi')).toBe(true);
  });
});
