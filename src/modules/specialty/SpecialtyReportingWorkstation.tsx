import React, { useState } from 'react';
import {
  Microscope,
  ShieldCheck,
  AlertTriangle,
  FileSignature,
  Eye,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { canAccessBranch, canSignOffReport } from '../../lib/permissions';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PrintableReportPdf } from '../../components/common/PrintableReportPdf';
import type { LabResult, SpecialtyDeck } from '../../types/domain';

const SPECIALTY_TABS: Array<{ key: SpecialtyDeck | 'ALL'; label: string }> = [
  { key: 'ALL', label: 'All Decks' },
  { key: 'HEMATOLOGY', label: 'CBC & GBP Smear' },
  { key: 'CLINICAL_PATHOLOGY', label: 'Clinical Path (Urine/CSF/Fluids)' },
  { key: 'CYTOPATHOLOGY', label: 'Cytopathology (FNAC/Pap)' },
  { key: 'HISTOPATHOLOGY', label: 'Histopathology & IHC' },
  { key: 'MICROBIOLOGY', label: 'Microbiology & AST' },
  { key: 'BIOCHEMISTRY', label: 'Biochemistry & Immuno' },
];

export function SpecialtyReportingWorkstation() {
  const {
    currentUser,
    results,
    trfs,
    branches,
    criticalAlerts,
    upsertLabResult,
    acknowledgeCriticalAlert,
  } = useAppState();

  const [deckFilter, setDeckFilter] = useState<SpecialtyDeck | 'ALL'>('ALL');
  const [selectedId, setSelectedId] = useState<string>(results[0]?.id || '');
  const [amendReason, setAmendReason] = useState('');
  const [secondOpinionNote, setSecondOpinionNote] = useState('');
  const [impressionDraft, setImpressionDraft] = useState('');
  const [microscopyDraft, setMicroscopyDraft] = useState('');
  const [showPdf, setShowPdf] = useState(false);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const visibleResults = results.filter((r) => {
    const allowed =
      canAccessBranch(currentUser, r.performingLabId) ||
      canAccessBranch(currentUser, r.branchId) ||
      (currentUser?.role === 'CONSULTING_PATHOLOGIST' && r.status === 'SECOND_OPINION');
    if (!allowed) return false;
    if (deckFilter !== 'ALL' && r.specialtyDeck !== deckFilter) return false;
    return true;
  });

  const activeResult: LabResult | undefined =
    visibleResults.find((r) => r.id === selectedId) || visibleResults[0];
  const linkedTrf = activeResult ? trfs.find((t) => t.id === activeResult.trfId) : undefined;
  const isQualifiedSigner = canSignOffReport(currentUser);

  const handleSelect = (r: LabResult) => {
    setSelectedId(r.id);
    setImpressionDraft(r.summaryImpression);
    setMicroscopyDraft(r.microscopyNotes || '');
    setActionBanner(null);
    setShowPdf(false);
  };

  const handleSaveTechDraft = async () => {
    if (!activeResult) return;
    await upsertLabResult(
      {
        ...activeResult,
        summaryImpression: impressionDraft || activeResult.summaryImpression,
        microscopyNotes: microscopyDraft || activeResult.microscopyNotes,
        status: 'TECH_SUBMITTED',
        updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      'RESULT_TECH_SUBMITTED',
      `Technician draft updated for ${activeResult.orderNumber} (${activeResult.testCode}).`,
    );
    setActionBanner('Worksheet saved and queued for Pathologist review.');
  };

  const handleRequestSecondOpinion = async () => {
    if (!activeResult) return;
    await upsertLabResult(
      {
        ...activeResult,
        status: 'SECOND_OPINION',
        secondOpinionRequestedFrom: 'Dr. Kavitha Subramanian, MD (Consulting Pathologist)',
        secondOpinionNote: secondOpinionNote || 'Morphology / IHC correlation requested.',
        updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      'SECOND_OPINION_REQUESTED',
      `Referred ${activeResult.orderNumber} (${activeResult.testCode}) for Consulting Pathologist opinion.`,
    );
    setActionBanner('Case routed to Consulting Pathologist for second opinion.');
  };

  const handleVerifySignOff = async () => {
    if (!activeResult || !isQualifiedSigner) return;
    await upsertLabResult(
      {
        ...activeResult,
        summaryImpression: impressionDraft || activeResult.summaryImpression,
        microscopyNotes: microscopyDraft || activeResult.microscopyNotes,
        status: 'VERIFIED',
        verifiedByPathologistName: currentUser?.displayName || 'Authorized Pathologist',
        verifiedByCouncilRegNo: currentUser?.councilRegNo || 'NMC-VERIFIED',
        updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      'REPORT_DIGITALLY_SIGNED',
      `Digitally signed ${activeResult.orderNumber} (${activeResult.testCode}) under Reg ${currentUser?.councilRegNo}.`,
    );
    setActionBanner(
      `Digitally signed by ${currentUser?.displayName} (${currentUser?.councilRegNo}).`,
    );
  };

  const handleAmendReport = async () => {
    if (!activeResult || !isQualifiedSigner || !amendReason.trim()) return;
    await upsertLabResult(
      {
        ...activeResult,
        summaryImpression: impressionDraft || activeResult.summaryImpression,
        status: 'AMENDED',
        amendmentReason: amendReason.trim(),
        version: activeResult.version + 1,
        verifiedByPathologistName: currentUser?.displayName || 'Authorized Pathologist',
        verifiedByCouncilRegNo: currentUser?.councilRegNo || 'NMC-VERIFIED',
        updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      'REPORT_AMENDED',
      `Amended report v${activeResult.version + 1} for ${activeResult.orderNumber}: ${amendReason.trim()}`,
    );
    setAmendReason('');
    setActionBanner(`Issued Amended Report v${activeResult.version + 1}.`);
  };

  return (
    <div className="space-y-6">
      {/* Unacknowledged Critical Alerts Banner */}
      {criticalAlerts.some((a) => !a.acknowledged) && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg p-4 space-y-2">
          <div className="text-xs font-bold text-rose-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#DC2626]" />
            <span>Active Critical / Panic Value Escalations</span>
          </div>
          {criticalAlerts
            .filter((a) => !a.acknowledged)
            .map((al) => (
              <div
                key={al.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-900 bg-white border border-rose-200 rounded p-3"
              >
                <div>
                  <span className="font-mono font-bold">{al.orderNumber}</span> · {al.patientName} ·{' '}
                  <span className="font-semibold">
                    {al.parameter}: {al.observedValue}
                  </span>{' '}
                  · Notify: {al.notifiedTo}
                </div>
                <button
                  type="button"
                  onClick={() => void acknowledgeCriticalAlert(al.id)}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-rose-700 rounded cursor-pointer whitespace-nowrap shrink-0"
                >
                  Log Clinician Call &amp; Acknowledge
                </button>
              </div>
            ))}
        </div>
      )}

      {/* Specialty Deck Selector */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
        {SPECIALTY_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setDeckFilter(t.key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              deckFilter === t.key
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Case Queue */}
        <div className="lg:col-span-4 space-y-2.5">
          {visibleResults.map((r) => {
            const active = r.id === activeResult?.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => handleSelect(r)}
                className={`w-full text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-50/70 border-[#0284C7]'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-slate-900">{r.orderNumber}</span>
                  <StatusBadge status={r.status} />
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-1">{r.testName}</div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {r.specialtyDeck.replace(/_/g, ' ')} · {r.performingLabId} ·{' '}
                  {r.isNablAccreditedForTest ? 'NABL Scope' : 'Non-NABL'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Reporting Deck & Clinical Context */}
        <div className="lg:col-span-8 space-y-5">
          {activeResult ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <Microscope className="w-4 h-4 text-[#0284C7]" />
                    <span className="font-mono font-semibold">{activeResult.orderNumber}</span>
                    <span>·</span>
                    <span>{activeResult.specialtyDeck.replace(/_/g, ' ')}</span>
                    <span>·</span>
                    <span>v{activeResult.version}</span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 mt-1">
                    {activeResult.testName}
                  </h2>
                  <div className="text-xs text-slate-600 mt-1">
                    Performing Lab: {activeResult.performingLabName} ·{' '}
                    {activeResult.isNablAccreditedForTest ? (
                      <span className="text-[#0F766E] font-semibold">
                        NABL Accredited ({activeResult.nablCertNo})
                      </span>
                    ) : (
                      <span className="text-slate-600 font-medium">Non-NABL Assay Scope</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPdf((s) => !s)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showPdf ? 'Hide PDF View' : 'Preview PDF'}</span>
                </button>
              </div>

              {/* Linked Clinical History, Rx & Prior Reports */}
              {linkedTrf && (
                <div className="bg-slate-50 border border-slate-200 rounded p-4 text-xs space-y-1.5">
                  <div className="font-semibold text-slate-900">
                    Patient: {linkedTrf.patientName} ({linkedTrf.patientAge}Y /{' '}
                    {linkedTrf.patientGender}) · Ordering Doctor: {linkedTrf.doctorName || 'Walk-in'}
                  </div>
                  <div className="text-slate-700">
                    <span className="font-semibold">Clinical History:</span>{' '}
                    {linkedTrf.clinicalHistory || 'None recorded'}
                  </div>
                  <div className="flex flex-wrap gap-4 text-slate-600 pt-1">
                    <span>Rx Attachment: {linkedTrf.prescriptionFileName || 'Not attached'}</span>
                    <span>Prior Report: {linkedTrf.priorReportRef || 'None'}</span>
                    {activeResult.wsiSlideUrl && (
                      <span className="inline-flex items-center gap-1 text-[#0284C7] font-medium">
                        <ExternalLink className="w-3 h-3" />
                        WSI Slide Linked ({activeResult.wsiSlideUrl})
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Parameter Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600">
                      <th className="py-2 pr-4 font-semibold">Parameter</th>
                      <th className="py-2 pr-4 font-semibold text-right">Value</th>
                      <th className="py-2 pr-4 font-semibold">Unit</th>
                      <th className="py-2 pr-4 font-semibold">Reference Interval</th>
                      <th className="py-2 font-semibold">Flag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeResult.parameters.map((p) => (
                      <tr key={p.code}>
                        <td className="py-2 pr-4 font-medium text-slate-900">{p.label}</td>
                        <td className="py-2 pr-4 text-right font-mono font-bold tabular-nums">
                          {p.value}
                        </td>
                        <td className="py-2 pr-4 font-mono text-slate-600">{p.unit}</td>
                        <td className="py-2 pr-4 text-slate-600 tabular-nums">{p.refRange}</td>
                        <td className="py-2">
                          <StatusBadge status={p.flag} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Specialty Worksheet Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded p-4">
                {Object.entries(activeResult.worksheetFields).map(([k, v]) => (
                  <div key={k}>
                    <div className="text-slate-500 capitalize">{k.replace(/([A-Z])/g, ' $1')}</div>
                    <div className="font-medium text-slate-900 mt-0.5">{v}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Microscopy / Morphology Notes
                  </label>
                  <textarea
                    rows={2}
                    value={microscopyDraft || activeResult.microscopyNotes || ''}
                    onChange={(e) => setMicroscopyDraft(e.target.value)}
                    className="w-full p-2.5 border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Final Clinical Impression (Human Pathologist Approval Required)
                  </label>
                  <textarea
                    rows={2}
                    value={impressionDraft || activeResult.summaryImpression}
                    onChange={(e) => setImpressionDraft(e.target.value)}
                    className="w-full p-2.5 border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              {/* Action Controls */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveTechDraft()}
                    className="px-3.5 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md cursor-pointer"
                  >
                    Save Tech Worksheet
                  </button>

                  {isQualifiedSigner ? (
                    <button
                      type="button"
                      onClick={() => void handleVerifySignOff()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-md cursor-pointer"
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      <span>Verify &amp; Digitally Sign ({currentUser?.councilRegNo})</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-amber-700 font-medium inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Final diagnosis &amp; signature locked to qualified Pathologists only.
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={secondOpinionNote}
                      onChange={(e) => setSecondOpinionNote(e.target.value)}
                      placeholder="Second opinion clinical query..."
                      className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRequestSecondOpinion()}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer whitespace-nowrap"
                    >
                      2nd Opinion
                    </button>
                  </div>

                  {isQualifiedSigner && activeResult.status === 'VERIFIED' && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={amendReason}
                        onChange={(e) => setAmendReason(e.target.value)}
                        placeholder="Mandatory amendment reason..."
                        className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAmendReport()}
                        className="px-3 py-1.5 text-xs font-medium bg-amber-600 text-white rounded-md cursor-pointer whitespace-nowrap"
                      >
                        Issue Amended
                      </button>
                    </div>
                  )}
                </div>

                {actionBanner && (
                  <div className="p-2.5 rounded border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{actionBanner}</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-500">
              No cases assigned in your current branch or specialty filter.
            </div>
          )}

          {showPdf && activeResult && linkedTrf && (
            <PrintableReportPdf
              trf={linkedTrf}
              results={results.filter((r) => r.trfId === linkedTrf.id)}
              collectionBranch={branches.find((b) => b.id === linkedTrf.branchId)}
              onClose={() => setShowPdf(false)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
