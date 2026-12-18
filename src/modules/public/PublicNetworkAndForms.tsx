import React, { useState } from 'react';
import { ShieldCheck, Building2, CheckCircle2, AlertCircle, MapPin } from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { CentreLocatorMap } from '../../components/maps/CentreLocatorMap';
import {
  PATHOLOGIST_PROFILES,
  PUBLIC_BLOG_ARTICLES,
  PUBLIC_FAQS,
} from '../../data/networkCatalog';
import { FranchiseEnquirySchema, PublicEnquirySchema } from '../../lib/validation';

export function PublicNetworkDirectory() {
  const { branches, accreditedScopes, testCatalog, submitFranchiseEnquiry, submitPublicEnquiry } =
    useAppState();
  const [subTab, setSubTab] = useState<'labs' | 'pathologists' | 'accreditation' | 'partners'>(
    'labs',
  );
  const [selectedLabId, setSelectedLabId] = useState('LAB-DEL-01');

  // Doctor / Corporate / Health Camp form state
  const [partnerType, setPartnerType] = useState<'DOCTOR_REG' | 'CORPORATE_CHECKUP' | 'HEALTH_CAMP'>(
    'DOCTOR_REG',
  );
  const [pName, setPName] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pCity, setPCity] = useState('');
  const [pNotes, setPNotes] = useState('');
  const [pStatus, setPStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  // Franchise form state
  const [fName, setFName] = useState('');
  const [fCity, setFCity] = useState('');
  const [fState, setFState] = useState('MH');
  const [fPhone, setFPhone] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fStatus, setFStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const processingLabs = branches.filter((b) => b.isProcessingLab);

  const handlePartnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPStatus(null);
    const parsed = PublicEnquirySchema.safeParse({
      enquiryType: partnerType,
      name: pName,
      phone: pPhone,
      city: pCity,
      notes: pNotes,
    });
    if (!parsed.success) {
      setPStatus({ ok: false, msg: parsed.error.issues[0]?.message || 'Check inputs.' });
      return;
    }
    try {
      const refId = await submitPublicEnquiry({
        enquiryType: parsed.data.enquiryType,
        name: parsed.data.name,
        phone: parsed.data.phone,
        city: parsed.data.city,
        notes: parsed.data.notes,
      });
      setPStatus({
        ok: true,
        msg: `Submitted cleanly (Ref: ${refId}). Doctor registrations are verified against NMC/State Medical Council registries without referral incentives.`,
      });
      setPName('');
      setPPhone('');
      setPCity('');
      setPNotes('');
    } catch (err) {
      setPStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Unable to submit enquiry.',
      });
    }
  };

  const handleFranchiseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFStatus(null);
    const parsed = FranchiseEnquirySchema.safeParse({
      applicantName: fName,
      city: fCity,
      stateCode: fState,
      phone: fPhone,
      email: fEmail,
    });
    if (!parsed.success) {
      setFStatus({ ok: false, msg: parsed.error.issues[0]?.message || 'Check franchise inputs.' });
      return;
    }
    try {
      const refId = await submitFranchiseEnquiry(parsed.data);
      setFStatus({
        ok: true,
        msg: `Franchise application logged (Ref: ${refId}). Site inspection and state compliance verification will follow.`,
      });
      setFName('');
      setFCity('');
      setFPhone('');
      setFEmail('');
    } catch (err) {
      setFStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Unable to submit franchise enquiry.',
      });
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
            Processing Laboratories, Pathologists &amp; Network Accreditation
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Full transparency into where assays are processed, individual pathologist credentials,
            and test-specific NABL ISO 15189:2022 scopes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          {(
            [
              ['labs', 'Processing Labs'],
              ['pathologists', 'Pathologists'],
              ['accreditation', 'Accreditation Scope'],
              ['partners', 'Doctors · Franchise · Camps'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubTab(k)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                subTab === k
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'labs' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {processingLabs.map((lab) => {
            const labScopes = accreditedScopes.filter((s) => s.branchId === lab.id && s.active);
            return (
              <div key={lab.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-xs text-slate-500">
                      {lab.branchCode} · {lab.branchType.replace(/_/g, ' ')}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">{lab.name}</h3>
                  </div>
                  <Building2 className="w-5 h-5 text-[#0284C7] shrink-0" />
                </div>
                <p className="text-xs text-slate-600">
                  {lab.address}, {lab.city}, {lab.stateCode} - {lab.pincode}
                </p>
                <div className="text-xs text-slate-600">
                  {lab.timings} · {lab.phone}
                </div>
                <div className="pt-2 border-t border-slate-100 text-xs">
                  {lab.isNablAccredited ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E]">
                      <ShieldCheck className="w-4 h-4" />
                      NABL Accredited ({lab.nablCertNo}) · {labScopes.length} Verified Assays in Scope
                    </span>
                  ) : (
                    <span className="text-slate-600">
                      Authorized Processing Laboratory · Currently Non-NABL Scope
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'pathologists' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {PATHOLOGIST_PROFILES.map((docProf) => {
            const lab = branches.find((b) => b.id === docProf.primaryLabId);
            return (
              <div key={docProf.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="text-xs font-mono text-[#0284C7]">
                  Reg: {docProf.councilRegNo} · {docProf.experienceYears} yrs exp
                </div>
                <h3 className="text-base font-bold text-slate-900">{docProf.name}</h3>
                <div className="text-xs font-medium text-slate-700">{docProf.qualification}</div>
                <div className="text-xs text-slate-600">{docProf.specialty}</div>
                <p className="text-xs text-slate-600 leading-relaxed pt-1">{docProf.bio}</p>
                <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                  Primary Lab: {lab?.name}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'accreditation' && (
        <div className="space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-700">
            <strong className="text-slate-900">Scope Accuracy Policy:</strong> NABL accreditation
            is granted strictly to specific processing laboratories for specific test methods. Inspect
            each processing facility&apos;s verified test scope below.
          </div>

          <div className="flex flex-wrap gap-2">
            {processingLabs.map((lab) => (
              <button
                key={lab.id}
                type="button"
                onClick={() => setSelectedLabId(lab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                  selectedLabId === lab.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {lab.branchCode} ({lab.city})
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2.5 px-4 font-semibold">Test Code</th>
                  <th className="py-2.5 px-4 font-semibold">Assay Name</th>
                  <th className="py-2.5 px-4 font-semibold">Discipline</th>
                  <th className="py-2.5 px-4 font-semibold">Cert No.</th>
                  <th className="py-2.5 px-4 font-semibold">Valid Until</th>
                  <th className="py-2.5 px-4 font-semibold">Scope Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {testCatalog.map((t) => {
                  const sc = accreditedScopes.find(
                    (s) => s.branchId === selectedLabId && s.testCode === t.testCode && s.active,
                  );
                  return (
                    <tr key={t.testCode}>
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                        {t.testCode}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800">{t.name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{sc?.discipline || t.category}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-700">
                        {sc?.nablCertNo || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                        {sc?.validUntil || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-medium">
                        {sc ? (
                          <span className="text-[#0F766E]">● Verified NABL Scope</span>
                        ) : (
                          <span className="text-slate-500">○ Not in This Lab&apos;s Scope</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'partners' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <form
            onSubmit={handlePartnerSubmit}
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900">
              Doctor Registration · Corporate Health · Health Camps
            </h2>
            <p className="text-xs text-slate-600">
              Transparent clinical onboarding and institutional wellness drives. Zero referral
              commissions or inducements.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Program Type</label>
              <select
                value={partnerType}
                onChange={(e) =>
                  setPartnerType(
                    e.target.value as 'DOCTOR_REG' | 'CORPORATE_CHECKUP' | 'HEALTH_CAMP',
                  )
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              >
                <option value="DOCTOR_REG">Doctor Portal Registration (NMC Verified)</option>
                <option value="CORPORATE_CHECKUP">Corporate Annual Health Checkups</option>
                <option value="HEALTH_CAMP">Community / RWA Preventive Health Camp</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="Doctor / Organization Name"
                className="px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={pPhone}
                onChange={(e) => setPPhone(e.target.value)}
                placeholder="Phone (+91...)"
                className="px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <input
              type="text"
              required
              value={pCity}
              onChange={(e) => setPCity(e.target.value)}
              placeholder="City & State"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
            <textarea
              rows={2}
              value={pNotes}
              onChange={(e) => setPNotes(e.target.value)}
              placeholder="NMC Registration No. / Estimated headcount / Camp date..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
            {pStatus && (
              <div
                className={`p-3 rounded text-xs flex items-start gap-2 border ${
                  pStatus.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {pStatus.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{pStatus.msg}</span>
              </div>
            )}
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-md cursor-pointer"
            >
              Submit Registration / Request
            </button>
          </form>

          <form
            onSubmit={handleFranchiseSubmit}
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900">
              Authorised Collection Centre Franchise Enquiry
            </h2>
            <p className="text-xs text-slate-600">
              Franchise onboarding requires site inspection, CEA/BMW state compliance verification,
              cold-chain training, and formal centre code allocation.
            </p>
            <input
              type="text"
              required
              value={fName}
              onChange={(e) => setFName(e.target.value)}
              placeholder="Applicant / Entity Legal Name"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={fCity}
                onChange={(e) => setFCity(e.target.value)}
                placeholder="Proposed City"
                className="px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={fState}
                onChange={(e) => setFState(e.target.value)}
                placeholder="State Code (e.g. MH, RJ)"
                className="px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={fPhone}
                onChange={(e) => setFPhone(e.target.value)}
                placeholder="Contact Phone"
                className="px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
              <input
                type="email"
                required
                value={fEmail}
                onChange={(e) => setFEmail(e.target.value)}
                placeholder="Official Email"
                className="px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            {fStatus && (
              <div
                className={`p-3 rounded text-xs flex items-start gap-2 border ${
                  fStatus.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {fStatus.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{fStatus.msg}</span>
              </div>
            )}
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
            >
              Submit Franchise Application
            </button>
          </form>
        </div>
      )}
    </section>
  );
}

export function PublicCentresAndHomeCollection() {
  const { branches, submitPublicEnquiry } = useAppState();
  const [selectedId, setSelectedId] = useState(branches[0]?.id || 'LAB-DEL-01');
  const [pincodeCheck, setPincodeCheck] = useState('');
  const [hcName, setHcName] = useState('');
  const [hcPhone, setHcPhone] = useState('');
  const [hcCity, setHcCity] = useState('');
  const [hcNotes, setHcNotes] = useState('');
  const [hcStatus, setHcStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const matchingPincodeBranch = pincodeCheck.trim().length === 6
    ? branches.find((b) => b.serviceablePincodes.includes(pincodeCheck.trim()))
    : undefined;

  const handleHomeCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    setHcStatus(null);
    const parsed = PublicEnquirySchema.safeParse({
      enquiryType: 'HOME_COLLECTION',
      name: hcName,
      phone: hcPhone,
      city: hcCity,
      notes: hcNotes,
    });
    if (!parsed.success) {
      setHcStatus({ ok: false, msg: parsed.error.issues[0]?.message || 'Check fields.' });
      return;
    }
    try {
      const refId = await submitPublicEnquiry({
        enquiryType: 'HOME_COLLECTION',
        name: parsed.data.name,
        phone: parsed.data.phone,
        city: parsed.data.city,
        notes: parsed.data.notes,
      });
      setHcStatus({
        ok: true,
        msg: `Home collection request logged (Ref: ${refId}). Assigned phlebotomist will carry pre-barcoded vacutainers.`,
      });
      setHcName('');
      setHcPhone('');
      setHcCity('');
      setHcNotes('');
    } catch (err) {
      setHcStatus({ ok: false, msg: err instanceof Error ? err.message : 'Submission failed.' });
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
            Find a Diagnostic Centre &amp; Schedule Home Collection
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Distinguishes processing laboratories from sample collection centres and franchise hubs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            maxLength={6}
            value={pincodeCheck}
            onChange={(e) => setPincodeCheck(e.target.value.replace(/\D/g, ''))}
            placeholder="Check Pincode (e.g. 110075)"
            className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md w-48 bg-white"
          />
          {pincodeCheck.length === 6 && (
            <span className="text-xs font-medium text-slate-700">
              {matchingPincodeBranch ? (
                <span className="text-[#0F766E]">
                  ● Covered by {matchingPincodeBranch.branchCode}
                </span>
              ) : (
                <span className="text-[#D97706]">▲ Hub Dispatch Only</span>
              )}
            </span>
          )}
        </div>
      </div>

      <CentreLocatorMap
        branches={branches}
        selectedBranchId={selectedId}
        onSelectBranch={(b) => setSelectedId(b.id)}
      />

      <form
        onSubmit={handleHomeCollection}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#0284C7]" />
          <h2 className="text-base font-bold text-slate-900">Request Morning Home Collection</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={hcName}
            onChange={(e) => setHcName(e.target.value)}
            placeholder="Patient Name"
            className="px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
          <input
            type="text"
            required
            value={hcPhone}
            onChange={(e) => setHcPhone(e.target.value)}
            placeholder="Mobile Number"
            className="px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
          <input
            type="text"
            required
            value={hcCity}
            onChange={(e) => setHcCity(e.target.value)}
            placeholder="City / Pincode"
            className="px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
          <input
            type="text"
            value={hcNotes}
            onChange={(e) => setHcNotes(e.target.value)}
            placeholder="Tests / Preferred Slot (e.g. 7:30 AM)"
            className="px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
        </div>
        {hcStatus && (
          <div
            className={`p-3 rounded text-xs border ${
              hcStatus.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {hcStatus.msg}
          </div>
        )}
        <button
          type="submit"
          className="px-4 py-2 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-md cursor-pointer"
        >
          Schedule Home Visit
        </button>
      </form>
    </section>
  );
}

export function PublicAboutBlogContact() {
  const { submitPublicEnquiry } = useAppState();
  const [cType, setCType] = useState<'CONTACT' | 'FEEDBACK'>('CONTACT');
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cCity, setCCity] = useState('');
  const [cNotes, setCNotes] = useState('');
  const [cStatus, setCStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCStatus(null);
    const parsed = PublicEnquirySchema.safeParse({
      enquiryType: cType,
      name: cName,
      phone: cPhone,
      city: cCity,
      notes: cNotes,
    });
    if (!parsed.success) {
      setCStatus({ ok: false, msg: parsed.error.issues[0]?.message || 'Check inputs.' });
      return;
    }
    try {
      const refId = await submitPublicEnquiry({
        enquiryType: parsed.data.enquiryType,
        name: parsed.data.name,
        phone: parsed.data.phone,
        city: parsed.data.city,
        notes: parsed.data.notes,
      });
      setCStatus({ ok: true, msg: `Logged cleanly (Ref: ${refId}).` });
      setCName('');
      setCPhone('');
      setCCity('');
      setCNotes('');
    } catch (err) {
      setCStatus({ ok: false, msg: err instanceof Error ? err.message : 'Submission error.' });
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 space-y-4">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
            About ALPHA LAB PATHOLOGY
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            ALPHA LAB PATHOLOGY operates a unified multi-state diagnostic network built on strict
            chain-of-custody barcoding, ISO 15189:2022 quality management, ethical doctor
            partnerships, and transparent performing-laboratory reporting across India.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-semibold text-slate-900">Clinical Accountability</div>
              <p className="text-xs text-slate-600 mt-1">
                No automated medical diagnoses. All final reports require verification by council-registered
                pathologists.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-semibold text-slate-900">DPDP Privacy First</div>
              <p className="text-xs text-slate-600 mt-1">
                Consent-driven registration, split PII storage, and immutable access audit logs.
              </p>
            </div>
          </div>
        </div>
        <div className="lg:col-span-5 rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
          <img
            src="/src/assets/images/pathologist_microscopy_1797583639667.jpg"
            alt="Senior pathologist reviewing stained microscopy slides at Alpha Lab Pathology"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover min-h-[260px]"
          />
        </div>
      </div>

      {/* Diagnostic Insights Blog */}
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-900">Clinical Quality Briefings &amp; Blog</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {PUBLIC_BLOG_ARTICLES.map((post) => (
            <article key={post.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
              <div className="text-xs text-slate-500 flex items-center gap-1.5">
                <span>{post.category}</span>
                <span aria-hidden="true">·</span>
                <span>{post.publishedDate}</span>
                <span aria-hidden="true">·</span>
                <span>{post.readTime}</span>
              </div>
              <h3 className="text-sm font-bold text-slate-900 leading-snug">{post.title}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{post.excerpt}</p>
            </article>
          ))}
        </div>
      </div>

      {/* FAQs & Contact / Feedback */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 space-y-3">
          <h2 className="text-xl font-bold text-slate-900">Frequently Asked Questions</h2>
          {PUBLIC_FAQS.map((item, idx) => (
            <div key={idx} className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900">{item.q}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4 h-fit"
        >
          <h2 className="text-base font-bold text-slate-900">Contact Support &amp; Quality Feedback</h2>
          <div className="flex gap-2">
            {(['CONTACT', 'FEEDBACK'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setCType(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                  cType === t
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                {t === 'CONTACT' ? 'General Contact' : 'Patient Feedback'}
              </button>
            ))}
          </div>
          <input
            type="text"
            required
            value={cName}
            onChange={(e) => setCName(e.target.value)}
            placeholder="Your Name"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={cPhone}
              onChange={(e) => setCPhone(e.target.value)}
              placeholder="Phone"
              className="px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
            <input
              type="text"
              required
              value={cCity}
              onChange={(e) => setCCity(e.target.value)}
              placeholder="City"
              className="px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </div>
          <textarea
            rows={3}
            required
            value={cNotes}
            onChange={(e) => setCNotes(e.target.value)}
            placeholder="Message or quality feedback..."
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
          {cStatus && (
            <div className="text-xs p-2.5 rounded border bg-slate-50 border-slate-200 text-slate-800">
              {cStatus.msg}
            </div>
          )}
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-md cursor-pointer"
          >
            Submit Message
          </button>
        </form>
      </div>
    </section>
  );
}
