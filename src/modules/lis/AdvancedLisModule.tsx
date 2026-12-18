import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FileSignature,
  FileText,
  History,
  Lock,
  Microscope,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { authFetch } from '../../lib/firebase';
import { useI18n } from '../../lib/i18n';
import {
  DEPARTMENT_CATALOG,
  LIS_DEPARTMENTS,
  buildEmptyStructuredPayload,
  evaluateParameterFlag,
  type IhcMarkerRow,
  type LisDepartment,
  type ResultParameterRow,
  type StructuredLisPayload,
} from '../../lib/lisLogic';
import { StatusBadge } from '../../components/common/StatusBadge';
import { WsiViewer, type WsiAnnotation, type WsiImageMeta } from '../../components/lis/WsiViewer';

interface LisWorklistItem {
  id: number;
  caseNumber: string;
  trfId: number;
  barcodeValue: string | null;
  orderNumber: string;
  patientUidCode: string;
  patientName: string;
  patientAge: number;
  patientGender: string;
  department: LisDepartment;
  testCode: string;
  testName: string;
  sampleType: string;
  priority: string;
  status: string;
  assignedTechName: string | null;
  assignedPathologistId: number | null;
  assignedPathologistName: string | null;
  currentVersionNo: number;
  hasAbnormalFlag: boolean;
  hasCriticalFlag: boolean;
  criticalAcknowledged: boolean;
  isAmended: boolean;
  hasAddendum: boolean;
  secondOpinionPending: boolean;
  approvedByName: string | null;
  releasedAt: string | null;
  updatedAt: string;
}

interface PathologistRef {
  id: number;
  fullName: string;
  qualification: string;
  specialty: string;
  councilRegNo: string;
  signingAuthority: boolean;
  primaryBranchId: string;
}

interface CaseDetailBundle {
  caseRecord: LisWorklistItem & {
    clinicalHistorySnapshot: string;
    approvedByQualification: string | null;
    approvedByCouncilRegNo: string | null;
    latestSignatureHash: string | null;
    validatedByName: string | null;
    releasedByName: string | null;
    performingLabId: string;
    issuingLabId: string;
  };
  patient: { fullName: string; patientId: string; ageYears: number; gender: string; phone: string } | null;
  trf: { orderNumber: string; clinicalHistory: string; fastingStatus: string; biopsySite: string | null; anticoagulantsNote: string | null; priorReportRef: string | null } | null;
  invoice: { invoiceNumber: string; settlementStatus: string; dueAmountInr: string; paidInr: string; netPayableInr: string } | null;
  documents: Array<{ id: number; docCategory: string; fileName: string; mimeType: string; fileSizeBytes: number; notes: string | null; createdAt: string }>;
  previousReports: Array<{ id: number; caseNumber: string; testName: string; department: string; status: string; approvedByName: string | null; releasedAt: string | null }>;
  versions: Array<{
    id: number;
    versionNo: number;
    versionType: string;
    structuredData: StructuredLisPayload;
    summaryImpression: string;
    interpretation: string;
    abnormalCount: number;
    criticalCount: number;
    changeReason: string;
    authoredByName: string;
    authoredByRole: string;
    signedByName: string | null;
    signedByQualification: string | null;
    signedByCouncilRegNo: string | null;
    signatureHash: string | null;
    contentHash: string;
    createdAt: string;
  }>;
  images: WsiImageMeta[];
  annotations: WsiAnnotation[];
  secondOpinions: Array<{
    id: number;
    requestedByName: string;
    requestReason: string;
    consultantName: string;
    consultantQualification: string;
    consultantCouncilRegNo: string;
    status: string;
    consultantComments: string | null;
    diagnosticOpinion: string | null;
    agreesWithPrimary: boolean | null;
    signatureHash: string | null;
    respondedAt: string | null;
    createdAt: string;
  }>;
  blocksSlides: Array<{
    id: number;
    blockCode: string;
    specimenPart: string;
    grossDescription: string;
    fixative: string;
    slideCode: string;
    stain: string;
    sectionThicknessUm: string;
    status: string;
    createdAt: string;
  }>;
  criticalAlerts: Array<{
    id: number;
    parameterLabel: string;
    observedValue: string;
    flag: string;
    notifiedTo: string;
    readbackNote: string | null;
    status: string;
    acknowledgedByName: string | null;
    acknowledgedAt: string | null;
    createdAt: string;
  }>;
}

const FLAG_BADGE: Record<string, string> = {
  NORMAL: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  LOW: 'bg-amber-50 text-amber-800 border-amber-200',
  HIGH: 'bg-amber-50 text-amber-800 border-amber-200',
  ABNORMAL: 'bg-orange-50 text-orange-800 border-orange-200',
  CRITICAL_LOW: 'bg-rose-100 text-[#DC2626] border-rose-300 font-bold',
  CRITICAL_HIGH: 'bg-rose-100 text-[#DC2626] border-rose-300 font-bold',
};

