/**
 * Phase 09 — Production Integration, Security, Integrity & Readiness Logic.
 * Zero simulated integrations: strict validation, real protocol encoders/parsers,
 * real AES-256-GCM document encryption, real RFC-compliant clinical PDF 1.4 generation,
 * real SSRF guards, PII redaction, and honest launch-gate evaluation.
 */

import crypto from 'node:crypto';
import path from 'node:path';

// ---------------------------------------------------------------------------
// 1. HL7 v2.x & ASTM E1381/E1394 Real Parsers & Frame Validators
// ---------------------------------------------------------------------------

export interface ParsedAnalyzerObservation {
  barcode: string;
  analyteCode: string;
  analyteName: string;
  value: string;
  unit: string;
  referenceRange: string;
  flag: 'NORMAL' | 'LOW' | 'HIGH' | 'CRITICAL' | 'ABNORMAL';
  resultStatus: string;
  observedAt: string | null;
  comment?: string;
}

export interface ParsedHl7Message {
  ok: boolean;
  sendingApp: string;
  sendingFacility: string;
  messageType: string;
  messageControlId: string;
  patientId: string;
  orderNumber: string;
  observations: ParsedAnalyzerObservation[];
  errors: string[];
}

export function mapAbnormalityFlag(raw?: string): ParsedAnalyzerObservation['flag'] {
  const f = (raw || '').trim().toUpperCase();
  if (f === 'HH' || f === 'LL' || f === 'AA' || f === 'CRITICAL' || f === 'PANIC') return 'CRITICAL';
  if (f === 'H' || f === 'HIGH') return 'HIGH';
  if (f === 'L' || f === 'LOW') return 'LOW';
  if (f === 'A' || f === 'ABNORMAL' || f === 'POS' || f === 'REACTIVE') return 'ABNORMAL';
  return 'NORMAL';
}

export function parseHl7Message(rawPayload: string): ParsedHl7Message {
  const result: ParsedHl7Message = {
    ok: false,
    sendingApp: '',
    sendingFacility: '',
    messageType: '',
    messageControlId: '',
    patientId: '',
    orderNumber: '',
    observations: [],
    errors: [],
  };

  if (!rawPayload || typeof rawPayload !== 'string') {
    result.errors.push('Empty HL7 payload.');
    return result;
  }

  // Strip MLLP framing bytes if present (\x0b ... \x1c\r)
  const cleaned = rawPayload.replace(/^\x0b/, '').replace(/\x1c\r?$/, '').trim();
  const segments = cleaned
    .split(/\r\n|\r|\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    result.errors.push('No HL7 segments found.');
    return result;
  }

  const msh = segments.find((s) => s.startsWith('MSH|'));
  if (!msh) {
    result.errors.push('Missing required MSH segment.');
    return result;
  }

  const mshFields = msh.split('|');
  result.sendingApp = (mshFields[2] || '').slice(0, 64);
  result.sendingFacility = (mshFields[3] || '').slice(0, 64);
  result.messageType = (mshFields[8] || '').slice(0, 32);
  result.messageControlId = (mshFields[9] || '').slice(0, 64);

  let currentBarcode = 'UNMAPPED';

  for (const seg of segments) {
    const f = seg.split('|');
    const id = f[0];

    if (id === 'PID') {
      result.patientId = (f[3] || '').split('^')[0].slice(0, 64);
    } else if (id === 'OBR') {
      const placer = (f[2] || '').split('^')[0].trim();
      const filler = (f[3] || '').split('^')[0].trim();
      result.orderNumber = (placer || filler || result.orderNumber).slice(0, 64);
      if (filler) currentBarcode = filler.slice(0, 64);
      else if (placer) currentBarcode = placer.slice(0, 64);
    } else if (id === 'OBX') {
      const obsIdParts = (f[3] || '').split('^');
      const analyteCode = (obsIdParts[0] || '').trim().slice(0, 32);
      const analyteName = (obsIdParts[1] || analyteCode).trim().slice(0, 80);
      const subId = (f[4] || '').trim();
      const value = (f[5] || '').trim().slice(0, 64);
      const unit = (f[6] || '').trim().split('^')[0].slice(0, 32);
      const refRange = (f[7] || '').trim().slice(0, 48);
      const flag = mapAbnormalityFlag(f[8]);
      const resultStatus = (f[11] || 'F').trim().slice(0, 4);
      const observedAt = (f[14] || '').trim().slice(0, 24) || null;

      if (!analyteCode) {
        result.errors.push(`OBX segment missing analyte identifier: ${seg.slice(0, 40)}`);
        continue;
      }

      // Support compact lab format where OBX-2 carries a sample barcode in legacy instruments
      const legacyBarcode = f[2] && !['NM', 'ST', 'TX', 'CE', 'CWE', 'SN', 'FT'].includes(f[2].trim().toUpperCase())
        ? f[2].trim()
        : '';

      result.observations.push({
        barcode: (legacyBarcode || currentBarcode || subId || 'UNMAPPED').slice(0, 64),
        analyteCode,
        analyteName,
        value,
        unit,
        referenceRange: refRange,
        flag,
        resultStatus,
        observedAt,
      });
    } else if (id === 'NTE' && result.observations.length > 0) {
      const noteText = (f[3] || '').trim().slice(0, 240);
      const last = result.observations[result.observations.length - 1];
      if (noteText) {
        last.comment = last.comment ? `${last.comment} | ${noteText}` : noteText;
      }
    }
  }

  result.ok = result.errors.length === 0 && result.observations.length > 0;
  return result;
}

