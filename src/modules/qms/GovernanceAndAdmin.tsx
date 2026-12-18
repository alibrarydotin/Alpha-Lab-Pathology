import React, { useState } from 'react';
import { ClipboardCheck, Scale, Users, ScrollText } from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { StatusBadge } from '../../components/common/StatusBadge';
import { NetworkAdminConsole } from '../admin/NetworkAdminConsole';
import type { QmsRecord } from '../../types/domain';

export function QmsAndComplianceConsole({
  mode,
}: {
  mode: 'qms' | 'compliance';
}) {
  const { qmsRecords, branches, addQmsRecord, currentUser } = useAppState();
  const [filterType, setFilterType] = useState<string>(
    mode === 'compliance' ? 'LEGAL_COMPLIANCE' : 'ALL',
  );
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [recordType, setRecordType] = useState<QmsRecord['recordType']>(
    mode === 'compliance' ? 'LEGAL_COMPLIANCE' : 'CAPA',
  );
  const [status, setStatus] = useState<QmsRecord['status']>('NOMINAL');
  const [dueDate, setDueDate] = useState('2027-06-30');
  const [details, setDetails] = useState('');

  const filtered = qmsRecords.filter((r) => {
    if (mode === 'compliance') return r.recordType === 'LEGAL_COMPLIANCE';
    if (filterType === 'ALL') return true;
    return r.recordType === filterType;
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !code.trim()) return;
    await addQmsRecord({
      id: `QMS-${Date.now()}`,
      recordType,
      branchId: currentUser?.primaryBranchId || 'LAB-DEL-01',
      code: code.trim().toUpperCase(),
      title: title.trim(),
      status,
      dueDate,
      ownerName: currentUser?.displayName || 'Quality Officer',
      details: details.trim() || 'Verified under ISO 15189:2022 criteria.',
    });
    setTitle('');
    setCode('');
    setDetails('');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              {mode === 'compliance' ? (
                <Scale className="w-4 h-4 text-[#0284C7]" />
              ) : (
                <ClipboardCheck className="w-4 h-4 text-[#0284C7]" />
              )}
              <span>
                {mode === 'compliance'
                  ? 'State-Specific Statutory Licenses, Expiry Alerts & DPDP Compliance'
                  : 'ISO 15189:2022 QMS — SOPs, IQC, EQAS, Equipment, Reagent Lots, CAPA & Risk'}
              </span>
            </h2>
          </div>

          {mode === 'qms' && (
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-md"
            >
              <option value="ALL">All QMS Modules</option>
              <option value="SOP">SOP Document Control</option>
              <option value="IQC">Daily IQC / Westgard</option>
              <option value="EQAS">EQAS / Proficiency Testing</option>
              <option value="EQUIPMENT">Equipment &amp; Calibration</option>
              <option value="REAGENT_LOT">Reagent Lots</option>
              <option value="CAPA">Nonconformities &amp; CAPA</option>
              <option value="RISK">Risk Register (FMEA)</option>
              <option value="LEGAL_COMPLIANCE">State Legal Compliance</option>
            </select>
          )}
        </div>

        <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100">
          <select
            value={recordType}
            onChange={(e) => setRecordType(e.target.value as QmsRecord['recordType'])}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
          >
            <option value="SOP">SOP</option>
            <option value="IQC">IQC</option>
            <option value="EQAS">EQAS</option>
            <option value="EQUIPMENT">EQUIPMENT</option>
            <option value="REAGENT_LOT">REAGENT LOT</option>
            <option value="CAPA">CAPA</option>
            <option value="RISK">RISK</option>
            <option value="LEGAL_COMPLIANCE">LEGAL LICENSE</option>
          </select>
          <input
            type="text"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Code (e.g. CAPA-26-22)"
            className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
          />
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Control / License Title"
            className="md:col-span-2 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
          />
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as QmsRecord['status'])}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
          >
            <option value="NOMINAL">NOMINAL</option>
            <option value="WARNING">WARNING</option>
            <option value="CRITICAL">CRITICAL</option>
            <option value="OPEN">OPEN</option>
            <option value="CLOSED">CLOSED</option>
          </select>
          <button
            type="submit"
            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
          >
            Log Entry
          </button>
          <input
            type="text"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Root cause, Westgard SD, state act citation, or verification notes..."
            className="md:col-span-5 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
          />
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
          />
        </form>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <th className="py-2.5 px-4 font-semibold">Type &amp; Code</th>
              <th className="py-2.5 px-4 font-semibold">Branch</th>
              <th className="py-2.5 px-4 font-semibold">Record &amp; Evidence</th>
              <th className="py-2.5 px-4 font-semibold">Due / Expiry</th>
              <th className="py-2.5 px-4 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((r) => {
              const b = branches.find((br) => br.id === r.branchId);
              return (
                <tr key={r.id}>
                  <td className="py-2.5 px-4 font-mono">
                    <div className="font-bold text-slate-900">{r.code}</div>
                    <div className="text-[11px] text-slate-500">{r.recordType}</div>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700">
                    {b?.branchCode || r.branchId}
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-slate-900">{r.title}</div>
                    <div className="text-slate-600 mt-0.5">{r.details}</div>
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">{r.dueDate}</td>
                  <td className="py-2.5 px-4">
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminAndHrConsole({ mode }: { mode: 'admin' | 'hr' | 'audit' }) {
  const { auditLogs } = useAppState();

  if (mode === 'admin') {
    return <NetworkAdminConsole />;
  }

  if (mode === 'audit') {
    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-[#0284C7]" />
            <span>Immutable Append-Only Audit Trail</span>
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Firestore rules prohibit updating or deleting audit records for all roles including Super Admin.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4 font-semibold">Timestamp</th>
                <th className="py-2.5 px-4 font-semibold">Actor &amp; Role</th>
                <th className="py-2.5 px-4 font-semibold">Branch</th>
                <th className="py-2.5 px-4 font-semibold">Action &amp; Entity</th>
                <th className="py-2.5 px-4 font-semibold">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {a.timestamp}
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-slate-900">{a.actorName}</div>
                    <div className="text-[11px] font-mono text-slate-500">{a.actorRole}</div>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700">{a.branchId}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-800">
                    <div>{a.action}</div>
                    <div className="text-[11px] text-slate-500">
                      {a.entityType}:{a.entityId}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-slate-700">{a.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'hr') {
    const roster = [
      {
        name: 'Dr. Arvind Narayanan',
        role: 'PATHOLOGIST',
        branch: 'LAB-DEL-01',
        qual: 'MD (Pathology) · DMC-41892',
        competency: 'Annual NABL Signatory Competency Verified (2026)',
      },
      {
        name: 'Dr. Meera Deshmukh',
        role: 'PATHOLOGIST',
        branch: 'LAB-MUM-01',
        qual: 'MD (Microbiology) · MMC-2014-08712',
        competency: 'VITEK-2 AST Signatory Validated',
      },
      {
        name: 'Karan Malhotra',
        role: 'LAB_TECHNICIAN',
        branch: 'LAB-DEL-01',
        qual: 'B.Sc MLT · Delhi Paramedical Council',
        competency: 'Sysmex XN-1000 & HPLC IQC Certified',
      },
      {
        name: 'Pooja Verma',
        role: 'SAMPLE_ACCESSION',
        branch: 'LAB-DEL-01',
        qual: 'DMLT',
        competency: 'Pre-Analytical Cold-Chain & Non-Repeatable Guard Trained',
      },
    ];
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Users className="w-4 h-4 text-[#0284C7]" />
          <span>HR Qualifications &amp; ISO 15189 Staff Competency Matrix</span>
        </h2>
        <div className="divide-y divide-slate-100">
          {roster.map((st) => (
            <div key={st.name} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-semibold text-slate-900">{st.name}</div>
                <div className="text-slate-600">{st.qual}</div>
              </div>
              <div className="sm:text-right">
                <div className="font-mono text-slate-700">
                  {st.role} · {st.branch}
                </div>
                <div className="text-[#0F766E] font-medium">{st.competency}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return <NetworkAdminConsole />;
}
