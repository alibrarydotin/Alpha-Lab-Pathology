/**
 * Pure Phase 05 Advanced LIS domain logic:
 * - 9 Department definitions & structured report templates
 * - Parameter abnormal / critical flagging engine
 * - Peripheral Smear / GBP, Cytopathology, Histopathology & IHC structured models
 * - Analyzer HL7 / ASTM / CSV parsing
 * - Pathologist digital-signature authorization guard (strictly blocks unqualified staff & AI)
 * - External WSI tile URL validation (SSRF protection)
 */

export const LIS_DEPARTMENTS = [
  'HAEMATOLOGY',
  'CLINICAL_PATHOLOGY',
  'BIOCHEMISTRY',
  'MICROBIOLOGY',
  'CYTOPATHOLOGY',
  'HISTOPATHOLOGY',
  'IMMUNOHISTOCHEMISTRY',
  'SEROLOGY_IMMUNOLOGY',
  'SPECIAL_INVESTIGATIONS',
] as const;

export type LisDepartment = (typeof LIS_DEPARTMENTS)[number];

export interface DepartmentMeta {
  key: LisDepartment;
  code: string;
  label: string;
  labelHi: string;
  shortDesc: string;
  supportsGbp?: boolean;
  supportsCyto?: boolean;
  supportsHisto?: boolean;
  supportsIhc?: boolean;
  supportsMicro?: boolean;
  supportsWsi?: boolean;
  defaultParams: ResultParameterRow[];
}

export type ParameterFlag = 'NORMAL' | 'LOW' | 'HIGH' | 'CRITICAL_LOW' | 'CRITICAL_HIGH' | 'ABNORMAL';

export interface ResultParameterRow {
  code: string;
  label: string;
  value: string;
  unit: string;
  refLow?: string;
  refHigh?: string;
  refText: string;
  panicLow?: string;
  panicHigh?: string;
  flag: ParameterFlag;
}

export interface PeripheralSmearData {
  cbcCorrelation: string;
  rbcMorphology: string;
  wbcMorphology: string;
  plateletMorphology: string;
  parasiteFindings: string;
  clinicalHistory: string;
  diagnosticImpression: string;
}

export interface CytopathologyData {
  adequacy: string;
  cellularity: string;
  background: string;
  microscopicDescription: string;
  impression: string;
}

export interface HistopathologyData {
  grossing: string;
  tissueBlocksSummary: string;
  slideRecordsSummary: string;
  microscopicDescription: string;
  diagnosis: string;
}

export interface IhcMarkerRow {
  marker: string;
  clone?: string;
  stainingResult: 'POSITIVE' | 'NEGATIVE' | 'EQUIVOCAL' | 'FOCAL_POSITIVE';
  intensity: 'NONE' | '1+ WEAK' | '2+ MODERATE' | '3+ STRONG';
  percentage: string;
  pattern?: string;
}

export interface IhcData {
  markers: IhcMarkerRow[];
  interpretation: string;
  diagnosis: string;
}

export interface MicrobiologyData {
  gramStain: string;
  cultureGrowth: string;
  organismIdentified: string;
  colonyCount: string;
  astPanel: Array<{ antibiotic: string; micOrZone: string; interpretation: 'S' | 'I' | 'R' }>;
}

export interface StructuredLisPayload {
  parameters: ResultParameterRow[];
  gbp?: PeripheralSmearData;
  cyto?: CytopathologyData;
  histo?: HistopathologyData;
  ihc?: IhcData;
  micro?: MicrobiologyData;
  notes?: string;
}

