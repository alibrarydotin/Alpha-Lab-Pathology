import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildClinicalReportPdfBuffer,
  buildHl7Ack,
  buildThermalBarcodeCommand,
  computeAstmChecksum,
  computeLatencyPercentiles,
  computePayloadIdempotencyKey,
  computeReportIntegrityHash,
  decryptDocumentBuffer,
  encryptDocumentBuffer,
  evaluateProductionLaunchGate,
  evaluateRpoRtoCompliance,
  inrToPaise,
  isSafeOutboundHttpsUrl,
  paiseToInr,
  parseAstmMessage,
  parseHl7Message,
  redactPii,
  resolveSafeStoragePath,
  sanitizeThermalField,
  verifyAstmFrameChecksum,
  verifyWebhookHmacSha256,
} from '../src/lib/phase09Logic';
import {
  getErrorMonitorSnapshot,
  getSecurityMonitorSnapshot,
  recordErrorEvent,
  recordSecurityEvent,
} from '../server/ops/monitoring';
import {
  ROLE_DEFINITIONS,
  canAccessBranch,
  canAccessModule,
  canSignOffReport,
} from '../src/lib/permissions';
import { evaluateFinancialClearance } from '../src/lib/financeCommsLogic';
import { computeInvoiceLedger } from '../src/lib/trfLogic';
import { maskPatientTrfForPublicTracking } from '../src/lib/validation';
import { DEMO_TRFS } from '../src/data/networkCatalog';
import type { UserAccount, UserRole } from '../src/types/domain';

describe('Phase 09 — Analyzer Integration (HL7 v2.x & ASTM E1381/E1394)', () => {
  it('parses full multi-segment HL7 ORU^R01 messages with MLLP framing and generates valid ACK/NACK', () => {
    const raw =
      '\x0bMSH|^~\\&|ROCHE-COBAS|LAB-DEL-01|ALPHA-LIS|ALPHA-LAB|20261218120000||ORU^R01|MSG9001|P|2.5\r' +
      'PID|1||ALP-P-2026-00099\r' +
      'OBR|1|TRF-261218-0099|SMP-261218-0099\r' +
      'OBX|1|NM|K^Potassium||6.8|mmol/L|3.5-5.1|HH|||F\r' +
      'NTE|1|L|Critical hyperkalemia confirmed on repeat\r\x1c\r';

    const parsed = parseHl7Message(raw);
    expect(parsed.ok).toBe(true);
    expect(parsed.messageControlId).toBe('MSG9001');
    expect(parsed.patientId).toBe('ALP-P-2026-00099');
    expect(parsed.observations.length).toBe(1);
    expect(parsed.observations[0]).toMatchObject({
      barcode: 'SMP-261218-0099',
      analyteCode: 'K',
      value: '6.8',
      flag: 'CRITICAL',
      comment: 'Critical hyperkalemia confirmed on repeat',
    });

    const ack = buildHl7Ack({
      originalControlId: parsed.messageControlId,
      accepted: true,
      sendingApp: parsed.sendingApp,
    });
    expect(ack).toContain('MSA|AA|MSG9001|');

    const bad = parseHl7Message('OBX|1|NM|K||6.8');
    expect(bad.ok).toBe(false);
    const nack = buildHl7Ack({ originalControlId: 'BAD1', accepted: false, errorMessage: bad.errors[0] });
    expect(nack).toContain('MSA|AE|BAD1|');
  });

  it('verifies ASTM E1381 frame checksums and parses H/P/O/R/C records', () => {
    const bodyText = '1H|\\^&|||SYSMEX-XN\rP|1|ALP-P-2026-0012\rO|1|SMP-261218-0012\rR|1|^^^HGB|8.1|g/dL|12-16|L||F\rC|1|I|Microcytic\r';
    const bodyWithEtx = `${bodyText}\x03`;
    const cs = computeAstmChecksum(bodyWithEtx);
    const framed = `\x02${bodyWithEtx}${cs}\r\n`;

    expect(verifyAstmFrameChecksum(framed).valid).toBe(true);
    expect(verifyAstmFrameChecksum(`\x02${bodyWithEtx}00\r\n`).valid).toBe(false);

    const parsed = parseAstmMessage(framed);
    expect(parsed.ok).toBe(true);
    expect(parsed.checksumVerified).toBe(true);
    expect(parsed.instrumentName).toBe('SYSMEX-XN');
    expect(parsed.observations[0]).toMatchObject({
      barcode: 'SMP-261218-0012',
      analyteCode: 'HGB',
      value: '8.1',
      flag: 'LOW',
      comment: 'Microcytic',
    });

    const h1 = computePayloadIdempotencyKey('ASTM', framed);
    const h2 = computePayloadIdempotencyKey('ASTM', framed);
    expect(h1).toBe(h2);
  });
});

