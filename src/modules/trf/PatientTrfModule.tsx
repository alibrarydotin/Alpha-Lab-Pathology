import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  History,
  Lock,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { authFetch } from '../../lib/firebase';
import { useI18n } from '../../lib/i18n';
import { StatusBadge } from '../../components/common/StatusBadge';

type TrfTab = 'register' | 'patients' | 'orders' | 'payments';
type DocCat =
  | 'PRESCRIPTION'
  | 'USG'
  | 'CT'
  | 'MRI'
  | 'PREVIOUS_REPORT'
  | 'ID_PROOF'
  | 'OTHER';
type PayMode = 'NONE' | 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'GATEWAY';

interface CategoryRow {
  id: number;
  code: string;
  name: string;
  nameHi: string | null;
}
interface SubcategoryRow {
  id: number;
  categoryId: number;
  code: string;
  name: string;
  nameHi: string | null;
}
interface TestRow {
  testCode: string;
  name: string;
  nameHi: string | null;
  categoryId: number | null;
  subcategoryId: number | null;
  categoryName: string;
  sampleType: string;
  containerType: string;
  tatHours: number;
  mrpInr: string;
  offerPriceInr: string;
  fastingRequired: boolean;
}
interface PackageRow {
  id: string;
  name: string;
  nameHi: string | null;
  tagline: string;
  mrpInr: string;
  offerPriceInr: string;
  testCodes: string[];
  fastingRequired: boolean;
}
interface BranchRow {
  id: string;
  branchCode: string;
  name: string;
  branchType: string;
  city: string;
  stateCode: string;
}
interface DoctorRow {
  id: number;
  fullName: string;
  qualification: string;
  specialty: string;
  clinicName: string;
  primaryBranchId: string;
  qrTrfToken: string;
  verified: boolean;
}
interface DoctorQrRow {
  id: number;
  doctorId: number;
  token: string;
  label: string;
  defaultBranchId: string | null;
  suggestedTestCodes: string[];
}
interface PatientRow {
  id: number;
  patientId: string;
  fullName: string;
  phone: string;
  ageYears: number;
  gender: string;
  dob: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  primaryBranchId: string;
  createdAt: string;
}
interface DuplicateMatch {
  candidate: PatientRow;
  score: number;
  reason: string;
  isStrongMatch: boolean;
}
interface DocMeta {
  id: number;
  trfId: number | null;
  docCategory: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  createdAt: string;
}
interface StagedDoc {
  localId: string;
  docCategory: DocCat;
  fileName: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  contentBase64: string;
}
interface TrfOrderDetail {
  id: number;
  orderNumber: string;
  patientUidCode: string;
  branchId: string;
  collectionCentreId: string;
  doctorName: string | null;
  doctorQrToken: string | null;
  collectionMode: string;
  clinicalHistory: string;
  status: string;
  billingStatus: string;
  grossMrpInr: string;
  offerDiscountInr: string;
  extraDiscountInr: string;
  netPayableInr: string;
  createdAt: string;
  patient: { id: number; patientId: string; fullName: string; phone: string; ageYears: number; gender: string } | null;
  items: Array<{ id: number; itemType: string; itemName: string; testCode: string | null; packageId: string | null; mrpInr: string; offerPriceInr: string }>;
  invoice: InvoiceRow | null;
  documents: DocMeta[];
  discountApprovals: DiscountApprovalRow[];
}
interface DiscountApprovalRow {
  id: number;
  trfId: number;
  invoiceId: number;
  invoiceNumber?: string | null;
  orderNumber?: string | null;
  patientUidCode?: string | null;
  requestedAmountInr: string;
  reason: string;
  status: string;
  requestedByName: string;
  decidedByName: string | null;
  decisionNote: string | null;
  createdAt: string;
}
interface PaymentRow {
  id: number;
  receiptNumber: string;
  invoiceId: number;
  amountInr: string;
  paymentMode: string;
  status: string;
  referenceNo: string | null;
  gatewayOrderId: string | null;
  gatewayVerified: boolean;
  collectedByName: string;
  verifiedByName: string | null;
  createdAt: string;
}
interface InvoiceRow {
  id: number;
  invoiceNumber: string;
  trfId: number;
  branchId: string;
  orderNumber?: string | null;
  doctorName?: string | null;
  patient?: { id: number; patientId: string; fullName: string; phone: string } | null;
  grossMrpInr: string;
  offerDiscountInr: string;
  extraDiscountInr: string;
  netPayableInr: string;
  paidInr: string;
  pendingInr: string;
  dueAmountInr: string;
  settlementStatus: string;
  emergencyOverride: boolean;
  agingDays?: number;
  createdAt: string;
  payments?: PaymentRow[];
}

interface PatientHistoryPayload {
  patient: PatientRow;
  summary: { visitCount: number; totalPaidInr: number; totalDueInr: number; documentCount: number };
  visits: Array<{
    id: number;
    orderNumber: string;
    doctorName: string | null;
    clinicalHistory: string;
    status: string;
    billingStatus: string;
    netPayableInr: string;
    createdAt: string;
    items: Array<{ id: number; itemName: string; itemType: string }>;
    invoice: InvoiceRow | null;
    documents: DocMeta[];
  }>;
  documents: DocMeta[];
}

const DOC_CATEGORY_OPTIONS: Array<{ value: DocCat; label: string }> = [
  { value: 'PRESCRIPTION', label: 'Prescription (Rx)' },
  { value: 'USG', label: 'USG Report' },
  { value: 'CT', label: 'CT Scan' },
  { value: 'MRI', label: 'MRI Report' },
  { value: 'PREVIOUS_REPORT', label: 'Previous Lab Report' },
  { value: 'ID_PROOF', label: 'ID Proof' },
  { value: 'OTHER', label: 'Other Clinical Doc' },
];