export const DEPARTMENT_CATALOG: Record<LisDepartment, DepartmentMeta> = {
  HAEMATOLOGY: {
    key: 'HAEMATOLOGY',
    code: 'A',
    label: 'Haematology',
    labelHi: 'हीमेटोलॉजी',
    shortDesc: 'CBC, coagulation, ESR & Peripheral Smear / GBP morphology',
    supportsGbp: true,
    supportsWsi: true,
    defaultParams: [
      { code: 'HB', label: 'Haemoglobin', value: '', unit: 'g/dL', refLow: '12.0', refHigh: '16.5', panicLow: '7.0', panicHigh: '20.0', refText: '12.0 – 16.5', flag: 'NORMAL' },
      { code: 'TLC', label: 'Total Leukocyte Count (WBC)', value: '', unit: '/µL', refLow: '4000', refHigh: '11000', panicLow: '2000', panicHigh: '30000', refText: '4000 – 11000', flag: 'NORMAL' },
      { code: 'PLT', label: 'Platelet Count', value: '', unit: 'lakh/µL', refLow: '1.5', refHigh: '4.5', panicLow: '0.5', panicHigh: '10.0', refText: '1.5 – 4.5', flag: 'NORMAL' },
      { code: 'PCV', label: 'Packed Cell Volume (HCT)', value: '', unit: '%', refLow: '36', refHigh: '50', refText: '36 – 50', flag: 'NORMAL' },
      { code: 'MCV', label: 'MCV', value: '', unit: 'fL', refLow: '80', refHigh: '100', refText: '80 – 100', flag: 'NORMAL' },
    ],
  },
  CLINICAL_PATHOLOGY: {
    key: 'CLINICAL_PATHOLOGY',
    code: 'B',
    label: 'Clinical Pathology',
    labelHi: 'क्लिनिकल पैथोलॉजी',
    shortDesc: 'Urine routine/microscopy, stool & body fluid analysis',
    supportsWsi: true,
    defaultParams: [
      { code: 'UR-PH', label: 'Urine pH', value: '', unit: '', refLow: '4.5', refHigh: '8.0', refText: '4.5 – 8.0', flag: 'NORMAL' },
      { code: 'UR-SG', label: 'Specific Gravity', value: '', unit: '', refLow: '1.005', refHigh: '1.030', refText: '1.005 – 1.030', flag: 'NORMAL' },
      { code: 'UR-PROT', label: 'Protein / Albumin', value: '', unit: '', refText: 'Negative', flag: 'NORMAL' },
      { code: 'UR-GLU', label: 'Glucose', value: '', unit: '', refText: 'Negative', flag: 'NORMAL' },
      { code: 'UR-PUS', label: 'Pus Cells / HPF', value: '', unit: '/HPF', refLow: '0', refHigh: '5', refText: '0 – 5 /HPF', flag: 'NORMAL' },
    ],
  },
  BIOCHEMISTRY: {
    key: 'BIOCHEMISTRY',
    code: 'C',
    label: 'Biochemistry',
    labelHi: 'बायोकेमिस्ट्री',
    shortDesc: 'Photometry, CLIA, LFT, RFT, Lipid, HbA1c & Electrolytes',
    defaultParams: [
      { code: 'GLU-F', label: 'Fasting Glucose', value: '', unit: 'mg/dL', refLow: '70', refHigh: '100', panicLow: '50', panicHigh: '400', refText: '70 – 100', flag: 'NORMAL' },
      { code: 'CREAT', label: 'Serum Creatinine', value: '', unit: 'mg/dL', refLow: '0.6', refHigh: '1.3', panicHigh: '5.0', refText: '0.6 – 1.3', flag: 'NORMAL' },
      { code: 'K', label: 'Serum Potassium (K+)', value: '', unit: 'mmol/L', refLow: '3.5', refHigh: '5.1', panicLow: '2.8', panicHigh: '6.2', refText: '3.5 – 5.1', flag: 'NORMAL' },
      { code: 'SGOT', label: 'AST (SGOT)', value: '', unit: 'U/L', refLow: '5', refHigh: '40', panicHigh: '500', refText: '5 – 40', flag: 'NORMAL' },
    ],
  },
  MICROBIOLOGY: {
    key: 'MICROBIOLOGY',
    code: 'D',
    label: 'Microbiology',
    labelHi: 'माइक्रोबायोलॉजी',
    shortDesc: 'Gram stain, culture growth, organism ID & AST panel',
    supportsMicro: true,
    supportsWsi: true,
    defaultParams: [
      { code: 'GRAM', label: 'Gram Stain', value: '', unit: '', refText: 'No organisms seen', flag: 'NORMAL' },
      { code: 'CULT', label: 'Culture Growth', value: '', unit: '', refText: 'No growth at 48 hrs', flag: 'NORMAL' },
    ],
  },
  CYTOPATHOLOGY: {
    key: 'CYTOPATHOLOGY',
    code: 'E',
    label: 'Cytopathology',
    labelHi: 'साइटोपैथोलॉजी',
    shortDesc: 'FNAC, Pap smear, body fluid cytology & adequacy review',
    supportsCyto: true,
    supportsWsi: true,
    defaultParams: [
      { code: 'ADEQ', label: 'Specimen Adequacy', value: '', unit: '', refText: 'Satisfactory for evaluation', flag: 'NORMAL' },
    ],
  },
  HISTOPATHOLOGY: {
    key: 'HISTOPATHOLOGY',
    code: 'F',
    label: 'Histopathology',
    labelHi: 'हिस्टोपैथोलॉजी',
    shortDesc: 'Grossing, tissue blocks, slide records & diagnostic pathology',
    supportsHisto: true,
    supportsWsi: true,
    defaultParams: [
      { code: 'SPEC-PART', label: 'Specimen / Biopsy Site', value: '', unit: '', refText: 'Correlate with clinical site', flag: 'NORMAL' },
    ],
  },
  IMMUNOHISTOCHEMISTRY: {
    key: 'IMMUNOHISTOCHEMISTRY',
    code: 'G',
    label: 'Immunohistochemistry',
    labelHi: 'इम्यूनोहिस्टोकेमिस्ट्री (IHC)',
    shortDesc: 'Marker panels, staining intensity, % positivity & diagnosis',
    supportsIhc: true,
    supportsWsi: true,
    defaultParams: [
      { code: 'EXT-CTRL', label: 'External Control Status', value: '', unit: '', refText: 'Appropriate reactivity', flag: 'NORMAL' },
    ],
  },
  SEROLOGY_IMMUNOLOGY: {
    key: 'SEROLOGY_IMMUNOLOGY',
    code: 'H',
    label: 'Serology & Immunology',
    labelHi: 'सीरोलॉजी और इम्यूनोलॉजी',
    shortDesc: 'Infectious serology, ELISA titres, autoimmune & ANA panels',
    defaultParams: [
      { code: 'CRP', label: 'C-Reactive Protein (CRP)', value: '', unit: 'mg/L', refLow: '0', refHigh: '6', panicHigh: '150', refText: '0 – 6', flag: 'NORMAL' },
      { code: 'RF', label: 'Rheumatoid Factor', value: '', unit: 'IU/mL', refLow: '0', refHigh: '14', refText: '< 14', flag: 'NORMAL' },
    ],
  },
  SPECIAL_INVESTIGATIONS: {
    key: 'SPECIAL_INVESTIGATIONS',
    code: 'I',
    label: 'Special Investigations',
    labelHi: 'विशेष जांच',
    shortDesc: 'Molecular/PCR, Flow Cytometry, Cytogenetics & Electrophoresis',
    supportsWsi: true,
    defaultParams: [
      { code: 'ASSAY', label: 'Assay Result', value: '', unit: '', refText: 'Refer clinical cut-off', flag: 'NORMAL' },
      { code: 'CT-VAL', label: 'Ct / Index Value', value: '', unit: '', refText: 'Internal control valid', flag: 'NORMAL' },
    ],
  },
};