export function buildHl7Ack(params: {
  originalControlId: string;
  accepted: boolean;
  sendingApp?: string;
  sendingFacility?: string;
  errorMessage?: string;
}): string {
  const ts = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const ackControlId = `ACK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const ackCode = params.accepted ? 'AA' : 'AE';
  const ctrl = (params.originalControlId || 'UNKNOWN').replace(/[|\r\n]/g, '').slice(0, 64);
  const app = (params.sendingApp || 'ALPHA-LIS').replace(/[|\r\n]/g, '').slice(0, 48);
  const fac = (params.sendingFacility || 'ALPHA-LAB').replace(/[|\r\n]/g, '').slice(0, 48);
  const msg = (params.errorMessage || (params.accepted ? 'Accepted' : 'Validation error'))
    .replace(/[|\r\n]/g, ' ')
    .slice(0, 160);

  return [
    `MSH|^~\\&|ALPHA-LIS|ALPHA-LAB|${app}|${fac}|${ts}||ACK^R01|${ackControlId}|P|2.5`,
    `MSA|${ackCode}|${ctrl}|${msg}`,
  ].join('\r');
}

export function computeAstmChecksum(frameBodyWithoutStx: string): string {
  let sum = 0;
  for (let i = 0; i < frameBodyWithoutStx.length; i++) {
    sum = (sum + frameBodyWithoutStx.charCodeAt(i)) & 0xff;
  }
  return sum.toString(16).toUpperCase().padStart(2, '0');
}

export function verifyAstmFrameChecksum(frame: string): { valid: boolean; reason: string; content: string } {
  const stxIdx = frame.indexOf('\x02');
  const etxIdx = frame.indexOf('\x03');
  const etbIdx = frame.indexOf('\x17');
  const termIdx = etxIdx !== -1 ? etxIdx : etbIdx;

  if (stxIdx === -1 || termIdx === -1 || termIdx <= stxIdx) {
    return { valid: false, reason: 'Frame missing STX/ETX/ETB delimiters.', content: '' };
  }

  const body = frame.slice(stxIdx + 1, termIdx + 1); // includes ETX/ETB
  const provided = frame.slice(termIdx + 1, termIdx + 3).toUpperCase();
  const expected = computeAstmChecksum(body);
  if (provided !== expected) {
    return { valid: false, reason: `Checksum mismatch: got ${provided}, expected ${expected}.`, content: '' };
  }
  // Strip leading frame number digit if present (E1381 format: <STX><FN><TEXT><ETX><CS><CR><LF>)
  const content = body.slice(1, -1);
  return { valid: true, reason: 'Checksum verified.', content };
}

export interface ParsedAstmMessage {
  ok: boolean;
  instrumentName: string;
  patientId: string;
  observations: ParsedAnalyzerObservation[];
  checksumVerified: boolean;
  errors: string[];
}

export function parseAstmMessage(rawPayload: string): ParsedAstmMessage {
  const result: ParsedAstmMessage = {
    ok: false,
    instrumentName: '',
    patientId: '',
    observations: [],
    checksumVerified: false,
    errors: [],
  };

  if (!rawPayload || typeof rawPayload !== 'string') {
    result.errors.push('Empty ASTM payload.');
    return result;
  }

  let normalized = rawPayload;
  if (rawPayload.includes('\x02') && (rawPayload.includes('\x03') || rawPayload.includes('\x17'))) {
    const frames = rawPayload.split(/(?=\x02)/).filter((f) => f.includes('\x02'));
    const contents: string[] = [];
    for (const f of frames) {
      const check = verifyAstmFrameChecksum(f);
      if (!check.valid) {
        result.errors.push(check.reason);
        return result;
      }
      contents.push(check.content);
    }
    normalized = contents.join('\n');
    result.checksumVerified = true;
  }

  const records = normalized
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let currentSpecimen = 'ASTM-BATCH';

  for (const line of records) {
    const f = line.split('|');
    const type = f[0].replace(/^\d+/, ''); // tolerate optional frame index prefix

    if (type === 'H') {
      result.instrumentName = (f[4] || '').split('^')[0].slice(0, 64);
    } else if (type === 'P') {
      result.patientId = (f[2] || f[3] || '').trim().slice(0, 64);
    } else if (type === 'O') {
      const specimenId = (f[2] || f[3] || '').split('^')[0].trim();
      if (specimenId) currentSpecimen = specimenId.slice(0, 64);
    } else if (type === 'R') {
      const testParts = (f[2] || '').split('^').filter(Boolean);
      const analyteCode = (testParts[0] || '').trim().slice(0, 32);
      const value = (f[3] || '').trim().slice(0, 64);
      const unit = (f[4] || '').trim().slice(0, 32);
      const referenceRange = (f[5] || '').trim().slice(0, 48);
      const flag = mapAbnormalityFlag(f[6]);
      const resultStatus = (f[8] || 'F').trim().slice(0, 4);
      const observedAt = (f[12] || f[11] || '').trim().slice(0, 24) || null;

      if (!analyteCode) {
        result.errors.push(`ASTM R record missing test code: ${line.slice(0, 40)}`);
        continue;
      }

      result.observations.push({
        barcode: currentSpecimen,
        analyteCode,
        analyteName: analyteCode,
        value,
        unit,
        referenceRange,
        flag,
        resultStatus,
        observedAt,
      });
    } else if (type === 'C' && result.observations.length > 0) {
      const note = (f[3] || '').trim().slice(0, 240);
      if (note) {
        const last = result.observations[result.observations.length - 1];
        last.comment = last.comment ? `${last.comment} | ${note}` : note;
      }
    }
  }

  result.ok = result.errors.length === 0 && result.observations.length > 0;
  return result;
}

export function computePayloadIdempotencyKey(format: string, rawPayload: string): string {
  return crypto
    .createHash('sha256')
    .update(`${format.toUpperCase()}::${rawPayload.trim()}`)
    .digest('hex');
}

// ---------------------------------------------------------------------------
// 2. Industrial Thermal Barcode Printer Generators (ZPL II / EPL2 / TSPL)
// ---------------------------------------------------------------------------

export type PrinterLanguage = 'ZPL' | 'EPL' | 'TSPL';

export interface BarcodeLabelPrintJob {
  barcodeValue: string;
  patientName: string;
  patientId: string;
  orderNumber: string;
  containerType: string;
  sampleType: string;
  collectedDate: string;
  branchCode: string;
  language: PrinterLanguage;
  dpi?: 203 | 300;
  copies?: number;
}

/**
 * Strips thermal printer control/command injection characters (^, ~, ", \, CR, LF, ASCII ctl)
 * so untrusted patient names can NEVER inject arbitrary printer firmware commands.
 */
export function sanitizeThermalField(value: string, maxLen = 40): string {
  return String(value ?? '')
    .replace(/[\x00-\x1f\x7f^~\\"'|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function buildThermalBarcodeCommand(job: BarcodeLabelPrintJob): string {
  const barcode = sanitizeThermalField(job.barcodeValue, 32).replace(/[^A-Za-z0-9\-_.]/g, '');
  if (!barcode) throw new Error('Barcode value is empty after sanitization.');

  const name = sanitizeThermalField(job.patientName, 28);
  const pid = sanitizeThermalField(job.patientId, 20);
  const trf = sanitizeThermalField(job.orderNumber, 22);
  const container = sanitizeThermalField(job.containerType, 24);
  const sample = sanitizeThermalField(job.sampleType, 20);
  const dateStr = sanitizeThermalField(job.collectedDate, 16);
  const branch = sanitizeThermalField(job.branchCode, 12);
  const copies = Math.max(1, Math.min(20, Math.floor(job.copies ?? 1)));
  const scale = job.dpi === 300 ? 1.5 : 1;
  const s = (n: number) => Math.round(n * scale);

  if (job.language === 'EPL') {
    return [
      'N',
      `q${s(400)}`,
      `Q${s(200)},${s(24)}`,
      `A${s(16)},${s(10)},0,2,1,1,N,"ALPHA LAB | ${branch}"`,
      `A${s(16)},${s(32)},0,2,1,1,N,"${name}"`,
      `A${s(16)},${s(52)},0,1,1,1,N,"${pid} | ${trf}"`,
      `B${s(16)},${s(72)},0,1,2,4,${s(68)},B,"${barcode}"`,
      `A${s(16)},${s(164)},0,1,1,1,N,"${container} / ${sample} | ${dateStr}"`,
      `P${copies}`,
    ].join('\n');
  }

  if (job.language === 'TSPL') {
    return [
      'SIZE 50 mm, 25 mm',
      'GAP 3 mm, 0 mm',
      'DIRECTION 1',
      'CLS',
      `TEXT ${s(16)},${s(10)},"2",0,1,1,"ALPHA LAB | ${branch}"`,
      `TEXT ${s(16)},${s(32)},"2",0,1,1,"${name}"`,
      `TEXT ${s(16)},${s(52)},"1",0,1,1,"${pid} | ${trf}"`,
      `BARCODE ${s(16)},${s(72)},"128",${s(68)},1,0,2,4,"${barcode}"`,
      `TEXT ${s(16)},${s(164)},"1",0,1,1,"${container} / ${sample} | ${dateStr}"`,
      `PRINT ${copies},1`,
    ].join('\n');
  }

  // Default: ZPL II (Zebra GK420t / ZD220 / ZD421)
  return [
    '^XA',
    '^CI28',
    `^PW${s(406)}`,
    `^LL${s(203)}`,
    `^FO${s(16)},${s(12)}^A0N,${s(18)},${s(18)}^FDALPHA LAB | ${branch}^FS`,
    `^FO${s(16)},${s(34)}^A0N,${s(18)},${s(18)}^FD${name}^FS`,
    `^FO${s(16)},${s(56)}^A0N,${s(14)},${s(14)}^FD${pid} | ${trf}^FS`,
    `^FO${s(16)},${s(76)}^BY2,3,${s(66)}^BCN,${s(66)},Y,N,N^FD${barcode}^FS`,
    `^FO${s(16)},${s(170)}^A0N,${s(13)},${s(13)}^FD${container} / ${sample} | ${dateStr}^FS`,
    `^PQ${copies},0,1,Y`,
    '^XZ',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// 3. Binary Clinical Pathology Report PDF 1.4 Generator + Integrity Hash
// ---------------------------------------------------------------------------

export interface ClinicalReportPdfParameter {
  code: string;
  label: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  flag?: string;
}

export interface ClinicalReportPdfInput {
  orgName: string;
  orgLegalName: string;
  performingLabName: string;
  performingLabAddress: string;
  isNablAccreditedVerified: boolean;
  nablCertificateNumber?: string;
  reportNumber: string;
  orderNumber: string;
  barcodeValue: string;
  department: string;
  testName: string;
  sampleType: string;
  patientName: string;
  patientId: string;
  patientAgeSex: string;
  referredBy: string;
  collectedAt: string;
  receivedAt: string;
  reportedAt: string;
  parameters: ClinicalReportPdfParameter[];
  interpretation?: string;
  pathologistName: string;
  pathologistQualification: string;
  councilRegNo: string;
  versionNumber?: number;
  amendmentReason?: string;
}

function pdfEscapeText(text: string): string {
  return String(text ?? '')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function computeReportIntegrityHash(input: {
  reportNumber: string;
  patientId: string;
  parameters: ClinicalReportPdfParameter[];
  pathologistName: string;
  councilRegNo: string;
  reportedAt: string;
  versionNumber?: number;
}): string {
  const canonical = JSON.stringify({
    reportNumber: input.reportNumber,
    patientId: input.patientId,
    versionNumber: input.versionNumber ?? 1,
    parameters: input.parameters.map((p) => ({
      code: p.code,
      value: p.value,
      unit: p.unit ?? '',
      flag: p.flag ?? 'NORMAL',
    })),
    pathologistName: input.pathologistName,
    councilRegNo: input.councilRegNo,
    reportedAt: input.reportedAt,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function buildClinicalReportPdfBuffer(data: ClinicalReportPdfInput): {
  buffer: Buffer;
  sha256: string;
  pageCount: number;
} {
  if (!data.councilRegNo || data.councilRegNo.trim().length < 4) {
    throw new Error('Cannot generate signed clinical PDF without verified Pathologist council registration number.');
  }

  const sha256 = computeReportIntegrityHash(data);
  const ROWS_PER_FIRST_PAGE = 18;
  const ROWS_PER_CONT_PAGE = 28;
  const pagesParams: ClinicalReportPdfParameter[][] = [];

  if (data.parameters.length <= ROWS_PER_FIRST_PAGE) {
    pagesParams.push(data.parameters);
  } else {
    pagesParams.push(data.parameters.slice(0, ROWS_PER_FIRST_PAGE));
    for (let i = ROWS_PER_FIRST_PAGE; i < data.parameters.length; i += ROWS_PER_CONT_PAGE) {
      pagesParams.push(data.parameters.slice(i, i + ROWS_PER_CONT_PAGE));
    }
  }

  const pageStreams: string[] = [];

  pagesParams.forEach((rows, pageIdx) => {
    const isFirst = pageIdx === 0;
    const isLast = pageIdx === pagesParams.length - 1;
    const lines: string[] = [];

    const text = (x: number, y: number, size: number, bold: boolean, s: string) => {
      lines.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${pdfEscapeText(s)}) Tj ET`);
    };
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      lines.push(`${x1} ${y1} m ${x2} ${y2} l S`);
    };

    // Header band
    lines.push('0.01 0.52 0.78 rg 36 770 523 48 re f 1 1 1 rg');
    text(48, 796, 15, true, data.orgName);
    text(48, 780, 8, false, `${data.orgLegalName} | Performing Lab: ${data.performingLabName}`);

    // Honest NABL badge strictly gated on verified scope
    if (data.isNablAccreditedVerified && data.nablCertificateNumber) {
      text(425, 796, 8, true, `NABL VERIFIED: ${data.nablCertificateNumber}`);
      text(425, 782, 7, false, 'ISO 15189 Accredited Scope');
    } else {
      text(420, 790, 8, false, 'Non-NABL / Scope Pending');
    }

    lines.push('0.06 0.09 0.16 rg');
    let y = 750;

    if (isFirst) {
      text(40, y, 9, true, `Patient: ${data.patientName} (${data.patientId})`);
      text(330, y, 9, true, `Report No: ${data.reportNumber} (v${data.versionNumber ?? 1})`);
      y -= 13;
      text(40, y, 8, false, `Age / Sex: ${data.patientAgeSex}  |  Ref By: ${data.referredBy}`);
      text(330, y, 8, false, `TRF / Barcode: ${data.orderNumber} / ${data.barcodeValue}`);
      y -= 13;
      text(40, y, 8, false, `Collected: ${data.collectedAt}  |  Received: ${data.receivedAt}`);
      text(330, y, 8, false, `Reported: ${data.reportedAt}`);
      y -= 13;
      text(40, y, 8, false, `Lab Address: ${data.performingLabAddress.slice(0, 78)}`);
      y -= 10;

      if (data.amendmentReason) {
        lines.push('0.7 0.25 0.05 rg');
        text(40, y, 8, true, `AMENDMENT NOTICE: ${data.amendmentReason.slice(0, 85)}`);
        lines.push('0.06 0.09 0.16 rg');
        y -= 12;
      }

      lines.push('0.8 0.84 0.88 RG 0.7 w');
      line(36, y, 559, y);
      y -= 16;
      text(40, y, 10, true, `${data.department} — ${data.testName} (${data.sampleType})`);
      y -= 14;
    } else {
      text(40, y, 9, true, `${data.patientName} (${data.patientId}) — ${data.reportNumber} (Continued)`);
      y -= 18;
    }

    // Parameter table header
    lines.push('0.94 0.96 0.98 rg 36 ' + (y - 5) + ' 523 18 re f 0.15 0.2 0.28 rg');
    text(42, y, 8, true, 'INVESTIGATION / PARAMETER');
    text(265, y, 8, true, 'RESULT');
    text(345, y, 8, true, 'UNIT');
    text(410, y, 8, true, 'REF. RANGE');
    text(505, y, 8, true, 'FLAG');
    y -= 20;

    for (const p of rows) {
      const isCrit = p.flag && p.flag.includes('CRITICAL');
      const isAbn = p.flag && p.flag !== 'NORMAL';
      lines.push(isCrit ? '0.86 0.15 0.15 rg' : isAbn ? '0.7 0.35 0.04 rg' : '0.06 0.09 0.16 rg');
      text(42, y, 8, Boolean(isCrit || isAbn), p.label.slice(0, 38));
      text(265, y, 8, Boolean(isCrit || isAbn), p.value.slice(0, 14));
      text(345, y, 8, false, (p.unit || '').slice(0, 12));
      text(410, y, 8, false, (p.referenceRange || '-').slice(0, 18));
      text(505, y, 7, Boolean(isCrit || isAbn), (p.flag || 'NORMAL').slice(0, 12));
      y -= 16;
    }

    if (isLast) {
      if (data.interpretation) {
        y -= 10;
        lines.push('0.8 0.84 0.88 RG 0.7 w');
        line(36, y + 6, 559, y + 6);
        lines.push('0.06 0.09 0.16 rg');
        text(40, y - 6, 8, true, 'Clinical Interpretation / Comments:');
        text(40, y - 19, 8, false, data.interpretation.slice(0, 100));
        y -= 34;
      }

      // Sign-off block
      const sigY = Math.max(106, y - 28);
      lines.push('0.8 0.84 0.88 RG 0.7 w');
      line(36, sigY + 26, 559, sigY + 26);
      lines.push('0.06 0.09 0.16 rg');
      text(360, sigY + 10, 9, true, data.pathologistName);
      text(360, sigY - 3, 8, false, data.pathologistQualification);
      text(360, sigY - 15, 8, true, `Reg No: ${data.councilRegNo}`);
      text(40, sigY + 4, 7, false, 'Electronically verified by council-registered pathologist.');
      text(40, sigY - 9, 7, false, 'AI/automated systems are never permitted to sign reports.');
    }

    // Footer with SHA-256 tamper-evident hash
    lines.push('0.4 0.45 0.52 rg');
    text(40, 44, 7, false, `SHA-256 Integrity Digest: ${sha256}`);
    text(40, 32, 7, false, `Page ${pageIdx + 1} of ${pagesParams.length}  |  End of clinical report section. Correlate clinically.`);

    pageStreams.push(lines.join('\n') + '\n');
  });

  // Assemble multi-page PDF 1.4
  const objects: string[] = [];
  const pageObjIds: number[] = [];
  // Obj 1: Catalog, Obj 2: Pages, Obj 3: Helvetica, Obj 4: Helvetica-Bold
  const nextObjStart = 5;
  for (let i = 0; i < pageStreams.length; i++) {
    pageObjIds.push(nextObjStart + i * 2);
  }

  objects.push('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n');
  objects.push(`2 0 obj << /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >> endobj\n`);
  objects.push('3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n');
  objects.push('4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n');

  pageStreams.forEach((stream, i) => {
    const pageId = nextObjStart + i * 2;
    const contentId = pageId + 1;
    objects.push(
      `${pageId} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >> endobj\n`,
    );
    objects.push(
      `${contentId} 0 obj << /Length ${Buffer.byteLength(stream, 'ascii')} >> stream\n${stream}endstream endobj\n`,
    );
  });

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

  return {
    buffer: Buffer.from(body, 'ascii'),
    sha256,
    pageCount: pageStreams.length,
  };
}

