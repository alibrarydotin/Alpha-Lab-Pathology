import React, { useMemo, useState } from 'react';
import { Search, CheckCircle2, Lock, AlertCircle, FileText, ArrowRight } from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { ACTIVE_OFFERS } from '../../data/networkCatalog';
import {
  evaluateReportReleaseGate,
  maskPatientTrfForPublicTracking,
  resolvePerformingLabNablScope,
  TrfInputSchema,
} from '../../lib/validation';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PrintableReportPdf } from '../../components/common/PrintableReportPdf';

export function PublicTestsAndBooking({
  initialTab = 'tests',
}: {
  initialTab?: 'tests' | 'packages' | 'book' | 'track';
}) {
  const {
    testCatalog,
    healthPackages,
    branches,
    accreditedScopes,
    trfs,
    results,
    invoices,
    criticalAlerts,
    createTrfOrder,
  } = useAppState();

  const [tab, setTab] = useState<'tests' | 'packages' | 'book' | 'track'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedMethod, setSelectedMethod] = useState<string>('All');
  const [selectedTests, setSelectedTests] = useState<string[]>(['CBC-01']);

  // Booking form state
  const [branchId, setBranchId] = useState('LAB-DEL-01');
  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('35');
  const [patientGender, setPatientGender] = useState<'M' | 'F' | 'O'>('M');
  const [collectionMode, setCollectionMode] = useState<'WALK_IN' | 'HOME_COLLECTION'>('HOME_COLLECTION');
  const [clinicalHistory, setClinicalHistory] = useState('');
  const [dpdpConsent, setDpdpConsent] = useState(false);
  const [bookingFeedback, setBookingFeedback] = useState<{
    ok: boolean;
    message: string;
    orderNumber?: string;
  } | null>(null);

  // Track & Download state
  const [trackOrderInput, setTrackOrderInput] = useState('ALP-2612-1001');
  const [previewOrderNumber, setPreviewOrderNumber] = useState<string | null>(null);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(testCatalog.map((t) => t.category)))],
    [testCatalog],
  );
  const methods = useMemo(
    () => ['All', ...Array.from(new Set(testCatalog.map((t) => t.specialtyDeck)))],
    [testCatalog],
  );

  const filteredTests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return testCatalog.filter((t) => {
      if (!t.active) return false;
      if (selectedCategory !== 'All' && t.category !== selectedCategory) return false;
      if (selectedMethod !== 'All' && t.specialtyDeck !== selectedMethod) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.testCode.toLowerCase().includes(q) ||
        t.method.toLowerCase().includes(q) ||
        t.sampleType.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, selectedCategory, selectedMethod, testCatalog]);

  const toggleTest = (code: string) => {
    setSelectedTests((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const selectedItems = testCatalog.filter((t) => selectedTests.includes(t.testCode));
  const totalMrp = selectedItems.reduce((sum, t) => sum + t.mrpInr, 0);
  const totalOffer = selectedItems.reduce((sum, t) => sum + t.offerPriceInr, 0);

  const handleBookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingFeedback(null);

    const parsed = TrfInputSchema.safeParse({
      branchId,
      patientName,
      patientAge: Number(patientAge),
      patientGender,
      clinicalHistory,
      testCodes: selectedTests,
      collectionMode,
      dpdpConsentAccepted: dpdpConsent,
    });

    if (!parsed.success) {
      setBookingFeedback({
        ok: false,
        message: parsed.error.issues[0]?.message || 'Please complete all required fields.',
      });
      return;
    }

    const num = `ALP-${new Date().getFullYear().toString().slice(-2)}${String(
      Date.now(),
    ).slice(-5)}`;
    const trfId = `TRF-${Date.now()}`;

    const newTrf = {
      id: trfId,
      orderNumber: num,
      branchId,
      patientName: parsed.data.patientName,
      patientAge: parsed.data.patientAge,
      patientGender: parsed.data.patientGender,
      patientPhoneMasked: '+91-98*** **000',
      uhid: `UHID-${Date.now().toString().slice(-6)}`,
      clinicalHistory: parsed.data.clinicalHistory,
      testCodes: parsed.data.testCodes,
      collectionMode: parsed.data.collectionMode,
      status: 'REGISTERED' as const,
      billingStatus: 'UNPAID' as const,
      grossMrpInr: totalMrp,
      discountInr: totalMrp - totalOffer,
      netPayableInr: totalOffer,
      paidAmountInr: 0,
      dpdpConsentAccepted: true,
      dpdpConsentTimestamp: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    const branchObj = branches.find((b) => b.id === branchId);
    const newSpecs = selectedItems.map((item, idx) => ({
      id: `SPEC-${Date.now()}-${idx}`,
      trfId,
      orderNumber: num,
      barcodeValue: `ALP-${branchObj?.branchCode.slice(4, 7) || 'IND'}-${Date.now().toString().slice(-5)}${idx}`,
      branchId,
      destinationLabId: item.defaultPerformingLabId,
      sampleType: item.sampleType,
      containerType: item.containerType,
      repeatability: item.specimenRepeatability,
      status: 'REGISTERED' as const,
      repeatBlocked: item.specimenRepeatability === 'NON_REPEATABLE',
      isOutsourced: item.isOutsourced,
      custodyEvents: [
        {
          id: `CE-${Date.now()}-${idx}`,
          timestamp: new Date().toISOString(),
          actorName: 'Online Self-Booking',
          actorRole: 'PATIENT' as const,
          action: 'REGISTERED' as const,
          locationName: branchObj?.name || branchId,
        },
      ],
    }));

    const newInv = {
      id: `INV-${Date.now()}`,
      invoiceNumber: `INV-${Date.now().toString().slice(-6)}`,
      trfId,
      orderNumber: num,
      branchId,
      patientName: parsed.data.patientName,
      sourceType: 'RETAIL' as const,
      grossMrpInr: totalMrp,
      discountInr: totalMrp - totalOffer,
      netPayableInr: totalOffer,
      paidInr: 0,
      paymentMode: 'GATEWAY_VERIFIED' as const,
      settlementStatus: 'UNPAID' as const,
      gatewayVerified: false,
      emergencyOverride: false,
      createdAt: new Date().toISOString(),
    };

    await createTrfOrder(newTrf, newSpecs, newInv);
    setBookingFeedback({
      ok: true,
      message:
        'Digital TRF registered. Your barcode requisition is queued; online prepayment or centre settlement is required before final report download.',
      orderNumber: num,
    });
    setTrackOrderInput(num);
  };

  const trackedTrf = trfs.find(
    (t) => t.orderNumber.toUpperCase() === trackOrderInput.trim().toUpperCase(),
  );
  const trackedInvoice = trackedTrf ? invoices.find((i) => i.trfId === trackedTrf.id) : undefined;
  const trackedResults = trackedTrf ? results.filter((r) => r.trfId === trackedTrf.id) : [];
  const hasCritical = trackedTrf
    ? criticalAlerts.some((a) => a.trfId === trackedTrf.id && !a.acknowledged)
    : false;
  const releaseCheck = trackedInvoice
    ? evaluateReportReleaseGate(trackedInvoice, hasCritical)
    : { canReleaseReport: false, reason: 'No settled invoice linked.', requiresAccountsApproval: true };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
            Diagnostic Test Directory, Packages &amp; Sample Tracking
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Every test explicitly displays specimen requirements, performing laboratory assignment,
            and assay-specific NABL ISO 15189:2022 accreditation scope.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          {(
            [
              ['tests', 'Tests & Methods'],
              ['packages', 'Packages & Offers'],
              ['book', `Book Test (${selectedTests.length})`],
              ['track', 'Track & Download'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'tests' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search test name, code (e.g., CBC-01, HISTO-BX-01), method, or specimen..."
                className="w-full pl-9 pr-4 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0284C7]"
              />
            </div>
            <div className="md:col-span-3">
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                aria-label="Filter by category"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    Category: {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <select
                value={selectedMethod}
                onChange={(e) => setSelectedMethod(e.target.value)}
                aria-label="Filter by specialty deck"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
              >
                {methods.map((m) => (
                  <option key={m} value={m}>
                    Specialty: {m.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredTests.map((t) => {
              const lab = branches.find((b) => b.id === t.defaultPerformingLabId);
              const scope = resolvePerformingLabNablScope(lab, t.testCode, accreditedScopes);
              const isSelected = selectedTests.includes(t.testCode);
              return (
                <div
                  key={t.testCode}
                  className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-slate-700">
                            {t.testCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{t.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>TAT {t.tatHours}h</span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 mt-1">{t.name}</h3>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-base font-bold font-mono text-slate-900">
                          ₹{t.offerPriceInr}
                        </div>
                        {t.offerPriceInr < t.mrpInr && (
                          <div className="text-xs font-mono text-slate-400 line-through">
                            ₹{t.mrpInr}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1 pt-1">
                      <div>
                        <span className="font-semibold text-slate-800">Method:</span> {t.method}
                      </div>
                      <div>
                        <span className="font-semibold text-slate-800">Specimen:</span>{' '}
                        {t.sampleType} ({t.containerType} · {t.volumeRequired})
                      </div>
                      <div>
                        <span className="font-semibold text-slate-800">Performing Lab:</span>{' '}
                        {scope.performingLabName}
                        {t.isOutsourced ? ' (Outsourced Reference)' : ''}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                        <span
                          className={
                            scope.isNablAccreditedForTest
                              ? 'font-semibold text-[#0F766E]'
                              : 'text-slate-500'
                          }
                        >
                          {scope.isNablAccreditedForTest
                            ? `● NABL Accredited Scope (${scope.nablCertNo})`
                            : '○ Non-NABL Scope Assay'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            t.specimenRepeatability === 'NON_REPEATABLE'
                              ? 'font-semibold text-[#DC2626]'
                              : 'text-slate-600'
                          }
                        >
                          {t.specimenRepeatability.replace(/_/g, ' ')} Specimen
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
                    <span className="text-[11px] text-slate-500 truncate">
                      {t.fastingRequired ? '8–10h fasting recommended' : 'No fasting required'}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleTest(t.testCode)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-slate-900 text-white hover:bg-slate-800'
                      }`}
                    >
                      {isSelected ? 'Added to Booking' : 'Select Test'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'packages' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {healthPackages.filter((pkg) => pkg.active !== false).map((pkg) => (
              <div
                key={pkg.id}
                className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="text-xs text-slate-500">
                    {pkg.testCodes.length} Profiles Included ·{' '}
                    {pkg.fastingRequired ? 'Fasting Required' : 'Non-Fasting'}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">{pkg.name}</h3>
                  <p className="text-xs text-slate-600">{pkg.tagline}</p>
                  <div className="text-[11px] text-slate-500 pt-1">Ideal for: {pkg.idealFor}</div>
                  <div className="text-xs font-mono text-slate-700 pt-1">
                    Tests: {pkg.testCodes.join(', ')}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <div className="tabular-nums">
                    <span className="text-lg font-bold font-mono text-slate-900">
                      ₹{pkg.offerPriceInr}
                    </span>
                    <span className="text-xs font-mono text-slate-400 line-through ml-2">
                      ₹{pkg.mrpInr}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTests(pkg.testCodes);
                      setTab('book');
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-[#0284C7] hover:bg-[#0369A1] text-white rounded-md cursor-pointer whitespace-nowrap"
                  >
                    Book Package
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-6">
            <h2 className="text-base font-bold text-slate-900 mb-4">Approved Network Offers</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {ACTIVE_OFFERS.map((offer) => (
                <div
                  key={offer.id}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-xs font-mono font-semibold text-[#0284C7]">
                      CODE: {offer.code} · {offer.discountPercent}% OFF
                    </div>
                    <div className="text-sm font-bold text-slate-900 mt-0.5">{offer.title}</div>
                    <div className="text-xs text-slate-600 mt-1">{offer.description}</div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      Approved by {offer.approvedBy} · Valid until {offer.validUntil}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'book' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form
            onSubmit={handleBookSubmit}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">
              Book Diagnostic Test / Request Home Collection
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Patient Full Name
                </label>
                <input
                  type="text"
                  required
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="As on government ID"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Age (Yrs)</label>
                  <input
                    type="number"
                    min={0}
                    max={125}
                    required
                    value={patientAge}
                    onChange={(e) => setPatientAge(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                  <select
                    value={patientGender}
                    onChange={(e) => setPatientGender(e.target.value as 'M' | 'F' | 'O')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  >
                    <option value="M">Male</option>
                    <option value="F">Female</option>
                    <option value="O">Other</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Collection Branch / Hub
                </label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                >
                  {branches
                    .filter((b) => b.status === 'ACTIVE' && b.branchType !== 'REFERENCE_LAB')
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.city} — {b.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Collection Mode
                </label>
                <select
                  value={collectionMode}
                  onChange={(e) =>
                    setCollectionMode(e.target.value as 'WALK_IN' | 'HOME_COLLECTION')
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                >
                  <option value="HOME_COLLECTION">Home Phlebotomy Collection</option>
                  <option value="WALK_IN">Walk-In Centre Visit</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Clinical History / Medications / Symptoms (Optional)
              </label>
              <textarea
                rows={2}
                value={clinicalHistory}
                onChange={(e) => setClinicalHistory(e.target.value)}
                placeholder="Mention anticoagulants, thyroid medication, fever duration, or clinician notes..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={dpdpConsent}
                onChange={(e) => setDpdpConsent(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I provide explicit DPDP Act 2023 consent for diagnostic specimen processing,
                authorized pathologist review, and encrypted report delivery across Alpha Lab
                Pathology&apos;s designated processing laboratories.
              </span>
            </label>

            {bookingFeedback && (
              <div
                className={`p-3 rounded text-xs flex items-start gap-2 border ${
                  bookingFeedback.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {bookingFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <div>{bookingFeedback.message}</div>
                  {bookingFeedback.orderNumber && (
                    <button
                      type="button"
                      onClick={() => setTab('track')}
                      className="mt-2 inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                    >
                      <span>Track Order {bookingFeedback.orderNumber}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <button
              type="submit"
              className="w-full sm:w-auto px-5 py-2.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-md cursor-pointer"
            >
              Confirm Digital TRF Booking
            </button>
          </form>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4 h-fit">
            <h3 className="text-sm font-bold text-slate-900">Selected Assays ({selectedItems.length})</h3>
            {selectedItems.length === 0 ? (
              <p className="text-xs text-slate-500">
                No tests selected. Return to Tests &amp; Methods to choose assays.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {selectedItems.map((item) => (
                  <div key={item.testCode} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">{item.name}</div>
                      <div className="text-slate-500 font-mono">{item.testCode} · {item.sampleType}</div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-semibold tabular-nums">₹{item.offerPriceInr}</span>
                      <button
                        type="button"
                        onClick={() => toggleTest(item.testCode)}
                        className="text-rose-600 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-slate-200 pt-3 space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-slate-500">
                <span>Total MRP</span>
                <span className="font-mono">₹{totalMrp}</span>
              </div>
              <div className="flex justify-between text-[#0F766E]">
                <span>Approved Offer Savings</span>
                <span className="font-mono">-₹{totalMrp - totalOffer}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1">
                <span>Net Payable</span>
                <span className="font-mono">₹{totalOffer}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'track' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              Track Sample Custody &amp; Download Verified Report
            </h2>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={trackOrderInput}
                onChange={(e) => setTrackOrderInput(e.target.value)}
                placeholder="Enter TRF / Order Number (e.g., ALP-2612-1001, ALP-2612-1002)"
                className="flex-1 px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
              />
              <div className="flex flex-wrap gap-2">
                {['ALP-2612-1001', 'ALP-2612-1002', 'ALP-2612-1004'].map((sampleOrder) => (
                  <button
                    key={sampleOrder}
                    type="button"
                    onClick={() => setTrackOrderInput(sampleOrder)}
                    className="px-2.5 py-1.5 text-xs font-mono bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
                  >
                    {sampleOrder}
                  </button>
                ))}
              </div>
            </div>

            {trackedTrf ? (
              <div className="border-t border-slate-200 pt-4 space-y-4">
                {(() => {
                  const masked = maskPatientTrfForPublicTracking(trackedTrf);
                  return (
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-4 text-xs">
                      <div>
                        <div className="text-slate-500">Order Number</div>
                        <div className="font-mono font-bold text-slate-900 mt-0.5">
                          {masked.orderNumber}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Masked Patient (DPDP)</div>
                        <div className="font-semibold text-slate-900 mt-0.5">{masked.initials}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">Specimen Status</div>
                        <div className="mt-0.5">
                          <StatusBadge status={masked.status} />
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Billing Status</div>
                        <div className="mt-0.5">
                          <StatusBadge status={trackedTrf.billingStatus} />
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Assays Ordered</div>
                        <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                          {masked.testCount}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="bg-slate-50 border border-slate-200 rounded p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="text-xs space-y-1">
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      {releaseCheck.canReleaseReport ? (
                        <FileText className="w-4 h-4 text-[#0F766E]" />
                      ) : (
                        <Lock className="w-4 h-4 text-[#D97706]" />
                      )}
                      <span>Report Release Gate</span>
                    </div>
                    <p className="text-slate-600">{releaseCheck.reason}</p>
                  </div>

                  {releaseCheck.canReleaseReport && trackedResults.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setPreviewOrderNumber(trackedTrf.orderNumber)}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      View / Download Report PDF
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                      {trackedResults.length === 0 ? 'Report In Progress' : 'Settlement Required'}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500 pt-2">
                No order matched <span className="font-mono">{trackOrderInput}</span>.
              </div>
            )}
          </div>

          {previewOrderNumber && trackedTrf && (
            <PrintableReportPdf
              trf={trackedTrf}
              results={trackedResults}
              collectionBranch={branches.find((b) => b.id === trackedTrf.branchId)}
              onClose={() => setPreviewOrderNumber(null)}
            />
          )}
        </div>
      )}
    </section>
  );
}