describe('Phase 09 — Thermal Barcode Printer Integration (ZPL/EPL/TSPL)', () => {
  it('generates valid ZPL II, EPL2, and TSPL payloads and strips command injection characters', () => {
    const hostileName = 'Riya^XZ^XA~SD30"\\|Test\r\n';
    expect(sanitizeThermalField(hostileName)).not.toContain('^');
    expect(sanitizeThermalField(hostileName)).not.toContain('~');
    expect(sanitizeThermalField(hostileName)).not.toContain('"');

    const baseJob = {
      barcodeValue: 'SMP-261218-0007',
      patientName: hostileName,
      patientId: 'ALP-P-2026-00007',
      orderNumber: 'TRF-261218-0007',
      containerType: 'Lavender EDTA',
      sampleType: 'Whole Blood',
      collectedDate: '2026-12-18',
      branchCode: 'LAB-DEL-01',
      dpi: 203 as const,
      copies: 2,
    };

    const zpl = buildThermalBarcodeCommand({ ...baseJob, language: 'ZPL' });
    expect(zpl.startsWith('^XA')).toBe(true);
    expect(zpl.endsWith('^XZ')).toBe(true);
    expect(zpl).toContain('^FDSMP-261218-0007^FS');
    expect(zpl).toContain('^PQ2,0,1,Y');
    // Hostile ^XZ inside patientName must NOT appear as an extra terminator
    expect((zpl.match(/\^XZ/g) ?? []).length).toBe(1);

    const epl = buildThermalBarcodeCommand({ ...baseJob, language: 'EPL' });
    expect(epl).toContain('P2');

    const tspl = buildThermalBarcodeCommand({ ...baseJob, language: 'TSPL' });
    expect(tspl).toContain('SIZE 50 mm, 25 mm');
    expect(tspl).toContain('PRINT 2,1');
  });
});

describe('Phase 09 — Clinical Report PDF 1.4 Generation & Report Integrity', () => {
  const baseReport = {
    orgName: 'ALPHA LAB PATHOLOGY',
    orgLegalName: 'Alpha Lab Pathology Diagnostics Pvt. Ltd.',
    performingLabName: 'Delhi Central Reference Lab',
    performingLabAddress: 'Sector 10, Dwarka, New Delhi 110075',
    isNablAccreditedVerified: true,
    nablCertificateNumber: 'MC-4821',
    reportNumber: 'RPT-261218-0042',
    orderNumber: 'TRF-261218-0042',
    barcodeValue: 'SMP-261218-0042',
    department: 'HAEMATOLOGY',
    testName: 'Complete Blood Count (CBC)',
    sampleType: 'Whole Blood EDTA',
    patientName: 'Aarav Sharma',
    patientId: 'ALP-P-2026-00042',
    patientAgeSex: '34 Y / M',
    referredBy: 'Dr. Vikram Mehta',
    collectedAt: '2026-12-18 08:15',
    receivedAt: '2026-12-18 09:05',
    reportedAt: '2026-12-18 11:30',
    parameters: [
      { code: 'HB', label: 'Haemoglobin', value: '14.2', unit: 'g/dL', referenceRange: '13.0-17.0', flag: 'NORMAL' },
      { code: 'WBC', label: 'Total Leukocyte Count', value: '13800', unit: '/cumm', referenceRange: '4000-11000', flag: 'HIGH' },
    ],
    pathologistName: 'Dr. Meera Iyer',
    pathologistQualification: 'MD (Pathology)',
    councilRegNo: 'DMC-41892',
  };

  it('produces valid multi-page binary PDF 1.4 with SHA-256 tamper-evident digest', () => {
    const manyParams = Array.from({ length: 26 }, (_, i) => ({
      code: `P${i + 1}`,
      label: `Parameter ${i + 1}`,
      value: String(10 + i),
      unit: 'mg/dL',
      referenceRange: '5-40',
      flag: i === 25 ? 'CRITICAL_HIGH' : 'NORMAL',
    }));

    const out = buildClinicalReportPdfBuffer({ ...baseReport, parameters: manyParams });
    expect(out.pageCount).toBe(2);
    const ascii = out.buffer.toString('ascii');
    expect(ascii.startsWith('%PDF-1.4\n')).toBe(true);
    expect(ascii).toContain('NABL VERIFIED: MC-4821');
    expect(ascii).toContain(out.sha256);
    expect(ascii).toContain('%%EOF');
  });

  it('never stamps NABL accreditation when unverified and blocks missing council registration number', () => {
    const nonNabl = buildClinicalReportPdfBuffer({
      ...baseReport,
      isNablAccreditedVerified: false,
      nablCertificateNumber: 'MC-4821',
    });
    const text = nonNabl.buffer.toString('ascii');
    expect(text).toContain('Non-NABL / Scope Pending');
    expect(text).not.toContain('NABL VERIFIED:');

    expect(() =>
      buildClinicalReportPdfBuffer({ ...baseReport, councilRegNo: '' }),
    ).toThrow();
  });

  it('detects even single-digit report tampering via SHA-256 digest', () => {
    const h1 = computeReportIntegrityHash(baseReport);
    const tampered = {
      ...baseReport,
      parameters: baseReport.parameters.map((p, idx) => (idx === 0 ? { ...p, value: '14.3' } : p)),
    };
    const h2 = computeReportIntegrityHash(tampered);
    expect(h1).not.toBe(h2);
  });
});