export function mapSpecialtyDeckToDepartment(deck?: string | null, category?: string | null): LisDepartment {
  const combined = `${deck || ''} ${category || ''}`.toUpperCase();
  if (combined.includes('IHC') || combined.includes('IMMUNOHISTO')) return 'IMMUNOHISTOCHEMISTRY';
  if (combined.includes('HISTO') || combined.includes('BIOPSY')) return 'HISTOPATHOLOGY';
  if (combined.includes('CYTO') || combined.includes('PAP') || combined.includes('FNAC')) return 'CYTOPATHOLOGY';
  if (combined.includes('MICRO') || combined.includes('CULTURE')) return 'MICROBIOLOGY';
  if (combined.includes('SEROL') || combined.includes('IMMUNOL') || combined.includes('ANA') || combined.includes('HIV')) return 'SEROLOGY_IMMUNOLOGY';
  if (combined.includes('HAEM') || combined.includes('HEMAT') || combined.includes('CBC') || combined.includes('SMEAR') || combined.includes('GBP')) return 'HAEMATOLOGY';
  if (combined.includes('CLINICAL') || combined.includes('URINE') || combined.includes('STOOL') || combined.includes('FLUID')) return 'CLINICAL_PATHOLOGY';
  if (combined.includes('MOLEC') || combined.includes('PCR') || combined.includes('SPECIAL') || combined.includes('GENET') || combined.includes('FLOW')) return 'SPECIAL_INVESTIGATIONS';
  return 'BIOCHEMISTRY';
}

