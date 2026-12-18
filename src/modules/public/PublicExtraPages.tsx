import React, { useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ShieldCheck,
  Star,
  Clock,
  FlaskConical,
  Building2,
  HeartHandshake,
  Phone,
  Mail,
  MapPin,
} from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import { buildWhatsAppLink, sanitizeExternalHttpsUrl } from '../../lib/phase08Logic';
import {
  DEFAULT_POLICIES,
  type PublicApprovedFeedback,
  type PublicBlogPost,
  type PublicCmsBlock,
  type PublicFaqItem,
  type PublicSiteBranch,
  type PublicTestMethod,
} from './publicDataTypes';

function ImageWithFallback({
  src,
  alt,
  className = '',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className={`bg-slate-100 flex items-center justify-center text-slate-400 text-xs p-6 ${className}`}>
        <span>{alt}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

async function postPublicEnquiry(payload: Record<string, unknown>): Promise<{ ok: boolean; ref?: string; error?: string }> {
  try {
    const res = await fetch('/api/public/enquiries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { ok?: boolean; enquiryNumber?: string; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Could not submit request. Please check your details.' };
    }
    return { ok: true, ref: data.enquiryNumber };
  } catch {
    return { ok: false, error: 'Network error while submitting request. Please retry.' };
  }
}

export function EnquiryFormCard({
  enquiryType,
  sourcePage,
  title,
  subtitle,
  branches,
  showDateSlot = false,
  messagePlaceholder = 'Tests needed, headcount, preferred timings, or notes...',
}: {
  enquiryType: 'GENERAL' | 'BOOK_TEST' | 'HOME_COLLECTION' | 'CORPORATE' | 'HEALTH_CAMP' | 'FRANCHISE' | 'DOCTOR_REG' | 'CALLBACK';
  sourcePage: string;
  title: string;
  subtitle: string;
  branches: PublicSiteBranch[];
  showDateSlot?: boolean;
  messagePlaceholder?: string;
}) {
  const { locale } = useI18n();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [branchId, setBranchId] = useState(branches[0]?.id || '');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredSlot, setPreferredSlot] = useState('07:00 - 09:00 AM');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setResult(null);
    const out = await postPublicEnquiry({
      enquiryType,
      fullName,
      phone,
      email,
      city,
      pincode,
      branchId,
      preferredDate: showDateSlot ? preferredDate : undefined,
      preferredSlot: showDateSlot ? preferredSlot : undefined,
      message,
      sourcePage,
    });
    setSubmitting(false);
    if (out.ok) {
      setResult({
        ok: true,
        msg:
          locale === 'hi'
            ? `अनुरोध सफलतापूर्वक दर्ज किया गया। संदर्भ संख्या: ${out.ref}`
            : `Request submitted successfully. Reference Number: ${out.ref}`,
      });
      setFullName('');
      setPhone('');
      setEmail('');
      setCity('');
      setPincode('');
      setMessage('');
    } else {
      setResult({ ok: false, msg: out.error || 'Submission failed.' });
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
      <div>
        <h3 className="text-lg font-bold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-600 mt-1">{subtitle}</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {locale === 'hi' ? 'पूरा नाम' : 'Full Name / Organization'} *
          </label>
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0284C7]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {locale === 'hi' ? 'मोबाइल नंबर' : 'Phone Number'} *
          </label>
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98XXXXXXXX"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0284C7]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {locale === 'hi' ? 'ईमेल (वैकल्पिक)' : 'Email (Optional)'}
          </label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0284C7]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {locale === 'hi' ? 'शहर' : 'City'} *
          </label>
          <input
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0284C7]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {locale === 'hi' ? 'पिनकोड' : 'Pincode'}
          </label>
          <input
            type="text"
            maxLength={6}
            value={pincode}
            onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-[#0284C7]"
          />
        </div>
        {branches.length > 0 && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {locale === 'hi' ? 'निकटतम केंद्र' : 'Preferred Centre'}
            </label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#0284C7]"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.city} — {b.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {showDateSlot && (
          <>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {locale === 'hi' ? 'पसंदीदा तारीख' : 'Preferred Date'}
              </label>
              <input
                type="date"
                value={preferredDate}
                onChange={(e) => setPreferredDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0284C7]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {locale === 'hi' ? 'समय स्लॉट' : 'Preferred Time Slot'}
              </label>
              <select
                value={preferredSlot}
                onChange={(e) => setPreferredSlot(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#0284C7]"
              >
                <option>06:30 - 08:00 AM</option>
                <option>08:00 - 10:00 AM</option>
                <option>10:00 - 12:00 PM</option>
                <option>04:00 - 06:00 PM</option>
              </select>
            </div>
          </>
        )}
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          {locale === 'hi' ? 'विवरण / संदेश' : 'Details / Message'}
        </label>
        <textarea
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={messagePlaceholder}
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#0284C7]"
        />
      </div>
      {result && (
        <div
          className={`p-3 rounded-lg text-xs border flex items-start gap-2 ${
            result.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {result.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{result.msg}</span>
        </div>
      )}
      <button
        type="submit"
        disabled={submitting}
        className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
      >
        {submitting
          ? locale === 'hi'
            ? 'भेजा जा रहा है...'
            : 'Submitting...'
          : locale === 'hi'
            ? 'अनुरोध भेजें'
            : 'Submit Request'}
      </button>
    </form>
  );
}

export function HomeSampleCollectionPage({ branches }: { branches: PublicSiteBranch[] }) {
  const { locale } = useI18n();
  const [pincode, setPincode] = useState('');
  const match =
    pincode.length === 6
      ? branches.find((b) => b.serviceablePincodes.includes(pincode))
      : undefined;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 space-y-4">
          <div className="text-xs font-medium text-[#0F766E]">
            {locale === 'hi' ? 'प्रशिक्षित फ्लेबोटोमिस्ट · कोल्ड-चेन परिवहन' : 'Certified Phlebotomists · 2–8°C Cold-Chain Transport'}
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
            {locale === 'hi' ? 'घर से सुरक्षित सैंपल कलेक्शन' : 'Doorstep Sample Collection with Barcoded Custody'}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {locale === 'hi'
              ? 'हमारे प्रशिक्षित फ्लेबोटोमिस्ट स्टेराइल किट, प्री-बारकोडेड ट्यूब और तापमान-नियंत्रित ट्रांसपोर्ट बॉक्स के साथ आपके घर पर समय से सैंपल एकत्र करते हैं।'
              : 'Schedule morning fasting or routine blood draws at home. Every tube is labelled in front of you with unique Code 128 barcodes and transported in insulated cold-chain carriers.'}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <input
              type="text"
              maxLength={6}
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
              placeholder={locale === 'hi' ? 'पिनकोड जांचें (उदा. 110075)' : 'Check pincode (e.g. 110075)'}
              className="px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-lg w-56 bg-white"
            />
            {pincode.length === 6 && (
              <span className={`text-xs font-semibold ${match ? 'text-[#0F766E]' : 'text-amber-700'}`}>
                {match
                  ? `Serviceable by ${match.name}`
                  : 'Request hub dispatch check for this pincode'}
              </span>
            )}
          </div>
        </div>
        <div className="lg:col-span-6 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
          <ImageWithFallback
            src="/src/assets/images/home_sample_collection_1797626669627.jpg"
            alt="Certified phlebotomist preparing sterile barcoded vacutainer tubes at home"
            className="w-full h-[340px] object-cover"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 border-y border-slate-200 py-8 text-sm">
        <div>
          <div className="font-mono text-xs text-slate-500">01</div>
          <div className="font-semibold text-slate-900 mt-1">Two-Identifier Bedside Check</div>
          <p className="text-xs text-slate-600 mt-1">Name, age, and order ID verified before opening sealed single-use vacutainers.</p>
        </div>
        <div>
          <div className="font-mono text-xs text-slate-500">02</div>
          <div className="font-semibold text-slate-900 mt-1">Real-Time Cold-Chain Box</div>
          <p className="text-xs text-slate-600 mt-1">Samples travel in calibrated 2–8°C containers directly to the performing processing lab.</p>
        </div>
        <div>
          <div className="font-mono text-xs text-slate-500">03</div>
          <div className="font-semibold text-slate-900 mt-1">Pathologist-Verified Digital Reports</div>
          <p className="text-xs text-slate-600 mt-1">Delivered strictly through authenticated portal access or expiring signed links.</p>
        </div>
      </div>

      <div className="max-w-3xl">
        <EnquiryFormCard
          enquiryType="HOME_COLLECTION"
          sourcePage="home-collection"
          title={locale === 'hi' ? 'होम कलेक्शन बुक करें' : 'Schedule Home Sample Collection'}
          subtitle="Our coordinator will confirm slot availability and fasting instructions by phone or WhatsApp."
          branches={branches}
          showDateSlot
          messagePlaceholder="Mention patient age, fasting status, or tests required (e.g., CBC, HbA1c, Lipid Profile)..."
        />
      </div>
    </section>
  );
}

export function TestMethodsPage({ methods }: { methods: PublicTestMethod[] }) {
  const { locale } = useI18n();
  const fallbackMethods: PublicTestMethod[] = [
    { id: 1, code: 'CLIA', name: 'Chemiluminescent Immunoassay (CLIA)', principle: 'High-sensitivity light-emitting antigen-antibody assay for hormones, thyroid, vitamins, and cardiac markers.', standardRef: 'ISO 15189 Clinical Biochemistry', active: true },
    { id: 2, code: 'HPLC', name: 'High-Performance Liquid Chromatography (HPLC)', principle: 'Reference separation method for HbA1c and hemoglobin variants minimizing interference.', standardRef: 'NGSP / IFCC Standardized', active: true },
    { id: 3, code: 'FLOW', name: 'Automated Flow Cytometry & Impedance', principle: 'Multi-angle laser scatter and electrical impedance for 5-part/6-part CBC differentials.', standardRef: 'ICSH Guidelines', active: true },
    { id: 4, code: 'HE-HISTO', name: 'Histopathology (FFPE & H&E Staining)', principle: 'Tissue grossing, paraffin embedding, microtomy, and pathologist microscopy review.', standardRef: 'CAP / NABL Anatomical Pathology', active: true },
    { id: 5, code: 'IHC', name: 'Immunohistochemistry (IHC Panels)', principle: 'Specific antibody staining on tissue sections for tumor lineage, hormone receptors, and prognosis.', standardRef: 'External QC Validated Controls', active: true },
    { id: 6, code: 'PCR', name: 'Real-Time RT-PCR', principle: 'Nucleic acid amplification for viral loads, infectious agents, and molecular diagnostics.', standardRef: 'ICMR / NABL Molecular Standards', active: true },
  ];
  const display = methods.length > 0 ? methods : fallbackMethods;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="border-b border-slate-200 pb-6 max-w-3xl">
        <div className="text-xs font-medium text-[#0284C7]">
          {locale === 'hi' ? 'विश्लेषणात्मक कार्यप्रणाली' : 'Analytical Methodology Directory'}
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">
          {locale === 'hi' ? 'हमारे जांच मेथड और वैज्ञानिक मानक' : 'Test Methods & Analytical Principles'}
        </h1>
        <p className="text-sm text-slate-600 mt-2">
          Every report names the exact test method and performing processing laboratory so physicians can interpret results with full clinical context.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {display.map((m) => (
          <article key={m.code} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-slate-700">{m.code}</span>
              <FlaskConical className="w-4 h-4 text-[#0284C7]" />
            </div>
            <h2 className="text-base font-bold text-slate-900">{m.name}</h2>
            <p className="text-xs text-slate-600 leading-relaxed">{m.principle}</p>
            {m.standardRef && (
              <div className="pt-2 border-t border-slate-100 text-[11px] font-medium text-[#0F766E]">
                Reference Standard: {m.standardRef}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function CorporateAndCampsPage({
  mode,
  branches,
}: {
  mode: 'corporate' | 'camps';
  branches: PublicSiteBranch[];
}) {
  const { locale } = useI18n();
  const isCorp = mode === 'corporate';
  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 space-y-4">
          <div className="text-xs font-medium text-[#0284C7] flex items-center gap-1.5">
            {isCorp ? <Building2 className="w-4 h-4" /> : <HeartHandshake className="w-4 h-4" />}
            <span>
              {isCorp
                ? locale === 'hi'
                  ? 'एंटरप्राइज वेलनेस प्रोग्राम'
                  : 'Enterprise Preventive Screening'
                : locale === 'hi'
                  ? 'सामुदायिक स्वास्थ्य शिविर'
                  : 'Community & RWA Screening Drives'}
            </span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
            {isCorp
              ? locale === 'hi'
                ? 'कॉर्पोरेट हेल्थ चेकअप प्रोग्राम'
                : 'Corporate Health Checkups Built for Scale'
              : locale === 'hi'
                ? 'स्वास्थ्य शिविर एवं जन-जागरूकता अभियान'
                : 'Organized Preventive Health Camps'}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {isCorp
              ? 'On-site fasting blood collection, executive preventive panels, anonymized HR wellness summaries (DPDP compliant), and GST-invoiced corporate billing.'
              : 'Partner with ALPHA LAB PATHOLOGY for residential societies, educational campuses, NGOs, and rural health screening camps with certified phlebotomy teams.'}
          </p>
        </div>
        <div className="lg:col-span-6 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
          <ImageWithFallback
            src={
              isCorp
                ? '/src/assets/images/corporate_health_camp_1797626669343.jpg'
                : '/src/assets/images/health_checkup_family_1797583639184.jpg'
            }
            alt={isCorp ? 'Modern corporate wellness screening station' : 'Family preventive health checkup'}
            className="w-full h-[320px] object-cover"
          />
        </div>
      </div>

      <div className="max-w-3xl">
        <EnquiryFormCard
          enquiryType={isCorp ? 'CORPORATE' : 'HEALTH_CAMP'}
          sourcePage={mode}
          title={isCorp ? 'Request Corporate Wellness Proposal' : 'Book a Community Health Camp'}
          subtitle="Provide estimated participant count and preferred dates for customized test panel pricing."
          branches={branches}
          showDateSlot
          messagePlaceholder={
            isCorp
              ? 'Company name, employee count, office locations, required panels...'
              : 'Society / organization name, expected visitors, camp venue...'
          }
        />
      </div>
    </section>
  );
}

export function BlogDirectoryPage({ posts }: { posts: PublicBlogPost[] }) {
  const { locale } = useI18n();
  const [selected, setSelected] = useState<PublicBlogPost | null>(null);

  const fallbackPosts: PublicBlogPost[] = [
    {
      id: -1,
      slug: 'why-performing-lab-accreditation-matters',
      category: 'Quality Governance',
      titleEn: 'Why Performing-Laboratory Accreditation Matters on Your Report',
      titleHi: 'आपकी रिपोर्ट पर प्रोसेसिंग लैब की मान्यता क्यों मायने रखती है',
      excerptEn: 'Understanding the difference between a sample collection centre and the actual processing laboratory performing your assay.',
      excerptHi: 'सैंपल कलेक्शन सेंटर और वास्तविक जांच करने वाली लैब के बीच के अंतर को समझें।',
      bodyEn: 'When a patient gives blood at a neighborhood collection centre, the tube is transported to a designated processing laboratory. Under ISO 15189:2022, accreditation applies strictly to the performing laboratory and the specific test method listed in its approved scope. Always verify the performing laboratory name, address, and certificate number printed on your final report.',
      bodyHi: 'सैंपल कलेक्शन सेंटर केवल नमूना एकत्र करता है और उसे प्रोसेसिंग लैब भेजता है। NABL/ISO 15189 मान्यता केवल उस लैब और उसके स्वीकृत टेस्ट मेथड पर लागू होती है जहां वास्तविक जांच की जाती है।',
      authorName: 'Clinical Quality Desk',
      readTimeMinutes: 3,
      publishedAt: '2026-12-01',
    },
    {
      id: -2,
      slug: 'cold-chain-accuracy-blood-tests',
      category: 'Pre-Analytical Safety',
      titleEn: 'How Cold-Chain Transport Protects Blood Test Accuracy',
      titleHi: 'कोल्ड-चेन परिवहन रक्त जांच की सटीकता कैसे सुनिश्चित करता है',
      excerptEn: 'Why temperature control between 2°C and 8°C and timely centrifugation prevent false potassium, glucose, and enzyme shifts.',
      excerptHi: '2–8°C तापमान नियंत्रण और समय पर प्रोसेसिंग गलत रिपोर्ट को कैसे रोकते हैं।',
      bodyEn: 'Over 60% of laboratory errors arise before the analyzer ever runs a tube. Delays in separating serum, unrefrigerated transit in Indian summers, or vigorous shaking of vacutainers can cause hemolysis and alter results. Barcoded manifests paired with temperature logs protect sample integrity from collection to accession.',
      bodyHi: '60% से अधिक लैब त्रुटियां जांच शुरू होने से पहले हो सकती हैं। तापमान नियंत्रण और बारकोड ट्रैकिंग से नमूने की गुणवत्ता सुरक्षित रहती है।',
      authorName: 'Pre-Analytical Operations Team',
      readTimeMinutes: 4,
      publishedAt: '2026-12-08',
    },
  ];
  const display = posts.length > 0 ? posts : fallbackPosts;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="border-b border-slate-200 pb-6 max-w-3xl">
        <div className="text-xs font-medium text-[#0284C7]">
          {locale === 'hi' ? 'क्लिनिकल लेख व जागरूकता' : 'Diagnostic Insights & Patient Education'}
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">
          {locale === 'hi' ? 'ब्लॉग एवं स्वास्थ्य जानकारी' : 'Pathology Blog & Quality Briefings'}
        </h1>
      </div>

      {selected ? (
        <article className="max-w-3xl bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-4">
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="text-xs font-semibold text-[#0284C7] hover:underline cursor-pointer"
          >
            ← Back to all articles
          </button>
          <div className="text-xs text-slate-500">
            {selected.category} · {selected.authorName} · {selected.readTimeMinutes} min read
          </div>
          <h2 className="text-2xl font-bold text-slate-900">
            {locale === 'hi' && selected.titleHi ? selected.titleHi : selected.titleEn}
          </h2>
          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
            {locale === 'hi' && selected.bodyHi ? selected.bodyHi : selected.bodyEn}
          </p>
        </article>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {display.map((post) => (
            <article
              key={post.id}
              className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <span>{post.category}</span>
                  <span aria-hidden="true">·</span>
                  <Clock className="w-3 h-3" />
                  <span>{post.readTimeMinutes} min</span>
                </div>
                <h2 className="text-base font-bold text-slate-900 leading-snug">
                  {locale === 'hi' && post.titleHi ? post.titleHi : post.titleEn}
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {locale === 'hi' && post.excerptHi ? post.excerptHi : post.excerptEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(post)}
                className="text-xs font-semibold text-[#0284C7] hover:underline text-left cursor-pointer"
              >
                {locale === 'hi' ? 'पूरा लेख पढ़ें →' : 'Read full article →'}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function FaqsPage({ faqs }: { faqs: PublicFaqItem[] }) {
  const { locale } = useI18n();
  const [openId, setOpenId] = useState<number | null>(null);
  const fallbackFaqs: PublicFaqItem[] = [
    {
      id: -1,
      category: 'Booking',
      questionEn: 'How do I book a home sample collection?',
      questionHi: 'मैं घर से सैंपल कलेक्शन कैसे बुक कर सकता हूँ?',
      answerEn: 'Use our Home Sample Collection page to check your pincode, pick a preferred morning slot, and submit your request. Our team confirms phlebotomist arrival by phone or WhatsApp.',
      answerHi: 'होम सैंपल कलेक्शन पेज पर जाकर पिनकोड जांचें, सुबह का समय चुनें और अनुरोध सबमिट करें।',
    },
    {
      id: -2,
      category: 'Reports',
      questionEn: 'How are my pathology reports protected?',
      questionHi: 'मेरी पैथोलॉजी रिपोर्ट कैसे सुरक्षित रहती हैं?',
      answerEn: 'Reports are never placed on public URLs. Access requires patient portal authentication or an expiring signed access link issued after verification.',
      answerHi: 'रिपोर्ट कभी भी सार्वजनिक लिंक पर उपलब्ध नहीं होती। उन्हें केवल लॉगिन या सुरक्षित एक्सपायरिंग लिंक से देखा जा सकता है।',
    },
    {
      id: -3,
      category: 'Accreditation',
      questionEn: 'Are all collection centres NABL accredited?',
      questionHi: 'क्या सभी कलेक्शन सेंटर NABL मान्यता प्राप्त हैं?',
      answerEn: 'No. NABL accreditation applies strictly to verified processing laboratories and specific test methods in their approved scope. Every test on our site displays its verified accreditation status honestly.',
      answerHi: 'नहीं। NABL मान्यता केवल सत्यापित प्रोसेसिंग लैब और उनके स्वीकृत टेस्ट मेथड पर लागू होती है।',
    },
  ];
  const display = faqs.length > 0 ? faqs : fallbackFaqs;

  return (
    <section className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="border-b border-slate-200 pb-6">
        <div className="text-xs font-medium text-[#0284C7]">
          {locale === 'hi' ? 'सहायता एवं प्रश्न' : 'Patient Help Centre'}
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">
          {locale === 'hi' ? 'अक्सर पूछे जाने वाले प्रश्न (FAQs)' : 'Frequently Asked Questions'}
        </h1>
      </div>
      <div className="space-y-3">
        {display.map((f) => {
          const open = openId === f.id;
          return (
            <div key={f.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenId(open ? null : f.id)}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
              >
                <div>
                  <div className="text-[11px] font-medium text-slate-500">{f.category}</div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5">
                    {locale === 'hi' && f.questionHi ? f.questionHi : f.questionEn}
                  </div>
                </div>
                {open ? <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />}
              </button>
              {open && (
                <div className="px-5 pb-4 text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                  {locale === 'hi' && f.answerHi ? f.answerHi : f.answerEn}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function PatientFeedbackPage({
  approvedFeedback,
  branches,
}: {
  approvedFeedback: PublicApprovedFeedback[];
  branches: PublicSiteBranch[];
}) {
  const { locale } = useI18n();
  const [patientName, setPatientName] = useState('');
  const [city, setCity] = useState('');
  const [branchId, setBranchId] = useState(branches[0]?.id || '');
  const [rating, setRating] = useState(5);
  const [orderRef, setOrderRef] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatus(null);
    try {
      const res = await fetch('/api/public/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patientName, city, branchId, rating, orderRef, comment }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (res.ok && data.ok) {
        setStatus({ ok: true, msg: data.message || 'Feedback submitted for quality review.' });
        setPatientName('');
        setCity('');
        setOrderRef('');
        setComment('');
      } else {
        setStatus({ ok: false, msg: data.error || 'Could not submit feedback.' });
      }
    } catch {
      setStatus({ ok: false, msg: 'Network error. Please retry.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="border-b border-slate-200 pb-6 max-w-3xl">
        <div className="text-xs font-medium text-[#0F766E]">
          {locale === 'hi' ? 'सत्यापित गुणवत्ता समीक्षा' : 'Moderated Quality Feedback'}
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">
          {locale === 'hi' ? 'मरीज प्रतिक्रिया' : 'Patient Feedback'}
        </h1>
        <p className="text-sm text-slate-600 mt-2">
          All submitted reviews are reviewed by our Quality team before publishing. We never fabricate testimonials or publish unmoderated feedback.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 space-y-4">
          {approvedFeedback.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <ShieldCheck className="w-7 h-7 text-[#0F766E] mx-auto" />
              <div className="text-sm font-semibold text-slate-900">
                No published reviews yet
              </div>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                We only display authentic reviews approved by our Quality team. Share your visit experience using the form beside.
              </p>
            </div>
          ) : (
            approvedFeedback.map((fb) => (
              <article key={fb.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="font-semibold text-sm text-slate-900">
                    {fb.patientName} <span className="font-normal text-xs text-slate-500">· {fb.city}</span>
                  </div>
                  <div className="flex items-center gap-0.5 text-amber-500" aria-label={`${fb.rating} out of 5 stars`}>
                    {Array.from({ length: fb.rating }).map((_, i) => (
                      <Star key={i} className="w-3.5 h-3.5 fill-amber-500" />
                    ))}
                  </div>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{fb.comment}</p>
                {fb.verifiedVisit && (
                  <div className="text-[11px] font-medium text-[#0F766E]">Verified Visit</div>
                )}
              </article>
            ))
          )}
        </div>

        <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit">
          <h2 className="text-base font-bold text-slate-900">Share Your Experience</h2>
          <input
            type="text"
            required
            value={patientName}
            onChange={(e) => setPatientName(e.target.value)}
            placeholder="Your Name *"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City *"
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
            <input
              type="text"
              value={orderRef}
              onChange={(e) => setOrderRef(e.target.value)}
              placeholder="Order Ref (Optional)"
              className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
            />
          </div>
          {branches.length > 0 && (
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.city} — {b.name}
                </option>
              ))}
            </select>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Rating</label>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded border cursor-pointer ${
                    rating >= n
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-white border-slate-200 text-slate-500'
                  }`}
                >
                  {n} ★
                </button>
              ))}
            </div>
          </div>
          <textarea
            rows={4}
            required
            minLength={10}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Tell us about staff courtesy, collection timeliness, or report clarity..."
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
          {status && (
            <div className={`p-3 rounded-lg text-xs border ${status.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
              {status.msg}
            </div>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            {submitting ? 'Submitting...' : 'Submit Feedback for Review'}
          </button>
        </form>
      </div>
    </section>
  );
}

export function ContactUsPage({
  branches,
  contactBlock,
}: {
  branches: PublicSiteBranch[];
  contactBlock?: PublicCmsBlock;
}) {
  const { locale } = useI18n();
  const meta = contactBlock?.metaJson ?? {};
  const phone = typeof meta.phone === 'string' && meta.phone ? meta.phone : '+91-11-4092-8800';
  const email = typeof meta.email === 'string' && meta.email ? meta.email : 'care@alphalabpathology.in';
  const waPhone = typeof meta.whatsapp === 'string' && meta.whatsapp ? meta.whatsapp : '911140928800';
  const gbpUrl =
    sanitizeExternalHttpsUrl(typeof meta.gbpUrl === 'string' ? meta.gbpUrl : '') ??
    'https://www.google.com/maps/search/?api=1&query=ALPHA+LAB+PATHOLOGY+India';
  const socials = [
    { label: 'LinkedIn', url: sanitizeExternalHttpsUrl(typeof meta.linkedinUrl === 'string' ? meta.linkedinUrl : '') },
    { label: 'Instagram', url: sanitizeExternalHttpsUrl(typeof meta.instagramUrl === 'string' ? meta.instagramUrl : '') },
    { label: 'YouTube', url: sanitizeExternalHttpsUrl(typeof meta.youtubeUrl === 'string' ? meta.youtubeUrl : '') },
    { label: 'Facebook', url: sanitizeExternalHttpsUrl(typeof meta.facebookUrl === 'string' ? meta.facebookUrl : '') },
  ].filter((s): s is { label: string; url: string } => Boolean(s.url));

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="border-b border-slate-200 pb-6 max-w-3xl">
        <div className="text-xs font-medium text-[#0284C7]">
          {locale === 'hi' ? 'संपर्क और सहायता' : 'Direct Patient & Partner Support'}
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">
          {locale === 'hi' ? 'संपर्क करें' : 'Contact Us'}
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <Phone className="w-4 h-4 text-[#0284C7] mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold text-slate-900">Central Helpline</div>
                <div className="text-slate-600 font-mono text-xs mt-0.5">{phone}</div>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Mail className="w-4 h-4 text-[#0284C7] mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold text-slate-900">Patient &amp; Quality Desk</div>
                <div className="text-slate-600 text-xs mt-0.5">{email}</div>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-[#0284C7] mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold text-slate-900">Google Business Profile</div>
                <a
                  href={gbpUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] hover:underline mt-0.5"
                >
                  <span>View Locations &amp; Directions on Google</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
            <div className="pt-3 border-t border-slate-100">
              <a
                href={buildWhatsAppLink(waPhone, 'Hello ALPHA LAB PATHOLOGY, I would like assistance with a diagnostic test booking.')}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Chat on WhatsApp</span>
              </a>
            </div>
            {socials.length > 0 && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-3 text-xs font-medium">
                {socials.map((s) => (
                  <a
                    key={s.label}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-slate-700 hover:text-[#0284C7] hover:underline inline-flex items-center gap-1"
                  >
                    <span>{s.label}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7">
          <EnquiryFormCard
            enquiryType="GENERAL"
            sourcePage="contact"
            title={locale === 'hi' ? 'संदेश भेजें' : 'Send an Enquiry'}
            subtitle="Questions on tests, corporate partnerships, billing, or reports."
            branches={branches}
          />
        </div>
      </div>
    </section>
  );
}

export function LegalPolicyPage({
  kind,
  cmsBlock,
}: {
  kind: 'privacy' | 'terms' | 'refund';
  cmsBlock?: PublicCmsBlock;
}) {
  const { locale } = useI18n();
  const def = DEFAULT_POLICIES[kind];
  const customBody = locale === 'hi' ? cmsBlock?.bodyHi : cmsBlock?.bodyEn;
  const title =
    (locale === 'hi' && cmsBlock?.titleHi ? cmsBlock.titleHi : cmsBlock?.titleEn) ||
    (locale === 'hi' ? def.titleHi : def.titleEn);
  const sections = locale === 'hi' ? def.sectionsHi : def.sectionsEn;

  return (
    <section className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <div className="text-xs font-medium text-slate-500">Legal &amp; Governance</div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">{title}</h1>
      </div>
      {customBody ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-700 leading-relaxed whitespace-pre-line">
          {customBody}
        </div>
      ) : (
        <div className="space-y-4">
          {sections.map((sec) => (
            <div key={sec.h} className="bg-white border border-slate-200 rounded-xl p-6 space-y-1.5">
              <h2 className="text-sm font-bold text-slate-900">{sec.h}</h2>
              <p className="text-xs text-slate-600 leading-relaxed">{sec.p}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