// ---------------------------------------------------------------------------
// 4. Secure Encrypted Document Storage Helpers (AES-256-GCM + Path Guard)
// ---------------------------------------------------------------------------

export interface EncryptedEnvelope {
  algorithm: 'aes-256-gcm';
  ivHex: string;
  authTagHex: string;
  ciphertextBase64: string;
  plaintextSha256: string;
  byteLength: number;
}

function deriveAesKey(rawKeyHexOrSecret: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(rawKeyHexOrSecret.trim())) {
    return Buffer.from(rawKeyHexOrSecret.trim(), 'hex');
  }
  return crypto.createHash('sha256').update(rawKeyHexOrSecret).digest();
}

export function encryptDocumentBuffer(plaintext: Buffer, keyMaterial: string): EncryptedEnvelope {
  if (!keyMaterial || keyMaterial.trim().length < 16) {
    throw new Error('DOCUMENT_STORAGE_KEY must be at least 16 characters (or 64 hex chars).');
  }
  const key = deriveAesKey(keyMaterial);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const plaintextSha256 = crypto.createHash('sha256').update(plaintext).digest('hex');

  return {
    algorithm: 'aes-256-gcm',
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
    ciphertextBase64: encrypted.toString('base64'),
    plaintextSha256,
    byteLength: plaintext.byteLength,
  };
}

