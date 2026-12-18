import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Truck, FlaskConical, QrCode, Upload } from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { canAccessBranch } from '../../lib/permissions';
import { evaluateSpecimenRejectionPolicy, TrfInputSchema } from '../../lib/validation';
import { BarcodeLabel } from '../../components/common/BarcodeLabel';
import { StatusBadge } from '../../components/common/StatusBadge';
import type { Specimen } from '../../types/domain';

export function ReceptionBookingDesk() {
  const {
    currentUser,
    activeBranchId,
    branches,
    testCatalog,
    trfs,
    createTrfOrder,
  } = useAppState();

  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('42');
  const [patientGender, setPatientGender] = useState<'M' | 'F' | 'O'>('F');
  const [doctorName, setDoctorName] = useState('');
  const [clinicalHistory, setClinicalHistory] = useState('');
  const [prescriptionFile, setPrescriptionFile] = useState('');
  const [priorReportRef, setPriorReportRef] = useState('');
  const [collectionMode, setCollectionMode] = useState<'WALK_IN' | 'HOME_COLLECTION' | 'B2B_PICKUP'>('WALK_IN');
  const [selectedCodes, setSelectedCodes] = useState<string[]>(['CBC-01']);
  const [consent, setConsent] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const visibleTrfs = trfs.filter(
    (t) => canAccessBranch(currentUser, t.branchId) && (activeBranchId === 'ALL' || t.branchId === activeBranchId || currentUser?.role === 'SUPER_ADMIN' || currentUser?.role === 'CENTRAL_ADMIN'),
  );

  const selectedItems = testCatalog.filter((t) => selectedCodes.includes(t.testCode));
  const grossMrp = selectedItems.reduce((s, t) => s + t.mrpInr, 0);
  const netPayable = selectedItems.reduce((s, t) => s + t.offerPriceInr, 0);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const branchId = activeBranchId === 'ALL' ? currentUser?.primaryBranchId || 'LAB-DEL-01' : activeBranchId;
    const parsed = TrfInputSchema.safeParse({
      branchId,
      patientName,
      patientAge: Number(patientAge),
      patientGender,
      clinicalHistory,
      testCodes: selectedCodes,
      collectionMode,
      dpdpConsentAccepted: consent,
    });
    if (!parsed.success) {
      setFeedback(parsed.error.issues[0]?.message || 'Invalid TRF input');
      return;
    }

    const orderNumber = `ALP-${new Date().getFullYear().toString().slice(-2)}${String(Date.now()).slice(-5)}`;
    const trfId = `TRF-${Date.now()}`;
    const branchObj = branches.find((b) => b.id === branchId);

    // Issue deterministic barcode via server route when available, fallback gracefully
    const newSpecs: Specimen[] = await Promise.all(
      selectedItems.map(async (item, i) => {
        let barcodeValue = `ALP-${branchObj?.branchCode.slice(4, 7) || 'DEL'}-${Date.now().toString().slice(-5)}${i}`;
        try {
          const resp = await fetch('/api/barcodes/issue', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              trfNumber: orderNumber,
              branchCode: branchObj?.branchCode || 'DEL',
              sampleType: item.sampleType,
            }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as { barcodeValue?: string };
            if (data.barcodeValue) barcodeValue = data.barcodeValue;
          }
        } catch {
          // Deterministic client fallback already generated
        }

        return {
          id: `SPEC-${Date.now()}-${i}`,
          trfId,
          orderNumber,
          barcodeValue,
          branchId,
          destinationLabId: item.defaultPerformingLabId,
          sampleType: item.sampleType,
          containerType: item.containerType,
          repeatability: item.specimenRepeatability,
          status: 'REGISTERED',
          repeatBlocked: item.specimenRepeatability === 'NON_REPEATABLE',
          isOutsourced: item.isOutsourced,
          custodyEvents: [
            {
              id: `CE-${Date.now()}-${i}`,
              timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
              actorName: currentUser?.displayName || 'Reception',
              actorRole: currentUser?.role || 'RECEPTION',
              action: 'REGISTERED',
              locationName: branchObj?.name || branchId,
            },
          ],
        };
      }),
    );

    await createTrfOrder(
      {
        id: trfId,
        orderNumber,
        branchId,
        patientName: parsed.data.patientName,
        patientAge: parsed.data.patientAge,
        patientGender: parsed.data.patientGender,
        patientPhoneMasked: '+91-98*** **001',
        uhid: `UHID-${Date.now().toString().slice(-6)}`,
        doctorName: doctorName || undefined,
        clinicalHistory: parsed.data.clinicalHistory,
        prescriptionFileName: prescriptionFile || undefined,
        priorReportRef: priorReportRef || undefined,
        testCodes: parsed.data.testCodes,
        collectionMode: parsed.data.collectionMode,
        status: 'REGISTERED',
        billingStatus: 'UNPAID',
        grossMrpInr: grossMrp,
        discountInr: grossMrp - netPayable,
        netPayableInr: netPayable,
        paidAmountInr: 0,
        dpdpConsentAccepted: true,
        dpdpConsentTimestamp: new Date().toISOString(),
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      newSpecs,
      {
        id: `INV-${Date.now()}`,
        invoiceNumber: `INV-${Date.now().toString().slice(-6)}`,
        trfId,
        orderNumber,
        branchId,
        patientName: parsed.data.patientName,
        sourceType: 'RETAIL',
        grossMrpInr: grossMrp,
        discountInr: grossMrp - netPayable,
        netPayableInr: netPayable,
        paidInr: 0,
        paymentMode: 'GATEWAY_VERIFIED',
        settlementStatus: 'UNPAID',
        gatewayVerified: false,
        emergencyOverride: false,
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
    );

    setFeedback(`Registered Digital TRF ${orderNumber} with ${newSpecs.length} barcoded specimen(s).`);
    setPatientName('');
    setClinicalHistory('');
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            Patient Registration &amp; Digital TRF Intake
          </h2>
          <span className="text-xs font-mono text-slate-500">Branch: {activeBranchId}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={patientName}
            onChange={(e) => setPatientName(e.target.value)}
            placeholder="Patient Full Name"
            className="px-3 py-2 text-xs border border-slate-200 rounded-md"
          />
          <input
            type="number"
            required
            min={0}
            max={125}
            value={patientAge}
            onChange={(e) => setPatientAge(e.target.value)}
            placeholder="Age"
            className="px-3 py-2 text-xs border border-slate-200 rounded-md tabular-nums"
          />
          <select
            value={patientGender}
            onChange={(e) => setPatientGender(e.target.value as 'M' | 'F' | 'O')}
            className="px-3 py-2 text-xs border border-slate-200 rounded-md"
          >
            <option value="F">Female</option>
            <option value="M">Male</option>
            <option value="O">Other</option>
          </select>
          <select
            value={collectionMode}
            onChange={(e) => setCollectionMode(e.target.value as 'WALK_IN' | 'HOME_COLLECTION' | 'B2B_PICKUP')}
            className="px-3 py-2 text-xs border border-slate-200 rounded-md"
          >
            <option value="WALK_IN">Walk-In Centre Draw</option>
            <option value="HOME_COLLECTION">Home Collection</option>
            <option value="B2B_PICKUP">Clinic / Hospital B2B Pickup</option>
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            value={doctorName}
            onChange={(e) => setDoctorName(e.target.value)}
            placeholder="Ordering Doctor (Optional)"
            className="px-3 py-2 text-xs border border-slate-200 rounded-md"
          />
          <input
            type="text"
            value={priorReportRef}
            onChange={(e) => setPriorReportRef(e.target.value)}
            placeholder="Prior Report Ref (e.g. ALP-2606-0412)"
            className="px-3 py-2 text-xs border border-slate-200 rounded-md"
          />
          <label className="flex items-center gap-2 px-3 py-2 text-xs border border-slate-200 rounded-md bg-slate-50 cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-slate-500" />
            <span className="truncate">{prescriptionFile || 'Attach Rx / Clinical Notes'}</span>
            <input
              type="file"
              className="hidden"
              onChange={(e) => setPrescriptionFile(e.target.files?.[0]?.name || '')}
            />
          </label>
        </div>

        <textarea
          rows={2}
          value={clinicalHistory}
          onChange={(e) => setClinicalHistory(e.target.value)}
          placeholder="Clinical history, biopsy site, fasting status, anticoagulants..."
          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
        />

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700">Select Assays</div>
          <div className="flex flex-wrap gap-2">
            {testCatalog.map((t) => {
              const active = selectedCodes.includes(t.testCode);
              return (
                <button
                  key={t.testCode}
                  type="button"
                  onClick={() =>
                    setSelectedCodes((prev) =>
                      prev.includes(t.testCode)
                        ? prev.filter((c) => c !== t.testCode)
                        : [...prev, t.testCode],
                    )
                  }
                  className={`px-2.5 py-1.5 text-xs rounded border cursor-pointer ${
                    active
                      ? 'bg-[#0284C7] text-white border-[#0284C7]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {t.testCode} · ₹{t.offerPriceInr}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>DPDP Act 2023 Consent Recorded (Net Payable: ₹{netPayable})</span>
          </label>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
          >
            Register TRF &amp; Issue Barcodes
          </button>
        </div>

        {feedback && (
          <div className="p-2.5 rounded border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
            {feedback}
          </div>
        )}
      </form>

      {/* Branch-Scoped TRF Register */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <th className="py-2.5 px-4 font-semibold">Order #</th>
              <th className="py-2.5 px-4 font-semibold">Patient / UHID</th>
              <th className="py-2.5 px-4 font-semibold">Branch</th>
              <th className="py-2.5 px-4 font-semibold">Tests</th>
              <th className="py-2.5 px-4 font-semibold">Specimen Status</th>
              <th className="py-2.5 px-4 font-semibold">Billing</th>
              <th className="py-2.5 px-4 font-semibold text-right">Payable</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleTrfs.map((t) => (
              <tr key={t.id} className="hover:bg-slate-50/60">
                <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                  {t.orderNumber}
                </td>
                <td className="py-2.5 px-4">
                  <div className="font-semibold text-slate-900">{t.patientName}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {t.uhid} · {t.patientAge}Y/{t.patientGender}
                  </div>
                </td>
                <td className="py-2.5 px-4 font-mono text-slate-700">{t.branchId}</td>
                <td className="py-2.5 px-4 font-mono text-slate-700">{t.testCodes.join(', ')}</td>
                <td className="py-2.5 px-4">
                  <StatusBadge status={t.status} />
                </td>
                <td className="py-2.5 px-4">
                  <StatusBadge status={t.billingStatus} />
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                  ₹{t.netPayableInr}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PhlebotomyAndBarcodeQueue() {
  const { currentUser, specimens, trfs, branches, updateSpecimen } = useAppState();
  const visible = specimens.filter((s) => canAccessBranch(currentUser, s.branchId));

  const markDrawn = async (spec: Specimen) => {
    const branchName = branches.find((b) => b.id === spec.branchId)?.name || spec.branchId;
    await updateSpecimen(
      {
        ...spec,
        status: 'COLLECTED',
        custodyEvents: [
          ...spec.custodyEvents,
          {
            id: `CE-${Date.now()}`,
            timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
            actorName: currentUser?.displayName || 'Phlebotomist',
            actorRole: 'PHLEBOTOMIST',
            action: 'DRAW',
            locationName: branchName,
          },
        ],
      },
      `Specimen ${spec.barcodeValue} collected and labelled.`,
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-base font-bold text-slate-900">
          Phlebotomy Draw Queue &amp; Printable Barcodes
        </h2>
        <p className="text-xs text-slate-600 mt-1">
          Verify patient identity with two identifiers before applying printed Code-128 container labels.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visible.map((spec) => {
          const trf = trfs.find((t) => t.id === spec.trfId);
          const destLab = branches.find((b) => b.id === spec.destinationLabId);
          return (
            <div key={spec.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <StatusBadge status={spec.status} />
                <span className="text-[11px] font-mono text-slate-500">{spec.branchId}</span>
              </div>
              <BarcodeLabel
                barcodeValue={spec.barcodeValue}
                orderNumber={spec.orderNumber}
                patientName={trf?.patientName || 'Patient'}
                sampleType={spec.sampleType}
                destinationLabCode={destLab?.branchCode || spec.destinationLabId}
                repeatability={spec.repeatability}
              />
              {spec.status === 'REGISTERED' && (
                <button
                  type="button"
                  onClick={() => void markDrawn(spec)}
                  className="w-full py-2 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-md cursor-pointer"
                >
                  Confirm Sample Draw &amp; Timestamp
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SampleAccessionAndLogistics({ mode }: { mode: 'accession' | 'logistics' }) {
  const { currentUser, specimens, branches, updateSpecimen } = useAppState();
  const [scanQuery, setScanQuery] = useState('');
  const [tempC, setTempC] = useState('4.0°C');
  const [manifestId, setManifestId] = useState('MAN-2026-091');
  const [rejectionReason, setRejectionReason] = useState('Hemolyzed specimen');
  const [guardBanner, setGuardBanner] = useState<string | null>(null);

  const visible = specimens.filter((s) => {
    const allowed =
      canAccessBranch(currentUser, s.branchId) ||
      canAccessBranch(currentUser, s.destinationLabId);
    if (!allowed) return false;
    if (!scanQuery.trim()) return true;
    return (
      s.barcodeValue.toLowerCase().includes(scanQuery.toLowerCase()) ||
      s.orderNumber.toLowerCase().includes(scanQuery.toLowerCase())
    );
  });

  const handleDispatch = async (spec: Specimen) => {
    await updateSpecimen(
      {
        ...spec,
        status: 'IN_TRANSIT',
        custodyEvents: [
          ...spec.custodyEvents,
          {
            id: `CE-${Date.now()}`,
            timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
            actorName: currentUser?.displayName || 'Logistics',
            actorRole: 'LOGISTICS',
            action: 'MANIFEST_OUT',
            locationName: `Transit -> ${spec.destinationLabId}`,
            temperatureC: tempC,
            manifestId,
          },
        ],
      },
      `Dispatched ${spec.barcodeValue} under manifest ${manifestId} at ${tempC}.`,
    );
  };

  const handleAccept = async (spec: Specimen) => {
    setGuardBanner(null);
    await updateSpecimen(
      {
        ...spec,
        status: 'ACCESSIONED',
        custodyEvents: [
          ...spec.custodyEvents,
          {
            id: `CE-${Date.now()}`,
            timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
            actorName: currentUser?.displayName || 'Accession Officer',
            actorRole: 'SAMPLE_ACCESSION',
            action: 'ACCEPTED',
            locationName: spec.destinationLabId,
            temperatureC: tempC,
          },
        ],
      },
      `Specimen ${spec.barcodeValue} accepted at ${spec.destinationLabId} (${tempC}).`,
    );
  };

  const handleReject = async (spec: Specimen) => {
    const policy = evaluateSpecimenRejectionPolicy(spec.repeatability);
    setGuardBanner(`${spec.barcodeValue}: ${policy.message}`);
    await updateSpecimen(
      {
        ...spec,
        status: 'REJECTED',
        rejectionReason,
        repeatBlocked: !policy.repeatAllowed,
        custodyEvents: [
          ...spec.custodyEvents,
          {
            id: `CE-${Date.now()}`,
            timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
            actorName: currentUser?.displayName || 'Accession Officer',
            actorRole: 'SAMPLE_ACCESSION',
            action: 'REJECTED',
            locationName: spec.destinationLabId,
            notes: `${rejectionReason} · ${policy.message}`,
          },
        ],
      },
      `Specimen ${spec.barcodeValue} rejected (${rejectionReason}). Repeat allowed: ${policy.repeatAllowed}.`,
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              {mode === 'logistics' ? (
                <Truck className="w-4 h-4 text-[#0284C7]" />
              ) : (
                <QrCode className="w-4 h-4 text-[#0284C7]" />
              )}
              <span>
                {mode === 'logistics'
                  ? 'Cold-Chain Logistics, Manifests & Outsourced Lab Tracking'
                  : 'Sample Accession, Chain of Custody & Non-Repeatable Guard'}
              </span>
            </h2>
          </div>
          <input
            type="text"
            value={scanQuery}
            onChange={(e) => setScanQuery(e.target.value)}
            placeholder="Scan barcode or search order..."
            className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md w-full md:w-64"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Transit / Receiving Temp</label>
            <input
              type="text"
              value={tempC}
              onChange={(e) => setTempC(e.target.value)}
              className="w-full px-3 py-1.5 font-mono border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Transport Manifest ID</label>
            <input
              type="text"
              value={manifestId}
              onChange={(e) => setManifestId(e.target.value)}
              className="w-full px-3 py-1.5 font-mono border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Standard Rejection Reason</label>
            <select
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              className="w-full px-3 py-1.5 border border-slate-200 rounded-md"
            >
              <option value="Hemolyzed specimen">Hemolyzed specimen</option>
              <option value="Insufficient sample volume (QNS)">Insufficient sample volume (QNS)</option>
              <option value="Clotted EDTA sample">Clotted EDTA sample</option>
              <option value="Label / TRF mismatch">Label / TRF mismatch</option>
              <option value="Insufficient formalin / unfixed tissue">Insufficient formalin / unfixed tissue</option>
            </select>
          </div>
        </div>

        {guardBanner && (
          <div className="p-3 rounded border border-amber-300 bg-amber-50 text-xs text-amber-950 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>{guardBanner}</span>
          </div>
        )}
      </div>

      <div className="space-y-3">
        {visible.map((spec) => {
          const dest = branches.find((b) => b.id === spec.destinationLabId);
          return (
            <div key={spec.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-slate-900">{spec.barcodeValue}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600">{spec.orderNumber}</span>
                    <span aria-hidden="true">·</span>
                    <StatusBadge status={spec.status} />
                    {spec.repeatability === 'NON_REPEATABLE' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#DC2626]">NON-REPEATABLE SPECIMEN</span>
                      </>
                    )}
                    {dest?.branchType === 'REFERENCE_LAB' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#0284C7]">OUTSOURCED REF LAB</span>
                      </>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    {spec.sampleType} ({spec.containerType}) → Destination: {dest?.name || spec.destinationLabId}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleDispatch(spec)}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded cursor-pointer"
                  >
                    Manifest Dispatch
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAccept(spec)}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#0F766E] hover:bg-[#115E59] text-white rounded cursor-pointer"
                  >
                    Accept Sample
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReject(spec)}
                    className="px-3 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-600 space-y-1">
                <div className="font-semibold text-slate-700">Timestamped Chain of Custody</div>
                {spec.custodyEvents.map((ev) => (
                  <div key={ev.id} className="font-mono">
                    [{ev.timestamp}] {ev.action} · {ev.locationName} · by {ev.actorName}
                    {ev.temperatureC ? ` · Temp ${ev.temperatureC}` : ''}
                    {ev.manifestId ? ` · Manifest ${ev.manifestId}` : ''}
                    {ev.notes ? ` · ${ev.notes}` : ''}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AnalyzerIngestionWorkbench() {
  const { branches, accreditedScopes, testCatalog, specimens, trfs, upsertLabResult, currentUser } =
    useAppState();
  const [format, setFormat] = useState<'CSV' | 'HL7' | 'ASTM'>('CSV');
  const [rawPayload, setRawPayload] = useState(
    'ALP-MUM-9004UR,CULT-UR-01,E. coli >10^5 CFU/mL,CFU/mL,CRITICAL',
  );
  const [parsedRows, setParsedRows] = useState<
    Array<{ barcode: string; analyteCode: string; value: string; unit: string; flag: 'NORMAL' | 'LOW' | 'HIGH' | 'CRITICAL' }>
  >([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleParse = async () => {
    setStatusMsg(null);
    const resp = await fetch('/api/analyzer/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format,
        rawPayload,
        analyzerName: 'Sysmex / Cobas / VITEK Interface',
      }),
    });
    const data = (await resp.json()) as {
      ok: boolean;
      parsedResults?: Array<{
        barcode: string;
        analyteCode: string;
        value: string;
        unit: string;
        flag: 'NORMAL' | 'LOW' | 'HIGH' | 'CRITICAL';
      }>;
      error?: string;
    };
    if (!data.ok || !data.parsedResults) {
      setStatusMsg(data.error || 'Failed to parse analyzer stream.');
      return;
    }
    setParsedRows(data.parsedResults);
    setStatusMsg(`Parsed ${data.parsedResults.length} analyte line(s) from ${format} stream.`);
  };

  const handlePushToPathologist = async () => {
    if (parsedRows.length === 0) return;
    const first = parsedRows[0];
    const matchedSpec =
      specimens.find((s) => s.barcodeValue === first.barcode) || specimens[0];
    const trf = trfs.find((t) => t.id === matchedSpec.trfId);
    const test = testCatalog.find((t) => t.testCode === first.analyteCode) || testCatalog[0];
    const lab = branches.find((b) => b.id === matchedSpec.destinationLabId);

    const hasScope = accreditedScopes.some(
      (s) => s.branchId === lab?.id && s.testCode === test.testCode && s.active,
    );

    const resId = `RES-${Date.now()}`;
    await upsertLabResult(
      {
        id: resId,
        trfId: matchedSpec.trfId,
        orderNumber: matchedSpec.orderNumber,
        specimenId: matchedSpec.id,
        branchId: matchedSpec.branchId,
        performingLabId: lab?.id || matchedSpec.destinationLabId,
        performingLabName: lab?.name || 'Processing Laboratory',
        performingLabAddress: lab ? `${lab.address}, ${lab.city}` : '',
        isNablAccreditedForTest: Boolean(lab?.isNablAccredited && hasScope),
        nablCertNo: hasScope ? lab?.nablCertNo : undefined,
        testCode: test.testCode,
        testName: test.name,
        methodName: test.method,
        specialtyDeck: test.specialtyDeck,
        parameters: parsedRows.map((r) => ({
          code: r.analyteCode,
          label: r.analyteCode,
          value: r.value,
          unit: r.unit,
          refRange: 'Analyzer Verified',
          flag: r.flag,
        })),
        worksheetFields: { analyzerFormat: format },
        summaryImpression: `Analyzer stream submitted for Pathologist review (${trf?.patientName || matchedSpec.orderNumber}).`,
        criticalFlag: parsedRows.some((r) => r.flag === 'CRITICAL') ? 'CRITICAL_FINDING' : 'NONE',
        status: 'TECH_SUBMITTED',
        techName: currentUser?.displayName || 'Lab Technician',
        version: 1,
        updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      'ANALYZER_RESULT_SUBMITTED',
      `Analyzer ${format} results queued for Pathologist verification on ${matchedSpec.orderNumber}.`,
    );

    setStatusMsg(`Submitted result ${resId} to Pathologist verification queue.`);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-[#0284C7]" />
          <span>Analyzer Integration Workbench (HL7 / ASTM / CSV)</span>
        </h2>
        <select
          value={format}
          onChange={(e) => setFormat(e.target.value as 'CSV' | 'HL7' | 'ASTM')}
          className="px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
        >
          <option value="CSV">CSV Batch</option>
          <option value="HL7">HL7 v2 OBX</option>
          <option value="ASTM">ASTM E1394</option>
        </select>
      </div>

      <textarea
        rows={4}
        value={rawPayload}
        onChange={(e) => setRawPayload(e.target.value)}
        className="w-full p-3 font-mono text-xs border border-slate-200 rounded-md bg-slate-50"
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void handleParse()}
          className="px-4 py-2 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-md cursor-pointer"
        >
          Parse Analyzer Payload
        </button>
        {parsedRows.length > 0 && (
          <button
            type="button"
            onClick={() => void handlePushToPathologist()}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-md cursor-pointer"
          >
            Submit to Pathologist Verification Queue
          </button>
        )}
      </div>

      {statusMsg && (
        <div className="p-2.5 rounded border border-slate-200 bg-slate-50 text-xs text-slate-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#0F766E]" />
          <span>{statusMsg}</span>
        </div>
      )}

      {parsedRows.length > 0 && (
        <table className="w-full text-left text-xs border-collapse border border-slate-200">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="py-2 px-3">Barcode</th>
              <th className="py-2 px-3">Analyte</th>
              <th className="py-2 px-3">Value</th>
              <th className="py-2 px-3">Unit</th>
              <th className="py-2 px-3">Flag</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono">
            {parsedRows.map((r, i) => (
              <tr key={i}>
                <td className="py-2 px-3">{r.barcode}</td>
                <td className="py-2 px-3">{r.analyteCode}</td>
                <td className="py-2 px-3 font-semibold">{r.value}</td>
                <td className="py-2 px-3">{r.unit}</td>
                <td className="py-2 px-3">{r.flag}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
