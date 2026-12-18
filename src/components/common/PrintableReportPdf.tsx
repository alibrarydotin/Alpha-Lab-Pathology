import React from 'react';
import { Printer, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { Branch, LabResult, TrfOrder } from '../../types/domain';

interface PrintableReportPdfProps {
  trf: TrfOrder;
  results: LabResult[];
  collectionBranch?: Branch;
  onClose?: () => void;
}

export function PrintableReportPdf({
  trf,
  results,
  collectionBranch,
  onClose,
}: PrintableReportPdfProps) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-6 md:p-8 max-w-4xl mx-auto">
      <div className="no-print flex items-center justify-between gap-4 pb-4 mb-6 border-b border-slate-200">
        <div className="text-xs text-slate-600">
          Verified Diagnostic Report View · Performing-lab NABL scope validated per assay
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / Save PDF</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {/* Report Header */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-5 border-b-2 border-slate-900">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            ALPHA LAB PATHOLOGY
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Diagnostic Laboratory Network · India · Central Quality Governance (ISO 15189:2022)
          </p>
          {collectionBranch && (
            <p className="text-xs text-slate-600 mt-1">
              Collection Origin: {collectionBranch.name} ({collectionBranch.branchCode}) ·{' '}
              {collectionBranch.city}, {collectionBranch.stateCode}
            </p>
          )}
        </div>
        <div className="text-left md:text-right font-mono text-xs text-slate-700 tabular-nums space-y-0.5">
          <div>Order / TRF: {trf.orderNumber}</div>
          <div>UHID: {trf.uhid}</div>
          <div>Registered: {trf.createdAt}</div>
        </div>
      </div>

      {/* Patient & Clinical Context Block */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 py-4 border-b border-slate-200 text-xs">
        <div>
          <div className="text-slate-500">Patient Name</div>
          <div className="font-semibold text-slate-900 mt-0.5">{trf.patientName}</div>
        </div>
        <div>
          <div className="text-slate-500">Age / Gender</div>
          <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
            {trf.patientAge} Yrs / {trf.patientGender}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Ordering Clinician</div>
          <div className="font-semibold text-slate-900 mt-0.5">
            {trf.doctorName || 'Self / Walk-in'}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Billing / Release Status</div>
          <div className="font-semibold text-slate-900 mt-0.5">{trf.billingStatus.replace(/_/g, ' ')}</div>
        </div>
      </div>

      {trf.clinicalHistory && (
        <div className="py-3 border-b border-slate-200 text-xs text-slate-700">
          <span className="font-semibold text-slate-900">Clinical History: </span>
          {trf.clinicalHistory}
        </div>
      )}

      {/* Results Grouped Per Test with Explicit Performing Lab Attribution */}
      <div className="divide-y divide-slate-200">
        {results.map((res) => (
          <div key={res.id} className="py-5 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {res.testName}{' '}
                  <span className="font-mono text-xs font-normal text-slate-500">
                    ({res.testCode})
                  </span>
                </h3>
                <div className="text-xs text-slate-600 mt-0.5">
                  Method: {res.methodName} · Version v{res.version} ({res.status.replace(/_/g, ' ')})
                </div>
              </div>
              <div className="text-xs">
                {res.isNablAccreditedForTest ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#0F766E]">
                    <ShieldCheck className="w-4 h-4" />
                    <span>NABL Accredited Assay · Cert {res.nablCertNo}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    <span>Non-NABL Scope / Specialized Assay</span>
                  </span>
                )}
              </div>
            </div>

            {/* Performing Laboratory Attribution Box */}
            <div className="bg-slate-50 border border-slate-200 rounded px-3 py-2 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">Performing Laboratory: </span>
              {res.performingLabName} — {res.performingLabAddress}
            </div>

            {/* Parameter Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-600">
                    <th className="py-2 pr-4 font-semibold">Parameter</th>
                    <th className="py-2 pr-4 font-semibold text-right">Observed Value</th>
                    <th className="py-2 pr-4 font-semibold">Unit</th>
                    <th className="py-2 pr-4 font-semibold">Reference Interval</th>
                    <th className="py-2 font-semibold">Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {res.parameters.map((p) => (
                    <tr key={p.code}>
                      <td className="py-2 pr-4 font-medium text-slate-900">{p.label}</td>
                      <td
                        className={`py-2 pr-4 text-right font-mono tabular-nums font-semibold ${
                          p.flag === 'CRITICAL'
                            ? 'text-[#DC2626]'
                            : p.flag === 'HIGH' || p.flag === 'LOW'
                              ? 'text-[#D97706]'
                              : 'text-slate-900'
                        }`}
                      >
                        {p.value}
                      </td>
                      <td className="py-2 pr-4 font-mono text-slate-600">{p.unit}</td>
                      <td className="py-2 pr-4 text-slate-600 tabular-nums">{p.refRange}</td>
                      <td className="py-2 font-mono text-[11px] font-semibold">
                        {p.flag === 'NORMAL' ? 'Normal' : p.flag}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {res.microscopyNotes && (
              <div className="text-xs text-slate-700">
                <span className="font-semibold text-slate-900">Microscopy / Morphology: </span>
                {res.microscopyNotes}
              </div>
            )}

            <div className="text-xs text-slate-800">
              <span className="font-semibold text-slate-900">Pathologist Impression: </span>
              {res.summaryImpression}
            </div>

            {res.amendmentReason && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">
                Amendment Note: {res.amendmentReason}
              </div>
            )}

            {/* Sign-off Block */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs text-slate-600">
              <div>Processed by: {res.techName}</div>
              <div className="sm:text-right">
                {res.verifiedByPathologistName ? (
                  <div>
                    <div className="font-semibold text-slate-900">
                      Digitally Verified: {res.verifiedByPathologistName}
                    </div>
                    <div className="font-mono text-[11px]">
                      Medical Council Reg: {res.verifiedByCouncilRegNo} · {res.updatedAt}
                    </div>
                  </div>
                ) : (
                  <div className="text-amber-700 font-medium">
                    Pending Authorized Pathologist Sign-Off (Provisional)
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="pt-4 mt-4 border-t border-slate-200 text-[11px] text-slate-500">
        Disclaimer: Laboratory results require clinical correlation by the ordering physician.
        Accreditation status applies strictly to the performing laboratory and test scope stated above.
      </div>
    </div>
  );
}
