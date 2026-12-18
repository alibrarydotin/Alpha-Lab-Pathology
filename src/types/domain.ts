export type UserRole =
  | 'SUPER_ADMIN'
  | 'CENTRAL_ADMIN'
  | 'FRANCHISE_OWNER'
  | 'COLLECTION_CENTRE'
  | 'DOCTOR'
  | 'PATIENT'
  | 'RECEPTION'
  | 'PHLEBOTOMIST'
  | 'SAMPLE_ACCESSION'
  | 'LAB_TECHNICIAN'
  | 'PATHOLOGIST'
  | 'CONSULTING_PATHOLOGIST'
  | 'QUALITY_MANAGER'
  | 'ACCOUNTS'
  | 'LOGISTICS'
  | 'HR'
  | 'COMPLIANCE';

export type BranchType =
  | 'CENTRAL_LAB'
  | 'REGIONAL_LAB'
  | 'COLLECTION_CENTRE'
  | 'FRANCHISE_CENTRE'
  | 'REFERENCE_LAB';

export type BranchStatus = 'ACTIVE' | 'SUSPENDED' | 'CLOSED';

export type SpecimenRepeatability = 'REPEATABLE' | 'LIMITED_REPEAT' | 'NON_REPEATABLE';

export type SpecialtyDeck =
  | 'HEMATOLOGY'
  | 'CLINICAL_PATHOLOGY'
  | 'CYTOPATHOLOGY'
  | 'HISTOPATHOLOGY'
  | 'MICROBIOLOGY'
  | 'BIOCHEMISTRY'
  | 'IMMUNOLOGY';

export type TrfStatus =
  | 'REGISTERED'
  | 'COLLECTED'
  | 'IN_TRANSIT'
  | 'ACCESSIONED'
  | 'PROCESSING'
  | 'REPORTED'
  | 'VERIFIED'
  | 'RELEASED'
  | 'CANCELLED';

export type BillingStatus =
  | 'UNPAID'
  | 'PARTIAL'
  | 'PAID'
  | 'APPROVED_CREDIT'
  | 'EMERGENCY_OVERRIDE';

export type SpecimenStatus =
  | 'REGISTERED'
  | 'COLLECTED'
  | 'IN_TRANSIT'
  | 'ACCESSIONED'
  | 'REJECTED'
  | 'PROCESSING'
  | 'COMPLETED';

export type ResultStatus =
  | 'DRAFT'
  | 'TECH_SUBMITTED'
  | 'SECOND_OPINION'
  | 'VERIFIED'
  | 'AMENDED';

export type CriticalFlag = 'NONE' | 'PANIC_LOW' | 'PANIC_HIGH' | 'CRITICAL_FINDING';

export type PaymentMode =
  | 'CASH'
  | 'UPI_PENDING_UTR'
  | 'UPI_VERIFIED'
  | 'BANK_NEFT'
  | 'GATEWAY_VERIFIED'
  | 'CREDIT';

export type SettlementStatus =
  | 'UNPAID'
  | 'PENDING_VERIFICATION'
  | 'PARTIAL'
  | 'PAID'
  | 'REFUNDED';

export interface Branch {
  id: string;
  branchCode: string;
  name: string;
  branchType: BranchType;
  stateCode: string;
  city: string;
  address: string;
  pincode: string;
  phone: string;
  lat: number;
  lng: number;
  isProcessingLab: boolean;
  isNablAccredited: boolean;
  nablCertNo?: string;
  nablValidUntil?: string;
  serviceablePincodes: string[];
  timings: string;
  status: BranchStatus;
}

export interface AccreditedScope {
  branchId: string;
  testCode: string;
  nablCertNo: string;
  discipline: string;
  methodName: string;
  validFrom: string;
  validUntil: string;
  verifiedByUid: string;
  active: boolean;
}

export interface UserAccount {
  uid: string;
  displayName: string;
  email?: string;
  role: UserRole;
  primaryBranchId: string;
  assignedBranchIds: string[];
  mfaRequired: boolean;
  mfaEnrolled: boolean;
  councilRegNo?: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION';
}

export interface TestParameterTemplate {
  code: string;
  label: string;
  unit: string;
  refRange: string;
  panicLow?: number;
  panicHigh?: number;
}

export interface TestCatalogItem {
  testCode: string;
  name: string;
  category: string;
  method: string;
  sampleType: string;
  containerType: string;
  volumeRequired: string;
  fastingRequired: boolean;
  collectionInstructions: string;
  specimenRepeatability: SpecimenRepeatability;
  specialtyDeck: SpecialtyDeck;
  tatHours: number;
  mrpInr: number;
  offerPriceInr: number;
  defaultPerformingLabId: string;
  isOutsourced: boolean;
  active: boolean;
  parameters: TestParameterTemplate[];
}

export interface HealthPackage {
  id: string;
  name: string;
  tagline: string;
  testCodes: string[];
  mrpInr: number;
  offerPriceInr: number;
  fastingRequired: boolean;
  idealFor: string;
  applicableStates: string[];
  active?: boolean;
}

export interface RoleInvite {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  primaryBranchId: string;
  assignedBranchIds: string[];
  mfaRequired: boolean;
  councilRegNo?: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED';
  invitedByUid: string;
  createdAt: string;
}

export interface OfferBanner {
  id: string;
  code: string;
  title: string;
  description: string;
  discountPercent: number;
  validUntil: string;
  approvedBy: string;
}