export function evaluateParameterFlag(param: Pick<ResultParameterRow, 'value' | 'refLow' | 'refHigh' | 'panicLow' | 'panicHigh'>): ParameterFlag {
  const raw = String(param.value ?? '').trim();
  if (!raw) return 'NORMAL';

  const upper = raw.toUpperCase();
  if (
    upper.includes('REACTIVE') && !upper.includes('NON-REACTIVE') && !upper.includes('NON REACTIVE') ||
    upper.includes('MALIGNAN') ||
    upper.includes('BLASTS PRESENT') ||
    upper.includes('POSITIVE') && upper.includes('CRITICAL')
  ) {
    return 'ABNORMAL';
  }

  const num = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(num)) return 'NORMAL';

  const pLow = param.panicLow !== undefined && param.panicLow !== '' ? Number(param.panicLow) : NaN;
  const pHigh = param.panicHigh !== undefined && param.panicHigh !== '' ? Number(param.panicHigh) : NaN;
  const rLow = param.refLow !== undefined && param.refLow !== '' ? Number(param.refLow) : NaN;
  const rHigh = param.refHigh !== undefined && param.refHigh !== '' ? Number(param.refHigh) : NaN;

  if (Number.isFinite(pLow) && num <= pLow) return 'CRITICAL_LOW';
  if (Number.isFinite(pHigh) && num >= pHigh) return 'CRITICAL_HIGH';
  if (Number.isFinite(rLow) && num < rLow) return 'LOW';
  if (Number.isFinite(rHigh) && num > rHigh) return 'HIGH';
  return 'NORMAL';
}

export function summarizeResultFlags(params: ResultParameterRow[]): {
  flaggedParams: ResultParameterRow[];
  abnormalCount: number;
  criticalCount: number;
  hasAbnormal: boolean;
  hasCritical: boolean;
} {
  let abnormalCount = 0;
  let criticalCount = 0;
  const flaggedParams = params.map((p) => {
    const flag = evaluateParameterFlag(p);
    if (flag === 'CRITICAL_LOW' || flag === 'CRITICAL_HIGH') criticalCount += 1;
    else if (flag === 'LOW' || flag === 'HIGH' || flag === 'ABNORMAL') abnormalCount += 1;
    return { ...p, flag };
  });
  return {
    flaggedParams,
    abnormalCount,
    criticalCount,
    hasAbnormal: abnormalCount > 0 || criticalCount > 0,
    hasCritical: criticalCount > 0,
  };
}

/**
 * Strict medical sign-off authorization guard.
 * Unqualified staff (technicians, reception, admins, etc.) and automated systems
 * are NEVER allowed to sign, approve, release, amend, or issue a diagnosis.
 */
export function evaluatePathologistSignOffGuard(actor: {
  role: string;
  status: string;
  councilRegNo?: string | null;
  hasActiveMasterRecord?: boolean;
  signingAuthority?: boolean;
  isAiActor?: boolean;
}): { allowed: boolean; reason: string } {
  if (actor.isAiActor) {
    return {
      allowed: false,
      reason: 'Automated/AI systems are strictly prohibited from issuing or signing diagnostic reports.',
    };
  }
  if (actor.status !== 'ACTIVE') {
    return { allowed: false, reason: 'Inactive or suspended accounts cannot sign reports.' };
  }
  if (actor.role !== 'PATHOLOGIST' && actor.role !== 'CONSULTING_PATHOLOGIST') {
    return {
      allowed: false,
      reason: `Role ${actor.role} is not qualified to approve or digitally sign clinical reports. Only registered Pathologists are authorized.`,
    };
  }
  if (!actor.councilRegNo || actor.councilRegNo.trim().length < 4) {
    return {
      allowed: false,
      reason: 'Valid Medical Council registration number is required before digital sign-off.',
    };
  }
  if (actor.hasActiveMasterRecord && actor.signingAuthority === false) {
    return {
      allowed: false,
      reason: 'Pathologist profile does not have active signing authority granted.',
    };
  }
  return { allowed: true, reason: 'Authorized for medical sign-off.' };
}

export interface ParsedAnalyzerRow {
  barcode: string;
  analyteCode: string;
  value: string;
  unit: string;
  flag: 'NORMAL' | 'LOW' | 'HIGH' | 'CRITICAL';
}

