import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  History,
  Lock,
  PackagePlus,
  RefreshCw,
  ScanBarcode,
  ShieldAlert,
  Syringe,
  Thermometer,
  Truck,
  X,
} from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { authFetch } from '../../lib/firebase';
import { useI18n } from '../../lib/i18n';
import { BarcodeLabel } from '../../components/common/BarcodeLabel';
import { StatusBadge } from '../../components/common/StatusBadge';

type SpecTab = 'phlebotomy' | 'accession' | 'logistics' | 'alerts';

interface BranchRow {
  id: string;
  branchCode: string;
  name: string;
  city: string;
  branchType: string;
  isProcessingLab: boolean;
}
interface PendingTrf {
  id: number;
  orderNumber: string;
  patientUidCode: string;
  branchId: string;
  createdAt: string;
  patient: { id: number; patientId: string; fullName: string; ageYears: number; gender: string } | null;
}
interface SpecimenRow {
  id: number;
  specimenUid: string;
  barcodeValue: string;
  qrPayload: string;
  integrityToken: string;
  trfId: number;
  orderNumber: string;
  patientUidCode: string;
  sourceBranchId: string;
  destinationLabId: string;
  destinationLabCode?: string;
  containerName: string;
  containerCapColor: string;
  sampleType: string;
  volumeRequired: string;
  tubeInstructions: string;
  testCodes: string[];
  repeatability: 'REPEATABLE' | 'LIMITED_REPEAT' | 'NON_REPEATABLE';
  repeatBlocked: boolean;
  isRecollection: boolean;
  parentSpecimenId: number | null;
  status: string;
  collectorName: string | null;
  collectedAt: string | null;
  acceptedByName: string | null;
  acceptedAt: string | null;
  rejectionReason: string | null;
  labelPrintCount: number;
  patient: { id: number; patientId: string; fullName: string; ageYears: number; gender: string } | null;
}
interface CustodyEvent {
  id: number;
  eventType: string;
  actorName: string;
  actorRole: string;
  locationName: string;
  temperatureC: string | null;
  manifestNumber: string | null;
  notes: string | null;
  createdAt: string;
}
interface AlertRow {
  id: number;
  branchId: string;
  specimenId: number | null;
  manifestId: number | null;
  alertType: string;
  severity: string;
  message: string;
  status: string;
  resolutionNote: string | null;
  createdByName: string;
  resolvedByName: string | null;
  createdAt: string;
}
interface ManifestItem {
  id: number;
  specimenId: number;
  barcodeValue: string;
  receiveStatus: string;
  receivedTempC: string | null;
  conditionNotes: string | null;
  scannedByName: string | null;
}
interface TempLog {
  id: number;
  temperatureC: string;
  isExcursion: boolean;
  checkpointLocation: string;
  recordedByName: string;
  recordedAt: string;
}
interface ManifestRow {
  id: number;
  manifestNumber: string;
  originBranchId: string;
  destinationLabId: string;
  originBranch: BranchRow | null;
  destinationLab: BranchRow | null;
  transportMode: string;
  carrierName: string;
  vehicleOrBusNo: string | null;
  driverOrRunnerName: string | null;
  driverPhone: string | null;
  waybillNo: string | null;
  dispatchTempC: string | null;
  currentLocation: string | null;
  status: string;
  dispatchedByName: string | null;
  dispatchedAt: string | null;
  items: ManifestItem[];
  temperatureLogs: TempLog[];
}