export function decryptDocumentBuffer(envelope: EncryptedEnvelope, keyMaterial: string): Buffer {
  if (!keyMaterial || keyMaterial.trim().length < 16) {
    throw new Error('DOCUMENT_STORAGE_KEY must be at least 16 characters (or 64 hex chars).');
  }
  const key = deriveAesKey(keyMaterial);
  const iv = Buffer.from(envelope.ivHex, 'hex');
  const authTag = Buffer.from(envelope.authTagHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertextBase64, 'base64')),
    decipher.final(),
  ]);
  const actualHash = crypto.createHash('sha256').update(decrypted).digest('hex');
  if (actualHash !== envelope.plaintextSha256) {
    throw new Error('Document integrity check failed: SHA-256 mismatch after decryption.');
  }
  return decrypted;
}

export function resolveSafeStoragePath(baseDir: string, relativeKey: string): string {
  if (!relativeKey || typeof relativeKey !== 'string') {
    throw new Error('Storage key is required.');
  }
  if (relativeKey.includes('\0')) {
    throw new Error('Storage key contains null byte.');
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativeKey);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path traversal rejected: target escapes storage root.');
  }
  return resolvedTarget;
}

// ---------------------------------------------------------------------------
// 5. SSRF-Safe Outbound HTTPS URL Guard & PII Redaction
// ---------------------------------------------------------------------------

