import React, { useState } from 'react';
import { QrCode, FileText, ShieldCheck, Building, CheckCircle2, Lock } from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { evaluateReportReleaseGate } from '../../lib/validation';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PrintableReportPdf } from '../../components/common/PrintableReportPdf';
import type { FranchiseRecord } from '../../types/domain';

export function PatientSelfServicePortal() {
  const { trfs, results, invoices, criticalAlerts, branches, recordAuditEvent, currentUser } =
    useAppState();
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const [dpdpActionMsg, setDpdpActionMsg] = useState<string | null>(null);

  const handleDpdpRequest = async (actionType: 'DATA_ACCESS_EXPORT' | 'RETENTION_ERASURE_REVIEW') => {
    await recordAuditEvent({
      actorName: currentUser?.displayName || 'Patient',
      actorRole: 'PATIENT',
      branchId: currentUser?.primaryBranchId || 'LAB-DEL-01',
      entityType: 'DpdpConsent',
      entityId: currentUser?.uid || 'PATIENT',
      action: actionType,
      summary: `Patient initiated DPDP Act 2023 ${actionType} request.`,
    });
    setDpdpActionMsg(
      actionType === 'DATA_ACCESS_EXPORT'
        ? 'DPDP access log & data summary request logged for Compliance review.'
        : 'DPDP erasure/anonymization request submitted (statutory medical retention periods apply).',
    );
  };

  const activeTrf = selectedOrder ? trfs.find((t) => t.orderNumber === selectedOrder) : undefined;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Patient Portal — Orders, Reports &amp; DPDP Privacy Rights
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Download verified diagnostic reports, review performing lab details, and manage your
            DPDP Act 2023 data consents.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleDpdpRequest('DATA_ACCESS_EXPORT')}
            className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded cursor-pointer"
          >
            Request DPDP Access Log
          </button>
          <button
            type="button"
            onClick={() => void handleDpdpRequest('RETENTION_ERASURE_REVIEW')}
            className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded cursor-pointer"
          >
            Request Erasure Review
          </button>
        </div>
      </div>

      {dpdpActionMsg && (
        <div className="p-3 rounded border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
          {dpdpActionMsg}
        </div>
      )}

      <div className="space-y-3">
        {trfs.map((t) => {
          const inv = invoices.find((i) => i.trfId === t.id);
          const hasCrit = criticalAlerts.some((a) => a.trfId === t.id && !a.acknowledged);
          const gate = inv
            ? evaluateReportReleaseGate(inv, hasCrit)
            : { canReleaseReport: false, reason: 'Invoice pending', requiresAccountsApproval: true };
          const trfResults = results.filter((r) => r.trfId === t.id);

          return (
            <div
              key={t.id}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-bold text-slate-900">{t.orderNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>{t.patientName}</span>
                  <span aria-hidden="true">·</span>
                  <StatusBadge status={t.status} />
                </div>
                <div className="text-xs text-slate-600">
                  Tests: {t.testCodes.join(', ')} · Registered: {t.createdAt}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {gate.canReleaseReport && trfResults.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(t.orderNumber)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-md cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Open Verified Report</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-amber-800">
                    <Lock className="w-3.5 h-3.5" />
                    <span>{trfResults.length === 0 ? 'Processing' : 'Balance / Verification Hold'}</span>
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {activeTrf && (
        <PrintableReportPdf
          trf={activeTrf}
          results={results.filter((r) => r.trfId === activeTrf.id)}
          collectionBranch={branches.find((b) => b.id === activeTrf.branchId)}
          onClose={() => setSelectedOrder(null)}
        />
      )}
    </div>
  );
}

export function DoctorCrmPortal() {
  const { doctors, trfs, results, branches } = useAppState();
  const [selectedDoctorId, setSelectedDoctorId] = useState(doctors[0]?.id || 'DOC-01');
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const activeDoc = doctors.find((d) => d.id === selectedDoctorId) || doctors[0];
  const activeTrf = selectedOrder ? trfs.find((t) => t.orderNumber === selectedOrder) : undefined;

  return (
    <div className="space-y-6">
      {/* Ethical Guardrail Banner */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-700 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
        <div>
          <strong className="text-slate-900">Ethical Clinical Governance:</strong> Alpha Lab
          Pathology strictly prohibits doctor referral commissions, gifts, or referral-linked
          incentives. This portal delivers verified diagnostic reports, QR-TRF convenience,
          turnaround analytics, and educational CME updates only.
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Verified Clinic Profile</h2>
            <select
              value={selectedDoctorId}
              onChange={(e) => setSelectedDoctorId(e.target.value)}
              className="px-2.5 py-1 text-xs border border-slate-200 rounded"
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {activeDoc && (
            <div className="space-y-3 text-xs">
              <div>
                <div className="font-bold text-sm text-slate-900">{activeDoc.name}</div>
                <div className="text-slate-600">{activeDoc.qualification}</div>
                <div className="font-mono text-[#0284C7] mt-0.5">
                  NMC / State Council Reg: {activeDoc.nmcRegNo} (Verified)
                </div>
              </div>
              <div className="text-slate-700">
                Clinic: {activeDoc.clinicName}, {activeDoc.city}, {activeDoc.stateCode}
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 tabular-nums">
                <div>
                  <div className="text-slate-500">Monthly TRFs</div>
                  <div className="font-mono font-bold text-sm text-slate-900">
                    {activeDoc.monthlyOrdersCount}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Median TAT</div>
                  <div className="font-mono font-bold text-sm text-slate-900">
                    {activeDoc.avgTatHours}h
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">CME Credits</div>
                  <div className="font-mono font-bold text-sm text-[#0F766E]">
                    {activeDoc.cmeCreditsEarned}
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 text-[#0284C7]" />
                    <span>Clinic QR-TRF Token</span>
                  </div>
                  <div className="font-mono text-xs text-slate-600 mt-0.5">
                    {activeDoc.qrTrfToken}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                >
                  Print Monthly Service Statement
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900">Ordered Patient Results &amp; TAT</h3>
          <div className="divide-y divide-slate-100">
            {trfs.map((t) => (
              <div key={t.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-mono font-semibold text-slate-900">
                    {t.orderNumber} · {t.patientName}
                  </div>
                  <div className="text-slate-600">
                    Assays: {t.testCodes.join(', ')} · Doctor: {t.doctorName || 'Walk-in'}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <StatusBadge status={t.status} />
                  {results.some((r) => r.trfId === t.id) && (
                    <button
                      type="button"
                      onClick={() => setSelectedOrder(t.orderNumber)}
                      className="px-2.5 py-1 text-xs font-semibold text-[#0284C7] hover:underline cursor-pointer"
                    >
                      Inspect Report
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {activeTrf && (
        <PrintableReportPdf
          trf={activeTrf}
          results={results.filter((r) => r.trfId === activeTrf.id)}
          collectionBranch={branches.find((b) => b.id === activeTrf.branchId)}
          onClose={() => setSelectedOrder(null)}
        />
      )}
    </div>
  );
}

export function FranchiseManagementPortal() {
  const { franchises, currentUser, updateFranchiseRecord } = useAppState();
  const canManage =
    currentUser?.role === 'SUPER_ADMIN' ||
    currentUser?.role === 'CENTRAL_ADMIN' ||
    currentUser?.role === 'COMPLIANCE';

  const transitionFranchise = async (
    f: FranchiseRecord,
    nextStatus: FranchiseRecord['status'],
    code?: string,
  ) => {
    await updateFranchiseRecord({
      ...f,
      status: nextStatus,
      allocatedBranchCode: code || f.allocatedBranchCode,
      complianceVerified: nextStatus === 'APPROVED' ? true : f.complianceVerified,
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Building className="w-4 h-4 text-[#0284C7]" />
          <span>Franchise Lifecycle, Inspections, Agreements &amp; Centre Governance</span>
        </h2>
        <p className="text-xs text-slate-600 mt-1">
          Tracks site inspection scores, statutory licence vault verification, centre code
          allocation, branch operational volume, renewal alerts, and suspension/closure controls.
        </p>
      </div>

      <div className="space-y-3">
        {franchises.map((f) => (
          <div key={f.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-bold text-slate-900">
                    {f.allocatedBranchCode || f.id}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {f.city}, {f.stateCode}
                  </span>
                  <span aria-hidden="true">·</span>
                  <StatusBadge status={f.status} />
                </div>
                <div className="text-sm font-bold text-slate-900 mt-1">{f.applicantName}</div>
                <div className="text-xs text-slate-600 mt-0.5">
                  {f.email} · {f.phone} · Inspection Score: {f.inspectionScore ?? 'Pending'}/100 ·
                  Compliance: {f.complianceVerified ? 'Verified' : 'Pending Verification'}
                </div>
              </div>

              {canManage && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {f.status !== 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() =>
                        void transitionFranchise(
                          f,
                          'APPROVED',
                          f.allocatedBranchCode || `ALP-${f.stateCode}-FR${f.id.slice(-2)}`,
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve &amp; Issue Code</span>
                    </button>
                  )}
                  {f.status === 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() => void transitionFranchise(f, 'SUSPENDED')}
                      className="px-3 py-1.5 text-xs font-medium bg-amber-100 hover:bg-amber-200 text-amber-900 rounded cursor-pointer"
                    >
                      Suspend
                    </button>
                  )}
                  {f.status !== 'CLOSED' && (
                    <button
                      type="button"
                      onClick={() => void transitionFranchise(f, 'CLOSED')}
                      className="px-3 py-1.5 text-xs font-medium bg-rose-50 hover:bg-rose-100 text-rose-800 rounded cursor-pointer"
                    >
                      Close
                    </button>
                  )}
                </div>
              )}
            </div>

            {f.monthlySampleCount !== undefined && (
              <div className="grid grid-cols-3 gap-4 pt-3 border-t border-slate-100 text-xs tabular-nums">
                <div>
                  <span className="text-slate-500">Monthly Sample Volume:</span>{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {f.monthlySampleCount}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Branch Gross Billing:</span>{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    ₹{(f.monthlyGrossInr || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Renewal Due:</span>{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {f.renewalDueDate || 'TBD'}
                  </span>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
