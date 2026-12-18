import React, { createContext, useContext, useState } from 'react';

export type Locale = 'en' | 'hi';

const DICTIONARY: Record<Locale, Record<string, string>> = {
  en: {
    'app.name': 'ALPHA LAB PATHOLOGY',
    'nav.publicSite': 'Public Site',
    'nav.signOut': 'Sign Out',
    'nav.backPublic': 'Back to Public Website',
    'nav.overview': 'Overview',
    'nav.master_data': 'Master Data (22)',
    'nav.admin': 'Network Admin',
    'nav.security': 'Security & MFA',
    'nav.reception': 'Reception & TRF',
    'nav.phlebotomy': 'Phlebotomy & Labels',
    'nav.accession': 'Sample Accession',
    'nav.logistics': 'Logistics & Transit',
    'nav.analyzer': 'Analyzer Ingestion',
    'nav.specialty': 'Specialty Reporting',
    'nav.billing': 'Billing & Accounts',
    'nav.franchise': 'Franchise Ops',
    'nav.doctor_crm': 'Doctor CRM',
    'nav.patient_portal': 'Patient Portal',
    'nav.qms': 'QMS (ISO 15189)',
    'nav.compliance': 'Legal & DPDP',
    'nav.hr': 'HR & Competency',
    'nav.audit': 'Audit Trail',
    'auth.title': 'Unified Secure Login',
    'auth.googleBtn': 'Continue with Google Sign-In',
    'auth.emailTab': 'Email / Staff Login',
    'auth.googleTab': 'Google SSO',
    'auth.recoveryTab': 'Password Recovery',
    'auth.emailPlaceholder': 'staff@alphalabpathology.in',
    'auth.passwordPlaceholder': 'Enter password',
    'auth.signInBtn': 'Sign In Securely',
    'auth.sendResetBtn': 'Send Recovery Email',
    'auth.superAdminPortal': 'Super Admin Login',
    'auth.centralAdminPortal': 'Central Admin Login',
    'auth.staffPortal': 'Staff & Clinical Login',
    'auth.sandboxTitle': 'One-Click Admin, Clinical & Staff Portal Login',
    'master.title': 'Organization & Master Data Hub',
    'master.subtitle': 'Manage multi-org network, states, branches, labs, clinicians, tests, effective-date pricing, reference ranges, and packages.',
    'common.search': 'Search...',
    'common.save': 'Save Record',
    'common.cancel': 'Cancel',
    'common.addNew': 'Add New',
    'common.edit': 'Edit',
    'common.refresh': 'Refresh',
    'common.active': 'Active',
    'common.inactive': 'Inactive',
    'common.loading': 'Loading records...',
    'common.noRecords': 'No matching records found.',
    'security.title': 'Security, Sessions & MFA Control',
    'security.mfaTitle': 'Multi-Factor Authentication (Optional Step-Up)',
    'security.sessionsTitle': 'Active Authenticated Sessions',
    'security.auditTitle': 'PostgreSQL Immutable Audit Log',
    'security.revoke': 'Revoke',
    'security.verifyMfa': 'Verify Session & Unlock',
    'trf.title': 'Patient Registration & Digital TRF',
    'trf.subtitle': 'Fast intake with unique Patient ID, duplicate check, private documents, Doctor QR, discount approvals, and verified payments.',
    'trf.tabRegister': 'Quick Register',
    'trf.tabPatients': 'Patients & History',
    'trf.tabOrders': 'Orders & Approvals',
    'trf.tabPayments': 'Payments & Dues',
    'spec.title': 'Specimen Management & Logistics',
    'spec.subtitle': 'Code 128B & QR barcode tracking, phlebotomy checklist, mismatch guards, dispatch manifests, cold-chain logs, and immutable chain of custody.',
    'spec.tabPhleb': 'Phlebotomy & Labels',
    'spec.tabScan': 'Scan & Accession',
    'spec.tabLogistics': 'Dispatch & Transit',
    'spec.tabAlerts': 'Alerts & Custody',
    'lis.title': 'Advanced Laboratory Information System',
    'lis.subtitle': '9 specialty departments, Peripheral Smear/GBP, Cyto, Histo, IHC, WSI viewer, digital signatures, immutable versioning, and second opinions.',
    'fin.title': 'Finance, Accounts & Secure Communications',
    'fin.subtitle': 'Invoices, due aging, binary PDF receipts, cash register, bank accounts, reconciliation, refunds, credit notes, franchise settlements, clearance rules, and expiring report links.',
    'fin.tabInvoices': 'Invoices, Dues & PDF',
    'fin.tabRecon': 'Reconciliation & Banks',
    'fin.tabCash': 'Cash Register & Reports',
    'fin.tabComms': 'Clearance & Comms',
    'p07.franchiseTitle': 'Franchise Lifecycle Management',
    'p07.franchiseSubtitle': 'Online applications, applicant verification, site inspection, licence checks, agreements, approval/activation gates, training, renewals, and suspension.',
    'p07.complianceTitle': 'Statutory & State Compliance Matrix',
    'p07.complianceSubtitle': 'State-specific rules, licences, GST, clinical establishment, biomedical waste, qualifications, calibration, insurance, and renewal alerts.',
    'p07.qmsTitle': 'NABL / ISO 15189:2022 Quality Management',
    'p07.qmsSubtitle': 'Document control, SOPs, IQC (Westgard), EQAS/PT, maintenance, reagent lots, competency, audits, NC/CAPA, risk register, MRM, complaints, and guarded NABL scope.',
    'web.navTests': 'Tests',
    'web.navCentres': 'Centres',
    'web.navTrack': 'Track',
    'web.navNetwork': 'Network',
    'web.navAbout': 'About',
    'web.portalLogin': 'Portal Login',
  },
  hi: {
    'app.name': 'अल्फा लैब पैथोलॉजी',
    'nav.publicSite': 'पब्लिक वेबसाइट',
    'nav.signOut': 'साइन आउट',
    'nav.backPublic': 'वेबसाइट पर वापस जाएं',
    'nav.overview': 'डैशबोर्ड',
    'nav.master_data': 'मास्टर डेटा (22)',
    'nav.admin': 'नेटवर्क एडमिन',
    'nav.security': 'सुरक्षा और MFA',
    'nav.reception': 'रिसेप्शन और TRF',
    'nav.phlebotomy': 'फ्लेबोटोमी और लेबल',
    'nav.accession': 'सैंपल एक्सेशन',
    'nav.logistics': 'लॉजिस्टिक्स व ट्रांजिट',
    'nav.analyzer': 'एनालाइजर डेटा',
    'nav.specialty': 'स्पेशलिटी रिपोर्टिंग',
    'nav.billing': 'बिलिंग और खाते',
    'nav.franchise': 'फ्रेंचाइजी प्रबंधन',
    'nav.doctor_crm': 'डॉक्टर पोर्टल',
    'nav.patient_portal': 'मरीज पोर्टल',
    'nav.qms': 'QMS (ISO 15189)',
    'nav.compliance': 'कानूनी और DPDP',
    'nav.hr': 'HR और योग्यता',
    'nav.audit': 'ऑडिट लॉग',
    'auth.title': 'एकीकृत सुरक्षित लॉगिन',
    'auth.googleBtn': 'Google खाते से लॉगिन करें',
    'auth.emailTab': 'ईमेल / स्टाफ लॉगिन',
    'auth.googleTab': 'Google SSO',
    'auth.recoveryTab': 'पासवर्ड रीसेट',
    'auth.emailPlaceholder': 'staff@alphalabpathology.in',
    'auth.passwordPlaceholder': 'पासवर्ड दर्ज करें',
    'auth.signInBtn': 'सुरक्षित लॉगिन करें',
    'auth.sendResetBtn': 'रिकवरी ईमेल भेजें',
    'auth.superAdminPortal': 'सुपर एडमिन लॉगिन',
    'auth.centralAdminPortal': 'सेंट्रल एडमिन लॉगिन',
    'auth.staffPortal': 'स्टाफ और क्लिनिकल लॉगिन',
    'auth.sandboxTitle': 'सभी 17 एडमिन, क्लिनिकल व स्टाफ पोर्टल (सैंडबॉक्स)',
    'master.title': 'संगठन और मास्टर डेटा हब',
    'master.subtitle': 'मल्टी-ऑर्ग नेटवर्क, राज्य, शाखाएं, लैब, डॉक्टर, टेस्ट, प्रभावी-तिथि मूल्य, रेफरेंस रेंज और पैकेज प्रबंधित करें।',
    'common.search': 'खोजें...',
    'common.save': 'रिकॉर्ड सहेजें',
    'common.cancel': 'रद्द करें',
    'common.addNew': 'नया जोड़ें',
    'common.edit': 'संपादित करें',
    'common.refresh': 'रिफ्रेश',
    'common.active': 'सक्रिय',
    'common.inactive': 'निष्क्रिय',
    'common.loading': 'डेटा लोड हो रहा है...',
    'common.noRecords': 'कोई रिकॉर्ड नहीं मिला।',
    'security.title': 'सुरक्षा, सेशन और MFA नियंत्रण',
    'security.mfaTitle': 'मल्टी-फैक्टर ऑथेंटिकेशन (वैकल्पिक)',
    'security.sessionsTitle': 'सक्रिय लॉगिन सेशन',
    'security.auditTitle': 'PostgreSQL अपरिवर्तनीय ऑडिट लॉग',
    'security.revoke': 'रद्द करें',
    'security.verifyMfa': 'सेशन सत्यापित करें',
    'trf.title': 'मरीज पंजीकरण और डिजिटल TRF',
    'trf.subtitle': 'यूनिक पेशेंट ID, डुप्लीकेट जांच, निजी दस्तावेज़, डॉक्टर QR, डिस्काउंट अप्रूवल और सत्यापित भुगतान के साथ त्वरित पंजीकरण।',
    'trf.tabRegister': 'त्वरित पंजीकरण',
    'trf.tabPatients': 'मरीज व इतिहास',
    'trf.tabOrders': 'ऑर्डर व अप्रूवल',
    'trf.tabPayments': 'भुगतान व बकाया',
    'spec.title': 'सैंपल प्रबंधन और लॉजिस्टिक्स',
    'spec.subtitle': 'कोड 128B व QR बारकोड ट्रैकिंग, फ्लेबोटोमी चेकलिस्ट, मिसमैच सुरक्षा, डिस्पैच मैनिफेस्ट, कोल्ड-चेन तापमान व अपरिवर्तनीय चेन ऑफ कस्टडी।',
    'spec.tabPhleb': 'फ्लेबोटोमी और लेबल',
    'spec.tabScan': 'स्कैन व एक्सेशन',
    'spec.tabLogistics': 'डिस्पैच व ट्रांजिट',
    'spec.tabAlerts': 'अलर्ट व कस्टडी',
    'lis.title': 'एडवांस लैबोरेटरी इंफॉर्मेशन सिस्टम (LIS)',
    'lis.subtitle': '9 स्पेशलिटी विभाग, पेरिफेरल स्मीयर/GBP, साइटो, हिस्टो, IHC, WSI स्लाइड व्यूअर, डिजिटल हस्ताक्षर, अपरिवर्तनीय वर्शन और सेकंड ओपिनियन।',
    'fin.title': 'वित्त, लेखा और सुरक्षित संवाद (Phase 06)',
    'fin.subtitle': 'इनवॉइस, बकाया एजिंग, PDF रसीद, कैश रजिस्टर, बैंक खाते, पेमेंट सत्यापन, रिफंड, क्रेडिट नोट, फ्रेंचाइजी सेटलमेंट, क्लियरेंस नियम और सुरक्षित एक्सपायरिंग रिपोर्ट लिंक।',
    'fin.tabInvoices': 'इनवॉइस, बकाया व PDF',
    'fin.tabRecon': 'सत्यापन व बैंक खाते',
    'fin.tabCash': 'कैश रजिस्टर व रिपोर्ट',
    'fin.tabComms': 'क्लियरेंस व संवाद',
    'p07.franchiseTitle': 'फ्रेंचाइजी प्रबंधन व लाइफसाइकिल',
    'p07.franchiseSubtitle': 'ऑनलाइन आवेदन, सत्यापन, साइट निरीक्षण, लाइसेंस जांच, एग्रीमेंट, स्वीकृति/एक्टिवेशन गेट, स्टाफ ट्रेनिंग, नवीनीकरण और निलंबन।',
    'p07.complianceTitle': 'राज्य-विशिष्ट अनुपालन मैट्रिक्स (Compliance)',
    'p07.complianceSubtitle': 'लाइसेंस, GST, क्लिनिकल एस्टेब्लिशमेंट, बायोमेडिकल वेस्ट, योग्यता, उपकरण कैलिब्रेशन, बीमा और नवीनीकरण अलर्ट।',
    'p07.qmsTitle': 'NABL / ISO 15189:2022 गुणवत्ता प्रबंधन (QMS)',
    'p07.qmsSubtitle': 'डॉक्यूमेंट कंट्रोल, SOP, IQC (Westgard), EQAS/PT, रखरखाव, रिएजेंट लॉट, ऑडिट, NC/CAPA, रिस्क रजिस्टर, MRM, शिकायतें और सुरक्षित NABL स्कोप।',
    'web.navTests': 'टेस्ट',
    'web.navCentres': 'केंद्र',
    'web.navTrack': 'ट्रैक करें',
    'web.navNetwork': 'नेटवर्क',
    'web.navAbout': 'परिचय',
    'web.portalLogin': 'पोर्टल लॉगिन',
  },
};

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => {},
  t: (k, f) => f ?? k,
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (typeof window === 'undefined') return 'en';
    const stored = window.localStorage.getItem('alpha_lab_locale');
    return stored === 'hi' ? 'hi' : 'en';
  });

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('alpha_lab_locale', next);
    }
  };

  const t = (key: string, fallback?: string) =>
    DICTIONARY[locale][key] ?? DICTIONARY.en[key] ?? fallback ?? key;

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}

export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale } = useI18n();
  return (
    <div
      className="inline-flex items-center border border-slate-200 rounded bg-white overflow-hidden shrink-0"
      role="group"
      aria-label="Language selector"
    >
      <button
        type="button"
        onClick={() => setLocale('en')}
        className={`${compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'} font-semibold cursor-pointer transition-colors ${
          locale === 'en' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLocale('hi')}
        className={`${compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'} font-semibold cursor-pointer transition-colors ${
          locale === 'hi' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
        }`}
      >
        हिंदी
      </button>
    </div>
  );
}