export function isSafeOutboundHttpsUrl(rawUrl: string, allowHttpLocalForDev = false): {
  safe: boolean;
  reason: string;
} {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { safe: false, reason: 'Empty URL.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { safe: false, reason: 'Malformed URL.' };
  }

  if (parsed.protocol !== 'https:' && !(allowHttpLocalForDev && parsed.protocol === 'http:')) {
    return { safe: false, reason: 'Only HTTPS outbound endpoints are permitted.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '169.254.169.254' ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^127\./.test(host)
  ) {
    return { safe: false, reason: `Blocked private/loopback/metadata host: ${host}` };
  }

  return { safe: true, reason: 'URL passed outbound safety checks.' };
}

export function redactPii(input: string): string {
  return String(input ?? '')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, '[REDACTED_PHONE]')
    .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[REDACTED_ID]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[REDACTED_PAN]')
    .slice(0, 800);
}

// ---------------------------------------------------------------------------
// 6. Payment Paise Math, HMAC Verification, Latency Stats & Launch Gate
// ---------------------------------------------------------------------------

export function inrToPaise(amountInr: number): number {
  if (!Number.isFinite(amountInr) || amountInr <= 0) {
    throw new Error('Payment amount must be a positive finite number.');
  }
  const paise = Math.round(amountInr * 100);
  if (paise < 100) {
    throw new Error('Minimum gateway transaction amount is INR 1.00 (100 paise).');
  }
  return paise;
}

