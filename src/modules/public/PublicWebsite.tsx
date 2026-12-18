import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ShieldCheck,
  Microscope,
  MapPin,
  FileCheck2,
  Building2,
  MessageCircle,
  ExternalLink,
  UserCheck,
  Stethoscope,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { LanguageToggle, useI18n } from '../../lib/i18n';
import { buildPublicJsonLd, buildWhatsAppLink, sanitizeExternalHttpsUrl } from '../../lib/phase08Logic';
import { ACTIVE_OFFERS } from '../../data/networkCatalog';
import { PublicTestsAndBooking } from './PublicClinicalServices';
import { PublicCentresAndHomeCollection } from './PublicNetworkAndForms';
import {
  BlogDirectoryPage,
  ContactUsPage,
  CorporateAndCampsPage,
  EnquiryFormCard,
  FaqsPage,
  HomeSampleCollectionPage,
  LegalPolicyPage,
  PatientFeedbackPage,
  TestMethodsPage,
} from './PublicExtraPages';
import type { PublicPageKey, PublicSiteData } from './publicDataTypes';

function HeroPhoto({ src, alt, className }: { src: string; alt: string; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className={`bg-gradient-to-br from-sky-50 to-slate-100 flex items-center justify-center p-8 text-xs text-slate-500 ${className}`}>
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

const PAGE_TITLES: Record<PublicPageKey, string> = {
  home: 'ALPHA LAB PATHOLOGY — Precision Diagnostics Across India',
  about: 'About Us — ALPHA LAB PATHOLOGY',
  labs: 'Our Processing Laboratories — ALPHA LAB PATHOLOGY',
  pathologists: 'Our Pathologists — ALPHA LAB PATHOLOGY',
  accreditation: 'Verified Accreditation & NABL Scope — ALPHA LAB PATHOLOGY',
  tests: 'Test Catalogue — ALPHA LAB PATHOLOGY',
  methods: 'Test Methods & Standards — ALPHA LAB PATHOLOGY',
  packages: 'Health Packages — ALPHA LAB PATHOLOGY',
  offers: 'Special Offers — ALPHA LAB PATHOLOGY',
  book: 'Book a Test — ALPHA LAB PATHOLOGY',
  'home-collection': 'Home Sample Collection — ALPHA LAB PATHOLOGY',
  centres: 'Find Nearest Centre — ALPHA LAB PATHOLOGY',
  track: 'Track Sample & Reports — ALPHA LAB PATHOLOGY',
  franchise: 'Franchise Opportunities — ALPHA LAB PATHOLOGY',
  corporate: 'Corporate Health Checkups — ALPHA LAB PATHOLOGY',
  camps: 'Preventive Health Camps — ALPHA LAB PATHOLOGY',
  blog: 'Pathology Blog & Insights — ALPHA LAB PATHOLOGY',
  faqs: 'FAQs — ALPHA LAB PATHOLOGY',
  feedback: 'Patient Feedback — ALPHA LAB PATHOLOGY',
  contact: 'Contact Us — ALPHA LAB PATHOLOGY',
  privacy: 'Privacy Policy — ALPHA LAB PATHOLOGY',
  terms: 'Terms & Conditions — ALPHA LAB PATHOLOGY',
  refund: 'Refund Policy — ALPHA LAB PATHOLOGY',
};

export function PublicWebsite({
  onOpenLogin,
}: {
  onOpenLogin: (track?: 'SUPER_ADMIN' | 'CENTRAL_ADMIN' | 'STAFF' | 'PATIENT' | 'DOCTOR') => void;
}) {
  const { branches: fallbackBranches, testCatalog: fallbackTests } = useAppState();
  const { locale, t } = useI18n();
  const [page, setPage] = useState<PublicPageKey>('home');
  const [siteData, setSiteData] = useState<PublicSiteData | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/public/site-data')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PublicSiteData | null) => {
        if (active && data?.ok) setSiteData(data);
      })
      .catch(() => {
        // Silent graceful fallback to verified local catalog counts
      });
    return () => {
      active = false;
    };
  }, []);

  const navigate = (next: PublicPageKey) => {
    setPage(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Update SEO <title>, <meta name="description"> & Schema.org JSON-LD dynamically
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = PAGE_TITLES[page] || PAGE_TITLES.home;
    const ld = buildPublicJsonLd({
      orgName: siteData?.organization?.name || 'ALPHA LAB PATHOLOGY',
      url: siteData?.organization?.primaryDomain || 'https://alphalabpathology.in',
      phone: siteData?.organization?.supportPhone || '+91-11-4092-8800',
      email: siteData?.organization?.supportEmail || 'care@alphalabpathology.in',
      verifiedBranches: (siteData?.branches ?? []).filter((b) => b.isProcessingLab),
      faqs: (siteData?.faqs ?? []).map((f) => ({
        question: locale === 'hi' && f.questionHi ? f.questionHi : f.questionEn,
        answer: locale === 'hi' && f.answerHi ? f.answerHi : f.answerEn,
      })),
    });
    const el = document.getElementById('alpha-lab-jsonld');
    if (el) {
      el.textContent = JSON.stringify(ld);
    }
  }, [page, siteData, locale]);

  const cmsMap = useMemo(() => {
    const map = new Map<string, NonNullable<PublicSiteData['cmsBlocks']>[number]>();
    for (const blk of siteData?.cmsBlocks ?? []) map.set(blk.blockKey, blk);
    return map;
  }, [siteData]);

  const contactBlock = cmsMap.get('contact');
  const heroBlock = cmsMap.get('hero');
  const offerBanner = cmsMap.get('offer_banner');
  const contactMeta = contactBlock?.metaJson ?? {};
  const waPhone =
    typeof contactMeta.whatsapp === 'string' && contactMeta.whatsapp
      ? contactMeta.whatsapp
      : '911140928800';
  const gbpUrl =
    sanitizeExternalHttpsUrl(typeof contactMeta.gbpUrl === 'string' ? contactMeta.gbpUrl : '') ??
    'https://www.google.com/maps/search/?api=1&query=ALPHA+LAB+PATHOLOGY+India';

  const liveBranches = siteData?.branches?.length
    ? siteData.branches
    : fallbackBranches
        .filter((b) => b.status === 'ACTIVE')
        .map((b) => ({
          id: b.id,
          branchCode: b.branchCode,
          name: b.name,
          branchType: b.branchType,
          stateCode: b.stateCode,
          city: b.city,
          address: b.address,
          pincode: b.pincode,
          phone: b.phone,
          lat: b.lat,
          lng: b.lng,
          isProcessingLab: b.isProcessingLab,
          isCollectionCentre: b.branchType === 'COLLECTION_CENTRE' || b.branchType === 'FRANCHISE_CENTRE',
          isFranchise: b.branchType === 'FRANCHISE_CENTRE',
          hasVerifiedNablScope: false, // Honest fallback: never claim verified NABL without DB proof
          verifiedNablScopeCount: 0,
          timings: b.timings,
          serviceablePincodes: b.serviceablePincodes,
        }));

  const processingLabs = liveBranches.filter((b) => b.isProcessingLab);
  const verifiedScopes = siteData?.accreditation.verifiedScopes ?? [];
  const verifiedScopeCount = siteData?.accreditation.verifiedAccreditedCount ?? 0;
  const inAssessmentCount = siteData?.accreditation.inAssessmentCount ?? 0;
  const activeTestsCount = siteData?.tests?.length ?? fallbackTests.length;

  const isNavActive = (group: 'tests' | 'centres' | 'track' | 'network' | 'about') => {
    if (group === 'tests') return ['tests', 'methods', 'packages', 'offers', 'book'].includes(page);
    if (group === 'centres') return ['centres', 'home-collection'].includes(page);
    if (group === 'track') return page === 'track';
    if (group === 'network')
      return ['labs', 'pathologists', 'accreditation', 'franchise', 'corporate', 'camps'].includes(page);
    return ['about', 'blog', 'faqs', 'feedback', 'contact', 'privacy', 'terms', 'refund'].includes(page);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            ALPHA LAB PATHOLOGY
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => navigate('tests')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isNavActive('tests') ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              {t('web.navTests', 'Tests')}
            </button>
            <button
              type="button"
              onClick={() => navigate('centres')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isNavActive('centres') ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              {t('web.navCentres', 'Centres')}
            </button>
            <button
              type="button"
              onClick={() => navigate('track')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isNavActive('track') ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              {t('web.navTrack', 'Track')}
            </button>
            <button
              type="button"
              onClick={() => navigate('labs')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isNavActive('network') ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              {t('web.navNetwork', 'Network')}
            </button>
            <button
              type="button"
              onClick={() => navigate('about')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isNavActive('about') ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              {t('web.navAbout', 'About')}
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <LanguageToggle compact />
            <button
              type="button"
              onClick={() => onOpenLogin('PATIENT')}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('web.portalLogin', 'Portal Login')}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Compact Navigation Strip */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium text-slate-700">
        <button type="button" onClick={() => navigate('tests')} className="whitespace-nowrap shrink-0">
          {t('web.navTests', 'Tests')}
        </button>
        <button type="button" onClick={() => navigate('home-collection')} className="whitespace-nowrap shrink-0">
          Home Visit
        </button>
        <button type="button" onClick={() => navigate('centres')} className="whitespace-nowrap shrink-0">
          {t('web.navCentres', 'Centres')}
        </button>
        <button type="button" onClick={() => navigate('track')} className="whitespace-nowrap shrink-0">
          {t('web.navTrack', 'Track')}
        </button>
        <button type="button" onClick={() => navigate('labs')} className="whitespace-nowrap shrink-0">
          Labs &amp; NABL
        </button>
        <button type="button" onClick={() => navigate('franchise')} className="whitespace-nowrap shrink-0">
          Franchise
        </button>
        <button type="button" onClick={() => navigate('contact')} className="whitespace-nowrap shrink-0">
          Contact
        </button>
      </div>

      {/* Contextual Sub-Bar when inside Network / Tests / About Hubs */}
      {isNavActive('network') && (
        <div className="bg-slate-50 border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium">
            {(
              [
                ['labs', 'Our Laboratories'],
                ['pathologists', 'Our Pathologists'],
                ['accreditation', 'Accreditation & Scope'],
                ['franchise', 'Franchise Opportunities'],
                ['corporate', 'Corporate Checkups'],
                ['camps', 'Health Camps'],
              ] as Array<[PublicPageKey, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => navigate(k)}
                className={`whitespace-nowrap shrink-0 py-1 cursor-pointer ${
                  page === k
                    ? 'text-[#0284C7] font-semibold border-b-2 border-[#0284C7]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {isNavActive('about') && (
        <div className="bg-slate-50 border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium">
            {(
              [
                ['about', 'About Us'],
                ['blog', 'Blog'],
                ['faqs', 'FAQs'],
                ['feedback', 'Patient Feedback'],
                ['contact', 'Contact Us'],
                ['privacy', 'Privacy Policy'],
                ['terms', 'Terms'],
                ['refund', 'Refund Policy'],
              ] as Array<[PublicPageKey, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => navigate(k)}
                className={`whitespace-nowrap shrink-0 py-1 cursor-pointer ${
                  page === k
                    ? 'text-[#0284C7] font-semibold border-b-2 border-[#0284C7]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {isNavActive('tests') && (
        <div className="bg-slate-50 border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium">
            {(
              [
                ['tests', 'Test Catalogue'],
                ['methods', 'Test Methods'],
                ['packages', 'Health Packages'],
                ['offers', 'Special Offers'],
                ['book', 'Book a Test'],
              ] as Array<[PublicPageKey, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => navigate(k)}
                className={`whitespace-nowrap shrink-0 py-1 cursor-pointer ${
                  page === k
                    ? 'text-[#0284C7] font-semibold border-b-2 border-[#0284C7]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* 1. HOME PAGE */}
        {page === 'home' && (
          <div>
            {offerBanner && (
              <div className="bg-[#0F766E] text-white text-xs py-2 px-4 text-center">
                <span className="font-semibold">
                  {locale === 'hi' && offerBanner.titleHi ? offerBanner.titleHi : offerBanner.titleEn}
                </span>
                {' — '}
                <button
                  type="button"
                  onClick={() => navigate('offers')}
                  className="underline font-medium cursor-pointer"
                >
                  View Offers
                </button>
              </div>
            )}

            <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-10">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
                <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
                  <div className="text-xs font-medium text-slate-500">
                    {locale === 'hi'
                      ? 'मल्टी-स्टेट डायग्नोस्टिक नेटवर्क · भारत · ISO 15189:2022 आधारित'
                      : 'Multi-State Diagnostic Network · India · ISO 15189:2022 Governed'}
                  </div>
                  <h1 className="text-[clamp(2.25rem,4vw,3.5rem)] font-bold tracking-tight leading-[1.08] text-slate-900 text-balance">
                    {(locale === 'hi' && heroBlock?.titleHi ? heroBlock.titleHi : heroBlock?.titleEn) ||
                      (locale === 'hi'
                        ? 'सटीक जांच और प्रमाणित लैब पारदर्शिता'
                        : 'Precision Diagnostics with Verified Lab Accountability')}
                  </h1>
                  <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                    {(locale === 'hi' && heroBlock?.bodyHi ? heroBlock.bodyHi : heroBlock?.bodyEn) ||
                      (locale === 'hi'
                        ? 'कोल्ड-चेन सैंपल सुरक्षा, रजिस्टर्ड पैथोलॉजिस्ट द्वारा हस्ताक्षरित रिपोर्ट और हर टेस्ट के लिए स्पष्ट NABL मान्यता स्थिति।'
                        : 'Cold-chain barcoded specimen custody, council-registered pathologist reporting, and honest performing-laboratory accreditation across India.')}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => navigate('book')}
                      className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>{locale === 'hi' ? 'टेस्ट / होम विजिट बुक करें' : 'Book a Test / Home Visit'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('track')}
                      className="px-4 py-3 text-sm font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {locale === 'hi' ? 'सैंपल ट्रैक करें' : 'Track Sample'}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-5 pt-2 text-xs font-medium text-slate-600">
                    <button
                      type="button"
                      onClick={() => onOpenLogin('PATIENT')}
                      className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Patient Login</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenLogin('DOCTOR')}
                      className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                    >
                      <Stethoscope className="w-3.5 h-3.5" />
                      <span>Doctor Login</span>
                    </button>
                    <a
                      href={buildWhatsAppLink(waPhone, 'Hello ALPHA LAB PATHOLOGY, I want to book a diagnostic test.')}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[#0F766E] hover:underline"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp Support</span>
                    </a>
                  </div>
                </div>

                <div className="lg:col-span-6 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                  <HeroPhoto
                    src="/src/assets/images/hero_diagnostics_lab_1797583636927.jpg"
                    alt="Automated clinical analyzers inside ALPHA LAB PATHOLOGY central reference laboratory"
                    className="w-full h-full object-cover min-h-[340px]"
                  />
                </div>
              </div>

              {/* Live Verified Network Proof Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-8">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Active Locations</div>
                  <div className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
                    {liveBranches.length} Centres
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {processingLabs.length} processing labs active
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Test Catalogue</div>
                  <div className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
                    {activeTestsCount} Assays
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Unique code &amp; method per test
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Verified NABL Scopes</div>
                  <div className="text-2xl font-bold font-mono text-[#0F766E] mt-1 tabular-nums">
                    {verifiedScopeCount} Verified
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {inAssessmentCount} in assessment / pending
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Reporting Specialists</div>
                  <div className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
                    {siteData?.pathologists.length ?? 0} Active
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Council-registered sign-off only
                  </div>
                </div>
              </div>
            </section>

            {/* Asymmetric Capabilities Bento */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                  Diagnostic Services Built on Transparency
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Every step from home collection to pathologist sign-off is tracked and auditable.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                <div className="md:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2">
                  <div className="p-6 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <Microscope className="w-5 h-5 text-[#0284C7]" />
                      <h3 className="text-base font-bold text-slate-900">
                        01. Home Collection &amp; Cold-Chain Custody
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Sterile single-use vacutainers, bedside Code 128 barcode labels, and temperature-monitored boxes straight to the performing lab.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('home-collection')}
                      className="text-xs font-semibold text-[#0284C7] hover:underline text-left cursor-pointer"
                    >
                      Schedule Home Collection →
                    </button>
                  </div>
                  <HeroPhoto
                    src="/src/assets/images/home_sample_collection_1797626669627.jpg"
                    alt="Certified phlebotomist preparing home collection kit"
                    className="w-full h-full object-cover min-h-[220px]"
                  />
                </div>

                <div className="md:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <ShieldCheck className="w-5 h-5 text-[#0F766E]" />
                    <h3 className="text-base font-bold text-slate-900">
                      02. Verified Accreditation Scope Only
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      We display NABL status exclusively where certificates are active and document-verified. Unapproved centres are never marketed as accredited.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('accreditation')}
                    className="text-xs font-semibold text-[#0F766E] hover:underline text-left cursor-pointer"
                  >
                    View Verified Scope Registry →
                  </button>
                </div>

                <div className="md:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                  <HeroPhoto
                    src="/src/assets/images/diagnostic_centre_lounge_1797626669854.jpg"
                    alt="Welcoming diagnostic reception lounge"
                    className="w-full h-44 object-cover"
                  />
                  <div className="p-6 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <MapPin className="w-5 h-5 text-[#0284C7]" />
                      <h3 className="text-base font-bold text-slate-900">
                        03. Find Nearest Centre &amp; Google Maps
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Browse collection centres, processing labs, timings, and direct Google Maps directions.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('centres')}
                      className="text-xs font-semibold text-[#0284C7] hover:underline text-left cursor-pointer"
                    >
                      Open Centre Locator →
                    </button>
                  </div>
                </div>

                <div className="md:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2">
                  <div className="p-6 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <FileCheck2 className="w-5 h-5 text-[#0F766E]" />
                      <h3 className="text-base font-bold text-slate-900">
                        04. Corporate Wellness &amp; Health Camps
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        On-site employee preventive screenings, residential society camps, and GST-compliant institutional billing.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-4 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => navigate('corporate')}
                        className="text-[#0284C7] hover:underline cursor-pointer"
                      >
                        Corporate Checkups →
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('camps')}
                        className="text-[#0F766E] hover:underline cursor-pointer"
                      >
                        Health Camps →
                      </button>
                    </div>
                  </div>
                  <HeroPhoto
                    src="/src/assets/images/corporate_health_camp_1797626669343.jpg"
                    alt="Corporate wellness diagnostic screening station"
                    className="w-full h-full object-cover min-h-[220px]"
                  />
                </div>
              </div>
            </section>
          </div>
        )}

        {/* 2. ABOUT US */}
        {page === 'about' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 space-y-4">
                <div className="text-xs font-medium text-[#0284C7]">Clinical Governance</div>
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
                  About {siteData?.organization?.name || 'ALPHA LAB PATHOLOGY'}
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  We operate an accountable multi-state pathology network uniting phlebotomy collection hubs, processing reference laboratories, and council-registered pathologists under ISO 15189:2022 quality controls and DPDP Act 2023 privacy safeguards.
                </p>
                <div className="space-y-2 text-xs text-slate-700 pt-2">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                    <span>Zero automated diagnoses — every final report requires qualified pathologist authorization.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                    <span>Critical medical findings are communicated immediately regardless of invoice balance.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                    <span>Performing laboratory and approved scope printed honestly on every report.</span>
                  </div>
                </div>
              </div>
              <div className="lg:col-span-6 rounded-xl overflow-hidden border border-slate-200">
                <HeroPhoto
                  src="/src/assets/images/pathologist_microscopy_1797583639667.jpg"
                  alt="Senior pathologist reviewing stained microscopy slide"
                  className="w-full h-[340px] object-cover"
                />
              </div>
            </div>
          </section>
        )}

        {/* 3. OUR LABORATORIES */}
        {page === 'labs' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
            <div className="border-b border-slate-200 pb-6 max-w-3xl">
              <div className="text-xs font-medium text-[#0284C7]">Processing Network</div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">Our Laboratories</h1>
              <p className="text-sm text-slate-600 mt-2">
                Active processing laboratories separated transparently from collection centres. NABL badges appear strictly where verified scope records exist in our quality registry.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {processingLabs.map((lab) => (
                <article key={lab.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-slate-500">
                        {lab.branchCode} · {lab.branchType.replace(/_/g, ' ')}
                      </div>
                      <h2 className="text-lg font-bold text-slate-900 mt-0.5">{lab.name}</h2>
                    </div>
                    <Building2 className="w-5 h-5 text-[#0284C7] shrink-0" />
                  </div>
                  <p className="text-xs text-slate-600">
                    {lab.address}, {lab.city}, {lab.stateCode} - {lab.pincode}
                  </p>
                  <div className="text-xs text-slate-500">{lab.timings} · {lab.phone}</div>
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
                    <span className={lab.hasVerifiedNablScope ? 'font-semibold text-[#0F766E]' : 'text-slate-500'}>
                      {lab.hasVerifiedNablScope
                        ? `${lab.verifiedNablScopeCount} Verified NABL Scoped Assays`
                        : 'Quality Managed (No active verified NABL scope recorded)'}
                    </span>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lab.name} ${lab.address} ${lab.city}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#0284C7] hover:underline shrink-0"
                    >
                      <span>Maps</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* 4. OUR PATHOLOGISTS */}
        {page === 'pathologists' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
            <div className="border-b border-slate-200 pb-6 max-w-3xl">
              <div className="text-xs font-medium text-[#0284C7]">Medical Leadership</div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">Our Pathologists</h1>
              <p className="text-sm text-slate-600 mt-2">
                Verified reporting professionals registered with state/national medical councils.
              </p>
            </div>
            {(siteData?.pathologists ?? []).length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-600">
                Active pathologist profiles are managed inside Master Data. Sign in to add council-verified reporting specialists.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {siteData!.pathologists.map((doc) => {
                  const lab = liveBranches.find((b) => b.id === doc.primaryBranchId);
                  return (
                    <article key={doc.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-2.5">
                      <div className="text-xs font-mono text-[#0284C7]">
                        Reg: {doc.councilRegNo} · {doc.experienceYears} yrs exp
                      </div>
                      <h2 className="text-base font-bold text-slate-900">{doc.fullName}</h2>
                      <div className="text-xs font-medium text-slate-700">{doc.qualification}</div>
                      <div className="text-xs text-slate-600">{doc.specialty}</div>
                      <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                        {doc.signingAuthority ? 'Authorized Signatory' : 'Consulting Specialist'} · {lab?.name || doc.primaryBranchId}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* 5. ACCREDITATION & CERTIFICATIONS */}
        {page === 'accreditation' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
            <div className="border-b border-slate-200 pb-6 max-w-3xl">
              <div className="text-xs font-medium text-[#0F766E]">Verified Scope Registry</div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">
                Accreditation &amp; Certifications
              </h1>
              <p className="text-sm text-slate-600 mt-2">
                Only active, document-verified, non-expired accreditation records approved by Quality Governance appear below.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Verified Accredited Scopes</div>
                <div className="text-2xl font-bold font-mono text-[#0F766E] mt-1 tabular-nums">
                  {verifiedScopeCount}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Pending / Under Assessment</div>
                <div className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
                  {inAssessmentCount}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Accreditation Standard</div>
                <div className="text-base font-bold text-slate-900 mt-1.5">ISO 15189:2022</div>
              </div>
            </div>

            {verifiedScopes.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-600">
                No document-verified, active NABL certificates are currently published. Records added and verified inside Phase 07 Quality Management appear here automatically.
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-3 px-4 font-semibold">Branch / Lab</th>
                      <th className="py-3 px-4 font-semibold">Scope / Test</th>
                      <th className="py-3 px-4 font-semibold">Discipline</th>
                      <th className="py-3 px-4 font-semibold">Certificate No.</th>
                      <th className="py-3 px-4 font-semibold">Valid Until</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {verifiedScopes.map((sc) => (
                      <tr key={sc.id}>
                        <td className="py-3 px-4 font-medium text-slate-900">{sc.branchId}</td>
                        <td className="py-3 px-4 font-mono text-slate-700">{sc.testCode || sc.scopeType}</td>
                        <td className="py-3 px-4 text-slate-600">{sc.disciplineName}</td>
                        <td className="py-3 px-4 font-mono text-[#0F766E] font-semibold">{sc.certificateNumber}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{sc.validUntil || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* 6, 8, 10, 13. TEST CATALOGUE / PACKAGES / BOOK / TRACK */}
        {page === 'tests' && <PublicTestsAndBooking initialTab="tests" />}
        {page === 'packages' && <PublicTestsAndBooking initialTab="packages" />}
        {page === 'book' && <PublicTestsAndBooking initialTab="book" />}
        {page === 'track' && <PublicTestsAndBooking initialTab="track" />}

        {/* 7. TEST METHODS */}
        {page === 'methods' && <TestMethodsPage methods={siteData?.testMethods ?? []} />}

        {/* 9. SPECIAL OFFERS */}
        {page === 'offers' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
            <div className="border-b border-slate-200 pb-6 max-w-3xl">
              <div className="text-xs font-medium text-[#0F766E] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                <span>Approved Preventive Offers</span>
              </div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 mt-1">Special Offers</h1>
              <p className="text-sm text-slate-600 mt-2">
                Transparent diagnostic discounts approved centrally. Prices always display MRP alongside offer pricing.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {ACTIVE_OFFERS.map((offer) => (
                <div key={offer.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-2.5">
                  <div className="text-xs font-mono font-semibold text-[#0284C7]">
                    CODE: {offer.code} · {offer.discountPercent}% OFF
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">{offer.title}</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">{offer.description}</p>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Approved by {offer.approvedBy} · Valid until {offer.validUntil}</span>
                    <button
                      type="button"
                      onClick={() => navigate('book')}
                      className="font-semibold text-[#0284C7] hover:underline cursor-pointer"
                    >
                      Book Now →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 11. HOME SAMPLE COLLECTION */}
        {page === 'home-collection' && <HomeSampleCollectionPage branches={liveBranches} />}

        {/* 12. FIND NEAREST CENTRE (Preserves working Google Maps locator!) */}
        {page === 'centres' && <PublicCentresAndHomeCollection />}

        {/* 16. FRANCHISE OPPORTUNITIES */}
        {page === 'franchise' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 space-y-4">
                <div className="text-xs font-medium text-[#0284C7]">Authorized Network Partner</div>
                <h1 className="text-3xl font-bold tracking-tight text-slate-900 text-balance">
                  Franchise Opportunities
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Open an Authorized Collection Centre backed by our unified LIMS, cold-chain logistics, staff training, and state compliance framework.
                </p>
                <div className="space-y-3 pt-2 text-xs text-slate-700">
                  <div><strong>01. Application &amp; KYC</strong> — Applicant and premise verification.</div>
                  <div><strong>02. Site Inspection</strong> — Phlebotomy bay, cold-chain, and BMW readiness.</div>
                  <div><strong>03. Compliance &amp; Agreement</strong> — Applicable licences and formal contract.</div>
                  <div><strong>04. Training &amp; Activation</strong> — Staff certification prior to live centre code issuance.</div>
                </div>
              </div>
              <div className="lg:col-span-7">
                <EnquiryFormCard
                  enquiryType="FRANCHISE"
                  sourcePage="franchise"
                  title="Submit Franchise Application Enquiry"
                  subtitle="Our expansion team reviews applicant details before scheduling a site inspection."
                  branches={liveBranches}
                  messagePlaceholder="Proposed area sq. ft., locality, diagnostic experience, investment range..."
                />
              </div>
            </div>
          </section>
        )}

        {/* 17 & 18. CORPORATE HEALTH CHECKUPS & HEALTH CAMPS */}
        {page === 'corporate' && <CorporateAndCampsPage mode="corporate" branches={liveBranches} />}
        {page === 'camps' && <CorporateAndCampsPage mode="camps" branches={liveBranches} />}

        {/* 19. BLOG */}
        {page === 'blog' && <BlogDirectoryPage posts={siteData?.blogPosts ?? []} />}

        {/* 20. FAQs */}
        {page === 'faqs' && <FaqsPage faqs={siteData?.faqs ?? []} />}

        {/* 21. PATIENT FEEDBACK */}
        {page === 'feedback' && (
          <PatientFeedbackPage
            approvedFeedback={siteData?.approvedFeedback ?? []}
            branches={liveBranches}
          />
        )}

        {/* 22. CONTACT US */}
        {page === 'contact' && (
          <ContactUsPage branches={liveBranches} contactBlock={contactBlock} />
        )}

        {/* 23, 24, 25. PRIVACY, TERMS, REFUND POLICIES */}
        {page === 'privacy' && <LegalPolicyPage kind="privacy" cmsBlock={cmsMap.get('policy_privacy')} />}
        {page === 'terms' && <LegalPolicyPage kind="terms" cmsBlock={cmsMap.get('policy_terms')} />}
        {page === 'refund' && <LegalPolicyPage kind="refund" cmsBlock={cmsMap.get('policy_refund')} />}
      </main>

      {/* Subtle Floating WhatsApp Action (Single compact button, mobile 15% cap compliant) */}
      <a
        href={buildWhatsAppLink(waPhone, 'Hello ALPHA LAB PATHOLOGY, I need help with a test or report.')}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Chat on WhatsApp"
        className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold shadow-sm transition-colors"
      >
        <MessageCircle className="w-4 h-4" />
        <span className="hidden sm:inline">WhatsApp</span>
      </a>

      {/* Quiet Editorial Footer — Complete Directory of All 25 Pages */}
      <footer className="bg-white border-t border-slate-200 mt-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-2 md:grid-cols-5 gap-8 text-xs text-slate-600">
          <div className="col-span-2 md:col-span-1 space-y-2.5">
            <div className="font-bold text-slate-900">ALPHA LAB PATHOLOGY</div>
            <p className="leading-relaxed">
              Multi-state diagnostic laboratory network governed under ISO 15189:2022 and DPDP Act 2023 safeguards.
            </p>
            <a
              href={gbpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#0284C7] hover:underline"
            >
              <span>Google Business Profile</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">Patients</div>
            <div><button type="button" onClick={() => navigate('tests')} className="hover:underline cursor-pointer">Test Catalogue</button></div>
            <div><button type="button" onClick={() => navigate('methods')} className="hover:underline cursor-pointer">Test Methods</button></div>
            <div><button type="button" onClick={() => navigate('packages')} className="hover:underline cursor-pointer">Health Packages</button></div>
            <div><button type="button" onClick={() => navigate('offers')} className="hover:underline cursor-pointer">Special Offers</button></div>
            <div><button type="button" onClick={() => navigate('book')} className="hover:underline cursor-pointer">Book a Test</button></div>
            <div><button type="button" onClick={() => navigate('home-collection')} className="hover:underline cursor-pointer">Home Collection</button></div>
            <div><button type="button" onClick={() => navigate('centres')} className="hover:underline cursor-pointer">Find Nearest Centre</button></div>
            <div><button type="button" onClick={() => navigate('track')} className="hover:underline cursor-pointer">Track Sample</button></div>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">Clinical Network</div>
            <div><button type="button" onClick={() => navigate('about')} className="hover:underline cursor-pointer">About Us</button></div>
            <div><button type="button" onClick={() => navigate('labs')} className="hover:underline cursor-pointer">Our Laboratories</button></div>
            <div><button type="button" onClick={() => navigate('pathologists')} className="hover:underline cursor-pointer">Our Pathologists</button></div>
            <div><button type="button" onClick={() => navigate('accreditation')} className="hover:underline cursor-pointer">Accreditation &amp; NABL</button></div>
            <div><button type="button" onClick={() => onOpenLogin('PATIENT')} className="hover:underline cursor-pointer">Patient Login</button></div>
            <div><button type="button" onClick={() => onOpenLogin('DOCTOR')} className="hover:underline cursor-pointer">Doctor Login</button></div>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">Partners &amp; Growth</div>
            <div><button type="button" onClick={() => navigate('franchise')} className="hover:underline cursor-pointer">Franchise Opportunities</button></div>
            <div><button type="button" onClick={() => navigate('corporate')} className="hover:underline cursor-pointer">Corporate Health Checkups</button></div>
            <div><button type="button" onClick={() => navigate('camps')} className="hover:underline cursor-pointer">Health Camps</button></div>
            <div><button type="button" onClick={() => navigate('blog')} className="hover:underline cursor-pointer">Blog</button></div>
            <div><button type="button" onClick={() => navigate('faqs')} className="hover:underline cursor-pointer">FAQs</button></div>
            <div><button type="button" onClick={() => navigate('feedback')} className="hover:underline cursor-pointer">Patient Feedback</button></div>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">Support &amp; Legal</div>
            <div><button type="button" onClick={() => navigate('contact')} className="hover:underline cursor-pointer">Contact Us</button></div>
            <div><button type="button" onClick={() => navigate('privacy')} className="hover:underline cursor-pointer">Privacy Policy</button></div>
            <div><button type="button" onClick={() => navigate('terms')} className="hover:underline cursor-pointer">Terms &amp; Conditions</button></div>
            <div><button type="button" onClick={() => navigate('refund')} className="hover:underline cursor-pointer">Refund Policy</button></div>
            <div className="pt-2 text-slate-500">
              {typeof contactMeta.phone === 'string' && contactMeta.phone ? contactMeta.phone : '+91-11-4092-8800'}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
