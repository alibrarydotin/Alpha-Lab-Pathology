/**
 * Pure Phase 04 domain logic:
 * - Standards-compliant Code 128B barcode encoding (ISO/IEC 15417)
 * - Container grouping for multi-tube TRFs
 * - Specimen barcode scan validation & duplicate/mismatch guards
 * - Cold-chain temperature excursion detection
 * - Medically safe recollection eligibility enforcement
 */

export type RepeatabilityType = 'REPEATABLE' | 'LIMITED_REPEAT' | 'NON_REPEATABLE';

export interface SpecimenValidationTarget {
  barcodeValue: string;
  orderNumber: string;
  patientUidCode: string;
  status: string;
  repeatability: RepeatabilityType;
}

export interface ScanValidationResult {
  valid: boolean;
  code: 'OK' | 'MISMATCH_ORDER' | 'MISMATCH_PATIENT' | 'DUPLICATE_PROCESSING' | 'BLOCKED_STATUS';
  message: string;
  alertType?: 'SCAN_MISMATCH' | 'DUPLICATE_SCAN';
}

export const REJECTION_REASONS = [
  'Hemolyzed specimen',
  'Clotted EDTA/Citrate sample',
  'Insufficient volume (QNS)',
  'Wrong container / additive',
  'Unlabelled or mislabelled tube',
  'Leaking / damaged container',
  'Cold-chain excursion / spoiled',
  'Stability window exceeded',
  'Lipemic / icteric interference',
  'Contaminated / improper collection',
] as const;

export function validateSpecimenBarcodeScan(
  specimen: SpecimenValidationTarget,
  input: {
    expectedOrderNumber?: string | null;
    expectedPatientId?: string | null;
    scanContext?: 'VIEW' | 'COLLECT' | 'DISPATCH' | 'RECEIVE' | 'ACCEPT' | 'PROCESS';
  },
): ScanValidationResult {
  if (
    input.expectedOrderNumber &&
    input.expectedOrderNumber.trim().toUpperCase() !== specimen.orderNumber.trim().toUpperCase()
  ) {
    return {
      valid: false,
      code: 'MISMATCH_ORDER',
      alertType: 'SCAN_MISMATCH',
      message: `MISMATCH: Barcode ${specimen.barcodeValue} belongs to order ${specimen.orderNumber}, NOT ${input.expectedOrderNumber}. Processing blocked.`,
    };
  }

  if (
    input.expectedPatientId &&
    input.expectedPatientId.trim().toUpperCase() !== specimen.patientUidCode.trim().toUpperCase()
  ) {
    return {
      valid: false,
      code: 'MISMATCH_PATIENT',
      alertType: 'SCAN_MISMATCH',
      message: `MISMATCH: Barcode ${specimen.barcodeValue} belongs to patient ${specimen.patientUidCode}, NOT ${input.expectedPatientId}. Processing blocked.`,
    };
  }

  const ctx = input.scanContext || 'VIEW';
  if (ctx === 'COLLECT' && specimen.status !== 'REGISTERED') {
    return {
      valid: false,
      code: 'DUPLICATE_PROCESSING',
      alertType: 'DUPLICATE_SCAN',
      message: `Duplicate collection scan blocked: ${specimen.barcodeValue} is already ${specimen.status}.`,
    };
  }

  if (ctx === 'ACCEPT' && (specimen.status === 'ACCEPTED' || specimen.status === 'PROCESSING')) {
    return {
      valid: false,
      code: 'DUPLICATE_PROCESSING',
      alertType: 'DUPLICATE_SCAN',
      message: `Duplicate acceptance blocked: ${specimen.barcodeValue} is already ${specimen.status}.`,
    };
  }

  if (ctx === 'PROCESS' && specimen.status === 'PROCESSING') {
    return {
      valid: false,
      code: 'DUPLICATE_PROCESSING',
      alertType: 'DUPLICATE_SCAN',
      message: `Duplicate processing blocked: ${specimen.barcodeValue} is already in PROCESSING.`,
    };
  }

  if (
    (ctx === 'ACCEPT' || ctx === 'PROCESS' || ctx === 'DISPATCH') &&
    ['REJECTED', 'ESCALATED_CLINICIAN', 'MISSING', 'DAMAGED'].includes(specimen.status)
  ) {
    return {
      valid: false,
      code: 'BLOCKED_STATUS',
      message: `Specimen ${specimen.barcodeValue} cannot proceed (${specimen.status}). Resolve alert or follow medical escalation.`,
    };
  }

  return {
    valid: true,
    code: 'OK',
    message: `Verified: ${specimen.barcodeValue} matches Patient ${specimen.patientUidCode} and Order ${specimen.orderNumber}.`,
  };
}

export function evaluateRecollectionEligibility(
  repeatability: RepeatabilityType,
  clinicianAuthorized = false,
): { allowed: boolean; targetStatusOnReject: string; message: string } {
  if (repeatability === 'NON_REPEATABLE') {
    return {
      allowed: false,
      targetStatusOnReject: 'ESCALATED_CLINICIAN',
      message:
        'Routine recollection is strictly prohibited for NON_REPEATABLE specimens (Biopsy/CSF/FFPE/Bone Marrow). Escalated to Pathologist and Ordering Clinician.',
    };
  }
  if (repeatability === 'LIMITED_REPEAT' && !clinicianAuthorized) {
    return {
      allowed: false,
      targetStatusOnReject: 'ESCALATED_CLINICIAN',
      message:
        'LIMITED_REPEAT specimen requires documented Pathologist/Clinician authorization before recollection can be issued.',
    };
  }
  return {
    allowed: true,
    targetStatusOnReject: 'REJECTED',
    message: 'Medically appropriate recollection authorized with new unique barcode.',
  };
}