export function AdvancedLisModule({ initialMode = 'departments' }: { initialMode?: 'departments' | 'analyzer' }) {
  const { currentUser, demoMode } = useAppState();
  const { t, locale } = useI18n();

  const [selectedDept, setSelectedDept] = useState<LisDepartment | 'ALL'>('HAEMATOLOGY');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [cases, setCases] = useState<LisWorklistItem[]>([]);
  const [deptCounts, setDeptCounts] = useState<Record<string, number>>({});
  const [availableTrfs, setAvailableTrfs] = useState<Array<{ id: number; orderNumber: string; patientName: string; patientUidCode: string }>>([]);
  const [pathologistsList, setPathologistsList] = useState<PathologistRef[]>([]);
  const [batches, setBatches] = useState<Array<{ id: number; batchNumber: string; analyzerName: string; protocol: string; parsedCount: number; matchedCount: number; importedByName: string; createdAt: string }>>([]);

  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showAnalyzerPanel, setShowAnalyzerPanel] = useState(initialMode === 'analyzer');
  const [allocTrfId, setAllocTrfId] = useState<string>('');

  const [activeCaseId, setActiveCaseId] = useState<number | null>(null);
  const [detail, setDetail] = useState<CaseDetailBundle | null>(null);
  const [detailTab, setDetailTab] = useState<'entry' | 'context' | 'wsi' | 'signoff'>('entry');

  // Editable draft form
  const [draftData, setDraftData] = useState<StructuredLisPayload>({ parameters: [] });
  const [impression, setImpression] = useState('');
  const [interpretation, setInterpretation] = useState('');
  const [changeReason, setChangeReason] = useState('');

  // Histo block form
  const [blockForm, setBlockForm] = useState({ blockCode: 'B1', specimenPart: '', grossDescription: '', slideCode: 'B1-S1', stain: 'H&E', sectionThicknessUm: '4 um', fixative: '10% NBF' });

  // Microscopy upload form
  const [imgForm, setImgForm] = useState({ imageKind: 'MICROSCOPY', slideLabel: '', stain: 'H&E', magnification: '40x', scannerVendor: '', tileFormat: 'SINGLE_IMAGE', externalTileManifestUrl: '', caption: '' });
  const [imgFile, setImgFile] = useState<File | null>(null);

  // Sign-off / amendment / second opinion / critical ack forms
  const [signNote, setSignNote] = useState('Reviewed clinically and digitally signed.');
  const [amendType, setAmendType] = useState<'AMENDMENT' | 'ADDENDUM'>('ADDENDUM');
  const [amendReason, setAmendReason] = useState('');
  const [amendImpression, setAmendImpression] = useState('');
  const [secOpPathId, setSecOpPathId] = useState('');
  const [secOpReason, setSecOpReason] = useState('');
  const [secOpReply, setSecOpReply] = useState({ status: 'COMPLETED', agreesWithPrimary: true, comments: '', opinion: '' });
  const [critAckNote, setCritAckNote] = useState({ notifiedTo: 'Ordering Clinician', readbackNote: '' });

  // Analyzer import state
  const [anlForm, setAnlForm] = useState({
    analyzerName: 'Sysmex XN-1000 / Cobas c311',
    protocol: 'CSV' as 'CSV' | 'HL7' | 'ASTM',
    rawPayload: 'barcode,analyteCode,value,unit,flag\nALP-DEL-001,HB,13.4,g/dL,NORMAL\nALP-DEL-001,K,6.5,mmol/L,CRITICAL',
    applyToDrafts: true,
  });

  const isSignatory =
    currentUser?.role === 'PATHOLOGIST' || currentUser?.role === 'CONSULTING_PATHOLOGIST';
  const canWork =
    currentUser?.role === 'SUPER_ADMIN' ||
    currentUser?.role === 'CENTRAL_ADMIN' ||
    currentUser?.role === 'LAB_TECHNICIAN' ||
    isSignatory;

  const notify = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    if (type === 'ok') {
      window.setTimeout(() => setBanner((b) => (b?.text === text ? null : b)), 4500);
    }
  };

  const loadBootstrap = useCallback(async () => {
    if (demoMode) return;
    setLoading(true);
    try {
      const resp = await authFetch('/api/lis/bootstrap');
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        notify('err', data.error || 'Could not load LIS worklist.');
        return;
      }
      setCases(data.cases || []);
      setDeptCounts(data.deptCounts || {});
      setAvailableTrfs(data.availableTrfs || []);
      setPathologistsList(data.pathologists || []);
      setBatches(data.analyzerBatches || []);
    } catch {
      notify('err', 'Network error loading LIS worklist.');
    } finally {
      setLoading(false);
    }
  }, [demoMode]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const loadCase = useCallback(async (id: number) => {
    try {
      const resp = await authFetch(`/api/lis/cases/${id}`);
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        notify('err', data.error || 'Could not load case detail.');
        return;
      }
      setDetail(data as CaseDetailBundle);
      setActiveCaseId(id);
      const latest = data.versions?.[0];
      const dept = data.caseRecord.department as LisDepartment;
      const baseData = (latest?.structuredData && Object.keys(latest.structuredData).length > 0)
        ? latest.structuredData
        : buildEmptyStructuredPayload(dept);
      setDraftData(baseData);
      setImpression(latest?.summaryImpression || '');
      setInterpretation(latest?.interpretation || '');
      setAmendImpression(latest?.summaryImpression || '');
      setChangeReason('');
    } catch {
      notify('err', 'Failed to load case record.');
    }
  }, []);

  const filteredCases = cases.filter((c) => {
    if (selectedDept !== 'ALL' && c.department !== selectedDept) return false;
    if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
    if (searchText.trim()) {
      const q = searchText.toLowerCase();
      return (
        c.caseNumber.toLowerCase().includes(q) ||
        c.patientName.toLowerCase().includes(q) ||
        c.testName.toLowerCase().includes(q) ||
        c.orderNumber.toLowerCase().includes(q) ||
        (c.barcodeValue || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleAllocateFromTrf = async () => {
    if (!allocTrfId) return;
    const resp = await authFetch(`/api/lis/allocate-from-trf/${allocTrfId}`, { method: 'POST' });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      notify('err', data.error || 'Failed to allocate LIS cases.');
      return;
    }
    notify('ok', `Allocated ${data.created} new LIS case(s) to department worklists.`);
    setAllocTrfId('');
    await loadBootstrap();
  };

  const handleStartProcessing = async () => {
    if (!detail) return;
    const resp = await authFetch(`/api/lis/cases/${detail.caseRecord.id}/start-processing`, { method: 'POST' });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Could not start processing.');
      return;
    }
    notify('ok', 'Sample processing started.');
    await loadCase(detail.caseRecord.id);
    await loadBootstrap();
  };

  const handleAssign = async (patch: { priority?: string; assignedPathologistId?: number | null }) => {
    if (!detail) return;
    const resp = await authFetch(`/api/lis/cases/${detail.caseRecord.id}/assign`, {
      method: 'POST',
      body: JSON.stringify(patch),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Assignment failed.');
      return;
    }
    notify('ok', 'Case assignment updated.');
    await loadCase(detail.caseRecord.id);
    await loadBootstrap();
  };

  const handleSaveDraft = async (mode: 'DRAFT' | 'TECH_VALIDATION') => {
    if (!detail) return;
    const resp = await authFetch(`/api/lis/cases/${detail.caseRecord.id}/save-draft`, {
      method: 'POST',
      body: JSON.stringify({
        mode,
        structuredData: draftData,
        summaryImpression: impression,
        interpretation,
        changeReason: changeReason || (mode === 'TECH_VALIDATION' ? 'Technician validation complete' : 'Draft update'),
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Could not save result.');
      return;
    }
    notify('ok', mode === 'TECH_VALIDATION' ? `Validated as v${data.version.versionNo}.` : `Saved draft v${data.version.versionNo}.`);
    await loadCase(detail.caseRecord.id);
    await loadBootstrap();
  };

  const handleSubmitReview = async () => {
    if (!detail) return;
    const resp = await authFetch(`/api/lis/cases/${detail.caseRecord.id}/submit-review`, { method: 'POST' });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Failed to submit for review.');
      return;
    }
    notify('ok', 'Submitted to Pathologist review queue.');
    await loadCase(detail.caseRecord.id);
    await loadBootstrap();
  };

  const handleSignApprove = async (releaseNow: boolean) => {
    if (!detail) return;
    const resp = await authFetch(`/api/lis/cases/${detail.caseRecord.id}/sign-approve`, {
      method: 'POST',
      body: JSON.stringify({
        releaseNow,
        signNote,
        summaryImpression: impression,
        interpretation,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Digital signature denied.');
      return;
    }
    notify('ok', releaseNow ? `Digitally signed & released (v${data.version.versionNo}).` : `Digitally approved (v${data.version.versionNo}).`);
    await loadCase(detail.caseRecord.id);
    await loadBootstrap();
  };

  const handleAmend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const resp = await authFetch(`/api/lis/cases/${detail.caseRecord.id}/amend`, {
      method: 'POST',
      body: JSON.stringify({
        versionType: amendType,
        changeReason: amendReason,
        summaryImpression: amendImpression,
        interpretation,
        structuredData: draftData,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Amendment failed.');
      return;
    }
    notify('ok', `Issued signed ${amendType} v${data.version.versionNo} (prior version preserved).`);
    setAmendReason('');
    await loadCase(detail.caseRecord.id);
    await loadBootstrap();
  };

  const handleAckAlert = async (alertId: number) => {
    const resp = await authFetch(`/api/lis/critical-alerts/${alertId}/ack`, {
      method: 'POST',
      body: JSON.stringify(critAckNote),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Failed to acknowledge critical alert.');
      return;
    }
    notify('ok', 'Critical value read-back recorded.');
    setCritAckNote({ notifiedTo: 'Ordering Clinician', readbackNote: '' });
    if (detail) await loadCase(detail.caseRecord.id);
    await loadBootstrap();
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const resp = await authFetch(`/api/lis/cases/${detail.caseRecord.id}/histo-blocks`, {
      method: 'POST',
      body: JSON.stringify(blockForm),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Failed to add tissue block.');
      return;
    }
    notify('ok', `Added block ${blockForm.blockCode} / slide ${blockForm.slideCode}.`);
    setBlockForm((b) => ({ ...b, specimenPart: '', grossDescription: '' }));
    await loadCase(detail.caseRecord.id);
  };

  const handleUploadImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !imgFile) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const base64Content = String(reader.result || '');
      const resp = await authFetch(`/api/lis/cases/${detail.caseRecord.id}/images`, {
        method: 'POST',
        body: JSON.stringify({
          ...imgForm,
          fileName: imgFile.name,
          mimeType: imgFile.type,
          base64Content,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        notify('err', data.error || 'Slide upload failed.');
        return;
      }
      notify('ok', `Uploaded slide "${imgForm.slideLabel}" to WSI viewer.`);
      setImgFile(null);
      setImgForm((f) => ({ ...f, slideLabel: '', caption: '', externalTileManifestUrl: '' }));
      await loadCase(detail.caseRecord.id);
    };
    reader.readAsDataURL(imgFile);
  };

  const handleSaveAnnotation = async (payload: {
    imageId: number;
    shape: 'PIN' | 'RECT' | 'CIRCLE';
    xNorm: number;
    yNorm: number;
    widthNorm: number;
    heightNorm: number;
    zoomLevel: number;
    label: string;
    note: string;
    color: '#DC2626' | '#0284C7' | '#0F766E' | '#D97706' | '#7C3AED';
  }) => {
    const resp = await authFetch(`/api/lis/images/${payload.imageId}/annotations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Failed to save annotation.');
      return;
    }
    notify('ok', `Saved annotation "${payload.label}".`);
    if (detail) await loadCase(detail.caseRecord.id);
  };

  const handleRequestSecondOpinion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !secOpPathId) return;
    const resp = await authFetch(`/api/lis/cases/${detail.caseRecord.id}/second-opinion`, {
      method: 'POST',
      body: JSON.stringify({
        consultantPathologistId: Number(secOpPathId),
        requestReason: secOpReason,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Second opinion assignment failed.');
      return;
    }
    notify('ok', 'Case assigned for consultant second opinion.');
    setSecOpReason('');
    await loadCase(detail.caseRecord.id);
    await loadBootstrap();
  };

  const handleRespondSecondOpinion = async (opinionId: number) => {
    const resp = await authFetch(`/api/lis/second-opinions/${opinionId}/respond`, {
      method: 'POST',
      body: JSON.stringify({
        status: secOpReply.status,
        agreesWithPrimary: secOpReply.agreesWithPrimary,
        consultantComments: secOpReply.comments,
        diagnosticOpinion: secOpReply.opinion,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Consultant opinion denied.');
      return;
    }
    notify('ok', 'Consultant second opinion digitally recorded.');
    setSecOpReply({ status: 'COMPLETED', agreesWithPrimary: true, comments: '', opinion: '' });
    if (detail) await loadCase(detail.caseRecord.id);
    await loadBootstrap();
  };

  const handleDownloadPrivateDoc = async (docId: number, fileName: string) => {
    const resp = await authFetch(`/api/patients/documents/${docId}/download`);
    if (!resp.ok) {
      notify('err', 'Could not download private patient document.');
      return;
    }
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportAnalyzer = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/lis/analyzer/import', {
      method: 'POST',
      body: JSON.stringify(anlForm),
    });
    const data = await resp.json();
    if (!resp.ok) {
      notify('err', data.error || 'Analyzer batch import failed.');
      return;
    }
    notify('ok', `Batch ${data.batch.batchNumber}: ${data.batch.parsedCount} parsed, ${data.batch.matchedCount} matched to drafts (awaiting human validation).`);
    await loadBootstrap();
    if (activeCaseId) await loadCase(activeCaseId);
  };

  const updateParam = (idx: number, patch: Partial<ResultParameterRow>) => {
    const params = [...(draftData.parameters || [])];
    const merged = { ...params[idx], ...patch };
    merged.flag = evaluateParameterFlag(merged);
    params[idx] = merged;
    setDraftData({ ...draftData, parameters: params });
  };

  const addCustomParam = () => {
    setDraftData({
      ...draftData,
      parameters: [
        ...(draftData.parameters || []),
        { code: 'NEW', label: 'Parameter', value: '', unit: '', refText: '', flag: 'NORMAL' },
      ],
    });
  };

  const updateIhcMarker = (idx: number, patch: Partial<IhcMarkerRow>) => {
    const ihc = draftData.ihc || { markers: [], interpretation: '', diagnosis: '' };
    const markers = [...ihc.markers];
    markers[idx] = { ...markers[idx], ...patch };
    setDraftData({ ...draftData, ihc: { ...ihc, markers } });
  };

  const activeDeptMeta = detail ? DEPARTMENT_CATALOG[detail.caseRecord.department] : null;
  const isLocked = detail?.caseRecord.status === 'RELEASED' || detail?.caseRecord.status === 'AMENDED';

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Microscope className="w-5 h-5 text-[#0284C7]" />
            <h2 className="text-base font-bold text-slate-900">{t('lis.title', 'Advanced Laboratory Information System')}</h2>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
            {t('lis.subtitle', '9 specialty departments, Peripheral Smear/GBP, Cyto, Histo, IHC, WSI viewer, digital signatures, immutable versioning, and second opinions.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <select
              value={allocTrfId}
              onChange={(e) => setAllocTrfId(e.target.value)}
              className="px-2 py-1.5 text-xs border border-slate-200 rounded bg-white max-w-[200px]"
              aria-label="Select TRF to allocate"
            >
              <option value="">Allocate from TRF…</option>
              {availableTrfs.map((trf) => (
                <option key={trf.id} value={trf.id}>
                  {trf.orderNumber} · {trf.patientName}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAllocateFromTrf}
              disabled={!allocTrfId || !canWork}
              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-sky-700 disabled:bg-slate-300 rounded cursor-pointer"
            >
              Allocate
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowAnalyzerPanel((p) => !p)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold border rounded cursor-pointer ${
              showAnalyzerPanel ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            Analyzer Import
          </button>
          <button
            type="button"
            onClick={loadBootstrap}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {demoMode && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 text-xs text-amber-900">
          Sign in with your verified Google / staff account to access live PostgreSQL LIS worklists, WSI slide storage, and digital signatures.
        </div>
      )}

      {banner && (
        <div
          className={`rounded-lg px-4 py-2.5 text-xs font-medium border flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Safety Notice */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2 text-[11px] text-slate-600 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
          <Lock className="w-3.5 h-3.5 text-[#0F766E]" />
          Clinical Governance:
        </span>
        <span>Only council-registered Pathologists can approve, sign, amend, or release diagnostic reports.</span>
        <span>No automated / AI system ever issues a diagnosis independently.</span>
      </div>

      {/* Analyzer Import Drawer */}
      {showAnalyzerPanel && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-[#0284C7]" />
              Analyzer Result Import (CSV / HL7 / ASTM → Draft Only)
            </div>
            <span className="text-[11px] text-slate-500">Matched rows populate DRAFT versions for human validation</span>
          </div>
          <form onSubmit={handleImportAnalyzer} className="grid grid-cols-1 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Analyzer Name</label>
              <input
                type="text"
                value={anlForm.analyzerName}
                onChange={(e) => setAnlForm({ ...anlForm, analyzerName: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                required
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Protocol</label>
              <select
                value={anlForm.protocol}
                onChange={(e) => setAnlForm({ ...anlForm, protocol: e.target.value as 'CSV' | 'HL7' | 'ASTM' })}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
              >
                <option value="CSV">CSV</option>
                <option value="HL7">HL7 (OBX)</option>
                <option value="ASTM">ASTM (R|)</option>
              </select>
            </div>
            <div className="lg:col-span-2 flex items-end gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={anlForm.applyToDrafts}
                  onChange={(e) => setAnlForm({ ...anlForm, applyToDrafts: e.target.checked })}
                />
                Apply matched rows to open DRAFT cases
              </label>
              <button
                type="submit"
                disabled={!canWork}
                className="ml-auto px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer"
              >
                Parse &amp; Import Batch
              </button>
            </div>
            <div className="lg:col-span-4">
              <textarea
                rows={3}
                value={anlForm.rawPayload}
                onChange={(e) => setAnlForm({ ...anlForm, rawPayload: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded"
                placeholder="Paste CSV / HL7 OBX / ASTM R| payload…"
                required
              />
            </div>
          </form>
          {batches.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <div className="text-[11px] font-semibold text-slate-600 mb-1.5">Recent Import Batches</div>
              <div className="flex flex-wrap gap-2">
                {batches.slice(0, 6).map((b) => (
                  <div key={b.id} className="text-[11px] bg-slate-50 border border-slate-200 rounded px-2.5 py-1 font-mono">
                    {b.batchNumber} · {b.protocol} · {b.matchedCount}/{b.parsedCount} matched
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 9-Department Switcher Strip */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedDept('ALL')}
          className={`px-3 py-2 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
            selectedDept === 'ALL'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All ({cases.length})
        </button>
        {LIS_DEPARTMENTS.map((dept) => {
          const meta = DEPARTMENT_CATALOG[dept];
          const active = selectedDept === dept;
          return (
            <button
              key={dept}
              type="button"
              onClick={() => setSelectedDept(dept)}
              className={`px-3 py-2 rounded-lg border text-left whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-[#0284C7]'
              }`}
            >
              <div className="text-xs font-semibold">
                {meta.code}. {locale === 'hi' ? meta.labelHi : meta.label} ({deptCounts[dept] || 0})
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Split: Worklist Left + Case Workbench Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Worklist Queue */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-3 border-b border-slate-200 space-y-2 bg-slate-50">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search case, patient, barcode, test…"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2 py-1 text-[11px] border border-slate-200 rounded bg-white flex-1"
              >
                <option value="ALL">All Statuses</option>
                <option value="ALLOCATED">Allocated</option>
                <option value="PROCESSING">Processing</option>
                <option value="DRAFT">Draft</option>
                <option value="TECH_VALIDATED">Tech Validated</option>
                <option value="PATHOLOGIST_REVIEW">Pathologist Review</option>
                <option value="SECOND_OPINION">Second Opinion</option>
                <option value="APPROVED">Approved</option>
                <option value="RELEASED">Released</option>
                <option value="AMENDED">Amended</option>
              </select>
              <span className="text-[11px] text-slate-500 font-mono">{filteredCases.length} cases</span>
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
            {filteredCases.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No cases in this department worklist yet. Use <strong>Allocate from TRF</strong> above to create worklist cases.
              </div>
            ) : (
              filteredCases.map((c) => {
                const selected = activeCaseId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void loadCase(c.id)}
                    className={`w-full text-left p-3 hover:bg-sky-50/50 transition-colors cursor-pointer space-y-1 ${
                      selected ? 'bg-sky-50 border-l-4 border-[#0284C7]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold text-slate-900">{c.caseNumber}</span>
                      <StatusBadge status={c.status} />
                    </div>
                    <div className="text-xs font-semibold text-slate-800 truncate">{c.testName}</div>
                    <div className="text-[11px] text-slate-600 truncate">
                      {c.patientName} ({c.patientAge}/{c.patientGender}) · {c.orderNumber}
                    </div>
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                        v{c.currentVersionNo}
                      </span>
                      {c.priority !== 'ROUTINE' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                          {c.priority}
                        </span>
                      )}
                      {c.hasCriticalFlag && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-[#DC2626] font-bold">
                          {c.criticalAcknowledged ? 'CRIT ACK' : 'CRITICAL!'}
                        </span>
                      )}
                      {c.secondOpinionPending && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 font-bold">
                          2ND OPINION
                        </span>
                      )}
                      {c.isAmended && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-[#0284C7] font-bold">
                          AMENDED
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Case Workbench */}
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden min-h-[540px]">
          {!detail ? (
            <div className="p-10 text-center space-y-2">
              <Activity className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-700">Select a case from the department worklist</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Open any Haematology/GBP, Clinical Pathology, Biochemistry, Microbiology, Cytopathology, Histopathology, IHC, Serology, or Special Investigations case to enter structured results, inspect prescriptions and prior reports, annotate WSI slides, request second opinions, or digitally sign.
              </p>
            </div>
          ) : (
            <div className="flex flex-col">
              {/* Case Header */}
              <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-mono font-bold text-slate-900">{detail.caseRecord.caseNumber}</span>
                    <StatusBadge status={detail.caseRecord.status} />
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                      {activeDeptMeta?.code}. {activeDeptMeta?.label}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">v{detail.caseRecord.currentVersionNo}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 mt-1">{detail.caseRecord.testName}</div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Patient: <strong>{detail.patient?.fullName}</strong> ({detail.patient?.patientId}, {detail.patient?.ageYears}/{detail.patient?.gender}) · Order {detail.caseRecord.orderNumber} · Barcode {detail.caseRecord.barcodeValue || '—'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={detail.caseRecord.priority}
                    onChange={(e) => void handleAssign({ priority: e.target.value })}
                    className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                    aria-label="Priority"
                  >
                    <option value="ROUTINE">Routine</option>
                    <option value="URGENT">Urgent</option>
                    <option value="STAT">STAT</option>
                  </select>
                  <select
                    value={detail.caseRecord.assignedPathologistId ?? ''}
                    onChange={(e) => void handleAssign({ assignedPathologistId: e.target.value ? Number(e.target.value) : null })}
                    className="px-2 py-1 text-xs border border-slate-200 rounded bg-white max-w-[180px]"
                    aria-label="Assign Pathologist"
                  >
                    <option value="">Assign Pathologist…</option>
                    {pathologistsList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.specialty})
                      </option>
                    ))}
                  </select>
                  {detail.caseRecord.status === 'ALLOCATED' && canWork && (
                    <button
                      type="button"
                      onClick={handleStartProcessing}
                      className="px-3 py-1 text-xs font-semibold text-white bg-[#0F766E] rounded cursor-pointer"
                    >
                      Start Processing
                    </button>
                  )}
                </div>
              </div>

              {/* Critical Alert Banner */}
              {detail.criticalAlerts.some((a) => a.status === 'OPEN') && (
                <div className="bg-rose-50 border-b border-rose-200 px-4 py-2.5 flex items-start gap-2 text-xs text-rose-900">
                  <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <div>
                    <strong>Open Critical / Panic Value Alert(s):</strong>{' '}
                    Clinician notification &amp; read-back note must be recorded on the <em>Sign-Off &amp; Versions</em> tab before final report release.
                  </div>
                </div>
              )}

              {/* Sub-tabs */}
              <div className="flex border-b border-slate-200 bg-white overflow-x-auto">
                {([
                  { id: 'entry', label: 'Result Entry & Template', Icon: FileText },
                  { id: 'context', label: `History & Docs (${detail.documents.length})`, Icon: History },
                  { id: 'wsi', label: `Microscopy & WSI (${detail.images.length})`, Icon: Microscope },
                  { id: 'signoff', label: `Sign-Off & Versions (v${detail.caseRecord.currentVersionNo})`, Icon: FileSignature },
                ] as const).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDetailTab(id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
                      detailTab === id
                        ? 'border-[#0284C7] text-[#0284C7]'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              <div className="p-4 space-y-4">
                {/* TAB 1: RESULT ENTRY & DEPARTMENT TEMPLATE */}
                {detailTab === 'entry' && (
                  <div className="space-y-4">
                    {/* Quantitative / Structured Parameters Table */}
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">Department Analyte Parameters</span>
                        {!isLocked && canWork && (
                          <button type="button" onClick={addCustomParam} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] cursor-pointer">
                            <Plus className="w-3 h-3" /> Add Row
                          </button>
                        )}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase">
                            <tr>
                              <th className="text-left px-3 py-2">Parameter</th>
                              <th className="text-left px-2 py-2">Observed Value</th>
                              <th className="text-left px-2 py-2">Unit</th>
                              <th className="text-left px-2 py-2">Ref Range</th>
                              <th className="text-left px-2 py-2">Flag</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(draftData.parameters || []).map((p, idx) => (
                              <tr key={`${p.code}-${idx}`}>
                                <td className="px-3 py-1.5 font-medium text-slate-800">
                                  <input
                                    type="text"
                                    value={p.label}
                                    disabled={isLocked || !canWork}
                                    onChange={(e) => updateParam(idx, { label: e.target.value })}
                                    className="w-full bg-transparent text-xs focus:outline-none"
                                  />
                                </td>
                                <td className="px-2 py-1.5">
                                  <input
                                    type="text"
                                    value={p.value}
                                    disabled={isLocked || !canWork}
                                    onChange={(e) => updateParam(idx, { value: e.target.value })}
                                    placeholder="Enter result"
                                    className="w-28 px-2 py-1 text-xs font-mono border border-slate-200 rounded bg-white disabled:bg-slate-50"
                                  />
                                </td>
                                <td className="px-2 py-1.5 text-slate-600">{p.unit}</td>
                                <td className="px-2 py-1.5 text-slate-500 font-mono text-[11px]">{p.refText}</td>
                                <td className="px-2 py-1.5">
                                  <span className={`inline-block px-2 py-0.5 text-[10px] rounded border ${FLAG_BADGE[p.flag] || FLAG_BADGE.NORMAL}`}>
                                    {p.flag}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* A. Peripheral Smear / GBP Dedicated Panel */}
                    {activeDeptMeta?.supportsGbp && (
                      <div className="border border-sky-200 rounded-lg p-3.5 bg-sky-50/40 space-y-2.5">
                        <div className="text-xs font-bold text-slate-900">Peripheral Smear / GBP Morphology Report</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {([
                            ['cbcCorrelation', 'CBC Correlation'],
                            ['rbcMorphology', 'RBC Morphology (size, shape, chromia)'],
                            ['wbcMorphology', 'WBC Morphology (differential, atypia/blasts)'],
                            ['plateletMorphology', 'Platelet Morphology & Adequacy'],
                            ['parasiteFindings', 'Parasite Findings (MP / Microfilaria)'],
                            ['clinicalHistory', 'Clinical History Correlation'],
                          ] as const).map(([key, label]) => (
                            <div key={key}>
                              <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">{label}</label>
                              <textarea
                                rows={2}
                                disabled={isLocked || !canWork}
                                value={draftData.gbp?.[key] || ''}
                                onChange={(e) =>
                                  setDraftData({
                                    ...draftData,
                                    gbp: { ...(draftData.gbp || { cbcCorrelation: '', rbcMorphology: '', wbcMorphology: '', plateletMorphology: '', parasiteFindings: '', clinicalHistory: '', diagnosticImpression: '' }), [key]: e.target.value },
                                  })
                                }
                                className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50"
                              />
                            </div>
                          ))}
                          <div className="md:col-span-2">
                            <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">GBP Diagnostic Impression</label>
                            <textarea
                              rows={2}
                              disabled={isLocked || !canWork}
                              value={draftData.gbp?.diagnosticImpression || ''}
                              onChange={(e) =>
                                setDraftData({
                                  ...draftData,
                                  gbp: { ...(draftData.gbp || { cbcCorrelation: '', rbcMorphology: '', wbcMorphology: '', plateletMorphology: '', parasiteFindings: '', clinicalHistory: '', diagnosticImpression: '' }), diagnosticImpression: e.target.value },
                                })
                              }
                              className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* E. Cytopathology Dedicated Panel */}
                    {activeDeptMeta?.supportsCyto && (
                      <div className="border border-teal-200 rounded-lg p-3.5 bg-teal-50/40 space-y-2.5">
                        <div className="text-xs font-bold text-slate-900">Cytopathology Structured Report</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {([
                            ['adequacy', 'Specimen Adequacy'],
                            ['cellularity', 'Cellularity'],
                            ['background', 'Background Features'],
                            ['microscopicDescription', 'Microscopic Description'],
                            ['impression', 'Cytopathology Impression'],
                          ] as const).map(([key, label]) => (
                            <div key={key} className={key === 'microscopicDescription' || key === 'impression' ? 'md:col-span-2' : ''}>
                              <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">{label}</label>
                              <textarea
                                rows={2}
                                disabled={isLocked || !canWork}
                                value={draftData.cyto?.[key] || ''}
                                onChange={(e) =>
                                  setDraftData({
                                    ...draftData,
                                    cyto: { ...(draftData.cyto || { adequacy: '', cellularity: '', background: '', microscopicDescription: '', impression: '' }), [key]: e.target.value },
                                  })
                                }
                                className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* F. Histopathology Dedicated Panel + Grossing Blocks & Slides */}
                    {activeDeptMeta?.supportsHisto && (
                      <div className="border border-violet-200 rounded-lg p-3.5 bg-violet-50/40 space-y-3">
                        <div className="text-xs font-bold text-slate-900">Histopathology Grossing, Blocks, Slides &amp; Diagnosis</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {([
                            ['grossing', 'Grossing Description'],
                            ['tissueBlocksSummary', 'Tissue Blocks Summary'],
                            ['slideRecordsSummary', 'Slide Records Summary'],
                            ['microscopicDescription', 'Microscopic Description'],
                            ['diagnosis', 'Final Histopathological Diagnosis'],
                          ] as const).map(([key, label]) => (
                            <div key={key} className={key === 'microscopicDescription' || key === 'diagnosis' ? 'md:col-span-2' : ''}>
                              <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">{label}</label>
                              <textarea
                                rows={2}
                                disabled={isLocked || !canWork}
                                value={draftData.histo?.[key] || ''}
                                onChange={(e) =>
                                  setDraftData({
                                    ...draftData,
                                    histo: { ...(draftData.histo || { grossing: '', tissueBlocksSummary: '', slideRecordsSummary: '', microscopicDescription: '', diagnosis: '' }), [key]: e.target.value },
                                  })
                                }
                                className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50"
                              />
                            </div>
                          ))}
                        </div>

                        <div className="border-t border-violet-200 pt-2.5 space-y-2">
                          <div className="text-[11px] font-bold text-slate-800">Tissue Block &amp; Slide Ledger ({detail.blocksSlides.length})</div>
                          {detail.blocksSlides.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {detail.blocksSlides.map((b) => (
                                <div key={b.id} className="text-[11px] bg-white border border-slate-200 rounded px-2.5 py-1.5">
                                  <span className="font-mono font-bold">{b.blockCode} / {b.slideCode}</span> · {b.stain} ({b.sectionThicknessUm}) — {b.specimenPart}
                                </div>
                              ))}
                            </div>
                          )}
                          {canWork && (
                            <form onSubmit={handleAddBlock} className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                              <input type="text" placeholder="Block B1" value={blockForm.blockCode} onChange={(e) => setBlockForm({ ...blockForm, blockCode: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" required />
                              <input type="text" placeholder="Slide B1-S1" value={blockForm.slideCode} onChange={(e) => setBlockForm({ ...blockForm, slideCode: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" required />
                              <input type="text" placeholder="Specimen part" value={blockForm.specimenPart} onChange={(e) => setBlockForm({ ...blockForm, specimenPart: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white col-span-2 sm:col-span-1" required />
                              <input type="text" placeholder="Stain (H&E)" value={blockForm.stain} onChange={(e) => setBlockForm({ ...blockForm, stain: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                              <button type="submit" className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 rounded cursor-pointer">+ Add Block</button>
                            </form>
                          )}
                        </div>
                      </div>
                    )}

                    {/* G. Immunohistochemistry (IHC) Dedicated Panel */}
                    {activeDeptMeta?.supportsIhc && (
                      <div className="border border-amber-200 rounded-lg p-3.5 bg-amber-50/40 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900">IHC Marker Panel</span>
                          {!isLocked && canWork && (
                            <button
                              type="button"
                              onClick={() => {
                                const cur = draftData.ihc || { markers: [], interpretation: '', diagnosis: '' };
                                setDraftData({
                                  ...draftData,
                                  ihc: { ...cur, markers: [...cur.markers, { marker: '', stainingResult: 'POSITIVE', intensity: '2+ MODERATE', percentage: '' }] },
                                });
                              }}
                              className="text-[11px] font-semibold text-[#0284C7] cursor-pointer"
                            >
                              + Add Marker
                            </button>
                          )}
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs bg-white rounded border border-slate-200">
                            <thead className="bg-slate-50 text-[10px] text-slate-500 uppercase">
                              <tr>
                                <th className="px-2 py-1.5 text-left">Marker</th>
                                <th className="px-2 py-1.5 text-left">Result</th>
                                <th className="px-2 py-1.5 text-left">Intensity</th>
                                <th className="px-2 py-1.5 text-left">% Cells</th>
                                <th className="px-2 py-1.5 text-left">Pattern</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {(draftData.ihc?.markers || []).map((m, idx) => (
                                <tr key={idx}>
                                  <td className="px-2 py-1"><input type="text" disabled={isLocked || !canWork} value={m.marker} onChange={(e) => updateIhcMarker(idx, { marker: e.target.value })} className="w-24 px-1.5 py-0.5 text-xs border border-slate-200 rounded" /></td>
                                  <td className="px-2 py-1">
                                    <select disabled={isLocked || !canWork} value={m.stainingResult} onChange={(e) => updateIhcMarker(idx, { stainingResult: e.target.value as IhcMarkerRow['stainingResult'] })} className="px-1.5 py-0.5 text-[11px] border border-slate-200 rounded bg-white">
                                      <option value="POSITIVE">POSITIVE</option>
                                      <option value="FOCAL_POSITIVE">FOCAL POSITIVE</option>
                                      <option value="EQUIVOCAL">EQUIVOCAL</option>
                                      <option value="NEGATIVE">NEGATIVE</option>
                                    </select>
                                  </td>
                                  <td className="px-2 py-1">
                                    <select disabled={isLocked || !canWork} value={m.intensity} onChange={(e) => updateIhcMarker(idx, { intensity: e.target.value as IhcMarkerRow['intensity'] })} className="px-1.5 py-0.5 text-[11px] border border-slate-200 rounded bg-white">
                                      <option value="NONE">NONE</option>
                                      <option value="1+ WEAK">1+ WEAK</option>
                                      <option value="2+ MODERATE">2+ MODERATE</option>
                                      <option value="3+ STRONG">3+ STRONG</option>
                                    </select>
                                  </td>
                                  <td className="px-2 py-1"><input type="text" disabled={isLocked || !canWork} value={m.percentage} onChange={(e) => updateIhcMarker(idx, { percentage: e.target.value })} placeholder="e.g. 85%" className="w-16 px-1.5 py-0.5 text-xs border border-slate-200 rounded" /></td>
                                  <td className="px-2 py-1"><input type="text" disabled={isLocked || !canWork} value={m.pattern || ''} onChange={(e) => updateIhcMarker(idx, { pattern: e.target.value })} placeholder="Nuclear" className="w-24 px-1.5 py-0.5 text-xs border border-slate-200 rounded" /></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">IHC Interpretation</label>
                            <textarea rows={2} disabled={isLocked || !canWork} value={draftData.ihc?.interpretation || ''} onChange={(e) => setDraftData({ ...draftData, ihc: { ...(draftData.ihc || { markers: [], interpretation: '', diagnosis: '' }), interpretation: e.target.value } })} className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">IHC Integrated Diagnosis</label>
                            <textarea rows={2} disabled={isLocked || !canWork} value={draftData.ihc?.diagnosis || ''} onChange={(e) => setDraftData({ ...draftData, ihc: { ...(draftData.ihc || { markers: [], interpretation: '', diagnosis: '' }), diagnosis: e.target.value } })} className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* D. Microbiology Dedicated Panel */}
                    {activeDeptMeta?.supportsMicro && (
                      <div className="border border-emerald-200 rounded-lg p-3.5 bg-emerald-50/40 space-y-2.5">
                        <div className="text-xs font-bold text-slate-900">Microbiology Culture &amp; AST Panel</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input type="text" placeholder="Gram Stain" disabled={isLocked || !canWork} value={draftData.micro?.gramStain || ''} onChange={(e) => setDraftData({ ...draftData, micro: { ...(draftData.micro || { gramStain: '', cultureGrowth: '', organismIdentified: '', colonyCount: '', astPanel: [] }), gramStain: e.target.value } })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                          <input type="text" placeholder="Culture Growth" disabled={isLocked || !canWork} value={draftData.micro?.cultureGrowth || ''} onChange={(e) => setDraftData({ ...draftData, micro: { ...(draftData.micro || { gramStain: '', cultureGrowth: '', organismIdentified: '', colonyCount: '', astPanel: [] }), cultureGrowth: e.target.value } })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                          <input type="text" placeholder="Organism Identified" disabled={isLocked || !canWork} value={draftData.micro?.organismIdentified || ''} onChange={(e) => setDraftData({ ...draftData, micro: { ...(draftData.micro || { gramStain: '', cultureGrowth: '', organismIdentified: '', colonyCount: '', astPanel: [] }), organismIdentified: e.target.value } })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                          <input type="text" placeholder="Colony Count (CFU/mL)" disabled={isLocked || !canWork} value={draftData.micro?.colonyCount || ''} onChange={(e) => setDraftData({ ...draftData, micro: { ...(draftData.micro || { gramStain: '', cultureGrowth: '', organismIdentified: '', colonyCount: '', astPanel: [] }), colonyCount: e.target.value } })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                        </div>
                      </div>
                    )}

                    {/* Summary Impression & Interpretation */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Summary Impression / Diagnosis</label>
                        <textarea
                          rows={3}
                          disabled={isLocked || !canWork}
                          value={impression}
                          onChange={(e) => setImpression(e.target.value)}
                          placeholder="Clinical diagnostic impression (human pathologist authored)"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Interpretation / Clinical Remarks</label>
                        <textarea
                          rows={3}
                          disabled={isLocked || !canWork}
                          value={interpretation}
                          onChange={(e) => setInterpretation(e.target.value)}
                          placeholder="Additional clinical correlation or follow-up notes"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50"
                        />
                      </div>
                    </div>

                    {/* Action Bar */}
                    {!isLocked && canWork && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                        <input
                          type="text"
                          value={changeReason}
                          onChange={(e) => setChangeReason(e.target.value)}
                          placeholder="Version note (optional)"
                          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded flex-1 min-w-[160px]"
                        />
                        <button type="button" onClick={() => void handleSaveDraft('DRAFT')} className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 rounded cursor-pointer">
                          Save Draft
                        </button>
                        <button type="button" onClick={() => void handleSaveDraft('TECH_VALIDATION')} className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F766E] hover:bg-teal-800 rounded cursor-pointer">
                          Validate Results
                        </button>
                        <button type="button" onClick={handleSubmitReview} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-sky-700 rounded cursor-pointer">
                          <Send className="w-3.5 h-3.5" />
                          Submit for Pathologist Review
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 2: CLINICAL HISTORY, PRESCRIPTIONS & PREVIOUS REPORTS */}
                {detailTab === 'context' && (
                  <div className="space-y-4">
                    <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-900">Clinical History &amp; Order Context</div>
                      <p className="text-slate-700">{detail.trf?.clinicalHistory || detail.caseRecord.clinicalHistorySnapshot || 'No clinical history recorded on TRF.'}</p>
                      <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 pt-1">
                        <span>Fasting: <strong>{detail.trf?.fastingStatus || 'NOT_SPECIFIED'}</strong></span>
                        {detail.trf?.biopsySite && <span>Biopsy Site: <strong>{detail.trf.biopsySite}</strong></span>}
                        {detail.trf?.anticoagulantsNote && <span>Anticoagulants: <strong>{detail.trf.anticoagulantsNote}</strong></span>}
                        {detail.invoice && (
                          <span>
                            Invoice: <strong>{detail.invoice.invoiceNumber}</strong> ({detail.invoice.settlementStatus} · Due INR {detail.invoice.dueAmountInr})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                      <div className="text-xs font-bold text-slate-900">Linked Prescriptions, Imaging (USG/CT/MRI) &amp; Patient Documents</div>
                      {detail.documents.length === 0 ? (
                        <div className="text-xs text-slate-500">No private documents attached to this patient record.</div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {detail.documents.map((d) => (
                            <div key={d.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-slate-100 rounded mr-2">{d.docCategory}</span>
                                <span className="font-medium text-slate-800">{d.fileName}</span>
                                <span className="text-[11px] text-slate-400 ml-2">{Math.round(d.fileSizeBytes / 1024)} KB</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleDownloadPrivateDoc(d.id, d.fileName)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#0284C7] border border-slate-200 rounded hover:bg-sky-50 cursor-pointer shrink-0"
                              >
                                <Download className="w-3 h-3" /> View / Download
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                      <div className="text-xs font-bold text-slate-900">Previous Reports for {detail.patient?.fullName}</div>
                      {detail.previousReports.length === 0 ? (
                        <div className="text-xs text-slate-500">No prior LIS reports on file for this patient.</div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {detail.previousReports.map((pr) => (
                            <div key={pr.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                              <div>
                                <div className="font-semibold text-slate-800">{pr.testName} <span className="font-mono text-[11px] text-slate-400">{pr.caseNumber}</span></div>
                                <div className="text-[11px] text-slate-500">{pr.department} · Signed: {pr.approvedByName || 'Pending'}</div>
                              </div>
                              <button type="button" onClick={() => void loadCase(pr.id)} className="px-2 py-1 text-[11px] font-semibold border border-slate-200 rounded hover:bg-slate-50 cursor-pointer">
                                Open
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 3: MICROSCOPY & WHOLE SLIDE IMAGING VIEWER */}
                {detailTab === 'wsi' && (
                  <div className="space-y-4">
                    {canWork && (
                      <form onSubmit={handleUploadImage} className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 space-y-2.5">
                        <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          <Upload className="w-3.5 h-3.5 text-[#0284C7]" />
                          Upload Microscopy / Peripheral Smear / Gross / WSI Slide Image (PNG, JPEG, WEBP · max 6 MB)
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <input type="text" placeholder="Slide Label (e.g. GBP-1)" value={imgForm.slideLabel} onChange={(e) => setImgForm({ ...imgForm, slideLabel: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" required />
                          <select value={imgForm.imageKind} onChange={(e) => setImgForm({ ...imgForm, imageKind: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white">
                            <option value="MICROSCOPY">Microscopy</option>
                            <option value="SMEAR">Peripheral Smear</option>
                            <option value="GROSS">Gross Specimen</option>
                            <option value="SLIDE_WSI">WSI Digital Slide</option>
                          </select>
                          <input type="text" placeholder="Stain (H&E / Leishman)" value={imgForm.stain} onChange={(e) => setImgForm({ ...imgForm, stain: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                          <input type="text" placeholder="Magnification (40x / 100x)" value={imgForm.magnification} onChange={(e) => setImgForm({ ...imgForm, magnification: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                          <select value={imgForm.tileFormat} onChange={(e) => setImgForm({ ...imgForm, tileFormat: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white">
                            <option value="SINGLE_IMAGE">Single High-Res Image</option>
                            <option value="DZI_TILES">DZI Compatible Manifest</option>
                            <option value="IIIF_COMPATIBLE">IIIF Compatible Manifest</option>
                          </select>
                          <input type="text" placeholder="Scanner Vendor (optional)" value={imgForm.scannerVendor} onChange={(e) => setImgForm({ ...imgForm, scannerVendor: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                          <input type="url" placeholder="External DZI/IIIF URL (optional)" value={imgForm.externalTileManifestUrl} onChange={(e) => setImgForm({ ...imgForm, externalTileManifestUrl: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white col-span-2" />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={(e) => setImgFile(e.target.files?.[0] || null)}
                            className="text-xs"
                            required
                          />
                          <button type="submit" disabled={!imgFile} className="ml-auto px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 disabled:bg-slate-300 rounded cursor-pointer">
                            Upload to Secure Vault
                          </button>
                        </div>
                      </form>
                    )}

                    <WsiViewer
                      images={detail.images}
                      annotations={detail.annotations}
                      onSaveAnnotation={handleSaveAnnotation}
                      canAnnotate={canWork}
                    />
                  </div>
                )}

                {/* TAB 4: SIGN-OFF, CRITICAL ALERTS, SECOND OPINION, AMENDMENTS & VERSIONS */}
                {detailTab === 'signoff' && (
                  <div className="space-y-4">
                    {/* Critical Alert Read-Back */}
                    {detail.criticalAlerts.length > 0 && (
                      <div className="border border-rose-200 rounded-lg p-3.5 bg-rose-50 space-y-2">
                        <div className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4 text-[#DC2626]" />
                          Critical / Panic Value Read-Back Log
                        </div>
                        {detail.criticalAlerts.map((a) => (
                          <div key={a.id} className="bg-white border border-rose-200 rounded p-2.5 text-xs space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#DC2626]">{a.parameterLabel}: {a.observedValue} ({a.flag})</span>
                              <StatusBadge status={a.status} />
                            </div>
                            {a.status === 'ACKNOWLEDGED' ? (
                              <div className="text-[11px] text-slate-600">
                                Read back by <strong>{a.notifiedTo}</strong> · "{a.readbackNote}" · Logged by {a.acknowledgedByName}
                              </div>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                <input type="text" placeholder="Clinician notified" value={critAckNote.notifiedTo} onChange={(e) => setCritAckNote({ ...critAckNote, notifiedTo: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded" />
                                <input type="text" placeholder="Read-back confirmation note" value={critAckNote.readbackNote} onChange={(e) => setCritAckNote({ ...critAckNote, readbackNote: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded flex-1" />
                                <button type="button" onClick={() => void handleAckAlert(a.id)} className="px-2.5 py-1 text-xs font-semibold text-white bg-[#DC2626] rounded cursor-pointer">Acknowledge</button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Digital Signature Box */}
                    <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 space-y-2.5">
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <FileSignature className="w-4 h-4 text-[#0F766E]" />
                        Pathologist Digital Signature &amp; Final Release
                      </div>
                      {isSignatory ? (
                        <div className="space-y-2">
                          <div className="text-[11px] text-slate-600">
                            Signing as: <strong>{currentUser?.displayName}</strong> · Reg: <span className="font-mono">{currentUser?.councilRegNo || 'Not on profile'}</span>
                          </div>
                          <input type="text" value={signNote} onChange={(e) => setSignNote(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white" placeholder="Sign-off statement" />
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => void handleSignApprove(false)} disabled={isLocked} className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded disabled:opacity-50 cursor-pointer">
                              Approve (Hold Release)
                            </button>
                            <button type="button" onClick={() => void handleSignApprove(true)} disabled={isLocked} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F766E] hover:bg-teal-800 rounded disabled:opacity-50 cursor-pointer">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Digitally Sign &amp; Release Final Report
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded px-3 py-2 flex items-center gap-2">
                          <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                          <span>Only active, council-registered <strong>Pathologists</strong> or <strong>Consulting Pathologists</strong> can approve or digitally sign reports. Current role ({currentUser?.role}) is blocked server-side.</span>
                        </div>
                      )}
                    </div>

                    {/* Amendment / Addendum (post-release) */}
                    {isSignatory && (
                      <form onSubmit={handleAmend} className="border border-amber-200 rounded-lg p-3.5 bg-amber-50/40 space-y-2">
                        <div className="text-xs font-bold text-slate-900">Issue Signed Amendment or Addendum (Creates New Immutable Version)</div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select value={amendType} onChange={(e) => setAmendType(e.target.value as 'AMENDMENT' | 'ADDENDUM')} className="px-2 py-1.5 text-xs border border-slate-200 rounded bg-white">
                            <option value="ADDENDUM">Addendum (Supplementary info)</option>
                            <option value="AMENDMENT">Amendment (Corrects prior result)</option>
                          </select>
                          <input type="text" placeholder="Mandatory clinical/audit reason" value={amendReason} onChange={(e) => setAmendReason(e.target.value)} className="px-2 py-1.5 text-xs border border-slate-200 rounded bg-white sm:col-span-2" required />
                        </div>
                        <textarea rows={2} placeholder="Updated impression / addendum note" value={amendImpression} onChange={(e) => setAmendImpression(e.target.value)} className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white" required />
                        <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded cursor-pointer">
                          Sign &amp; Append {amendType}
                        </button>
                      </form>
                    )}

                    {/* Second Opinion & Consultant Review */}
                    <div className="border border-violet-200 rounded-lg p-3.5 bg-violet-50/30 space-y-3">
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <UserPlus className="w-4 h-4 text-violet-700" />
                        Second Opinion &amp; Consultant Review ({detail.secondOpinions.length})
                      </div>
                      {canWork && (
                        <form onSubmit={handleRequestSecondOpinion} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select value={secOpPathId} onChange={(e) => setSecOpPathId(e.target.value)} className="px-2 py-1.5 text-xs border border-slate-200 rounded bg-white" required>
                            <option value="">Select Consultant Pathologist…</option>
                            {pathologistsList.map((p) => (
                              <option key={p.id} value={p.id}>{p.fullName} ({p.qualification} · {p.councilRegNo})</option>
                            ))}
                          </select>
                          <input type="text" placeholder="Clinical reason for referral" value={secOpReason} onChange={(e) => setSecOpReason(e.target.value)} className="px-2 py-1.5 text-xs border border-slate-200 rounded bg-white" required />
                          <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded cursor-pointer">
                            Request Second Opinion
                          </button>
                        </form>
                      )}
                      {detail.secondOpinions.map((op) => (
                        <div key={op.id} className="bg-white border border-violet-200 rounded p-2.5 text-xs space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <strong>{op.consultantName}</strong> <span className="text-slate-500">({op.consultantQualification} · {op.consultantCouncilRegNo})</span>
                            </div>
                            <StatusBadge status={op.status} />
                          </div>
                          <div className="text-[11px] text-slate-600">Requested by {op.requestedByName}: "{op.requestReason}"</div>
                          {op.status === 'COMPLETED' || op.status === 'DECLINED' ? (
                            <div className="text-[11px] bg-slate-50 rounded p-2 space-y-0.5">
                              <div><strong>Opinion:</strong> {op.diagnosticOpinion} ({op.agreesWithPrimary === true ? 'Agrees w/ Primary' : op.agreesWithPrimary === false ? 'Differs from Primary' : 'Advisory'})</div>
                              <div><strong>Comments:</strong> {op.consultantComments}</div>
                              {op.signatureHash && <div className="font-mono text-[10px] text-slate-400 truncate">Sig: {op.signatureHash}</div>}
                            </div>
                          ) : isSignatory ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                              <input type="text" placeholder="Consultant comments" value={secOpReply.comments} onChange={(e) => setSecOpReply({ ...secOpReply, comments: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded" />
                              <input type="text" placeholder="Independent diagnostic opinion" value={secOpReply.opinion} onChange={(e) => setSecOpReply({ ...secOpReply, opinion: e.target.value })} className="px-2 py-1 text-xs border border-slate-200 rounded" />
                              <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
                                <input type="checkbox" checked={secOpReply.agreesWithPrimary} onChange={(e) => setSecOpReply({ ...secOpReply, agreesWithPrimary: e.target.checked })} />
                                Agrees with primary findings
                              </label>
                              <button type="button" onClick={() => void handleRespondSecondOpinion(op.id)} className="px-2.5 py-1 text-xs font-semibold text-white bg-violet-700 rounded cursor-pointer">
                                Sign Consultant Opinion
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>

                    {/* Immutable Version History */}
                    <div className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                      <div className="text-xs font-bold text-slate-900">Immutable Report Version Ledger ({detail.versions.length})</div>
                      <div className="space-y-1.5 max-h-60 overflow-y-auto">
                        {detail.versions.map((v) => (
                          <div key={v.id} className="text-[11px] border border-slate-100 rounded p-2 bg-slate-50 space-y-0.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-bold text-slate-900">v{v.versionNo} · {v.versionType}</span>
                              <span className="text-slate-500">{new Date(v.createdAt).toLocaleString()}</span>
                            </div>
                            <div className="text-slate-700">{v.changeReason} — by {v.authoredByName} ({v.authoredByRole})</div>
                            {v.summaryImpression && <div className="text-slate-800"><strong>Impression:</strong> {v.summaryImpression}</div>}
                            {v.signedByName && (
                              <div className="text-[#0F766E] font-medium">
                                Digitally Signed: {v.signedByName} ({v.signedByQualification}, Reg {v.signedByCouncilRegNo})
                              </div>
                            )}
                            <div className="font-mono text-[10px] text-slate-400 truncate">
                              Content SHA-256: {v.contentHash} {v.signatureHash ? `| Sig: ${v.signatureHash}` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