describe('Phase 09 — Secure Storage, SSRF, PII Redaction & Monitoring', () => {
  it('encrypts/decrypts documents with AES-256-GCM and rejects tampered ciphertext or wrong key', () => {
    const key = crypto.randomBytes(32).toString('hex');
    const secretPdf = Buffer.from('%PDF-1.4 confidential pathology report');
    const env = encryptDocumentBuffer(secretPdf, key);
    expect(env.algorithm).toBe('aes-256-gcm');

    const restored = decryptDocumentBuffer(env, key);
    expect(restored.equals(secretPdf)).toBe(true);

    const wrongKey = crypto.randomBytes(32).toString('hex');
    expect(() => decryptDocumentBuffer(env, wrongKey)).toThrow();
  });

  it('blocks path traversal escapes outside storage base directory', () => {
    const base = '/tmp/alpha-secure-docs';
    expect(resolveSafeStoragePath(base, '2026/report-1.enc')).toBe(
      path.resolve(base, '2026/report-1.enc'),
    );
    expect(() => resolveSafeStoragePath(base, '../../etc/passwd')).toThrow();
    expect(() => resolveSafeStoragePath(base, 'safe\0bad.pdf')).toThrow();
  });

  it('blocks SSRF targeting loopback, metadata, RFC1918 private IPs, and non-HTTPS URLs', () => {
    expect(isSafeOutboundHttpsUrl('https://graph.facebook.com/v20.0/123/messages').safe).toBe(true);
    expect(isSafeOutboundHttpsUrl('http://api.example.com/sms').safe).toBe(false);
    expect(isSafeOutboundHttpsUrl('https://127.0.0.1/hook').safe).toBe(false);
    expect(isSafeOutboundHttpsUrl('https://169.254.169.254/latest/meta-data/').safe).toBe(false);
    expect(isSafeOutboundHttpsUrl('https://10.0.1.5/internal').safe).toBe(false);
    expect(isSafeOutboundHttpsUrl('https://192.168.0.1/admin').safe).toBe(false);
    expect(isSafeOutboundHttpsUrl('https://localhost:3000/api').safe).toBe(false);
  });

  it('redacts PII (emails, Indian phones, PAN, tokens) in logs and monitoring buffers', () => {
    const raw = 'User patient.demo@alphalab.in phone +91 98765-43210 PAN ABCDE1234F Bearer eyJhbGciOiJIUzI1NiJ9';
    const clean = redactPii(raw);
    expect(clean).not.toContain('patient.demo@alphalab.in');
    expect(clean).not.toContain('98765-43210');
    expect(clean).not.toContain('ABCDE1234F');
    expect(clean).not.toContain('eyJhbGciOiJIUzI1NiJ9');

    recordErrorEvent({ severity: 'ERROR', source: 'phase09.test', message: raw });
    const errSnap = getErrorMonitorSnapshot(5);
    expect(errSnap.events[0].message).not.toContain('patient.demo@alphalab.in');

    for (let i = 0; i < 6; i++) {
      recordSecurityEvent({
        eventType: 'WEBHOOK_HMAC_INVALID',
        severity: 'CRITICAL',
        ip: '203.0.113.10',
        route: '/api/payments/webhook',
        detail: `Bad HMAC attempt ${i}`,
      });
    }
    const secSnap = getSecurityMonitorSnapshot(10);
    expect(secSnap.anomalies.some((a) => a.eventType === 'WEBHOOK_HMAC_INVALID')).toBe(true);
  });
});