export function evaluateTemperatureExcursion(
  temperatureC: number,
  minAllowedC = 2,
  maxAllowedC = 8,
): { isExcursion: boolean; severity: 'OK' | 'WARNING' | 'CRITICAL'; message: string } {
  if (temperatureC < minAllowedC || temperatureC > maxAllowedC) {
    const delta =
      temperatureC > maxAllowedC ? temperatureC - maxAllowedC : minAllowedC - temperatureC;
    return {
      isExcursion: true,
      severity: delta >= 4 ? 'CRITICAL' : 'WARNING',
      message: `Cold-chain excursion: ${temperatureC.toFixed(1)}°C outside allowed ${minAllowedC}–${maxAllowedC}°C range.`,
    };
  }
  return {
    isExcursion: false,
    severity: 'OK',
    message: `Within range (${temperatureC.toFixed(1)}°C; allowed ${minAllowedC}–${maxAllowedC}°C).`,
  };
}

export interface ContainerGroupInput {
  testCode: string;
  sampleType: string;
  containerType: string;
  performingLabId: string;
  repeatability: RepeatabilityType;
  isOutsourced: boolean;
  volumeRequired?: string;
  tubeInstructions?: string;
  capColor?: string;
}

export interface GroupedContainerPlan {
  sampleType: string;
  containerType: string;
  destinationLabId: string;
  testCodes: string[];
  repeatability: RepeatabilityType;
  isOutsourced: boolean;
  volumeRequired: string;
  tubeInstructions: string;
  capColor: string;
}

const REPEATABILITY_PRIORITY: Record<RepeatabilityType, number> = {
  REPEATABLE: 0,
  LIMITED_REPEAT: 1,
  NON_REPEATABLE: 2,
};

export function inferCapColor(containerType: string): string {
  const c = containerType.toLowerCase();
  if (c.includes('lavender') || c.includes('edta') || c.includes('purple')) return 'Lavender (#7C3AED)';
  if (c.includes('yellow') || c.includes('sst') || c.includes('gel')) return 'Yellow/Gold (#EAB308)';
  if (c.includes('blue') || c.includes('citrate')) return 'Light Blue (#38BDF8)';
  if (c.includes('grey') || c.includes('gray') || c.includes('fluoride')) return 'Grey (#64748B)';
  if (c.includes('green') || c.includes('heparin')) return 'Green (#16A34A)';
  if (c.includes('red') || c.includes('plain')) return 'Red (#DC2626)';
  if (c.includes('urine') || c.includes('sterile')) return 'Amber/Sterile (#D97706)';
  if (c.includes('nbf') || c.includes('formalin') || c.includes('biopsy')) return 'White/Formalin (#0F172A)';
  return 'Standard (#475569)';
}

/**
 * Groups ordered tests into the minimum medically distinct specimen tubes/containers.
 * Never merges different containers, sample types, or destination processing labs.
 */
export function groupTestsIntoContainers(items: ContainerGroupInput[]): GroupedContainerPlan[] {
  const map = new Map<string, GroupedContainerPlan>();

  for (const item of items) {
    const key = `${item.sampleType.trim().toLowerCase()}|${item.containerType.trim().toLowerCase()}|${item.performingLabId.trim().toUpperCase()}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        sampleType: item.sampleType,
        containerType: item.containerType,
        destinationLabId: item.performingLabId,
        testCodes: [item.testCode],
        repeatability: item.repeatability,
        isOutsourced: item.isOutsourced,
        volumeRequired: item.volumeRequired || '3.0 mL',
        tubeInstructions: item.tubeInstructions || 'Verify 2 patient identifiers and label at bedside.',
        capColor: item.capColor || inferCapColor(item.containerType),
      });
    } else {
      if (!existing.testCodes.includes(item.testCode)) existing.testCodes.push(item.testCode);
      if (REPEATABILITY_PRIORITY[item.repeatability] > REPEATABILITY_PRIORITY[existing.repeatability]) {
        existing.repeatability = item.repeatability;
      }
      if (item.isOutsourced) existing.isOutsourced = true;
    }
  }

  return Array.from(map.values());
}

/**
 * ISO/IEC 15417 Code 128B module width patterns (indices 0..106).
 * Generates genuine, laser-scanner-readable Code 128B SVG bar sequences.
 */
const CODE128_PATTERNS: readonly string[] = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

export interface Code128Bar {
  x: number;
  width: number;
}

/**
 * Encodes an ASCII string into genuine ISO/IEC 15417 Code 128B bars (with Mod-103 checksum).
 */
export function encodeCode128B(value: string): { bars: Code128Bar[]; totalWidth: number; checksum: number } {
  const sanitized = value.replace(/[^\x20-\x7e]/g, '').slice(0, 48) || 'ALPHA';
  const START_B = 104;
  const STOP = 106;

  const codes: number[] = [START_B];
  let sum = START_B;

  for (let i = 0; i < sanitized.length; i++) {
    const code = sanitized.charCodeAt(i) - 32;
    codes.push(code);
    sum += code * (i + 1);
  }

  const checksum = sum % 103;
  codes.push(checksum, STOP);

  const quietZone = 10;
  let x = quietZone;
  const bars: Code128Bar[] = [];

  for (const sym of codes) {
    const pattern = CODE128_PATTERNS[sym] || CODE128_PATTERNS[0];
    for (let i = 0; i < pattern.length; i++) {
      const width = Number(pattern[i]);
      if (i % 2 === 0) {
        bars.push({ x, width });
      }
      x += width;
    }
  }

  return { bars, totalWidth: x + quietZone, checksum };
}
