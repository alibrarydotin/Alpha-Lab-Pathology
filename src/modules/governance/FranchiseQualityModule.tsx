import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  ShieldCheck,
  Scale,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Award,
  FileText,
  FlaskConical,
  ClipboardCheck,
  Plus,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';
import { useAppState } from '../../contexts/AppStateContext';
import { useI18n } from '../../lib/i18n';

export type Phase07Mode = 'franchise' | 'compliance' | 'qms';

interface FranchiseAppRow {
  id: number;
  applicationNumber: string;
  branchId: string | null;
  applicantName: string;
  contactEmail: string;
  contactPhone: string;
  proposedCentreName: string;
  stateCode: string;
  city: string;
  stage: string;
  applicantVerified: boolean;
  siteInspectionScore: number | null;
  licenceVerified: boolean;
  licenceRefSummary: string | null;
  agreementNumber: string | null;
  agreementExpiryDate: string | null;
  agreementSigned: boolean;
  royaltyPercent: string;
  renewalCount: number;
  performanceScore: string | null;
  monthlyVolumeTarget: number;
  monthlyActualVolume: number;
  sampleRejectionRatePct: string;
  trainingCompletedCount: number;
  sourceChannel: string;
  approvalGate?: { allowed: boolean; missing: string[] };
  activationGate?: { allowed: boolean; missing: string[] };
  agreementAlert?: { level: string; daysRemaining: number | null };
}

interface TrainingRow {
  id: number;
  applicationId: number;
  staffName: string;
  staffRole: string;
  moduleName: string;
  trainerName: string;
  assessmentScore: number;
  status: string;
}

interface MatrixRuleRow {
  id: number;
  stateCode: string;
  requirementCode: string;
  category: string;
  title: string;
  authority: string;
  renewalMonths: number;
  mandatory: boolean;
}

interface ComplianceRecordRow {
  id: number;
  branchId: string;
  stateCode: string;
  category: string;
  title: string;
  referenceNumber: string;
  issuingAuthority: string;
  expiryDate: string | null;
  documentVerified: boolean;
  status: string;
  alert?: { level: string; daysRemaining: number | null };
}

interface QmsDocRow {
  id: number;
  documentCode: string;
  docCategory: string;
  department: string;
  title: string;
  version: string;
  status: string;
  authorName: string;
  nextReviewDate: string | null;
}

interface IqcRow {
  id: number;
  branchId: string;
  department: string;
  analyzerName: string;
  analyteName: string;
  controlLotNo: string;
  controlLevel: string;
  observedValue: string;
  targetMean: string;
  targetSd: string;
  zScore: string;
  westgardFlag: string;
  status: string;
}

interface EqasRow {
  id: number;
  branchId: string;
  providerName: string;
  programName: string;
  cycleCode: string;
  department: string;
  submittedValue: string;
  zScore: string;
  outcome: string;
}

interface EquipReagentRow {
  id: number;
  branchId: string;
  recordType: string;
  itemName: string;
  lotOrSerialNo: string;
  eventType: string;
  eventDate: string;
  nextDueOrExpiry: string | null;
  qcStatus: string;
}

interface CompAuditRow {
  id: number;
  branchId: string;
  recordType: string;
  titleOrStaffName: string;
  clauseOrSkillArea: string;
  assessorOrAuditor: string;
  scoreOrFindingsCount: number;
  outcome: string;
  nextDueDate: string | null;
}

interface NcCapaRow {
  id: number;
  ncCode: string;
  branchId: string;
  department: string;
  severity: string;
  description: string;
  ownerName: string;
  effectivenessVerified: boolean;
  status: string;
}

interface RmcRow {
  id: number;
  recordCode: string;
  recordType: string;
  title: string;
  severityOrLevel: string;
  riskScore: number | null;
  ownerName: string;
  status: string;
}

interface NablScopeRow {
  id: number;
  branchId: string;
  scopeType: string;
  testCode: string | null;
  department: string;
  disciplineName: string;
  certificateNumber: string | null;
  status: string;
  validFrom: string | null;
  validUntil: string | null;
  documentVerified: boolean;
  approvedByName: string | null;
}

interface CcQualityRow {
  id: number;
  branchId: string;
  auditDate: string;
  auditorName: string;
  checklistScore: number;
  coldChainCompliant: boolean;
  phlebotomyHygieneOk: boolean;
  bmwSegregationOk: boolean;
  rejectionRatePct: string;
  status: string;
}

const BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  APPROVED: 'bg-sky-50 text-sky-800 border-sky-200',
  ACCREDITED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  VALID: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  PASS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  SATISFACTORY: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  COMPETENT: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CONFORMING: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CLOSED: 'bg-slate-100 text-slate-700 border-slate-200',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDING_VERIFICATION: 'bg-amber-50 text-amber-800 border-amber-200',
  WARNING: 'bg-amber-50 text-amber-800 border-amber-200',
  QUESTIONABLE: 'bg-amber-50 text-amber-800 border-amber-200',
  EXPIRING_SOON: 'bg-amber-50 text-amber-800 border-amber-200',
  DUE_30: 'bg-rose-50 text-rose-800 border-rose-200',
  DUE_60: 'bg-orange-50 text-orange-800 border-orange-200',
  DUE_90: 'bg-amber-50 text-amber-800 border-amber-200',
  EXPIRED: 'bg-rose-100 text-rose-900 border-rose-300',
  FAIL: 'bg-rose-50 text-rose-800 border-rose-200',
  UNSATISFACTORY: 'bg-rose-50 text-rose-800 border-rose-200',
  CRITICAL: 'bg-rose-100 text-rose-900 border-rose-300',
  HIGH: 'bg-orange-50 text-orange-800 border-orange-200',
  SUSPENDED: 'bg-rose-50 text-rose-800 border-rose-200',
  REJECTED: 'bg-rose-50 text-rose-800 border-rose-200',
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
};

const COMP_CATEGORIES = [
  'LICENCE',
  'GST',
  'CLINICAL_ESTABLISHMENT',
  'BIOMEDICAL_WASTE',
  'STAFF_QUALIFICATION',
  'PROFESSIONAL_REG',
  'EQUIPMENT_CALIBRATION',
  'INSURANCE',
] as const;