export function parseAnalyzerPayload(
  format: 'CSV' | 'HL7' | 'ASTM',
  rawPayload: string,
): ParsedAnalyzerRow[] {
  const lines = rawPayload
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 200);

  const parsed: ParsedAnalyzerRow[] = [];
  for (const line of lines) {
    if (format === 'HL7' && line.startsWith('OBX|')) {
      const p = line.split('|');
      parsed.push({
        barcode: (p[2] || 'UNMAPPED').slice(0, 48),
        analyteCode: (p[3] || 'PARAM').split('^')[0].slice(0, 24),
        value: (p[5] || '').slice(0, 40),
        unit: (p[6] || '').slice(0, 24),
        flag: p[8] === 'HH' || p[8] === 'LL' ? 'CRITICAL' : p[8] === 'H' ? 'HIGH' : p[8] === 'L' ? 'LOW' : 'NORMAL',
      });
    } else if (format === 'ASTM' && line.startsWith('R|')) {
      const p = line.split('|');
      parsed.push({
        barcode: 'ASTM-BATCH',
        analyteCode: (p[2] || 'PARAM').replace(/\^+/g, '').slice(0, 24),
        value: (p[3] || '').slice(0, 40),
        unit: (p[4] || '').slice(0, 24),
        flag: p[6] === 'HH' || p[6] === 'LL' ? 'CRITICAL' : p[6] === 'H' ? 'HIGH' : p[6] === 'L' ? 'LOW' : 'NORMAL',
      });
    } else if (format === 'CSV') {
      const cols = line.split(',').map((c) => c.trim());
      if (cols.length >= 3 && cols[0].toLowerCase() !== 'barcode') {
        const rawFlag = (cols[4] || '').toUpperCase();
        parsed.push({
          barcode: cols[0].slice(0, 48),
          analyteCode: cols[1].slice(0, 24),
          value: cols[2].slice(0, 40),
          unit: (cols[3] || '').slice(0, 24),
          flag: rawFlag === 'CRITICAL' ? 'CRITICAL' : rawFlag === 'HIGH' ? 'HIGH' : rawFlag === 'LOW' ? 'LOW' : 'NORMAL',
        });
      }
    }
  }
  return parsed;
}

/**
 * Validates optional external WSI scanner manifest URLs (DZI/IIIF) to allow only
 * safe public http/https URLs and block SSRF targets (localhost, metadata, RFC1918).
 */
export function isSafeExternalTileUrl(raw?: string | null): boolean {
  if (!raw || !raw.trim()) return true;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function buildEmptyStructuredPayload(dept: LisDepartment): StructuredLisPayload {
  const meta = DEPARTMENT_CATALOG[dept];
  const base: StructuredLisPayload = {
    parameters: meta.defaultParams.map((p) => ({ ...p })),
    notes: '',
  };
  if (meta.supportsGbp) {
    base.gbp = {
      cbcCorrelation: '',
      rbcMorphology: '',
      wbcMorphology: '',
      plateletMorphology: '',
      parasiteFindings: 'No haemoparasites seen',
      clinicalHistory: '',
      diagnosticImpression: '',
    };
  }
  if (meta.supportsCyto) {
    base.cyto = {
      adequacy: 'Satisfactory for evaluation',
      cellularity: '',
      background: '',
      microscopicDescription: '',
      impression: '',
    };
  }
  if (meta.supportsHisto) {
    base.histo = {
      grossing: '',
      tissueBlocksSummary: '',
      slideRecordsSummary: '',
      microscopicDescription: '',
      diagnosis: '',
    };
  }
  if (meta.supportsIhc) {
    base.ihc = {
      markers: [
        { marker: 'ER', clone: 'EP1', stainingResult: 'NEGATIVE', intensity: 'NONE', percentage: '0%', pattern: 'Nuclear' },
        { marker: 'PR', clone: 'PgR 636', stainingResult: 'NEGATIVE', intensity: 'NONE', percentage: '0%', pattern: 'Nuclear' },
        { marker: 'HER2/neu', clone: '4B5', stainingResult: 'NEGATIVE', intensity: 'NONE', percentage: '0%', pattern: 'Membranous' },
        { marker: 'Ki-67', clone: 'MIB-1', stainingResult: 'POSITIVE', intensity: '2+ MODERATE', percentage: '', pattern: 'Nuclear' },
      ],
      interpretation: '',
      diagnosis: '',
    };
  }
  if (meta.supportsMicro) {
    base.micro = {
      gramStain: '',
      cultureGrowth: '',
      organismIdentified: '',
      colonyCount: '',
      astPanel: [
        { antibiotic: 'Amoxicillin-Clavulanate', micOrZone: '', interpretation: 'S' },
        { antibiotic: 'Ceftriaxone', micOrZone: '', interpretation: 'S' },
        { antibiotic: 'Ciprofloxacin', micOrZone: '', interpretation: 'S' },
      ],
    };
  }
  return base;
}