describe('Phase 09 — Financial Reconciliation, Latency Stats, DR & Launch Gate', () => {
  it('converts INR <-> paise safely and verifies HMAC-SHA256 webhook signatures', () => {
    expect(inrToPaise(499.5)).toBe(49950);
    expect(paiseToInr(49950)).toBe(499.5);
    expect(() => inrToPaise(0.5)).toThrow();

    const secret = 'test-webhook-secret-key-12345';
    const payload = Buffer.from('{"orderId":"order_abc","amount":49950}');
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    expect(verifyWebhookHmacSha256(payload, sig, secret)).toBe(true);
    expect(verifyWebhookHmacSha256(payload, `${sig.slice(0, -1)}x`, secret)).toBe(false);

    // Reconciliation check: gross - offer - extra = net; verified payments reduce due; pending do not
    const ledger = computeInvoiceLedger({
      grossMrpInr: 1500,
      offerDiscountInr: 300,
      approvedExtraDiscountInr: 100,
      payments: [
        { amountInr: 600, status: 'VERIFIED' },
        { amountInr: 500, status: 'PENDING_VERIFICATION' },
      ],
    });
    expect(ledger.netPayableInr).toBe(1100);
    expect(ledger.paidInr).toBe(600);
    expect(ledger.dueAmountInr).toBe(500);

    // Critical medical communication unconditionally bypasses unpaid hold
    expect(
      evaluateFinancialClearance({
        rule: { mode: 'FULL_PAYMENT', minPaidPercent: 100 },
        netPayableInr: ledger.netPayableInr,
        verifiedPaidInr: ledger.paidInr,
        isCriticalMedical: true,
      }).allowed,
    ).toBe(true);
  });

  it('computes accurate latency percentiles, RPO/RTO compliance, and HOLD/GO launch gate', () => {
    const stats = computeLatencyPercentiles([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 1);
    expect(stats.p50Ms).toBe(50);
    expect(stats.p95Ms).toBe(100);
    expect(stats.errorRatePercent).toBe(10);

    expect(evaluateRpoRtoCompliance({ backupAgeMinutes: 30, restoreDrillAgeDays: 45 }).compliant).toBe(true);
    expect(evaluateRpoRtoCompliance({ backupAgeMinutes: 120, restoreDrillAgeDays: 100 }).compliant).toBe(false);

    const hold = evaluateProductionLaunchGate([
      { id: 'db', category: 'DB', label: 'Cloud SQL', status: 'HOLD', critical: true, detail: 'Not connected' },
      { id: 'sms', category: 'Comms', label: 'SMS', status: 'HOLD', critical: false, detail: 'Optional' },
    ]);
    expect(hold.verdict).toBe('HOLD');
    expect(hold.blockers.length).toBe(1);
  });
});

describe('Phase 09 — Cross-Branch Isolation, Privacy, Browser Compat & Mobile Checks', () => {
  it('enforces strict branch isolation across non-global roles and masks patient tracking data', () => {
    const branchScopedRoles: UserRole[] = [
      'FRANCHISE_OWNER',
      'COLLECTION_CENTRE',
      'RECEPTION',
      'PHLEBOTOMIST',
      'SAMPLE_ACCESSION',
      'LOGISTICS',
      'LAB_TECHNICIAN',
      'PATHOLOGIST',
    ];
    for (const role of branchScopedRoles) {
      const user: UserAccount = {
        uid: `ISO-${role}`,
        displayName: role,
        role,
        primaryBranchId: 'LAB-DEL-01',
        assignedBranchIds: ['LAB-DEL-01'],
        mfaRequired: false,
        mfaEnrolled: false,
        status: 'ACTIVE',
        councilRegNo: role === 'PATHOLOGIST' ? 'DMC-77777' : undefined,
      };
      expect(canAccessBranch(user, 'LAB-DEL-01')).toBe(true);
      expect(canAccessBranch(user, 'LAB-MUM-01')).toBe(false);
      expect(canAccessModule(user, 'admin')).toBe(false);
      expect(canSignOffReport(user)).toBe(role === 'PATHOLOGIST');
    }
    expect(Object.keys(ROLE_DEFINITIONS).length).toBe(17);

    const masked = maskPatientTrfForPublicTracking(DEMO_TRFS[0]);
    expect(masked.initials).not.toEqual(DEMO_TRFS[0].patientName);
  });

  it('passes static browser compatibility and mobile responsiveness guard checks', () => {
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(indexHtml).toContain('name="viewport"');
    expect(indexHtml).toContain('width=device-width, initial-scale=1.0');

    const shell = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/PortalShell.tsx'), 'utf8');
    expect(shell).toContain('mobileNavOpen');
    expect(shell).toContain('overflow-x-hidden');

    const readinessUi = fs.readFileSync(
      path.resolve(process.cwd(), 'src/modules/ops/ProductionReadinessModule.tsx'),
      'utf8',
    );
    expect(readinessUi).toContain('overflow-x-auto');
    expect(readinessUi).not.toMatch(/\bwindow\.(alert|confirm|prompt|open)\s*\(/);
  });
});