function capHex(label: string): string {
  const m = label.match(/#[0-9A-Fa-f]{6}/);
  return m ? m[0] : '#475569';
}

export function SpecimenLogisticsModule({ initialTab = 'phlebotomy' }: { initialTab?: SpecTab }) {
  const { firebaseUser, demoMode, activeBranchId } = useAppState();
  const { t } = useI18n();
  const canUseBackend = Boolean(firebaseUser && !demoMode);

  const [tab, setTab] = useState<SpecTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [pendingTrfs, setPendingTrfs] = useState<PendingTrf[]>([]);
  const [specimens, setSpecimens] = useState<SpecimenRow[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [manifests, setManifests] = useState<ManifestRow[]>([]);
  const [rejectionReasons, setRejectionReasons] = useState<string[]>([]);

  // Collection checklist modal
  const [collectTarget, setCollectTarget] = useState<SpecimenRow | null>(null);
  const [checklist, setChecklist] = useState({
    twoIdentifiersVerified: false,
    correctTubeSelected: false,
    minimumVolumeDrawn: false,
    fastingVerified: true,
    labelAppliedAtBedside: false,
    invertedProperly: true,
  });

  // Scan & validate
  const [scanInput, setScanInput] = useState('');
  const [expectedOrder, setExpectedOrder] = useState('');
  const [expectedPatient, setExpectedPatient] = useState('');
  const [scanContext, setScanContext] = useState<'VIEW' | 'ACCEPT' | 'RECEIVE' | 'DISPATCH'>('VIEW');
  const [scanResult, setScanResult] = useState<{ ok: boolean; message: string; specimen?: SpecimenRow } | null>(null);

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState<SpecimenRow | null>(null);
  const [rejectReason, setRejectReason] = useState('Hemolyzed specimen');
  const [rejectNotes, setRejectNotes] = useState('');

  // Custody modal
  const [custodyTarget, setCustodyTarget] = useState<SpecimenRow | null>(null);
  const [custodyEvents, setCustodyEvents] = useState<CustodyEvent[]>([]);

  // Extra container modal
  const [addContTrfId, setAddContTrfId] = useState<number | null>(null);
  const [newContSample, setNewContSample] = useState('Serum (Aliquot)');
  const [newContName, setNewContName] = useState('Yellow Top SST');
  const [newContVol, setNewContVol] = useState('2.0 mL');
  const [newContDest, setNewContDest] = useState('LAB-DEL-01');
  const [newContRepeat, setNewContRepeat] = useState<'REPEATABLE' | 'LIMITED_REPEAT' | 'NON_REPEATABLE'>('REPEATABLE');

  // Logistics manifest creation
  const [selectedSpecIds, setSelectedSpecIds] = useState<number[]>([]);
  const [originBranchId, setOriginBranchId] = useState(activeBranchId === 'ALL' ? 'LAB-DEL-01' : activeBranchId);
  const [destLabId, setDestLabId] = useState('LAB-DEL-01');
  const [transportMode, setTransportMode] = useState<'COURIER' | 'BUS' | 'DEDICATED_VAN' | 'BIKE_RUNNER' | 'AIR_CARGO'>('COURIER');
  const [carrierName, setCarrierName] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [waybillNo, setWaybillNo] = useState('');
  const [dispatchTempC, setDispatchTempC] = useState('4.5');

  // Checkpoint / receiving state
  const [cpTemps, setCpTemps] = useState<Record<number, string>>({});
  const [cpLocs, setCpLocs] = useState<Record<number, string>>({});
  const [recvNotes, setRecvNotes] = useState<Record<number, string>>({});
  const [recvTemps, setRecvTemps] = useState<Record<number, string>>({});
  const [resolveNotes, setResolveNotes] = useState<Record<number, string>>({});

  const loadAll = useCallback(async () => {
    if (!canUseBackend) return;
    setLoading(true);
    setError(null);
    try {
      const [bRes, mRes] = await Promise.all([
        authFetch('/api/specimens/bootstrap'),
        authFetch('/api/logistics/manifests'),
      ]);
      const bData = await bRes.json();
      const mData = await mRes.json();
      if (!bRes.ok || !bData.ok) throw new Error(bData.error || 'Failed to load specimens');
      setBranches(bData.branches || []);
      setPendingTrfs(bData.pendingTrfs || []);
      setSpecimens(bData.specimens || []);
      setAlerts(bData.alerts || []);
      setRejectionReasons(bData.rejectionReasons || []);
      if (mRes.ok && mData.ok) setManifests(mData.manifests || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load specimen data.');
    } finally {
      setLoading(false);
    }
  }, [canUseBackend]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openAlerts = useMemo(() => alerts.filter((a) => a.status === 'OPEN'), [alerts]);
  const dispatchableSpecs = useMemo(
    () => specimens.filter((s) => s.status === 'COLLECTED'),
    [specimens],
  );

  const handleGenerateTubes = async (trfId: number) => {
    setError(null);
    try {
      const res = await authFetch(`/api/specimens/generate-for-trf/${trfId}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not generate containers.');
      setNotice(`Generated ${data.specimens?.length || 0} barcoded tube(s) for ${data.orderNumber}.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Generation failed.');
    }
  };

  const handleAddContainer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addContTrfId) return;
    setError(null);
    try {
      const res = await authFetch('/api/specimens/add-container', {
        method: 'POST',
        body: JSON.stringify({
          trfId: addContTrfId,
          sampleType: newContSample,
          containerName: newContName,
          volumeRequired: newContVol,
          destinationLabId: newContDest,
          repeatability: newContRepeat,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not add container.');
      setNotice(`Added container ${data.specimen.barcodeValue}.`);
      setAddContTrfId(null);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Add container failed.');
    }
  };

  const handleConfirmCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget) return;
    setError(null);
    try {
      const res = await authFetch(`/api/specimens/${collectTarget.id}/collect`, {
        method: 'POST',
        body: JSON.stringify({ checklist }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Collection failed.');
      setNotice(`Specimen ${collectTarget.barcodeValue} marked COLLECTED with timestamp & collector ID.`);
      setCollectTarget(null);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Collection failed.');
    }
  };

  const handleLogPrint = async (specId: number) => {
    try {
      await authFetch(`/api/specimens/${specId}/label-printed`, { method: 'POST' });
    } catch {
      // print proceeds even if audit call drops briefly
    }
  };

  const handleScanValidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    setError(null);
    setScanResult(null);
    try {
      const res = await authFetch('/api/specimens/scan-validate', {
        method: 'POST',
        body: JSON.stringify({
          rawScan: scanInput.trim(),
          expectedOrderNumber: expectedOrder.trim() || null,
          expectedPatientId: expectedPatient.trim() || null,
          scanContext,
        }),
      });
      const data = await res.json();
      setScanResult({ ok: res.ok && data.ok, message: data.message || data.error, specimen: data.specimen });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan validation failed.');
    }
  };

  const handleAcceptSpecimen = async (spec: SpecimenRow) => {
    setError(null);
    try {
      const res = await authFetch(`/api/specimens/${spec.id}/accept`, {
        method: 'POST',
        body: JSON.stringify({ expectedOrderNumber: expectedOrder.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Acceptance blocked.');
      setNotice(`Accepted ${spec.barcodeValue} for lab processing.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Acceptance failed.');
    }
  };

  const handleRejectSpecimen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setError(null);
    try {
      const res = await authFetch(`/api/specimens/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason, notes: rejectNotes }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Rejection failed.');
      setNotice(data.policy?.message || `Rejected ${rejectTarget.barcodeValue}.`);
      setRejectTarget(null);
      setRejectNotes('');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rejection failed.');
    }
  };

  const handleRecollect = async (spec: SpecimenRow) => {
    setError(null);
    try {
      const res = await authFetch(`/api/specimens/${spec.id}/recollect`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Recollection blocked.');
      setNotice(`Issued recollection tube ${data.recollection.barcodeValue} linked to ${spec.barcodeValue}.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Recollection blocked.');
    }
  };

  const openCustody = async (spec: SpecimenRow) => {
    setCustodyTarget(spec);
    try {
      const res = await authFetch(`/api/specimens/${spec.id}/custody`);
      const data = await res.json();
      setCustodyEvents(data.events || []);
    } catch {
      setCustodyEvents([]);
    }
  };

  const handleCreateManifest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedSpecIds.length === 0) {
      setError('Select at least one COLLECTED specimen to dispatch.');
      return;
    }
    setError(null);
    try {
      const res = await authFetch('/api/logistics/manifests', {
        method: 'POST',
        body: JSON.stringify({
          originBranchId,
          destinationLabId: destLabId,
          transportMode,
          carrierName: carrierName.trim() || `${transportMode} Runner`,
          vehicleOrBusNo: vehicleNo.trim() || null,
          driverOrRunnerName: driverName.trim() || null,
          driverPhone: driverPhone.trim() || null,
          waybillNo: waybillNo.trim() || null,
          dispatchTempC: Number(dispatchTempC),
          specimenIds: selectedSpecIds,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Dispatch failed.');
      setNotice(
        `Manifest ${data.manifest.manifestNumber} dispatched (${data.count} specimen(s)). ${data.tempCheck?.isExcursion ? 'WARNING: Temperature excursion alert raised!' : ''}`,
      );
      setSelectedSpecIds([]);
      setCarrierName('');
      setVehicleNo('');
      setWaybillNo('');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Dispatch failed.');
    }
  };

  const handleLogTemp = async (manifestId: number) => {
    const temp = Number(cpTemps[manifestId]);
    const loc = (cpLocs[manifestId] || '').trim();
    if (!Number.isFinite(temp) || loc.length < 2) {
      setError('Enter valid temperature (°C) and checkpoint location.');
      return;
    }
    setError(null);
    try {
      const res = await authFetch(`/api/logistics/manifests/${manifestId}/temperature`, {
        method: 'POST',
        body: JSON.stringify({ temperatureC: temp, checkpointLocation: loc }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Checkpoint failed.');
      setNotice(data.check?.message || 'Temperature logged.');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Temperature log failed.');
    }
  };

  const handleReceiveItem = async (
    manifestId: number,
    barcodeValue: string,
    receiveStatus: 'RECEIVED' | 'MISSING' | 'DAMAGED',
  ) => {
    setError(null);
    try {
      const tempVal = recvTemps[manifestId] ? Number(recvTemps[manifestId]) : null;
      const res = await authFetch(`/api/logistics/manifests/${manifestId}/receive-item`, {
        method: 'POST',
        body: JSON.stringify({
          barcodeValue,
          receiveStatus,
          receivedTempC: Number.isFinite(tempVal) ? tempVal : null,
          conditionNotes: recvNotes[manifestId] || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Receive update failed.');
      setNotice(
        receiveStatus === 'RECEIVED'
          ? `Confirmed receiving ${barcodeValue}.`
          : `ALERT RAISED: ${barcodeValue} marked ${receiveStatus}.`,
      );
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Receive update failed.');
    }
  };

  const handleResolveAlert = async (alertId: number) => {
    const note = (resolveNotes[alertId] || '').trim();
    if (note.length < 3) {
      setError('Enter a brief resolution note before closing the alert.');
      return;
    }
    setError(null);
    try {
      const res = await authFetch(`/api/specimens/alerts/${alertId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ resolutionNote: note }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Resolve failed.');
      setNotice(`Alert #${alertId} resolved.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Resolve failed.');
    }
  };

  if (!canUseBackend) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-lg p-6 space-y-2">
        <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
          <Lock className="w-4 h-4" />
          <span>Sign In Required for Live Specimen Tracking &amp; Logistics</span>
        </div>
        <p className="text-xs text-amber-800 leading-relaxed">
          Phase 04 persists Code 128/QR specimens, phlebotomy checklists, dispatch manifests,
          cold-chain logs, alerts, and the immutable chain of custody in Cloud SQL PostgreSQL.
          Sign in outside Demo Sandbox to use live barcode validation and logistics.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header + Mobile-Friendly Touch Tabs */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {t('spec.title', 'Specimen Management & Logistics')}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t(
                'spec.subtitle',
                'Code 128 + QR tracking, multi-tube checklists, cold-chain manifests, alerts, and immutable chain of custody.',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5 bg-slate-100 p-1 rounded-md">
          {(
            [
              { id: 'phlebotomy', label: t('spec.tabPhleb', 'Phlebotomy & Labels'), icon: Syringe },
              { id: 'accession', label: t('spec.tabScan', 'Scan & Accession'), icon: ScanBarcode },
              { id: 'logistics', label: t('spec.tabLogistics', 'Dispatch & Transit'), icon: Truck },
              {
                id: 'alerts',
                label: `${t('spec.tabAlerts', 'Alerts & Custody')} (${openAlerts.length})`,
                icon: AlertTriangle,
              },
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
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded cursor-pointer transition-colors ${
                tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{label}</span>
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

      {/* ---------------- TAB 1: PHLEBOTOMY & BARCODE LABELS ---------------- */}
      {tab === 'phlebotomy' && (
        <div className="space-y-4">
          {pendingTrfs.length > 0 && (
            <div className="bg-sky-50 border border-sky-200 rounded-lg p-4 space-y-2.5">
              <div className="text-xs font-bold text-sky-950">
                TRFs Awaiting Specimen Tubes ({pendingTrfs.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {pendingTrfs.map((t) => (
                  <div
                    key={t.id}
                    className="bg-white border border-sky-200 rounded p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-mono font-bold text-slate-900">{t.orderNumber}</div>
                      <div className="text-slate-600">
                        {t.patient?.fullName} · <span className="font-mono">{t.patientUidCode}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleGenerateTubes(t.id)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded cursor-pointer"
                    >
                      Generate Tubes &amp; Barcodes
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {specimens.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              No barcoded specimens generated yet. Register a Digital TRF first, then generate tubes here.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {specimens.map((s) => (
                <div key={s.id} className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge status={s.status} />
                    <div className="flex items-center gap-1.5">
                      {s.isRecollection && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 bg-amber-100 text-amber-900 rounded">
                          RECOLLECT
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-slate-500">{s.specimenUid}</span>
                    </div>
                  </div>

                  <BarcodeLabel
                    barcodeValue={s.barcodeValue}
                    qrPayload={s.qrPayload}
                    orderNumber={s.orderNumber}
                    patientName={s.patient?.fullName || s.patientUidCode}
                    patientId={s.patientUidCode}
                    sampleType={s.sampleType}
                    containerName={s.containerName}
                    capColor={s.containerCapColor}
                    volumeRequired={s.volumeRequired}
                    destinationLabCode={s.destinationLabCode || s.destinationLabId}
                    repeatability={s.repeatability}
                    integrityToken={s.integrityToken}
                    onPrint={() => void handleLogPrint(s.id)}
                  />

                  <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded p-2 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                        style={{ backgroundColor: capHex(s.containerCapColor) }}
                      />
                      <strong className="text-slate-900">{s.containerName}</strong> · {s.volumeRequired}
                    </div>
                    <div>Tests: <span className="font-mono">{s.testCodes.join(', ')}</span></div>
                    <div className="text-slate-500">{s.tubeInstructions}</div>
                    {s.collectorName && (
                      <div className="text-[#0F766E] font-medium pt-0.5">
                        Collected by {s.collectorName} · {s.collectedAt ? new Date(s.collectedAt).toLocaleString('en-IN') : ''}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {s.status === 'REGISTERED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCollectTarget(s);
                          setChecklist({
                            twoIdentifiersVerified: false,
                            correctTubeSelected: false,
                            minimumVolumeDrawn: false,
                            fastingVerified: true,
                            labelAppliedAtBedside: false,
                            invertedProperly: true,
                          });
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded cursor-pointer"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        <span>Checklist &amp; Draw</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void openCustody(s)}
                      className="inline-flex items-center gap-1 py-2 px-2.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Custody</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddContTrfId(s.trfId);
                        setNewContDest(s.destinationLabId);
                      }}
                      title="Add split/aliquot container"
                      className="inline-flex items-center gap-1 py-2 px-2.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                    >
                      <PackagePlus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB 2: SCAN, VALIDATE, ACCEPT / REJECT ---------------- */}
      {tab === 'accession' && (
        <div className="space-y-4">
          <form onSubmit={handleScanValidate} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <ScanBarcode className="w-4 h-4 text-[#0284C7]" />
              <span>Mandatory Barcode / QR Patient-Order Validator</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                required
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Scan Barcode or QR payload..."
                className="sm:col-span-2 px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-md"
              />
              <input
                type="text"
                value={expectedOrder}
                onChange={(e) => setExpectedOrder(e.target.value)}
                placeholder="Expected Order # (optional)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />
              <input
                type="text"
                value={expectedPatient}
                onChange={(e) => setExpectedPatient(e.target.value)}
                placeholder="Expected Patient ID (optional)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={scanContext}
                onChange={(e) => setScanContext(e.target.value as typeof scanContext)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-md"
              >
                <option value="VIEW">Verify Identity &amp; Order</option>
                <option value="ACCEPT">Validate Before Acceptance</option>
                <option value="RECEIVE">Validate At Receiving</option>
                <option value="DISPATCH">Validate Before Dispatch</option>
              </select>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
              >
                Validate Barcode
              </button>
            </div>

            {scanResult && (
              <div
                className={`p-3 rounded-md border text-xs flex items-start gap-2 ${
                  scanResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-rose-50 border-rose-300 text-rose-950 font-semibold'
                }`}
              >
                {scanResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                )}
                <div>{scanResult.message}</div>
              </div>
            )}
          </form>

          <div className="space-y-2.5">
            {specimens.map((s) => (
              <div key={s.id} className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-slate-900">{s.barcodeValue}</span>
                    <StatusBadge status={s.status} />
                    {s.repeatability === 'NON_REPEATABLE' && (
                      <span className="text-[10px] font-bold text-[#DC2626]">NON-REPEATABLE</span>
                    )}
                  </div>
                  <div className="text-slate-600">
                    {s.patient?.fullName} (<span className="font-mono">{s.patientUidCode}</span>) · Order{' '}
                    <span className="font-mono">{s.orderNumber}</span> · {s.containerName} →{' '}
                    <span className="font-mono">{s.destinationLabCode || s.destinationLabId}</span>
                  </div>
                  {s.rejectionReason && (
                    <div className="text-[#DC2626] font-medium">Rejected: {s.rejectionReason}</div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {['COLLECTED', 'RECEIVED', 'IN_TRANSIT'].includes(s.status) && (
                    <button
                      type="button"
                      onClick={() => void handleAcceptSpecimen(s)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F766E] rounded cursor-pointer"
                    >
                      Accept
                    </button>
                  )}
                  {!['REJECTED', 'ESCALATED_CLINICIAN', 'RECOLLECTION_REQUESTED'].includes(s.status) && (
                    <button
                      type="button"
                      onClick={() => {
                        setRejectTarget(s);
                        setRejectReason(rejectionReasons[0] || 'Hemolyzed specimen');
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] rounded cursor-pointer"
                    >
                      Reject
                    </button>
                  )}
                  {s.status === 'REJECTED' && s.repeatability === 'REPEATABLE' && (
                    <button
                      type="button"
                      onClick={() => void handleRecollect(s)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 rounded cursor-pointer"
                    >
                      Issue Recollection
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void openCustody(s)}
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 rounded cursor-pointer"
                  >
                    Custody
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------------- TAB 3: MOBILE-FRIENDLY DISPATCH & TRANSIT ---------------- */}
      {tab === 'logistics' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateManifest} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-[#0284C7]" />
              <span>Create Dispatch Manifest ({dispatchableSpecs.length} Ready)</span>
            </h3>

            {dispatchableSpecs.length === 0 ? (
              <div className="text-xs text-slate-500 p-3 bg-slate-50 rounded border border-dashed border-slate-200">
                Collect at least one specimen in Phlebotomy before dispatching a manifest.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {dispatchableSpecs.map((s) => {
                  const checked = selectedSpecIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`p-2.5 rounded border text-xs flex items-center gap-2 cursor-pointer ${
                        checked ? 'bg-sky-50 border-[#0284C7]' : 'bg-white border-slate-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedSpecIds((prev) =>
                            prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id],
                          )
                        }
                      />
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-slate-900 truncate">{s.barcodeValue}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {s.containerName} → {s.destinationLabCode || s.destinationLabId}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <select value={originBranchId} onChange={(e) => setOriginBranchId(e.target.value)} className="px-2.5 py-2 border border-slate-200 rounded">
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>From: {b.branchCode} ({b.city})</option>
                ))}
              </select>
              <select value={destLabId} onChange={(e) => setDestLabId(e.target.value)} className="px-2.5 py-2 border border-slate-200 rounded">
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>To: {b.branchCode} ({b.city})</option>
                ))}
              </select>
              <select value={transportMode} onChange={(e) => setTransportMode(e.target.value as typeof transportMode)} className="px-2.5 py-2 border border-slate-200 rounded">
                <option value="COURIER">Courier Service</option>
                <option value="BUS">Intercity Bus Parcel</option>
                <option value="DEDICATED_VAN">Dedicated Cold-Chain Van</option>
                <option value="BIKE_RUNNER">Local Bike Runner</option>
                <option value="AIR_CARGO">Air Cargo</option>
              </select>
              <input type="number" step="0.1" value={dispatchTempC} onChange={(e) => setDispatchTempC(e.target.value)} placeholder="Dispatch Temp °C" className="px-2.5 py-2 font-mono border border-slate-200 rounded" />
              <input type="text" required value={carrierName} onChange={(e) => setCarrierName(e.target.value)} placeholder="Courier / Bus Operator Name *" className="px-2.5 py-2 border border-slate-200 rounded" />
              <input type="text" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} placeholder="Bus / Vehicle # (optional)" className="px-2.5 py-2 font-mono border border-slate-200 rounded" />
              <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="Driver / Runner Name" className="px-2.5 py-2 border border-slate-200 rounded" />
              <input type="tel" value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} placeholder="Runner Mobile #" className="px-2.5 py-2 font-mono border border-slate-200 rounded" />
              <input type="text" value={waybillNo} onChange={(e) => setWaybillNo(e.target.value)} placeholder="Waybill / Ticket / Docket #" className="sm:col-span-2 px-2.5 py-2 font-mono border border-slate-200 rounded" />
              <button
                type="submit"
                className="sm:col-span-2 py-2 px-4 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer"
              >
                Dispatch Manifest ({selectedSpecIds.length} Tubes)
              </button>
            </div>
          </form>

          {/* Active Manifests */}
          <div className="space-y-3">
            {manifests.map((m) => (
              <div key={m.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{m.manifestNumber}</span>
                      <StatusBadge status={m.status} />
                      <span className="text-[11px] font-mono text-slate-500">
                        {m.originBranch?.branchCode || m.originBranchId} → {m.destinationLab?.branchCode || m.destinationLabId}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      {m.transportMode} · {m.carrierName}
                      {m.vehicleOrBusNo ? ` · ${m.vehicleOrBusNo}` : ''}
                      {m.waybillNo ? ` · Docket: ${m.waybillNo}` : ''}
                      {m.driverPhone && (
                        <a href={`tel:${m.driverPhone}`} className="ml-2 text-[#0284C7] font-mono underline">
                          Call {m.driverOrRunnerName || m.driverPhone}
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">
                    <Thermometer className="w-3.5 h-3.5 inline mr-1" />
                    Dispatch: {m.dispatchTempC ?? '—'}°C · {m.currentLocation || 'In transit'}
                  </div>
                </div>

                {/* Temperature Checkpoint Row */}
                <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded p-2">
                  <input
                    type="number"
                    step="0.1"
                    value={cpTemps[m.id] ?? ''}
                    onChange={(e) => setCpTemps((p) => ({ ...p, [m.id]: e.target.value }))}
                    placeholder="Temp °C"
                    className="w-24 px-2 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded"
                  />
                  <input
                    type="text"
                    value={cpLocs[m.id] ?? ''}
                    onChange={(e) => setCpLocs((p) => ({ ...p, [m.id]: e.target.value }))}
                    placeholder="Transit checkpoint / city"
                    className="flex-1 min-w-[140px] px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => void handleLogTemp(m.id)}
                    className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0284C7] rounded cursor-pointer"
                  >
                    Log Temp
                  </button>
                </div>

                {/* Temperature history strip */}
                {m.temperatureLogs.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {m.temperatureLogs.slice(0, 5).map((tl) => (
                      <span
                        key={tl.id}
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          tl.isExcursion
                            ? 'bg-rose-50 border-rose-200 text-[#DC2626] font-bold'
                            : 'bg-emerald-50 border-emerald-200 text-[#0F766E]'
                        }`}
                      >
                        {tl.temperatureC}°C @ {tl.checkpointLocation}
                      </span>
                    ))}
                  </div>
                )}

                {/* Per-Tube Receiving Confirmation */}
                <div className="space-y-1.5 border-t border-slate-100 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      step="0.1"
                      value={recvTemps[m.id] ?? ''}
                      onChange={(e) => setRecvTemps((p) => ({ ...p, [m.id]: e.target.value }))}
                      placeholder="Recv Temp °C"
                      className="w-28 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded"
                    />
                    <input
                      type="text"
                      value={recvNotes[m.id] ?? ''}
                      onChange={(e) => setRecvNotes((p) => ({ ...p, [m.id]: e.target.value }))}
                      placeholder="Condition / damage note"
                      className="flex-1 min-w-[140px] px-2 py-1 text-[11px] border border-slate-200 rounded"
                    />
                  </div>
                  {m.items.map((it) => (
                    <div
                      key={it.id}
                      className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">{it.barcodeValue}</span>
                        <StatusBadge status={it.receiveStatus} />
                      </div>
                      {it.receiveStatus === 'PENDING' && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleReceiveItem(m.id, it.barcodeValue, 'RECEIVED')}
                            className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0F766E] rounded cursor-pointer"
                          >
                            Received OK
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReceiveItem(m.id, it.barcodeValue, 'DAMAGED')}
                            className="px-2.5 py-1 text-[11px] font-semibold text-white bg-amber-600 rounded cursor-pointer"
                          >
                            Damaged
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReceiveItem(m.id, it.barcodeValue, 'MISSING')}
                            className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#DC2626] rounded cursor-pointer"
                          >
                            Missing
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------------- TAB 4: ALERTS & CHAIN OF CUSTODY ---------------- */}
      {tab === 'alerts' && (
        <div className="space-y-3">
          {alerts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              No specimen, cold-chain, mismatch, or escalation alerts.
            </div>
          ) : (
            alerts.map((a) => (
              <div
                key={a.id}
                className={`border rounded-lg p-4 space-y-2 text-xs ${
                  a.status === 'OPEN'
                    ? 'bg-rose-50 border-rose-200'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={a.alertType} />
                    <StatusBadge status={a.status} />
                    <span className="text-[11px] font-mono text-slate-500">{a.branchId}</span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {new Date(a.createdAt).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="text-slate-900 font-medium">{a.message}</div>
                {a.status === 'OPEN' ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <input
                      type="text"
                      value={resolveNotes[a.id] ?? ''}
                      onChange={(e) => setResolveNotes((p) => ({ ...p, [a.id]: e.target.value }))}
                      placeholder="Resolution / corrective action note..."
                      className="flex-1 min-w-[200px] px-2.5 py-1.5 bg-white border border-rose-200 rounded"
                    />
                    <button
                      type="button"
                      onClick={() => void handleResolveAlert(a.id)}
                      className="px-3 py-1.5 font-semibold text-white bg-slate-900 rounded cursor-pointer"
                    >
                      Resolve Alert
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-emerald-800">
                    Resolved by {a.resolvedByName}: {a.resolutionNote}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* ---------------- MODAL: PHLEBOTOMY CHECKLIST ---------------- */}
      {collectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmCollect} className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Phlebotomy Checklist — {collectTarget.barcodeValue}
              </h3>
              <button type="button" onClick={() => setCollectTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="text-xs bg-slate-50 border border-slate-200 rounded p-2.5">
              <strong>{collectTarget.patient?.fullName}</strong> ({collectTarget.patientUidCode}) ·{' '}
              {collectTarget.containerName} · <strong>{collectTarget.volumeRequired}</strong>
            </div>
            <div className="space-y-2 text-xs">
              {(
                [
                  ['twoIdentifiersVerified', 'Verified patient with 2 identifiers (Name + ID/Phone) *'],
                  ['correctTubeSelected', 'Confirmed correct tube & cap color *'],
                  ['minimumVolumeDrawn', `Drawn minimum required volume (${collectTarget.volumeRequired}) *`],
                  ['fastingVerified', 'Checked fasting status requirement'],
                  ['labelAppliedAtBedside', 'Applied printed Code 128 + QR label at bedside *'],
                  ['invertedProperly', 'Gentle inversion / handling instruction followed'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checklist[key]}
                    onChange={(e) => setChecklist((c) => ({ ...c, [key]: e.target.checked }))}
                    className="mt-0.5"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCollectTarget(null)} className="px-3 py-1.5 text-xs border border-slate-200 rounded cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0284C7] rounded cursor-pointer">Confirm Collection</button>
            </div>
          </form>
        </div>
      )}

      {/* ---------------- MODAL: REJECT SPECIMEN ---------------- */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleRejectSpecimen} className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Reject Specimen — {rejectTarget.barcodeValue}</h3>
              <button type="button" onClick={() => setRejectTarget(null)} className="cursor-pointer"><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            {rejectTarget.repeatability !== 'REPEATABLE' && (
              <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-900 font-semibold">
                {rejectTarget.repeatability}: Routine recollection is BLOCKED. Rejecting will automatically escalate to Pathologist &amp; Ordering Clinician.
              </div>
            )}
            <select value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded">
              {rejectionReasons.map((r) => (<option key={r} value={r}>{r}</option>))}
            </select>
            <textarea rows={2} value={rejectNotes} onChange={(e) => setRejectNotes(e.target.value)} placeholder="Additional notes / clinician notified..." className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectTarget(null)} className="px-3 py-1.5 text-xs border border-slate-200 rounded cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold text-white bg-[#DC2626] rounded cursor-pointer">Confirm Rejection</button>
            </div>
          </form>
        </div>
      )}

      {/* ---------------- MODAL: ADD EXTRA CONTAINER ---------------- */}
      {addContTrfId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleAddContainer} className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Add Extra Container / Aliquot</h3>
              <button type="button" onClick={() => setAddContTrfId(null)} className="cursor-pointer"><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            <input type="text" required value={newContSample} onChange={(e) => setNewContSample(e.target.value)} placeholder="Sample Type" className="w-full px-3 py-2 border border-slate-200 rounded" />
            <input type="text" required value={newContName} onChange={(e) => setNewContName(e.target.value)} placeholder="Container / Tube Name" className="w-full px-3 py-2 border border-slate-200 rounded" />
            <input type="text" required value={newContVol} onChange={(e) => setNewContVol(e.target.value)} placeholder="Volume Required" className="w-full px-3 py-2 border border-slate-200 rounded" />
            <select value={newContDest} onChange={(e) => setNewContDest(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded">
              {branches.map((b) => (<option key={b.id} value={b.id}>Dest: {b.branchCode} ({b.name})</option>))}
            </select>
            <select value={newContRepeat} onChange={(e) => setNewContRepeat(e.target.value as typeof newContRepeat)} className="w-full px-3 py-2 border border-slate-200 rounded">
              <option value="REPEATABLE">REPEATABLE</option>
              <option value="LIMITED_REPEAT">LIMITED_REPEAT</option>
              <option value="NON_REPEATABLE">NON_REPEATABLE (Biopsy/CSF/FFPE)</option>
            </select>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setAddContTrfId(null)} className="px-3 py-1.5 border border-slate-200 rounded cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-1.5 font-semibold text-white bg-slate-900 rounded cursor-pointer">Add Tube</button>
            </div>
          </form>
        </div>
      )}

      {/* ---------------- MODAL: CHAIN OF CUSTODY ---------------- */}
      {custodyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-5 space-y-3 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Chain of Custody — {custodyTarget.barcodeValue}</h3>
                <div className="text-[11px] font-mono text-slate-500">Order {custodyTarget.orderNumber} · {custodyTarget.patientUidCode}</div>
              </div>
              <button type="button" onClick={() => setCustodyTarget(null)} className="cursor-pointer"><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            <div className="space-y-2 text-xs">
              {custodyEvents.length === 0 ? (
                <div className="text-slate-500">No custody events logged yet.</div>
              ) : (
                custodyEvents.map((ev) => (
                  <div key={ev.id} className="p-2.5 border-l-2 border-[#0284C7] bg-slate-50 rounded-r space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{ev.eventType.replace(/_/g, ' ')}</span>
                      <span className="text-[10px] font-mono text-slate-500">{new Date(ev.createdAt).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {ev.actorName} ({ev.actorRole}) · {ev.locationName}
                      {ev.temperatureC ? ` · ${ev.temperatureC}°C` : ''}
                      {ev.manifestNumber ? ` · ${ev.manifestNumber}` : ''}
                    </div>
                    {ev.notes && <div className="text-[11px] text-slate-500">{ev.notes}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