export function FranchiseQualityModule({ mode }: { mode: Phase07Mode }) {
  const { demoMode, currentUser, activeBranchId } = useAppState();
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; branchCode: string; stateCode?: string }>>([]);

  // Franchise state
  const [applications, setApplications] = useState<FranchiseAppRow[]>([]);
  const [training, setTraining] = useState<TrainingRow[]>([]);
  const [selectedApp, setSelectedApp] = useState<FranchiseAppRow | null>(null);
  const [appForm, setAppForm] = useState({
    applicantName: '',
    contactEmail: '',
    contactPhone: '',
    proposedCentreName: '',
    stateCode: 'DL',
    city: '',
    addressLine: '',
    areaSqFt: '300',
    proposedInvestmentInr: '500000',
  });
  const [trainForm, setTrainForm] = useState({ staffName: '', staffRole: 'Phlebotomist', moduleName: 'Cold-Chain & Phlebotomy SOP', trainerName: '', assessmentScore: '85' });
  const [inspectScore, setInspectScore] = useState('85');
  const [licenceRef, setLicenceRef] = useState('');
  const [agrNo, setAgrNo] = useState('');
  const [agrStart, setAgrStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [agrExpiry, setAgrExpiry] = useState(() => new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10));

  // Compliance state
  const [matrix, setMatrix] = useState<MatrixRuleRow[]>([]);
  const [compRecords, setCompRecords] = useState<ComplianceRecordRow[]>([]);
  const [renewalAlerts, setRenewalAlerts] = useState<ComplianceRecordRow[]>([]);
  const [matrixForm, setMatrixForm] = useState({ stateCode: 'DL', requirementCode: '', category: 'LICENCE' as string, title: '', authority: '', renewalMonths: '12' });
  const [recForm, setRecForm] = useState({ branchId: activeBranchId || 'BR-DEL-01', stateCode: 'DL', category: 'LICENCE' as string, title: '', referenceNumber: '', issuingAuthority: '', issueDate: '', expiryDate: '' });

  // QMS state
  const [qmsSubTab, setQmsSubTab] = useState<'docs' | 'qc' | 'audit' | 'capa' | 'nabl'>('nabl');
  const [docs, setDocs] = useState<QmsDocRow[]>([]);
  const [iqcRuns, setIqcRuns] = useState<IqcRow[]>([]);
  const [eqasCycles, setEqasCycles] = useState<EqasRow[]>([]);
  const [equipReagents, setEquipReagents] = useState<EquipReagentRow[]>([]);
  const [compAudits, setCompAudits] = useState<CompAuditRow[]>([]);
  const [ncCapa, setNcCapa] = useState<NcCapaRow[]>([]);
  const [rmc, setRmc] = useState<RmcRow[]>([]);
  const [nablScopes, setNablScopes] = useState<NablScopeRow[]>([]);
  const [ccQuality, setCcQuality] = useState<CcQualityRow[]>([]);

  // QMS quick forms
  const [docForm, setDocForm] = useState({ docCategory: 'SOP', department: 'BIOCHEMISTRY', title: '', version: '1.0', nextReviewDate: '' });
  const [iqcForm, setIqcForm] = useState({ branchId: activeBranchId || 'BR-DEL-01', department: 'BIOCHEMISTRY', analyzerName: '', analyteName: 'Glucose', controlLotNo: '', targetMean: '100', targetSd: '2.5', observedValue: '101' });
  const [eqasForm, setEqasForm] = useState({ branchId: activeBranchId || 'BR-DEL-01', providerName: 'CMC Vellore EQAS', programName: 'Clinical Chemistry', cycleCode: '', department: 'BIOCHEMISTRY', submittedValue: '', zScore: '0.5' });
  const [ncForm, setNcForm] = useState({ branchId: activeBranchId || 'BR-DEL-01', department: 'PRE_ANALYTICAL', severity: 'MINOR', description: '', ownerName: '' });
  const [rmcForm, setRmcForm] = useState({ recordType: 'RISK', title: '', description: '', likelihood: '2', impact: '3', ownerName: '' });
  const [scopeForm, setScopeForm] = useState({ branchId: activeBranchId || 'BR-DEL-01', scopeType: 'TEST', testCode: '', department: 'BIOCHEMISTRY', disciplineName: 'Clinical Biochemistry', certificateNumber: '', validFrom: '', validUntil: '', status: 'PENDING', documentVerified: false });
  const [ccForm, setCcForm] = useState({ branchId: activeBranchId || 'BR-DEL-01', auditDate: new Date().toISOString().slice(0, 10), checklistScore: '90', coldChainCompliant: true, phlebotomyHygieneOk: true, bmwSegregationOk: true, rejectionRatePct: '1.2' });

  const isGlobalAdmin = currentUser?.role === 'SUPER_ADMIN' || currentUser?.role === 'CENTRAL_ADMIN';
  const isQualityAdmin = isGlobalAdmin || currentUser?.role === 'QUALITY_MANAGER' || currentUser?.role === 'COMPLIANCE';
  const notify = (kind: 'ok' | 'err', text: string) => setBanner({ kind, text });

  const loadData = useCallback(async () => {
    if (demoMode) return;
    setLoading(true);
    try {
      const endpoint =
        mode === 'franchise'
          ? '/api/franchise/bootstrap'
          : mode === 'compliance'
            ? '/api/compliance/bootstrap'
            : '/api/qms/bootstrap';
      const res = await authFetch(endpoint);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify('err', data.error || 'Could not load module data.');
        return;
      }
      setBranches(data.branches || []);
      if (mode === 'franchise') {
        setApplications(data.applications || []);
        setTraining(data.training || []);
        if (selectedApp) {
          const fresh = (data.applications || []).find((x: FranchiseAppRow) => x.id === selectedApp.id);
          if (fresh) setSelectedApp(fresh);
        }
      } else if (mode === 'compliance') {
        setMatrix(data.matrix || []);
        setCompRecords(data.records || []);
        setRenewalAlerts(data.renewalAlerts || []);
      } else {
        setDocs(data.documents || []);
        setIqcRuns(data.iqcRuns || []);
        setEqasCycles(data.eqasCycles || []);
        setEquipReagents(data.equipmentReagents || []);
        setCompAudits(data.competencyAudits || []);
        setNcCapa(data.ncCapa || []);
        setRmc(data.rmc || []);
        setNablScopes(data.nablScopes || []);
        setCcQuality(data.ccQuality || []);
      }
    } catch {
      notify('err', 'Network error while loading data.');
    } finally {
      setLoading(false);
    }
  }, [demoMode, mode, selectedApp?.id]);

  useEffect(() => {
    void loadData();
  }, [mode, demoMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const post = async (url: string, body: unknown, okMsg: string) => {
    const res = await authFetch(url, { method: 'POST', body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      notify('err', data.error || 'Action failed.');
      return false;
    }
    notify('ok', okMsg);
    await loadData();
    return true;
  };

  if (demoMode) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-2">
        <div className="flex items-center gap-2 text-amber-800">
          <AlertTriangle className="w-5 h-5" />
          <h2 className="text-base font-bold">{t(`p07.${mode}Title`)}</h2>
        </div>
        <p className="text-xs text-slate-600">
          You are in the isolated Demo Sandbox. Sign in with a verified staff, quality, compliance,
          or admin account to manage live PostgreSQL franchise applications, state compliance
          records, and ISO 15189:2022 / NABL quality workflows.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            {mode === 'franchise' && <Building2 className="w-5 h-5 text-[#0284C7]" />}
            {mode === 'compliance' && <Scale className="w-5 h-5 text-[#0F766E]" />}
            {mode === 'qms' && <ShieldCheck className="w-5 h-5 text-[#0284C7]" />}
            {t(`p07.${mode}Title`)}
          </h2>
          <p className="text-xs text-slate-600 mt-1">{t(`p07.${mode}Subtitle`)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold bg-amber-50 text-amber-900 border border-amber-200">
            <Award className="w-3.5 h-3.5" />
            No Auto-Accreditation Without Verified Cert
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('common.refresh')}
          </button>
        </div>
      </div>

      {banner && (
        <div className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${banner.kind === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="font-bold cursor-pointer">×</button>
        </div>
      )}

      {/* ---------------- FRANCHISE MODE ---------------- */}
      {mode === 'franchise' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await post('/api/franchise/applications', {
                  ...appForm,
                  areaSqFt: Number(appForm.areaSqFt || 250),
                  proposedInvestmentInr: Number(appForm.proposedInvestmentInr || 0),
                }, 'Franchise application submitted.');
                if (ok) setAppForm({ ...appForm, applicantName: '', contactEmail: '', contactPhone: '', proposedCentreName: '', city: '', addressLine: '' });
              }}
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-2"
            >
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5"><Plus className="w-3.5 h-3.5" /> New Franchise Application</div>
              <input required placeholder="Applicant Name" value={appForm.applicantName} onChange={(e) => setAppForm({ ...appForm, applicantName: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <div className="grid grid-cols-2 gap-2">
                <input required type="email" placeholder="Email" value={appForm.contactEmail} onChange={(e) => setAppForm({ ...appForm, contactEmail: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <input required placeholder="Phone" value={appForm.contactPhone} onChange={(e) => setAppForm({ ...appForm, contactPhone: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              </div>
              <input required placeholder="Proposed Centre Name" value={appForm.proposedCentreName} onChange={(e) => setAppForm({ ...appForm, proposedCentreName: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="State (e.g. DL)" value={appForm.stateCode} onChange={(e) => setAppForm({ ...appForm, stateCode: e.target.value.toUpperCase() })} className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded" />
                <input required placeholder="City" value={appForm.city} onChange={(e) => setAppForm({ ...appForm, city: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              </div>
              <input required placeholder="Address Line" value={appForm.addressLine} onChange={(e) => setAppForm({ ...appForm, addressLine: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" placeholder="Area sq.ft" value={appForm.areaSqFt} onChange={(e) => setAppForm({ ...appForm, areaSqFt: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <input type="number" placeholder="Investment INR" value={appForm.proposedInvestmentInr} onChange={(e) => setAppForm({ ...appForm, proposedInvestmentInr: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              </div>
              <button type="submit" className="w-full py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer">Submit Application</button>
            </form>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="text-xs font-bold text-slate-900">Franchise Applications &amp; Lifecycle ({applications.length})</div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2">App / Centre</th>
                      <th className="py-2 px-2">Location</th>
                      <th className="py-2 px-2">Gates (V / I / L / A / T)</th>
                      <th className="py-2 px-2">Stage</th>
                      <th className="py-2 px-2 text-right">Manage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {applications.length === 0 ? (
                      <tr><td colSpan={5} className="py-6 text-center text-slate-500">No franchise applications yet.</td></tr>
                    ) : applications.map((a) => (
                      <tr key={a.id} className={selectedApp?.id === a.id ? 'bg-sky-50/50' : ''}>
                        <td className="py-2 px-2">
                          <div className="font-mono font-semibold">{a.applicationNumber}</div>
                          <div>{a.proposedCentreName}</div>
                        </td>
                        <td className="py-2 px-2">{a.city}, {a.stateCode}</td>
                        <td className="py-2 px-2 font-mono">
                          {a.applicantVerified ? '✓' : '·'} / {a.siteInspectionScore ?? '·'} / {a.licenceVerified ? '✓' : '·'} / {a.agreementSigned ? '✓' : '·'} / {a.trainingCompletedCount}
                        </td>
                        <td className="py-2 px-2"><span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[a.stage] || 'bg-slate-100 text-slate-700 border-slate-200'}`}>{a.stage}</span></td>
                        <td className="py-2 px-2 text-right">
                          <button type="button" onClick={() => setSelectedApp(a)} className="px-2 py-1 rounded bg-[#0284C7] text-white font-semibold cursor-pointer">Open</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {selectedApp && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900">{selectedApp.proposedCentreName} ({selectedApp.applicationNumber})</div>
                  <div className="text-[11px] text-slate-500">
                    Stage: <strong>{selectedApp.stage}</strong> · Approval Gate: {selectedApp.approvalGate?.allowed ? <span className="text-emerald-700 font-semibold">READY</span> : <span className="text-rose-700">Missing {selectedApp.approvalGate?.missing.join(', ')}</span>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {isGlobalAdmin && (
                    <>
                      <button type="button" onClick={() => void post(`/api/franchise/applications/${selectedApp.id}/approve`, {}, 'Centre approved.')} className="px-2.5 py-1.5 text-[11px] font-semibold bg-sky-600 text-white rounded cursor-pointer">Approve Centre</button>
                      <button type="button" onClick={() => void post(`/api/franchise/applications/${selectedApp.id}/activate`, {}, 'Centre activated.')} className="px-2.5 py-1.5 text-[11px] font-semibold bg-emerald-600 text-white rounded cursor-pointer">Activate</button>
                      <button type="button" onClick={() => void post(`/api/franchise/applications/${selectedApp.id}/status`, { stage: 'SUSPENDED', reason: 'Pending compliance review' }, 'Centre suspended.')} className="px-2.5 py-1.5 text-[11px] font-semibold bg-rose-600 text-white rounded cursor-pointer">Suspend</button>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-2">
                  <div className="font-bold">1. Applicant Verification</div>
                  <div className="text-[11px]">Status: {selectedApp.applicantVerified ? 'VERIFIED' : 'PENDING'}</div>
                  <button type="button" disabled={!isGlobalAdmin} onClick={() => void post(`/api/franchise/applications/${selectedApp.id}/verify`, { verified: true, notes: 'KYC & background verified by Admin' }, 'Applicant verified.')} className="px-2.5 py-1 bg-slate-900 text-white rounded text-[11px] font-semibold disabled:opacity-40 cursor-pointer">Mark Verified</button>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-2">
                  <div className="font-bold">2. Site Inspection (&gt;=70%)</div>
                  <input type="number" min={0} max={100} value={inspectScore} onChange={(e) => setInspectScore(e.target.value)} className="w-full px-2 py-1 border border-slate-200 rounded bg-white" />
                  <button type="button" disabled={!isQualityAdmin} onClick={() => void post(`/api/franchise/applications/${selectedApp.id}/inspect`, { siteInspectionScore: Number(inspectScore), checklist: { receptionArea: true, phlebotomyBay: true, coldChainReady: true, bmwSegregation: true, powerBackup: true, signageAndHygiene: true } }, 'Site inspection saved.')} className="px-2.5 py-1 bg-[#0284C7] text-white rounded text-[11px] font-semibold disabled:opacity-40 cursor-pointer">Save Inspection</button>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-2">
                  <div className="font-bold">3. Licence Verification</div>
                  <input placeholder="Licence / BMW ref #" value={licenceRef} onChange={(e) => setLicenceRef(e.target.value)} className="w-full px-2 py-1 border border-slate-200 rounded bg-white" />
                  <button type="button" disabled={!isQualityAdmin} onClick={() => void post(`/api/franchise/applications/${selectedApp.id}/licence`, { licenceVerified: true, licenceRefSummary: licenceRef || 'Verified statutory docs' }, 'Licence verified.')} className="px-2.5 py-1 bg-[#0F766E] text-white rounded text-[11px] font-semibold disabled:opacity-40 cursor-pointer">Verify Licence</button>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-2">
                  <div className="font-bold">4. Agreement &amp; Renewal</div>
                  <input placeholder="Agreement No" value={agrNo} onChange={(e) => setAgrNo(e.target.value)} className="w-full px-2 py-1 border border-slate-200 rounded bg-white" />
                  <input type="date" value={agrExpiry} onChange={(e) => setAgrExpiry(e.target.value)} className="w-full px-2 py-1 border border-slate-200 rounded bg-white" />
                  <div className="flex gap-1">
                    <button type="button" disabled={!isGlobalAdmin} onClick={() => void post(`/api/franchise/applications/${selectedApp.id}/agreement`, { agreementNumber: agrNo || `AGR-${selectedApp.id}`, agreementStartDate: agrStart, agreementExpiryDate: agrExpiry, agreementSigned: true }, 'Agreement signed.')} className="px-2 py-1 bg-slate-900 text-white rounded text-[10px] font-semibold disabled:opacity-40 cursor-pointer">Sign</button>
                    <button type="button" disabled={!isGlobalAdmin} onClick={() => void post(`/api/franchise/applications/${selectedApp.id}/renew`, { newExpiryDate: agrExpiry }, 'Agreement renewed.')} className="px-2 py-1 bg-indigo-600 text-white rounded text-[10px] font-semibold disabled:opacity-40 cursor-pointer">Renew</button>
                  </div>
                </div>
              </div>

              {/* Staff training */}
              <div className="border-t border-slate-200 pt-3 grid grid-cols-1 lg:grid-cols-2 gap-4">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await post('/api/franchise/training', { ...trainForm, applicationId: selectedApp.id, assessmentScore: Number(trainForm.assessmentScore || 80), status: 'COMPLETED' }, 'Staff training recorded.');
                    if (ok) setTrainForm({ ...trainForm, staffName: '', trainerName: '' });
                  }}
                  className="space-y-2"
                >
                  <div className="text-xs font-bold">Record Staff Training (Required Before Activation)</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input required placeholder="Staff Name" value={trainForm.staffName} onChange={(e) => setTrainForm({ ...trainForm, staffName: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                    <input required placeholder="Trainer Name" value={trainForm.trainerName} onChange={(e) => setTrainForm({ ...trainForm, trainerName: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input required placeholder="Training Module" value={trainForm.moduleName} onChange={(e) => setTrainForm({ ...trainForm, moduleName: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                    <input type="number" min={0} max={100} value={trainForm.assessmentScore} onChange={(e) => setTrainForm({ ...trainForm, assessmentScore: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                  </div>
                  <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded cursor-pointer">Add Training Record</button>
                </form>

                <div className="space-y-1.5">
                  <div className="text-xs font-bold">Completed Training ({training.filter((x) => x.applicationId === selectedApp.id).length})</div>
                  {training.filter((x) => x.applicationId === selectedApp.id).map((tr) => (
                    <div key={tr.id} className="text-[11px] p-2 bg-slate-50 border border-slate-200 rounded flex justify-between">
                      <span><strong>{tr.staffName}</strong> — {tr.moduleName}</span>
                      <span className="font-mono text-emerald-700">{tr.assessmentScore}% ({tr.status})</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------------- COMPLIANCE MODE ---------------- */}
      {mode === 'compliance' && (
        <div className="space-y-5">
          {renewalAlerts.length > 0 && (
            <div className="bg-rose-50 border border-rose-200 rounded-lg p-4 space-y-1.5">
              <div className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                {renewalAlerts.length} Compliance Renewal Alert(s) (Expired / Due within 90 days)
              </div>
              <div className="flex flex-wrap gap-2">
                {renewalAlerts.slice(0, 8).map((a) => (
                  <span key={a.id} className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${BADGE[a.alert?.level || 'DUE_90'] || ''}`}>
                    {a.branchId}: {a.title} ({a.alert?.daysRemaining !== null && a.alert?.daysRemaining !== undefined ? (a.alert.daysRemaining < 0 ? `${Math.abs(a.alert.daysRemaining)}d overdue` : `${a.alert.daysRemaining}d left`) : 'check'})
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await post('/api/compliance/matrix', { ...matrixForm, renewalMonths: Number(matrixForm.renewalMonths || 12) }, 'State compliance matrix rule saved.');
                if (ok) setMatrixForm({ ...matrixForm, requirementCode: '', title: '', authority: '' });
              }}
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5"
            >
              <div className="text-xs font-bold text-slate-900">State-Specific Compliance Matrix Rule</div>
              <div className="grid grid-cols-3 gap-2">
                <input required placeholder="State (DL/MH)" value={matrixForm.stateCode} onChange={(e) => setMatrixForm({ ...matrixForm, stateCode: e.target.value.toUpperCase() })} className="px-2 py-1.5 text-xs font-mono border border-slate-200 rounded" />
                <input required placeholder="Code (BMW-01)" value={matrixForm.requirementCode} onChange={(e) => setMatrixForm({ ...matrixForm, requirementCode: e.target.value.toUpperCase() })} className="px-2 py-1.5 text-xs font-mono border border-slate-200 rounded" />
                <select value={matrixForm.category} onChange={(e) => setMatrixForm({ ...matrixForm, category: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded">
                  {COMP_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <input required placeholder="Requirement Title" value={matrixForm.title} onChange={(e) => setMatrixForm({ ...matrixForm, title: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Statutory Authority" value={matrixForm.authority} onChange={(e) => setMatrixForm({ ...matrixForm, authority: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <input type="number" min={1} max={120} placeholder="Renewal (months)" value={matrixForm.renewalMonths} onChange={(e) => setMatrixForm({ ...matrixForm, renewalMonths: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              </div>
              <button type="submit" disabled={!isQualityAdmin} className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded disabled:opacity-50 cursor-pointer">Add Matrix Rule</button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await post('/api/compliance/records', { ...recForm, issueDate: recForm.issueDate || undefined, expiryDate: recForm.expiryDate || undefined }, 'Compliance record saved (pending verification).');
                if (ok) setRecForm({ ...recForm, title: '', referenceNumber: '', issuingAuthority: '', issueDate: '', expiryDate: '' });
              }}
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5"
            >
              <div className="text-xs font-bold text-slate-900">Add Licence / GST / CEA / BMW / Calibration / Insurance</div>
              <div className="grid grid-cols-3 gap-2">
                <select value={recForm.branchId} onChange={(e) => setRecForm({ ...recForm, branchId: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded">
                  {branches.length > 0 ? branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode}</option>) : <option value={recForm.branchId}>{recForm.branchId}</option>}
                </select>
                <input required placeholder="State" value={recForm.stateCode} onChange={(e) => setRecForm({ ...recForm, stateCode: e.target.value.toUpperCase() })} className="px-2 py-1.5 text-xs font-mono border border-slate-200 rounded" />
                <select value={recForm.category} onChange={(e) => setRecForm({ ...recForm, category: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded">
                  {COMP_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <input required placeholder="Document Title" value={recForm.title} onChange={(e) => setRecForm({ ...recForm, title: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Licence / GSTIN / Policy No" value={recForm.referenceNumber} onChange={(e) => setRecForm({ ...recForm, referenceNumber: e.target.value })} className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded" />
                <input required placeholder="Issuing Authority" value={recForm.issuingAuthority} onChange={(e) => setRecForm({ ...recForm, issuingAuthority: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" value={recForm.issueDate} onChange={(e) => setRecForm({ ...recForm, issueDate: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <input type="date" value={recForm.expiryDate} onChange={(e) => setRecForm({ ...recForm, expiryDate: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              </div>
              <button type="submit" className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F766E] rounded cursor-pointer">Save Record</button>
            </form>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="text-xs font-bold text-slate-900">Branch Compliance Records ({compRecords.length})</div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2">Branch / State</th>
                    <th className="py-2 px-2">Category / Title</th>
                    <th className="py-2 px-2">Reference No</th>
                    <th className="py-2 px-2">Expiry</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2 text-right">Verify</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {compRecords.length === 0 ? (
                    <tr><td colSpan={6} className="py-6 text-center text-slate-500">No compliance records added yet.</td></tr>
                  ) : compRecords.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 px-2 font-mono">{r.branchId} ({r.stateCode})</td>
                      <td className="py-2 px-2"><div className="font-semibold">{r.title}</div><div className="text-slate-500">{r.category}</div></td>
                      <td className="py-2 px-2 font-mono">{r.referenceNumber}</td>
                      <td className="py-2 px-2 font-mono">{r.expiryDate || '—'}</td>
                      <td className="py-2 px-2"><span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[r.status] || ''}`}>{r.status}</span></td>
                      <td className="py-2 px-2 text-right">
                        {isQualityAdmin && !r.documentVerified ? (
                          <button type="button" onClick={() => void post(`/api/compliance/records/${r.id}/verify`, { documentVerified: true }, 'Compliance document verified.')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer">
                            <CheckCircle2 className="w-3 h-3" /> Verify
                          </button>
                        ) : (
                          <span className="text-emerald-700 font-semibold">{r.documentVerified ? 'VERIFIED' : 'Pending'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="text-xs font-bold text-slate-900">State-Specific Compliance Rules ({matrix.length})</div>
            <div className="flex flex-wrap gap-2">
              {matrix.map((m) => (
                <div key={m.id} className="text-[11px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded">
                  <strong className="font-mono">{m.stateCode} · {m.requirementCode}</strong> — {m.title} ({m.authority}, every {m.renewalMonths}m)
                </div>
              ))}
              {matrix.length === 0 && <div className="text-xs text-slate-500">No state matrix rules configured yet.</div>}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- NABL / QMS MODE ---------------- */}
      {mode === 'qms' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
            {(
              [
                { k: 'nabl', label: 'NABL Scope & CC Quality', icon: Award },
                { k: 'docs', label: 'Document Control & SOPs', icon: FileText },
                { k: 'qc', label: 'IQC / EQAS / Reagents', icon: FlaskConical },
                { k: 'audit', label: 'Competency & Audits', icon: ClipboardCheck },
                { k: 'capa', label: 'NC / CAPA / Risks / MRM', icon: AlertTriangle },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.k}
                  type="button"
                  onClick={() => setQmsSubTab(tab.k)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${qmsSubTab === tab.k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'}`}
                >
                  <Icon className="w-3.5 h-3.5" /> {tab.label}
                </button>
              );
            })}
          </div>

          {qmsSubTab === 'nabl' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="text-xs font-bold text-slate-900">NABL Accreditation Scope Tracking</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await post('/api/qms/nabl-scope', { ...scopeForm, validFrom: scopeForm.validFrom || undefined, validUntil: scopeForm.validUntil || undefined }, 'NABL scope record saved.');
                    if (ok) setScopeForm({ ...scopeForm, testCode: '', certificateNumber: '' });
                  }}
                  className="space-y-2"
                >
                  <div className="grid grid-cols-3 gap-2">
                    <select value={scopeForm.branchId} onChange={(e) => setScopeForm({ ...scopeForm, branchId: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded">
                      {branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode}</option>)}
                    </select>
                    <select value={scopeForm.scopeType} onChange={(e) => setScopeForm({ ...scopeForm, scopeType: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded">
                      <option value="TEST">Test</option>
                      <option value="DEPARTMENT">Department</option>
                      <option value="CENTRE">Centre</option>
                    </select>
                    <select value={scopeForm.status} onChange={(e) => setScopeForm({ ...scopeForm, status: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded">
                      <option value="PENDING">PENDING</option>
                      <option value="APPLIED">APPLIED</option>
                      <option value="ASSESSMENT">ASSESSMENT</option>
                      <option value="ACCREDITED">ACCREDITED (Cert Required)</option>
                      <option value="SUSPENDED">SUSPENDED</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input placeholder="Test Code (optional)" value={scopeForm.testCode} onChange={(e) => setScopeForm({ ...scopeForm, testCode: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                    <input required placeholder="Discipline Name" value={scopeForm.disciplineName} onChange={(e) => setScopeForm({ ...scopeForm, disciplineName: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                  </div>
                  <input placeholder="NABL Certificate No (mandatory for ACCREDITED)" value={scopeForm.certificateNumber} onChange={(e) => setScopeForm({ ...scopeForm, certificateNumber: e.target.value })} className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded" />
                  <div className="grid grid-cols-2 gap-2">
                    <input type="date" value={scopeForm.validFrom} onChange={(e) => setScopeForm({ ...scopeForm, validFrom: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                    <input type="date" value={scopeForm.validUntil} onChange={(e) => setScopeForm({ ...scopeForm, validUntil: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                  </div>
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={scopeForm.documentVerified} onChange={(e) => setScopeForm({ ...scopeForm, documentVerified: e.target.checked })} /> Supporting NABL certificate verified</label>
                  <button type="submit" disabled={!isQualityAdmin} className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded disabled:opacity-50 cursor-pointer">Save Scope Record</button>
                </form>
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  {nablScopes.map((s) => (
                    <div key={s.id} className="text-[11px] p-2 bg-slate-50 border border-slate-200 rounded flex justify-between gap-2">
                      <span><strong>{s.branchId}</strong> · {s.testCode || s.scopeType} ({s.disciplineName}) {s.certificateNumber ? `[${s.certificateNumber}]` : ''}</span>
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[s.status] || ''}`}>{s.status}</span>
                    </div>
                  ))}
                  {nablScopes.length === 0 && <div className="text-xs text-slate-500">No scope records yet.</div>}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="text-xs font-bold text-slate-900">Collection Centre Quality Monitoring</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await post('/api/qms/cc-quality', { ...ccForm, checklistScore: Number(ccForm.checklistScore), rejectionRatePct: Number(ccForm.rejectionRatePct) }, 'Collection centre quality audit saved.');
                  }}
                  className="space-y-2"
                >
                  <div className="grid grid-cols-3 gap-2">
                    <select value={ccForm.branchId} onChange={(e) => setCcForm({ ...ccForm, branchId: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded">
                      {branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode}</option>)}
                    </select>
                    <input type="date" value={ccForm.auditDate} onChange={(e) => setCcForm({ ...ccForm, auditDate: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                    <input type="number" min={0} max={100} placeholder="Score %" value={ccForm.checklistScore} onChange={(e) => setCcForm({ ...ccForm, checklistScore: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs">
                    <label className="flex items-center gap-1"><input type="checkbox" checked={ccForm.coldChainCompliant} onChange={(e) => setCcForm({ ...ccForm, coldChainCompliant: e.target.checked })} /> Cold-chain OK</label>
                    <label className="flex items-center gap-1"><input type="checkbox" checked={ccForm.phlebotomyHygieneOk} onChange={(e) => setCcForm({ ...ccForm, phlebotomyHygieneOk: e.target.checked })} /> Hygiene OK</label>
                    <label className="flex items-center gap-1"><input type="checkbox" checked={ccForm.bmwSegregationOk} onChange={(e) => setCcForm({ ...ccForm, bmwSegregationOk: e.target.checked })} /> BMW OK</label>
                  </div>
                  <button type="submit" disabled={!isQualityAdmin} className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0284C7] rounded disabled:opacity-50 cursor-pointer">Save CC Audit</button>
                </form>
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  {ccQuality.map((c) => (
                    <div key={c.id} className="text-[11px] p-2 bg-slate-50 border border-slate-200 rounded flex justify-between">
                      <span><strong>{c.branchId}</strong> · {c.auditDate} · Score {c.checklistScore}%</span>
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[c.status] || ''}`}>{c.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {qmsSubTab === 'docs' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await post('/api/qms/documents', { ...docForm, nextReviewDate: docForm.nextReviewDate || undefined }, 'QMS document draft created.');
                  if (ok) setDocForm({ ...docForm, title: '' });
                }}
                className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5"
              >
                <div className="text-xs font-bold">Create Document / SOP</div>
                <select value={docForm.docCategory} onChange={(e) => setDocForm({ ...docForm, docCategory: e.target.value })} className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded">
                  <option value="SOP">SOP</option>
                  <option value="QUALITY_MANUAL">Quality Manual</option>
                  <option value="WORK_INSTRUCTION">Work Instruction</option>
                  <option value="POLICY">Policy</option>
                  <option value="FORM">Controlled Form</option>
                </select>
                <input required placeholder="Document Title" value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded" />
                <div className="grid grid-cols-2 gap-2">
                  <input placeholder="Department" value={docForm.department} onChange={(e) => setDocForm({ ...docForm, department: e.target.value })} className="px-2 py-1.5 text-xs border border-slate-200 rounded" />
                  <input placeholder="Version" value={docForm.version} onChange={(e) => setDocForm({ ...docForm, version: e.target.value })} className="px-2 py-1.5 text-xs font-mono border border-slate-200 rounded" />
                </div>
                <input type="date" value={docForm.nextReviewDate} onChange={(e) => setDocForm({ ...docForm, nextReviewDate: e.target.value })} className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded" />
                <button type="submit" className="w-full py-2 text-xs font-semibold text-white bg-slate-900 rounded cursor-pointer">Save Draft</button>
              </form>
              <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-4 space-y-2">
                <div className="text-xs font-bold">Controlled Documents &amp; SOPs ({docs.length})</div>
                {docs.map((d) => (
                  <div key={d.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] flex justify-between items-center gap-2">
                    <span><strong className="font-mono">{d.documentCode}</strong> v{d.version} — {d.title} ({d.docCategory})</span>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[d.status] || ''}`}>{d.status}</span>
                      {isQualityAdmin && d.status !== 'APPROVED' && (
                        <button type="button" onClick={() => void post(`/api/qms/documents/${d.id}/status`, { status: 'APPROVED' }, 'Document approved.')} className="px-2 py-0.5 bg-emerald-600 text-white rounded font-semibold cursor-pointer">Approve</button>
                      )}
                    </div>
                  </div>
                ))}
                {docs.length === 0 && <div className="text-xs text-slate-500">No controlled documents yet.</div>}
              </div>
            </div>
          )}

          {qmsSubTab === 'qc' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="text-xs font-bold">IQC Run (Westgard 1-2s / 1-3s Evaluator)</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await post('/api/qms/iqc', { ...iqcForm, targetMean: Number(iqcForm.targetMean), targetSd: Number(iqcForm.targetSd), observedValue: Number(iqcForm.observedValue) }, 'IQC run logged.');
                  }}
                  className="grid grid-cols-2 gap-2 text-xs"
                >
                  <select value={iqcForm.branchId} onChange={(e) => setIqcForm({ ...iqcForm, branchId: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded">{branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode}</option>)}</select>
                  <input required placeholder="Analyzer Name" value={iqcForm.analyzerName} onChange={(e) => setIqcForm({ ...iqcForm, analyzerName: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <input required placeholder="Analyte" value={iqcForm.analyteName} onChange={(e) => setIqcForm({ ...iqcForm, analyteName: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <input required placeholder="Control Lot" value={iqcForm.controlLotNo} onChange={(e) => setIqcForm({ ...iqcForm, controlLotNo: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <input type="number" step="0.01" required placeholder="Mean" value={iqcForm.targetMean} onChange={(e) => setIqcForm({ ...iqcForm, targetMean: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <input type="number" step="0.01" required placeholder="SD" value={iqcForm.targetSd} onChange={(e) => setIqcForm({ ...iqcForm, targetSd: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <input type="number" step="0.01" required placeholder="Observed Value" value={iqcForm.observedValue} onChange={(e) => setIqcForm({ ...iqcForm, observedValue: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <button type="submit" className="bg-slate-900 text-white rounded font-semibold cursor-pointer">Log IQC</button>
                </form>
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {iqcRuns.map((r) => (
                    <div key={r.id} className="p-2 bg-slate-50 border border-slate-200 rounded text-[11px] flex justify-between">
                      <span>{r.analyteName} ({r.observedValue}) · Z={r.zScore} [{r.westgardFlag}]</span>
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[r.status] || ''}`}>{r.status}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="text-xs font-bold">EQAS / Proficiency Testing</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await post('/api/qms/eqas', { ...eqasForm, zScore: Number(eqasForm.zScore) }, 'EQAS cycle recorded.');
                  }}
                  className="grid grid-cols-2 gap-2 text-xs"
                >
                  <select value={eqasForm.branchId} onChange={(e) => setEqasForm({ ...eqasForm, branchId: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded">{branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode}</option>)}</select>
                  <input required placeholder="Provider" value={eqasForm.providerName} onChange={(e) => setEqasForm({ ...eqasForm, providerName: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <input required placeholder="Cycle Code" value={eqasForm.cycleCode} onChange={(e) => setEqasForm({ ...eqasForm, cycleCode: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <input required placeholder="Submitted Value" value={eqasForm.submittedValue} onChange={(e) => setEqasForm({ ...eqasForm, submittedValue: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <input type="number" step="0.01" required placeholder="Z-Score" value={eqasForm.zScore} onChange={(e) => setEqasForm({ ...eqasForm, zScore: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  <button type="submit" className="bg-[#0284C7] text-white rounded font-semibold cursor-pointer">Save EQAS</button>
                </form>
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {eqasCycles.map((c) => (
                    <div key={c.id} className="p-2 bg-slate-50 border border-slate-200 rounded text-[11px] flex justify-between">
                      <span>{c.providerName} · {c.cycleCode} · Z={c.zScore}</span>
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[c.outcome] || ''}`}>{c.outcome}</span>
                    </div>
                  ))}
                  {equipReagents.length > 0 && <div className="pt-2 text-[10px] text-slate-500">Maintenance / Reagent Lots logged: {equipReagents.length}</div>}
                </div>
              </div>
            </div>
          )}

          {qmsSubTab === 'audit' && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="text-xs font-bold">Staff Competency &amp; Internal Audits ({compAudits.length})</div>
              {compAudits.map((a) => (
                <div key={a.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] flex justify-between">
                  <span><strong>{a.recordType}</strong> — {a.titleOrStaffName} ({a.clauseOrSkillArea}) by {a.assessorOrAuditor}</span>
                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[a.outcome] || ''}`}>{a.outcome}</span>
                </div>
              ))}
              {compAudits.length === 0 && <div className="text-xs text-slate-500">No competency assessments or internal audits recorded yet.</div>}
            </div>
          )}

          {qmsSubTab === 'capa' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="text-xs font-bold">Nonconformity &amp; CAPA ({ncCapa.length})</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await post('/api/qms/nc-capa', ncForm, 'NC/CAPA raised.');
                    if (ok) setNcForm({ ...ncForm, description: '', ownerName: '' });
                  }}
                  className="space-y-2 text-xs"
                >
                  <div className="grid grid-cols-3 gap-2">
                    <select value={ncForm.branchId} onChange={(e) => setNcForm({ ...ncForm, branchId: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded">{branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode}</option>)}</select>
                    <select value={ncForm.severity} onChange={(e) => setNcForm({ ...ncForm, severity: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded"><option value="MINOR">MINOR</option><option value="MAJOR">MAJOR</option><option value="CRITICAL">CRITICAL</option></select>
                    <input required placeholder="Owner Name" value={ncForm.ownerName} onChange={(e) => setNcForm({ ...ncForm, ownerName: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  </div>
                  <input required placeholder="Nonconformity description" value={ncForm.description} onChange={(e) => setNcForm({ ...ncForm, description: e.target.value })} className="w-full px-2 py-1.5 border border-slate-200 rounded" />
                  <button type="submit" className="px-3 py-1.5 bg-slate-900 text-white rounded font-semibold cursor-pointer">Raise NC</button>
                </form>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {ncCapa.map((n) => (
                    <div key={n.id} className="p-2 bg-slate-50 border border-slate-200 rounded text-[11px] flex justify-between gap-2">
                      <span><strong className="font-mono">{n.ncCode}</strong> — {n.description}</span>
                      <div className="flex gap-1 items-center">
                        <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[n.severity] || ''}`}>{n.severity}</span>
                        {isQualityAdmin && n.status !== 'CLOSED' && (
                          <button type="button" onClick={() => void post(`/api/qms/nc-capa/${n.id}/update`, { status: 'CLOSED', effectivenessVerified: true }, 'CAPA closed & verified.')} className="px-1.5 py-0.5 bg-emerald-600 text-white rounded font-semibold cursor-pointer">Close</button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="text-xs font-bold">Risk Register, Management Review &amp; Complaints ({rmc.length})</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await post('/api/qms/rmc', { ...rmcForm, likelihood: Number(rmcForm.likelihood), impact: Number(rmcForm.impact) }, 'Register item saved.');
                    if (ok) setRmcForm({ ...rmcForm, title: '', description: '', ownerName: '' });
                  }}
                  className="space-y-2 text-xs"
                >
                  <div className="grid grid-cols-3 gap-2">
                    <select value={rmcForm.recordType} onChange={(e) => setRmcForm({ ...rmcForm, recordType: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded"><option value="RISK">Risk</option><option value="MRM">MRM</option><option value="COMPLAINT">Complaint</option></select>
                    <input type="number" min={1} max={5} placeholder="L (1-5)" value={rmcForm.likelihood} onChange={(e) => setRmcForm({ ...rmcForm, likelihood: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                    <input type="number" min={1} max={5} placeholder="I (1-5)" value={rmcForm.impact} onChange={(e) => setRmcForm({ ...rmcForm, impact: e.target.value })} className="px-2 py-1.5 border border-slate-200 rounded" />
                  </div>
                  <input required placeholder="Title" value={rmcForm.title} onChange={(e) => setRmcForm({ ...rmcForm, title: e.target.value })} className="w-full px-2 py-1.5 border border-slate-200 rounded" />
                  <input required placeholder="Details / Agenda" value={rmcForm.description} onChange={(e) => setRmcForm({ ...rmcForm, description: e.target.value })} className="w-full px-2 py-1.5 border border-slate-200 rounded" />
                  <input required placeholder="Owner Name" value={rmcForm.ownerName} onChange={(e) => setRmcForm({ ...rmcForm, ownerName: e.target.value })} className="w-full px-2 py-1.5 border border-slate-200 rounded" />
                  <button type="submit" className="px-3 py-1.5 bg-[#0284C7] text-white rounded font-semibold cursor-pointer">Add Entry</button>
                </form>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {rmc.map((r) => (
                    <div key={r.id} className="p-2 bg-slate-50 border border-slate-200 rounded text-[11px] flex justify-between">
                      <span><strong className="font-mono">{r.recordCode}</strong> ({r.recordType}) — {r.title} {r.riskScore ? `[Score ${r.riskScore}]` : ''}</span>
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${BADGE[r.severityOrLevel] || ''}`}>{r.severityOrLevel}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