export function paiseToInr(paise: number): number {
  return Number((paise / 100).toFixed(2));
}

export function verifyWebhookHmacSha256(rawBody: Buffer | string, signatureHex: string, secret: string): boolean {
  if (!secret || !signatureHex) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHex.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface LatencyStats {
  count: number;
  errorCount: number;
  errorRatePercent: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  meanMs: number;
}

export function computeLatencyPercentiles(samplesMs: number[], errorCount = 0): LatencyStats {
  const valid = samplesMs.filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (valid.length === 0) {
    return { count: 0, errorCount, errorRatePercent: 0, minMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0, meanMs: 0 };
  }
  const pct = (p: number) => {
    const idx = Math.min(valid.length - 1, Math.ceil((p / 100) * valid.length) - 1);
    return Number(valid[Math.max(0, idx)].toFixed(2));
  };
  const sum = valid.reduce((a, b) => a + b, 0);
  return {
    count: valid.length,
    errorCount,
    errorRatePercent: Number(((errorCount / Math.max(1, valid.length)) * 100).toFixed(2)),
    minMs: Number(valid[0].toFixed(2)),
    p50Ms: pct(50),
    p95Ms: pct(95),
    p99Ms: pct(99),
    maxMs: Number(valid[valid.length - 1].toFixed(2)),
    meanMs: Number((sum / valid.length).toFixed(2)),
  };
}

export interface ReadinessCheckItem {
  id: string;
  category: string;
  label: string;
  status: 'PASS' | 'HOLD' | 'FAIL';
  critical: boolean;
  detail: string;
}

export function evaluateProductionLaunchGate(checks: ReadinessCheckItem[]): {
  verdict: 'GO' | 'HOLD';
  totalChecks: number;
  passedCount: number;
  holdCount: number;
  failCount: number;
  blockers: ReadinessCheckItem[];
} {
  const passedCount = checks.filter((c) => c.status === 'PASS').length;
  const holdCount = checks.filter((c) => c.status === 'HOLD').length;
  const failCount = checks.filter((c) => c.status === 'FAIL').length;
  const blockers = checks.filter((c) => c.critical && c.status !== 'PASS');
  return {
    verdict: blockers.length === 0 ? 'GO' : 'HOLD',
    totalChecks: checks.length,
    passedCount,
    holdCount,
    failCount,
    blockers,
  };
}

export function evaluateRpoRtoCompliance(params: {
  backupAgeMinutes: number;
  restoreDrillAgeDays: number;
  targetRpoMinutes?: number;
  targetRtoDrillDays?: number;
}): { compliant: boolean; issues: string[] } {
  const rpo = params.targetRpoMinutes ?? 60;
  const drillDays = params.targetRtoDrillDays ?? 90;
  const issues: string[] = [];
  if (params.backupAgeMinutes > rpo) {
    issues.push(`Backup age (${params.backupAgeMinutes}m) exceeds RPO target (${rpo}m).`);
  }
  if (params.restoreDrillAgeDays > drillDays) {
    issues.push(`Last DR restore drill (${params.restoreDrillAgeDays}d ago) exceeds ${drillDays}-day policy.`);
  }
  return { compliant: issues.length === 0, issues };
}