export interface PathologistProfile {
  id: string;
  name: string;
  qualification: string;
  specialty: string;
  councilRegNo: string;
  primaryLabId: string;
  experienceYears: number;
  bio: string;
}

export interface CustodyEvent {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: UserRole;
  action: 'REGISTERED' | 'DRAW' | 'PACK' | 'MANIFEST_OUT' | 'COURIER_SCAN' | 'RECEIVED' | 'ACCEPTED' | 'REJECTED';
  locationName: string;
  temperatureC?: string;
  manifestId?: string;
  notes?: string;
}

export interface Specimen {
  id: string;
  trfId: string;
  orderNumber: string;
  barcodeValue: string;
  branchId: string;
  destinationLabId: string;
  sampleType: string;
  containerType: string;
  repeatability: SpecimenRepeatability;
  status: SpecimenStatus;
  rejectionReason?: string;
  repeatBlocked: boolean;
  isOutsourced: boolean;
  custodyEvents: CustodyEvent[];
}

export interface ResultParameterValue {
  code: string;
  label: string;
  value: string;
  unit: string;
  refRange: string;
  flag: 'NORMAL' | 'LOW' | 'HIGH' | 'CRITICAL';
}

export interface LabResult {
  id: string;
  trfId: string;
  orderNumber: string;
  specimenId: string;
  branchId: string;
  performingLabId: string;
  performingLabName: string;
  performingLabAddress: string;
  isNablAccreditedForTest: boolean;
  nablCertNo?: string;
  testCode: string;
  testName: string;
  methodName: string;
  specialtyDeck: SpecialtyDeck;
  parameters: ResultParameterValue[];
  worksheetFields: Record<string, string>;
  microscopyNotes?: string;
  wsiSlideUrl?: string;
  summaryImpression: string;
  criticalFlag: CriticalFlag;
  status: ResultStatus;
  techName: string;
  verifiedByPathologistName?: string;
  verifiedByCouncilRegNo?: string;
  secondOpinionRequestedFrom?: string;
  secondOpinionNote?: string;
  amendmentReason?: string;
  version: number;
  updatedAt: string;
}

export interface TrfOrder {
  id: string;
  orderNumber: string;
  branchId: string;
  patientName: string;
  patientAge: number;
  patientGender: 'M' | 'F' | 'O';
  patientPhoneMasked: string;
  uhid: string;
  doctorName?: string;
  doctorCouncilId?: string;
  clinicalHistory: string;
  prescriptionFileName?: string;
  priorReportRef?: string;
  testCodes: string[];
  collectionMode: 'WALK_IN' | 'HOME_COLLECTION' | 'B2B_PICKUP';
  status: TrfStatus;
  billingStatus: BillingStatus;
  grossMrpInr: number;
  discountInr: number;
  netPayableInr: number;
  paidAmountInr: number;
  dpdpConsentAccepted: boolean;
  dpdpConsentTimestamp: string;
  createdAt: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  trfId: string;
  orderNumber: string;
  branchId: string;
  patientName: string;
  sourceType: 'RETAIL' | 'APPROVED_CREDIT' | 'UNAPPROVED_CREDIT';
  grossMrpInr: number;
  discountInr: number;
  netPayableInr: number;
  paidInr: number;
  paymentMode: PaymentMode;
  settlementStatus: SettlementStatus;
  gatewayVerified: boolean;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  utrReference?: string;
  screenshotFileName?: string;
  emergencyOverride: boolean;
  emergencyOverrideReason?: string;
  createdAt: string;
}

export interface CriticalAlert {
  id: string;
  resultId: string;
  trfId: string;
  orderNumber: string;
  branchId: string;
  patientName: string;
  testName: string;
  parameter: string;
  observedValue: string;
  notifiedTo: string;
  acknowledged: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  bypassBillingHold: boolean;
}

export interface FranchiseRecord {
  id: string;
  applicantName: string;
  city: string;
  stateCode: string;
  phone: string;
  email: string;
  status: 'ENQUIRY' | 'INSPECTION_SCHEDULED' | 'AGREEMENT_PENDING' | 'APPROVED' | 'SUSPENDED' | 'CLOSED';
  allocatedBranchCode?: string;
  inspectionScore?: number;
  complianceVerified: boolean;
  renewalDueDate?: string;
  monthlySampleCount?: number;
  monthlyGrossInr?: number;
}

export interface DoctorProfile {
  id: string;
  name: string;
  qualification: string;
  nmcRegNo: string;
  clinicName: string;
  city: string;
  stateCode: string;
  verified: boolean;
  qrTrfToken: string;
  monthlyOrdersCount: number;
  avgTatHours: number;
  cmeCreditsEarned: number;
}

export interface QmsRecord {
  id: string;
  recordType: 'SOP' | 'IQC' | 'EQAS' | 'EQUIPMENT' | 'REAGENT_LOT' | 'CAPA' | 'RISK' | 'LEGAL_COMPLIANCE';
  branchId: string;
  code: string;
  title: string;
  status: 'NOMINAL' | 'WARNING' | 'CRITICAL' | 'OPEN' | 'CLOSED' | 'EXPIRED';
  dueDate: string;
  ownerName: string;
  details: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: UserRole;
  branchId: string;
  entityType: string;
  entityId: string;
  action: string;
  summary: string;
}