const n = (v: string | number | null | undefined) => {
  const num = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(num) ? num : 0;
};
const inr = (v: string | number | null | undefined) =>
  `₹${n(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const ACCEPTED_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.includes(',') ? result.split(',').pop() || '' : result);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function PatientTrfModule({ initialTab = 'register' }: { initialTab?: TrfTab }) {
  const { currentUser, firebaseUser, demoMode, activeBranchId } = useAppState();
  const { locale, t } = useI18n();

  const [tab, setTab] = useState<TrfTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Bootstrap data
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [subcategories, setSubcategories] = useState<SubcategoryRow[]>([]);
  const [tests, setTests] = useState<TestRow[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [doctorQrs, setDoctorQrs] = useState<DoctorQrRow[]>([]);
  const [favoriteCodes, setFavoriteCodes] = useState<string[]>([]);

  // Registration state
  const [patientMode, setPatientMode] = useState<'new' | 'existing'>('new');
  const [existingSearch, setExistingSearch] = useState('');
  const [existingResults, setExistingResults] = useState<PatientRow[]>([]);
  const [selectedExisting, setSelectedExisting] = useState<PatientRow | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [ageYears, setAgeYears] = useState('');
  const [gender, setGender] = useState<'M' | 'F' | 'O'>('F');
  const [showMorePatient, setShowMorePatient] = useState(false);
  const [dob, setDob] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [abhaId, setAbhaId] = useState('');

  const [qrInput, setQrInput] = useState('');
  const [appliedQrToken, setAppliedQrToken] = useState<string | null>(null);
  const [doctorId, setDoctorId] = useState<string>('');
  const [doctorNameCustom, setDoctorNameCustom] = useState('');
  const [collectionCentreId, setCollectionCentreId] = useState(activeBranchId === 'ALL' ? 'LAB-DEL-01' : activeBranchId);
  const [collectionMode, setCollectionMode] = useState<'WALK_IN' | 'HOME_COLLECTION' | 'B2B_PICKUP'>('WALK_IN');

  const [testSearch, setTestSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'ALL' | 'FAV'>('ALL');
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState<number | 'ALL'>('ALL');
  const [selectedTestCodes, setSelectedTestCodes] = useState<string[]>([]);
  const [selectedPackageIds, setSelectedPackageIds] = useState<string[]>([]);

  const [clinicalHistory, setClinicalHistory] = useState('');
  const [fastingStatus, setFastingStatus] = useState<'NOT_SPECIFIED' | 'FASTING' | 'NON_FASTING' | 'POST_PRANDIAL'>('NOT_SPECIFIED');
  const [biopsySite, setBiopsySite] = useState('');
  const [anticoagulantsNote, setAnticoagulantsNote] = useState('');
  const [priorReportRef, setPriorReportRef] = useState('');

  const [docCategory, setDocCategory] = useState<DocCat>('PRESCRIPTION');
  const [stagedDocs, setStagedDocs] = useState<StagedDoc[]>([]);

  const [extraDiscount, setExtraDiscount] = useState('');
  const [extraDiscountReason, setExtraDiscountReason] = useState('');
  const [payMode, setPayMode] = useState<PayMode>('NONE');
  const [payAmountType, setPayAmountType] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [payAmountCustom, setPayAmountCustom] = useState('');
  const [payRef, setPayRef] = useState('');
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [consent, setConsent] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [receipt, setReceipt] = useState<{
    patient: PatientRow;
    trf: TrfOrderDetail;
    invoice: InvoiceRow;
    payment: PaymentRow | null;
    discountApproval: DiscountApprovalRow | null;
    documents: DocMeta[];
    items: Array<{ id: number; itemName: string; itemType: string; mrpInr: string; offerPriceInr: string }>;
  } | null>(null);

  // Patients & History tab
  const [patientQuery, setPatientQuery] = useState('');
  const [patientsList, setPatientsList] = useState<PatientRow[]>([]);
  const [historyData, setHistoryData] = useState<PatientHistoryPayload | null>(null);

  // Orders & Approvals tab
  const [orderQuery, setOrderQuery] = useState('');
  const [orders, setOrders] = useState<TrfOrderDetail[]>([]);
  const [approvals, setApprovals] = useState<DiscountApprovalRow[]>([]);
  const [decisionNotes, setDecisionNotes] = useState<Record<number, string>>({});
  const [attachOrderId, setAttachOrderId] = useState<number | null>(null);
  const [attachPatientId, setAttachPatientId] = useState<number | null>(null);
  const [attachCat, setAttachCat] = useState<DocCat>('PREVIOUS_REPORT');

  // Payments & Dues tab
  const [invoiceFilter, setInvoiceFilter] = useState<'ALL' | 'DUE' | 'PENDING_VERIFICATION' | 'PARTIAL' | 'PAID'>('ALL');
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [invSummary, setInvSummary] = useState({
    totalInvoices: 0,
    totalNetBilledInr: 0,
    totalVerifiedPaidInr: 0,
    totalPendingVerificationInr: 0,
    totalDueInr: 0,
  });
  const [payingInvoice, setPayingInvoice] = useState<InvoiceRow | null>(null);
  const [newPayMode, setNewPayMode] = useState<'CASH' | 'UPI' | 'BANK_TRANSFER' | 'GATEWAY'>('UPI');
  const [newPayAmount, setNewPayAmount] = useState('');
  const [newPayRef, setNewPayRef] = useState('');
  const [newCashConfirmed, setNewCashConfirmed] = useState(false);
  const [verifyRefs, setVerifyRefs] = useState<Record<number, string>>({});

  const isApprover =
    currentUser?.role === 'SUPER_ADMIN' ||
    currentUser?.role === 'CENTRAL_ADMIN' ||
    currentUser?.role === 'ACCOUNTS';

  const canUseBackend = Boolean(firebaseUser && !demoMode);

  const loadBootstrap = useCallback(async () => {
    if (!canUseBackend) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/trf/bootstrap');
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to load catalogue');
      setCategories(data.categories || []);
      setSubcategories(data.subcategories || []);
      setTests(data.tests || []);
      setPackages(data.packages || []);
      setBranches(data.branches || []);
      setDoctors(data.doctors || []);
      setDoctorQrs(data.doctorQrTokens || []);
      setFavoriteCodes(data.favoriteTestCodes || []);
      if (data.branches?.length && !data.branches.some((b: BranchRow) => b.id === collectionCentreId)) {
        setCollectionCentreId(currentUser?.primaryBranchId || data.branches[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to connect to PostgreSQL.');
    } finally {
      setLoading(false);
    }
  }, [canUseBackend, collectionCentreId, currentUser?.primaryBranchId]);

  const loadPatients = useCallback(async (q = '') => {
    if (!canUseBackend) return;
    try {
      const res = await authFetch(`/api/patients?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (res.ok && data.ok) setPatientsList(data.patients || []);
    } catch {
      // handled silently on live search
    }
  }, [canUseBackend]);

  const loadOrdersAndApprovals = useCallback(async (q = '') => {
    if (!canUseBackend) return;
    try {
      const [ordRes, appRes] = await Promise.all([
        authFetch(`/api/trf/orders?q=${encodeURIComponent(q)}`),
        authFetch('/api/trf/discounts'),
      ]);
      const ordData = await ordRes.json();
      const appData = await appRes.json();
      if (ordRes.ok && ordData.ok) setOrders(ordData.orders || []);
      if (appRes.ok && appData.ok) setApprovals(appData.approvals || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load orders.');
    }
  }, [canUseBackend]);

  const loadInvoices = useCallback(async () => {
    if (!canUseBackend) return;
    try {
      const qs =
        invoiceFilter === 'DUE'
          ? '?duesOnly=true'
          : invoiceFilter === 'ALL'
            ? ''
            : `?status=${invoiceFilter}`;
      const res = await authFetch(`/api/trf/invoices${qs}`);
      const data = await res.json();
      if (res.ok && data.ok) {
        setInvoices(data.invoices || []);
        setInvSummary(data.summary || {
          totalInvoices: 0,
          totalNetBilledInr: 0,
          totalVerifiedPaidInr: 0,
          totalPendingVerificationInr: 0,
          totalDueInr: 0,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load invoices.');
    }
  }, [canUseBackend, invoiceFilter]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (tab === 'patients') void loadPatients(patientQuery);
    if (tab === 'orders') void loadOrdersAndApprovals(orderQuery);
    if (tab === 'payments') void loadInvoices();
  }, [tab, loadPatients, loadOrdersAndApprovals, loadInvoices, patientQuery, orderQuery]);

  // Debounced duplicate check while entering new patient
  useEffect(() => {
    if (!canUseBackend || patientMode !== 'new') {
      setDuplicates([]);
      return;
    }
    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length < 7 && fullName.trim().length < 3) {
      setDuplicates([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const qs = new URLSearchParams({
          fullName: fullName.trim(),
          phone: phone.trim(),
          ...(dob ? { dob } : {}),
          ...(ageYears ? { ageYears } : {}),
        });
        const res = await authFetch(`/api/patients/duplicates?${qs.toString()}`);
        const data = await res.json();
        if (res.ok && data.ok) setDuplicates(data.matches || []);
      } catch {
        setDuplicates([]);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [canUseBackend, patientMode, fullName, phone, dob, ageYears]);

  // Debounced existing patient lookup
  useEffect(() => {
    if (!canUseBackend || patientMode !== 'existing') return;
    const timer = setTimeout(async () => {
      try {
        const res = await authFetch(`/api/patients?q=${encodeURIComponent(existingSearch)}`);
        const data = await res.json();
        if (res.ok && data.ok) setExistingResults(data.patients || []);
      } catch {
        setExistingResults([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [canUseBackend, patientMode, existingSearch]);

  const filteredSubcategories = useMemo(() => {
    if (typeof selectedCategoryId !== 'number') return subcategories;
    return subcategories.filter((s) => s.categoryId === selectedCategoryId);
  }, [subcategories, selectedCategoryId]);

  const filteredTests = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    return tests.filter((t) => {
      if (selectedCategoryId === 'FAV' && !favoriteCodes.includes(t.testCode)) return false;
      if (typeof selectedCategoryId === 'number' && t.categoryId !== selectedCategoryId) return false;
      if (typeof selectedSubcategoryId === 'number' && t.subcategoryId !== selectedSubcategoryId) return false;
      if (!q) return true;
      return (
        t.testCode.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        (t.nameHi && t.nameHi.toLowerCase().includes(q)) ||
        t.categoryName.toLowerCase().includes(q)
      );
    });
  }, [tests, testSearch, selectedCategoryId, selectedSubcategoryId, favoriteCodes]);

  const selectedTests = useMemo(
    () => tests.filter((t) => selectedTestCodes.includes(t.testCode)),
    [tests, selectedTestCodes],
  );
  const selectedPackages = useMemo(
    () => packages.filter((p) => selectedPackageIds.includes(p.id)),
    [packages, selectedPackageIds],
  );

  const grossMrp =
    selectedTests.reduce((s, t) => s + n(t.mrpInr), 0) +
    selectedPackages.reduce((s, p) => s + n(p.mrpInr), 0);
  const offerSubtotal =
    selectedTests.reduce((s, t) => s + n(t.offerPriceInr), 0) +
    selectedPackages.reduce((s, p) => s + n(p.offerPriceInr), 0);
  const offerSavings = Math.max(0, grossMrp - offerSubtotal);
  const requestedExtraNum = Math.min(offerSubtotal, Math.max(0, Number(extraDiscount) || 0));
  const previewNet = isApprover ? Math.max(0, offerSubtotal - requestedExtraNum) : offerSubtotal;
  const effectivePayAmount =
    payMode === 'NONE'
      ? 0
      : payAmountType === 'FULL'
        ? previewNet
        : Math.min(previewNet, Math.max(0, Number(payAmountCustom) || 0));

  const toggleFavorite = async (testCode: string) => {
    try {
      const res = await authFetch('/api/trf/favorites/toggle', {
        method: 'POST',
        body: JSON.stringify({ testCode }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setFavoriteCodes((prev) =>
          data.favorited ? [...new Set([...prev, testCode])] : prev.filter((c) => c !== testCode),
        );
      }
    } catch {
      // ignore toggle failure quietly
    }
  };

  const applyDoctorQr = async (tokenOverride?: string) => {
    const token = (tokenOverride ?? qrInput).trim().toUpperCase();
    if (!token) return;
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(`/api/trf/doctor-qr/${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Doctor QR not found');
      const qr = data.qr;
      setAppliedQrToken(qr.token);
      setQrInput(qr.token);
      setDoctorId(String(qr.doctor.id));
      if (qr.defaultBranchId && branches.some((b) => b.id === qr.defaultBranchId)) {
        setCollectionCentreId(qr.defaultBranchId);
      }
      if (Array.isArray(qr.suggestedTestCodes) && qr.suggestedTestCodes.length > 0) {
        setSelectedTestCodes((prev) => Array.from(new Set([...prev, ...qr.suggestedTestCodes])));
      }
      setNotice(`Applied Doctor QR (${qr.token}): ${qr.doctor.fullName}${qr.suggestedTestCodes?.length ? ` · Added ${qr.suggestedTestCodes.length} test(s)` : ''}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to apply Doctor QR.');
    }
  };

  const handleStageFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const added: StagedDoc[] = [];
    for (const file of Array.from(fileList).slice(0, 6 - stagedDocs.length)) {
      if (!ACCEPTED_MIMES.includes(file.type)) {
        setError(`Unsupported file type (${file.name}). Only PDF, JPEG, PNG, and WEBP are allowed.`);
        continue;
      }
      if (file.size > 4 * 1024 * 1024) {
        setError(`File ${file.name} exceeds 4 MB limit.`);
        continue;
      }
      const b64 = await readFileAsBase64(file);
      added.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        docCategory,
        fileName: file.name,
        mimeType: file.type as StagedDoc['mimeType'],
        sizeBytes: file.size,
        contentBase64: b64,
      });
    }
    setStagedDocs((prev) => [...prev, ...added]);
  };

  const handleDownloadDoc = async (doc: DocMeta) => {
    try {
      const res = await authFetch(`/api/patients/documents/${doc.id}/download`);
      if (!res.ok) throw new Error('Access denied or document missing.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to download document.');
    }
  };

  const handleAttachDocToOrder = async (fileList: FileList | null) => {
    if (!fileList?.length || !attachOrderId || !attachPatientId) return;
    const file = fileList[0];
    if (!ACCEPTED_MIMES.includes(file.type) || file.size > 4 * 1024 * 1024) {
      setError('Upload a valid PDF/JPEG/PNG/WEBP under 4 MB.');
      return;
    }
    try {
      const contentBase64 = await readFileAsBase64(file);
      const res = await authFetch('/api/patients/documents', {
        method: 'POST',
        body: JSON.stringify({
          patientRecordId: attachPatientId,
          trfId: attachOrderId,
          docCategory: attachCat,
          fileName: file.name,
          mimeType: file.type,
          contentBase64,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Upload failed.');
      setNotice(`Uploaded private ${attachCat} document (${file.name}) linked to order.`);
      setAttachOrderId(null);
      setAttachPatientId(null);
      await loadOrdersAndApprovals(orderQuery);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    }
  };

  const resetRegistrationForm = () => {
    setSelectedExisting(null);
    setFullName('');
    setPhone('');
    setAgeYears('');
    setDob('');
    setEmail('');
    setAddress('');
    setCity('');
    setAbhaId('');
    setDuplicates([]);
    setQrInput('');
    setAppliedQrToken(null);
    setDoctorId('');
    setDoctorNameCustom('');
    setSelectedTestCodes([]);
    setSelectedPackageIds([]);
    setClinicalHistory('');
    setBiopsySite('');
    setAnticoagulantsNote('');
    setPriorReportRef('');
    setStagedDocs([]);
    setExtraDiscount('');
    setExtraDiscountReason('');
    setPayMode('NONE');
    setPayAmountType('FULL');
    setPayAmountCustom('');
    setPayRef('');
    setCashConfirmed(false);
  };

  const handleSubmitTrf = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (patientMode === 'existing' && !selectedExisting) {
      setError('Please select an existing patient or switch to New Patient.');
      return;
    }
    if (patientMode === 'new' && (fullName.trim().length < 2 || phone.replace(/\D/g, '').length < 7 || !ageYears)) {
      setError('Enter patient Full Name, valid Mobile Number, and Age.');
      return;
    }
    if (selectedTestCodes.length === 0 && selectedPackageIds.length === 0) {
      setError('Select at least one test or health package.');
      return;
    }
    if (!consent) {
      setError('DPDP Act 2023 privacy consent is mandatory.');
      return;
    }
    if (payMode === 'CASH' && !cashConfirmed && effectivePayAmount > 0) {
      // Allow recording unverified cash handover? Better to prompt cleanly so cash receipts stay accurate
      setError('Confirm "Cash received in counter drawer" before marking Cash as collected.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        existingPatientId: patientMode === 'existing' ? selectedExisting!.id : null,
        newPatient:
          patientMode === 'new'
            ? {
                fullName: fullName.trim(),
                phone: phone.trim(),
                ageYears: Math.max(0, Math.min(125, Number(ageYears))),
                gender,
                dob: dob || null,
                email: email.trim() || null,
                address: address.trim() || null,
                city: city.trim() || null,
                abhaId: abhaId.trim() || null,
                primaryBranchId: collectionCentreId,
                dpdpConsentAccepted: true,
              }
            : null,
        collectionCentreId,
        doctorId: doctorId ? Number(doctorId) : null,
        doctorName: doctorId ? null : doctorNameCustom.trim() || null,
        doctorQrToken: appliedQrToken,
        collectionMode,
        clinicalHistory: clinicalHistory.trim(),
        fastingStatus,
        biopsySite: biopsySite.trim() || null,
        anticoagulantsNote: anticoagulantsNote.trim() || null,
        priorReportRef: priorReportRef.trim() || null,
        testCodes: selectedTestCodes,
        packageIds: selectedPackageIds,
        extraDiscountInr: requestedExtraNum,
        extraDiscountReason: extraDiscountReason.trim() || null,
        dpdpConsentAccepted: true,
        initialPayment:
          payMode !== 'NONE' && effectivePayAmount > 0
            ? {
                mode: payMode,
                amountInr: effectivePayAmount,
                referenceNo: payRef.trim() || null,
                cashConfirmedInDrawer: payMode === 'CASH' && cashConfirmed,
              }
            : null,
        documents: stagedDocs.map((d) => ({
          docCategory: d.docCategory,
          fileName: d.fileName,
          mimeType: d.mimeType,
          contentBase64: d.contentBase64,
        })),
      };

      const res = await authFetch('/api/trf/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Registration failed.');

      setReceipt({
        patient: data.patient,
        trf: data.trf,
        invoice: data.invoice,
        payment: data.payment,
        discountApproval: data.discountApproval,
        documents: data.documents || [],
        items: data.items || [],
      });
      setNotice(`Registered ${data.trf.orderNumber} for ${data.patient.patientId}.`);
      resetRegistrationForm();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const openPatientHistory = async (patientId: number) => {
    setError(null);
    try {
      const res = await authFetch(`/api/patients/${patientId}/history`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not load history.');
      setHistoryData(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load history.');
    }
  };

  const handleDiscountDecision = async (approvalId: number, decision: 'APPROVED' | 'REJECTED') => {
    setError(null);
    try {
      const res = await authFetch(`/api/trf/discounts/${approvalId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, decisionNote: decisionNotes[approvalId] || '' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Decision failed.');
      setNotice(`Discount request #${approvalId} ${decision.toLowerCase()}. Invoice updated.`);
      await loadOrdersAndApprovals(orderQuery);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Decision failed.');
    }
  };

  const handleRecordInvoicePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice) return;
    setError(null);
    try {
      const amt = Number(newPayAmount);
      const res = await authFetch(`/api/trf/invoices/${payingInvoice.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMode: newPayMode,
          amountInr: amt,
          referenceNo: newPayRef.trim() || null,
          cashConfirmedInDrawer: newPayMode === 'CASH' && newCashConfirmed,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Payment failed.');
      setNotice(
        data.payment.status === 'VERIFIED'
          ? `Verified cash receipt ${data.payment.receiptNumber} (${inr(amt)}).`
          : `Recorded ${newPayMode} payment ${data.payment.receiptNumber} as Pending Verification — awaiting Accounts/Webhook confirmation.`,
      );
      setPayingInvoice(null);
      setNewPayAmount('');
      setNewPayRef('');
      setNewCashConfirmed(false);
      await loadInvoices();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Payment failed.');
    }
  };

  const handleVerifyPayment = async (payId: number, decision: 'VERIFIED' | 'REJECTED') => {
    setError(null);
    try {
      const res = await authFetch(`/api/trf/payments/${payId}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          referenceNo: verifyRefs[payId]?.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Verification failed.');
      setNotice(`Payment marked ${decision}. Invoice due balance recalculated.`);
      await loadInvoices();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verification failed.');
    }
  };

  if (!canUseBackend) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-lg p-6 space-y-2">
        <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
          <Lock className="w-4 h-4" />
          <span>Sign In Required for Live Patient &amp; Digital TRF System</span>
        </div>
        <p className="text-xs text-amber-800 leading-relaxed">
          Phase 03 stores patient records, private medical documents, Digital TRFs, invoices, and
          verified payments securely in Cloud SQL PostgreSQL with Row-Level Security. Exit Demo
          Sandbox and sign in with an authorized Google or staff account to register patients and
          process live orders.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Clean Tabs */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {t('trf.title', 'Patient Registration & Digital TRF')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t(
              'trf.subtitle',
              'Fast intake with unique Patient ID, duplicate check, private documents, Doctor QR, discount approvals, and verified payments.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-md">
          {(
            [
              { id: 'register', label: t('trf.tabRegister', 'Quick Register'), icon: UserPlus },
              { id: 'patients', label: t('trf.tabPatients', 'Patients & History'), icon: Users },
              { id: 'orders', label: t('trf.tabOrders', 'Orders & Approvals'), icon: FileText },
              { id: 'payments', label: t('trf.tabPayments', 'Payments & Dues'), icon: CreditCard },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
                setNotice(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded cursor-pointer transition-colors ${
                tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ---------------- TAB 1: ULTRA-FAST QUICK REGISTER ---------------- */}
      {tab === 'register' && (
        <form onSubmit={handleSubmitTrf} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 8 Columns: Minimum-step intake */}
          <div className="lg:col-span-8 space-y-4">
            {/* Doctor QR Quick-Fill Bar */}
            <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-950 shrink-0">
                <QrCode className="w-4 h-4 text-[#0284C7]" />
                <span>Doctor QR TRF:</span>
              </div>
              <input
                type="text"
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Scan or enter code (e.g. QR-DOC-88412)"
                className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-white border border-sky-200 rounded"
              />
              <button
                type="button"
                onClick={() => void applyDoctorQr()}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded cursor-pointer"
              >
                Apply QR
              </button>
              {doctorQrs.length > 0 && (
                <select
                  aria-label="Quick Doctor QR preset"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) void applyDoctorQr(e.target.value);
                  }}
                  className="px-2 py-1.5 text-xs bg-white border border-sky-200 rounded"
                >
                  <option value="">Clinic QR list...</option>
                  {doctorQrs.map((q) => (
                    <option key={q.id} value={q.token}>
                      {q.token} — {q.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Step 1: Patient Details + Live Duplicate Detection */}
            <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  1. Patient Details
                </h3>
                <div className="inline-flex border border-slate-200 rounded overflow-hidden text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setPatientMode('new')}
                    className={`px-2.5 py-1 cursor-pointer ${patientMode === 'new' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
                  >
                    New Patient
                  </button>
                  <button
                    type="button"
                    onClick={() => setPatientMode('existing')}
                    className={`px-2.5 py-1 cursor-pointer ${patientMode === 'existing' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
                  >
                    Existing Patient
                  </button>
                </div>
              </div>

              {patientMode === 'existing' ? (
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={existingSearch}
                      onChange={(e) => setExistingSearch(e.target.value)}
                      placeholder="Search by Name, Mobile, or Patient ID (ALP-P-...)..."
                      className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-md"
                    />
                  </div>
                  {selectedExisting ? (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded flex items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-bold text-emerald-950">{selectedExisting.fullName}</span>
                        <span className="ml-2 font-mono text-emerald-800">{selectedExisting.patientId}</span>
                        <div className="text-[11px] text-emerald-800">
                          {selectedExisting.phone} · {selectedExisting.ageYears}Y/{selectedExisting.gender}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedExisting(null)}
                        className="px-2 py-1 text-[11px] font-semibold bg-white border border-emerald-200 rounded cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded">
                      {existingResults.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500">No matching patients found.</div>
                      ) : (
                        existingResults.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSelectedExisting(p)}
                            className="w-full text-left px-3 py-2 hover:bg-sky-50 flex items-center justify-between text-xs cursor-pointer"
                          >
                            <span>
                              <strong className="text-slate-900">{p.fullName}</strong>{' '}
                              <span className="font-mono text-slate-500">{p.patientId}</span>
                            </span>
                            <span className="text-[11px] font-mono text-slate-600">
                              {p.phone} · {p.ageYears}Y/{p.gender}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Patient Full Name *"
                      className="sm:col-span-5 px-3 py-2 text-xs border border-slate-200 rounded-md"
                    />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Mobile Number *"
                      className="sm:col-span-3 px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                    />
                    <input
                      type="number"
                      required
                      min={0}
                      max={125}
                      value={ageYears}
                      onChange={(e) => setAgeYears(e.target.value)}
                      placeholder="Age *"
                      className="sm:col-span-2 px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                    />
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value as 'M' | 'F' | 'O')}
                      className="sm:col-span-2 px-2.5 py-2 text-xs border border-slate-200 rounded-md"
                    >
                      <option value="F">Female</option>
                      <option value="M">Male</option>
                      <option value="O">Other</option>
                    </select>
                  </div>

                  {duplicates.length > 0 && (
                    <div className="p-3 bg-amber-50 border border-amber-300 rounded-md space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>Possible Duplicate Patient Detected ({duplicates.length})</span>
                      </div>
                      <div className="space-y-1.5">
                        {duplicates.map((m) => (
                          <div
                            key={m.candidate.id}
                            className="bg-white border border-amber-200 rounded px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <strong className="text-slate-900">{m.candidate.fullName}</strong>{' '}
                              <span className="font-mono text-slate-600">{m.candidate.patientId}</span>{' '}
                              <span className="text-[11px] text-amber-800">
                                ({m.reason} · {m.score}% match)
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedExisting(m.candidate);
                                setPatientMode('existing');
                                setDuplicates([]);
                              }}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-amber-600 text-white rounded hover:bg-amber-700 cursor-pointer"
                            >
                              Use Existing
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowMorePatient((v) => !v)}
                    className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                  >
                    {showMorePatient ? '− Hide optional details' : '+ Add DOB, Email, Address or ABHA ID (optional)'}
                  </button>

                  {showMorePatient && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                      <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                      <input type="text" value={abhaId} onChange={(e) => setAbhaId(e.target.value)} placeholder="ABHA Health ID" className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded" />
                      <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                      <input type="text" value={city} onChange={(e) => setCity(e.target.value)} placeholder="City" className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Step 2: Doctor, Collection Centre & Mode */}
            <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                2. Doctor &amp; Collection Centre
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Collection Centre / Branch
                  </label>
                  <select
                    value={collectionCentreId}
                    onChange={(e) => setCollectionCentreId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.branchCode} — {b.name} ({b.city})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Referring Doctor
                  </label>
                  <select
                    value={doctorId}
                    onChange={(e) => setDoctorId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md"
                  >
                    <option value="">Self / Walk-in / Other</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName} ({d.clinicName})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Collection Mode
                  </label>
                  <select
                    value={collectionMode}
                    onChange={(e) => setCollectionMode(e.target.value as 'WALK_IN' | 'HOME_COLLECTION' | 'B2B_PICKUP')}
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md"
                  >
                    <option value="WALK_IN">Walk-In Centre</option>
                    <option value="HOME_COLLECTION">Home Collection</option>
                    <option value="B2B_PICKUP">Clinic / B2B Pickup</option>
                  </select>
                </div>
              </div>
              {!doctorId && (
                <input
                  type="text"
                  value={doctorNameCustom}
                  onChange={(e) => setDoctorNameCustom(e.target.value)}
                  placeholder="Enter non-listed doctor name (optional)"
                  className="w-full sm:w-1/2 px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                />
              )}
            </section>

            {/* Step 3: Fast Test & Health Package Picker */}
            <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  3. Select Tests &amp; Health Packages
                </h3>
                <button
                  type="button"
                  onClick={() => void loadBootstrap()}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                  <span>Sync Catalogue</span>
                </button>
              </div>

              {/* Search + Subcategory */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={testSearch}
                    onChange={(e) => setTestSearch(e.target.value)}
                    placeholder="Search test code or name (CBC, LFT, TSH...)"
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <select
                  aria-label="Filter by subcategory"
                  value={selectedSubcategoryId}
                  onChange={(e) =>
                    setSelectedSubcategoryId(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                  }
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                >
                  <option value="ALL">All Subcategories</option>
                  {filteredSubcategories.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {locale === 'hi' && sc.nameHi ? sc.nameHi : sc.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Category Chips + Favourites */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => { setSelectedCategoryId('ALL'); setSelectedSubcategoryId('ALL'); }}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded border cursor-pointer ${
                    selectedCategoryId === 'ALL' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  All ({tests.length})
                </button>
                <button
                  type="button"
                  onClick={() => { setSelectedCategoryId('FAV'); setSelectedSubcategoryId('ALL'); }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border cursor-pointer ${
                    selectedCategoryId === 'FAV' ? 'bg-amber-500 text-white border-amber-500' : 'bg-amber-50 text-amber-900 border-amber-200'
                  }`}
                >
                  <Star className="w-3 h-3" />
                  <span>Favourites ({favoriteCodes.length})</span>
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => { setSelectedCategoryId(cat.id); setSelectedSubcategoryId('ALL'); }}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded border cursor-pointer ${
                      selectedCategoryId === cat.id ? 'bg-[#0284C7] text-white border-[#0284C7]' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {locale === 'hi' && cat.nameHi ? cat.nameHi : cat.name}
                  </button>
                ))}
              </div>

              {/* Test Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                {filteredTests.map((tst) => {
                  const selected = selectedTestCodes.includes(tst.testCode);
                  const fav = favoriteCodes.includes(tst.testCode);
                  return (
                    <div
                      key={tst.testCode}
                      className={`p-2.5 rounded-md border flex items-start justify-between gap-2 transition-colors ${
                        selected ? 'border-[#0284C7] bg-sky-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedTestCodes((prev) =>
                            prev.includes(tst.testCode)
                              ? prev.filter((c) => c !== tst.testCode)
                              : [...prev, tst.testCode],
                          )
                        }
                        className="text-left flex-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] font-bold text-[#0284C7]">
                            {tst.testCode}
                          </span>
                          <span className="text-[11px] text-slate-400">· {tst.tatHours}h</span>
                        </div>
                        <div className="text-xs font-semibold text-slate-900 leading-snug">
                          {locale === 'hi' && tst.nameHi ? tst.nameHi : tst.name}
                        </div>
                        <div className="flex items-center gap-2 mt-1 font-mono text-[11px] tabular-nums">
                          <span className="line-through text-slate-400">{inr(tst.mrpInr)}</span>
                          <span className="font-bold text-[#0F766E]">{inr(tst.offerPriceInr)}</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        title={fav ? 'Remove from favourites' : 'Pin as favourite'}
                        onClick={() => void toggleFavorite(tst.testCode)}
                        className="p-1 text-slate-400 hover:text-amber-500 cursor-pointer shrink-0"
                      >
                        <Star className={`w-4 h-4 ${fav ? 'fill-amber-400 text-amber-500' : ''}`} />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Health Packages */}
              {packages.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="text-[11px] font-bold text-slate-600 uppercase">Health Packages</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {packages.map((pkg) => {
                      const active = selectedPackageIds.includes(pkg.id);
                      return (
                        <button
                          key={pkg.id}
                          type="button"
                          onClick={() =>
                            setSelectedPackageIds((prev) =>
                              prev.includes(pkg.id)
                                ? prev.filter((id) => id !== pkg.id)
                                : [...prev, pkg.id],
                            )
                          }
                          className={`text-left p-2.5 rounded-md border cursor-pointer ${
                            active ? 'border-[#0F766E] bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <div className="text-xs font-bold text-slate-900">
                            {locale === 'hi' && pkg.nameHi ? pkg.nameHi : pkg.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">{pkg.testCodes.join(', ')}</div>
                          <div className="flex items-center gap-2 mt-1 font-mono text-[11px] tabular-nums">
                            <span className="line-through text-slate-400">{inr(pkg.mrpInr)}</span>
                            <span className="font-bold text-[#0F766E]">{inr(pkg.offerPriceInr)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Step 4: Clinical History & Private Documents */}
            <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                4. Clinical History &amp; Private Documents (Rx / USG / CT / MRI / Prior Reports)
              </h3>
              <textarea
                rows={2}
                value={clinicalHistory}
                onChange={(e) => setClinicalHistory(e.target.value)}
                placeholder="Symptoms, provisional diagnosis, duration, fasting notes..."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={fastingStatus}
                  onChange={(e) => setFastingStatus(e.target.value as typeof fastingStatus)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                >
                  <option value="NOT_SPECIFIED">Fasting: Not Specified</option>
                  <option value="FASTING">Fasting (8-12h)</option>
                  <option value="NON_FASTING">Non-Fasting / Random</option>
                  <option value="POST_PRANDIAL">Post-Prandial (PP)</option>
                </select>
                <input
                  type="text"
                  value={biopsySite}
                  onChange={(e) => setBiopsySite(e.target.value)}
                  placeholder="Biopsy / Specimen site (optional)"
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                />
                <input
                  type="text"
                  value={priorReportRef}
                  onChange={(e) => setPriorReportRef(e.target.value)}
                  placeholder="Prior Report Ref # (optional)"
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <select
                  aria-label="Document category"
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value as DocCat)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                >
                  {DOC_CATEGORY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Attach Private File (PDF/JPG/PNG, max 4 MB)</span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    className="hidden"
                    onChange={(e) => {
                      void handleStageFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {stagedDocs.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {stagedDocs.map((d) => (
                    <div
                      key={d.localId}
                      className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-slate-50 border border-slate-200 text-[11px]"
                    >
                      <span className="font-bold text-[#0284C7]">{d.docCategory}</span>
                      <span className="truncate max-w-[160px] text-slate-800">{d.fileName}</span>
                      <span className="text-slate-400">({Math.round(d.sizeBytes / 1024)} KB)</span>
                      <button
                        type="button"
                        onClick={() => setStagedDocs((prev) => prev.filter((x) => x.localId !== d.localId))}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right 4 Columns: Sticky Summary, Discount Approval & Payment */}
          <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">Order &amp; Billing Summary</h3>

              {selectedTests.length === 0 && selectedPackages.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded">
                  Select tests or a package to calculate invoice.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                  {selectedTests.map((t) => (
                    <div key={t.testCode} className="flex items-center justify-between gap-2">
                      <span className="truncate text-slate-700">
                        <strong className="font-mono text-slate-900">{t.testCode}</strong> {t.name}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono">
                        <span>{inr(t.offerPriceInr)}</span>
                        <button
                          type="button"
                          onClick={() => setSelectedTestCodes((p) => p.filter((c) => c !== t.testCode))}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {selectedPackages.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-emerald-900 font-semibold">[PKG] {p.name}</span>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono">
                        <span>{inr(p.offerPriceInr)}</span>
                        <button
                          type="button"
                          onClick={() => setSelectedPackageIds((prev) => prev.filter((id) => id !== p.id))}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Totals */}
              <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs font-mono tabular-nums">
                <div className="flex justify-between text-slate-500">
                  <span>MRP Total</span>
                  <span>{inr(grossMrp)}</span>
                </div>
                <div className="flex justify-between text-[#0F766E]">
                  <span>Offer Discount</span>
                  <span>−{inr(offerSavings)}</span>
                </div>
                {requestedExtraNum > 0 && (
                  <div className="flex justify-between text-amber-800">
                    <span>Extra Discount ({isApprover ? 'Approved' : 'Pending Approval'})</span>
                    <span>−{inr(requestedExtraNum)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200">
                  <span>Net Payable</span>
                  <span>{inr(previewNet)}</span>
                </div>
              </div>

              {/* Extra Discount Request */}
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <div className="text-[11px] font-bold text-slate-700">
                  Extra Discount Request {!isApprover && <span className="text-amber-700">(Needs Approval)</span>}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={0}
                    max={offerSubtotal}
                    value={extraDiscount}
                    onChange={(e) => setExtraDiscount(e.target.value)}
                    placeholder="Amount ₹"
                    className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded"
                  />
                  <input
                    type="text"
                    value={extraDiscountReason}
                    onChange={(e) => setExtraDiscountReason(e.target.value)}
                    placeholder="Reason (senior/staff...)"
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                  />
                </div>
              </div>

              {/* Payment Collection */}
              <div className="border-t border-slate-100 pt-3 space-y-2.5">
                <div className="text-[11px] font-bold text-slate-700">Initial Payment</div>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as PayMode)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                >
                  <option value="NONE">Pay Later (Record Due Amount)</option>
                  <option value="CASH">Cash (Counter Receipt)</option>
                  <option value="UPI">UPI (Pending Verification)</option>
                  <option value="BANK_TRANSFER">Bank Transfer / NEFT / RTGS</option>
                  <option value="GATEWAY">Payment Gateway Order</option>
                </select>

                {payMode !== 'NONE' && (
                  <>
                    <div className="flex gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setPayAmountType('FULL')}
                        className={`flex-1 py-1 rounded border font-semibold cursor-pointer ${payAmountType === 'FULL' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}
                      >
                        Full ({inr(previewNet)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayAmountType('PARTIAL')}
                        className={`flex-1 py-1 rounded border font-semibold cursor-pointer ${payAmountType === 'PARTIAL' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}
                      >
                        Partial Amount
                      </button>
                    </div>
                    {payAmountType === 'PARTIAL' && (
                      <input
                        type="number"
                        min={1}
                        max={previewNet}
                        value={payAmountCustom}
                        onChange={(e) => setPayAmountCustom(e.target.value)}
                        placeholder="Enter partial amount ₹"
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded"
                      />
                    )}
                    {(payMode === 'UPI' || payMode === 'BANK_TRANSFER') && (
                      <input
                        type="text"
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                        placeholder="UTR / Transaction Ref (for verification)"
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded"
                      />
                    )}
                    {payMode === 'CASH' ? (
                      <label className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cashConfirmed}
                          onChange={(e) => setCashConfirmed(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>Cash {inr(effectivePayAmount)} physically received in drawer.</span>
                      </label>
                    ) : (
                      <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                        Held as <strong>Pending Verification</strong>. It will NOT mark the invoice
                        Paid until verified by Accounts or gateway HMAC webhook.
                      </div>
                    )}
                  </>
                )}
              </div>

              <label className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer pt-1">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
                <span>Patient DPDP Act 2023 privacy &amp; diagnostic consent recorded.</span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-md cursor-pointer"
              >
                {submitting ? 'Registering TRF...' : 'Register TRF & Generate Invoice'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ---------------- TAB 2: PATIENTS & VISIT HISTORY ---------------- */}
      {tab === 'patients' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={patientQuery}
                onChange={(e) => setPatientQuery(e.target.value)}
                placeholder="Search Patient ID, Name, or Mobile..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {patientsList.length === 0 ? (
                <div className="text-xs text-slate-500 py-8 text-center">No patients registered yet.</div>
              ) : (
                patientsList.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void openPatientHistory(p.id)}
                    className={`w-full text-left py-2.5 px-2 hover:bg-sky-50 rounded cursor-pointer ${
                      historyData?.patient.id === p.id ? 'bg-sky-50' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900">{p.fullName}</span>
                      <span className="font-mono text-[11px] text-[#0284C7]">{p.patientId}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      {p.phone} · {p.ageYears}Y/{p.gender} · Branch: {p.primaryBranchId}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-4">
            {!historyData ? (
              <div className="py-12 text-center text-xs text-slate-500 space-y-2">
                <History className="w-6 h-6 text-slate-300 mx-auto" />
                <div>Select a patient to view visit history, dues, and private documents.</div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{historyData.patient.fullName}</h3>
                    <div className="text-xs font-mono text-[#0284C7]">
                      {historyData.patient.patientId} · {historyData.patient.phone} · {historyData.patient.ageYears}Y/{historyData.patient.gender}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedExisting(historyData.patient);
                      setPatientMode('existing');
                      setTab('register');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Visit TRF</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <div className="text-[11px] text-slate-500">Visits</div>
                    <div className="text-base font-bold font-mono text-slate-900">{historyData.summary.visitCount}</div>
                  </div>
                  <div className="p-2.5 bg-emerald-50 rounded border border-emerald-200">
                    <div className="text-[11px] text-emerald-700">Verified Paid</div>
                    <div className="text-base font-bold font-mono text-[#0F766E]">{inr(historyData.summary.totalPaidInr)}</div>
                  </div>
                  <div className="p-2.5 bg-amber-50 rounded border border-amber-200">
                    <div className="text-[11px] text-amber-800">Total Due</div>
                    <div className="text-base font-bold font-mono text-amber-900">{inr(historyData.summary.totalDueInr)}</div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-bold text-slate-700">Visit Timeline</div>
                  {historyData.visits.length === 0 ? (
                    <div className="text-xs text-slate-500">No visits recorded yet.</div>
                  ) : (
                    historyData.visits.map((v) => (
                      <div key={v.id} className="p-3 border border-slate-200 rounded-md space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900">{v.orderNumber}</span>
                            <StatusBadge status={v.billingStatus} />
                          </div>
                          <span className="text-[11px] text-slate-500">
                            {new Date(v.createdAt).toLocaleDateString('en-IN')} · {inr(v.netPayableInr)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {v.items.map((i) => i.itemName).join(', ')}
                        </div>
                        {v.documents.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {v.documents.map((d) => (
                              <button
                                key={d.id}
                                type="button"
                                onClick={() => void handleDownloadDoc(d)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                <span>{d.docCategory}: {d.fileName}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- TAB 3: ORDERS & DISCOUNT APPROVALS ---------------- */}
      {tab === 'orders' && (
        <div className="space-y-5">
          {/* Discount Approval Queue */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Discount Approval Queue ({approvals.filter((a) => a.status === 'PENDING').length} pending)
            </h3>
            {approvals.length === 0 ? (
              <div className="text-xs text-slate-500">No extra discount requests recorded.</div>
            ) : (
              <div className="space-y-2">
                {approvals.map((a) => (
                  <div key={a.id} className="p-3 border border-slate-200 rounded-md flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">{a.orderNumber || `TRF #${a.trfId}`}</span>
                        <span className="font-mono text-slate-600">{a.invoiceNumber}</span>
                        <StatusBadge status={a.status} />
                        <span className="font-mono font-bold text-amber-800">{inr(a.requestedAmountInr)}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        Reason: {a.reason} · Requested by {a.requestedByName}
                        {a.decidedByName ? ` · Decided by ${a.decidedByName}` : ''}
                      </div>
                    </div>
                    {a.status === 'PENDING' && isApprover && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <input
                          type="text"
                          value={decisionNotes[a.id] || ''}
                          onChange={(e) => setDecisionNotes((p) => ({ ...p, [a.id]: e.target.value }))}
                          placeholder="Approval note"
                          className="px-2 py-1 text-xs border border-slate-200 rounded w-36"
                        />
                        <button
                          type="button"
                          onClick={() => void handleDiscountDecision(a.id, 'APPROVED')}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-[#0F766E] rounded cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDiscountDecision(a.id, 'REJECTED')}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-[#DC2626] rounded cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Orders Register */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Digital TRF Orders ({orders.length})
              </h3>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2" />
                <input
                  type="text"
                  value={orderQuery}
                  onChange={(e) => setOrderQuery(e.target.value)}
                  placeholder="Search Order #, Patient ID, Doctor..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              {orders.length === 0 ? (
                <div className="text-xs text-slate-500 py-6 text-center">No Digital TRFs found.</div>
              ) : (
                orders.map((o) => (
                  <div key={o.id} className="p-3 border border-slate-200 rounded-md space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">{o.orderNumber}</span>
                        <span className="text-slate-700 font-semibold">{o.patient?.fullName}</span>
                        <span className="font-mono text-[11px] text-[#0284C7]">{o.patientUidCode}</span>
                        <StatusBadge status={o.billingStatus} />
                      </div>
                      <div className="font-mono font-bold text-slate-900">
                        Net {inr(o.netPayableInr)}
                        {o.invoice && n(o.invoice.dueAmountInr) > 0 && (
                          <span className="ml-2 text-amber-800">Due {inr(o.invoice.dueAmountInr)}</span>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {o.doctorName ? `Dr: ${o.doctorName} · ` : ''}
                      {o.items.map((i) => i.itemName).join(', ')}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {o.documents.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => void handleDownloadDoc(d)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>{d.docCategory}: {d.fileName}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setAttachOrderId(o.id);
                          setAttachPatientId(o.patient?.id || null);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#0284C7] bg-sky-50 border border-sky-200 rounded cursor-pointer"
                      >
                        <Upload className="w-3 h-3" />
                        <span>Attach Private Doc</span>
                      </button>
                    </div>
                    {attachOrderId === o.id && (
                      <div className="p-2.5 bg-sky-50 border border-sky-200 rounded flex flex-wrap items-center gap-2">
                        <select
                          value={attachCat}
                          onChange={(e) => setAttachCat(e.target.value as DocCat)}
                          className="px-2 py-1 text-[11px] bg-white border border-sky-200 rounded"
                        >
                          {DOC_CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp"
                          onChange={(e) => void handleAttachDocToOrder(e.target.files)}
                          className="text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => setAttachOrderId(null)}
                          className="text-[11px] text-slate-600 underline cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB 4: PAYMENTS & DUES MANAGEMENT ---------------- */}
      {tab === 'payments' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-500">Net Billed</div>
              <div className="text-lg font-bold font-mono text-slate-900 mt-0.5 tabular-nums">
                {inr(invSummary.totalNetBilledInr)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-emerald-700">Verified Paid</div>
              <div className="text-lg font-bold font-mono text-[#0F766E] mt-0.5 tabular-nums">
                {inr(invSummary.totalVerifiedPaidInr)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-amber-800">Pending Verification</div>
              <div className="text-lg font-bold font-mono text-amber-700 mt-0.5 tabular-nums">
                {inr(invSummary.totalPendingVerificationInr)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <div className="text-[11px] text-rose-700">Total Due Balance</div>
              <div className="text-lg font-bold font-mono text-[#DC2626] mt-0.5 tabular-nums">
                {inr(invSummary.totalDueInr)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'DUE', 'PENDING_VERIFICATION', 'PARTIAL', 'PAID'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setInvoiceFilter(f)}
                className={`px-3 py-1 text-xs font-semibold rounded border cursor-pointer ${
                  invoiceFilter === f ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                {f.replace('_', ' ')}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {invoices.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                No invoices match this filter.
              </div>
            ) : (
              invoices.map((inv) => {
                const due = n(inv.dueAmountInr);
                return (
                  <div key={inv.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">{inv.invoiceNumber}</span>
                          <span className="font-mono text-slate-500">{inv.orderNumber}</span>
                          <span className="font-semibold text-slate-800">{inv.patient?.fullName}</span>
                          <StatusBadge status={inv.settlementStatus} />
                          {typeof inv.agingDays === 'number' && due > 0 && inv.agingDays > 0 && (
                            <span className="text-[11px] text-rose-700 font-semibold">
                              Due {inv.agingDays}d
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-600 mt-1 tabular-nums">
                          MRP {inr(inv.grossMrpInr)} · Offer −{inr(inv.offerDiscountInr)} · Extra −{inr(inv.extraDiscountInr)} · Net {inr(inv.netPayableInr)} · Verified Paid <strong className="text-[#0F766E]">{inr(inv.paidInr)}</strong> · Pending <strong className="text-amber-700">{inr(inv.pendingInr)}</strong> · Due <strong className="text-[#DC2626]">{inr(due)}</strong>
                        </div>
                      </div>
                      {due > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayingInvoice(inv);
                            setNewPayAmount(String(due));
                            setNewPayMode('UPI');
                            setNewPayRef('');
                            setNewCashConfirmed(false);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded cursor-pointer shrink-0"
                        >
                          Record Payment
                        </button>
                      )}
                    </div>

                    {inv.payments && inv.payments.length > 0 && (
                      <div className="border-t border-slate-100 pt-2 space-y-1.5">
                        {inv.payments.map((p) => (
                          <div
                            key={p.id}
                            className="bg-slate-50 border border-slate-200 rounded px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="font-mono font-semibold text-slate-900">{p.receiptNumber}</span>
                              <span>{p.paymentMode}</span>
                              <span className="font-mono font-bold">{inr(p.amountInr)}</span>
                              <StatusBadge status={p.status} />
                              {p.referenceNo && <span className="font-mono text-slate-500">Ref: {p.referenceNo}</span>}
                              {p.gatewayOrderId && <span className="font-mono text-slate-500">Order: {p.gatewayOrderId}</span>}
                            </div>
                            {p.status === 'PENDING_VERIFICATION' && isApprover && (
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {p.paymentMode !== 'CASH' && (
                                  <input
                                    type="text"
                                    value={verifyRefs[p.id] ?? p.referenceNo ?? ''}
                                    onChange={(e) => setVerifyRefs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                                    placeholder="UTR / Bank Ref"
                                    className="px-2 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded w-32"
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleVerifyPayment(p.id, 'VERIFIED')}
                                  className="px-2 py-1 text-[11px] font-semibold text-white bg-[#0F766E] rounded cursor-pointer"
                                >
                                  Verify
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleVerifyPayment(p.id, 'REJECTED')}
                                  className="px-2 py-1 text-[11px] font-semibold text-white bg-[#DC2626] rounded cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ---------------- MODAL: RECORD PAYMENT ---------------- */}
      {payingInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleRecordInvoicePayment} className="bg-white rounded-lg border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Add Payment — {payingInvoice.invoiceNumber}
              </h3>
              <button type="button" onClick={() => setPayingInvoice(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="text-xs text-slate-600 font-mono">
              Current Balance Due: <strong className="text-slate-900">{inr(payingInvoice.dueAmountInr)}</strong>
            </div>
            <div className="space-y-3 text-xs">
              <select
                value={newPayMode}
                onChange={(e) => setNewPayMode(e.target.value as typeof newPayMode)}
                className="w-full px-3 py-2 border border-slate-200 rounded"
              >
                <option value="CASH">Cash (Counter)</option>
                <option value="UPI">UPI (Requires Verification)</option>
                <option value="BANK_TRANSFER">Bank Transfer / NEFT / RTGS</option>
                <option value="GATEWAY">Payment Gateway Order</option>
              </select>
              <input
                type="number"
                required
                min={1}
                step="0.01"
                max={n(payingInvoice.dueAmountInr)}
                value={newPayAmount}
                onChange={(e) => setNewPayAmount(e.target.value)}
                placeholder="Amount ₹"
                className="w-full px-3 py-2 font-mono border border-slate-200 rounded"
              />
              {(newPayMode === 'UPI' || newPayMode === 'BANK_TRANSFER') && (
                <input
                  type="text"
                  value={newPayRef}
                  onChange={(e) => setNewPayRef(e.target.value)}
                  placeholder="UTR / Transaction Reference"
                  className="w-full px-3 py-2 font-mono border border-slate-200 rounded"
                />
              )}
              {newPayMode === 'CASH' ? (
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newCashConfirmed}
                    onChange={(e) => setNewCashConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>Cash physically received in drawer.</span>
                </label>
              ) : (
                <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                  Unverified {newPayMode} payments stay in <strong>Pending Verification</strong> and
                  will NOT mark this invoice paid until Accounts verifies the UTR or gateway HMAC
                  webhook arrives.
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded cursor-pointer"
              >
                Save Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ---------------- MODAL: PRINTABLE DIGITAL TRF & INVOICE RECEIPT ---------------- */}
      {receipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-[11px] font-bold uppercase text-[#0284C7]">ALPHA LAB PATHOLOGY</div>
                <h3 className="text-base font-bold text-slate-900">Digital TRF &amp; Invoice Receipt</h3>
                <div className="text-xs font-mono text-slate-600">
                  TRF: <strong>{receipt.trf.orderNumber}</strong> · Invoice: <strong>{receipt.invoice.invoiceNumber}</strong>
                </div>
              </div>
              <button type="button" onClick={() => setReceipt(null)} className="cursor-pointer">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded p-3">
              <div>
                <div className="text-slate-500">Patient</div>
                <div className="font-bold text-slate-900">{receipt.patient.fullName}</div>
                <div className="font-mono text-[#0284C7]">{receipt.patient.patientId}</div>
              </div>
              <div>
                <div className="text-slate-500">Details</div>
                <div>{receipt.patient.ageYears}Y / {receipt.patient.gender} · {receipt.patient.phone}</div>
                <div className="font-mono text-slate-600">Branch: {receipt.trf.collectionCentreId}</div>
              </div>
            </div>

            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-1.5">Test / Package</th>
                  <th className="py-1.5 text-right">MRP</th>
                  <th className="py-1.5 text-right">Offer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {receipt.items.map((it) => (
                  <tr key={it.id}>
                    <td className="py-1.5 font-medium text-slate-800">{it.itemName}</td>
                    <td className="py-1.5 text-right font-mono text-slate-500">{inr(it.mrpInr)}</td>
                    <td className="py-1.5 text-right font-mono font-semibold">{inr(it.offerPriceInr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="border-t border-slate-200 pt-2.5 space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between"><span>Net Payable</span><strong>{inr(receipt.invoice.netPayableInr)}</strong></div>
              <div className="flex justify-between text-[#0F766E]"><span>Verified Paid</span><span>{inr(receipt.invoice.paidInr)}</span></div>
              {n(receipt.invoice.pendingInr) > 0 && (
                <div className="flex justify-between text-amber-700"><span>Pending Verification</span><span>{inr(receipt.invoice.pendingInr)}</span></div>
              )}
              <div className="flex justify-between font-bold text-[#DC2626]"><span>Balance Due</span><span>{inr(receipt.invoice.dueAmountInr)}</span></div>
            </div>

            {receipt.discountApproval?.status === 'PENDING' && (
              <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                Extra discount request of <strong>{inr(receipt.discountApproval.requestedAmountInr)}</strong> is queued for Accounts/Admin approval.
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print TRF / Invoice</span>
              </button>
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded cursor-pointer"
              >
                Done &amp; Next Patient
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
