export type PublicPageKey =
  | 'home'
  | 'about'
  | 'labs'
  | 'pathologists'
  | 'accreditation'
  | 'tests'
  | 'methods'
  | 'packages'
  | 'offers'
  | 'book'
  | 'home-collection'
  | 'centres'
  | 'track'
  | 'franchise'
  | 'corporate'
  | 'camps'
  | 'blog'
  | 'faqs'
  | 'feedback'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'refund';

export interface PublicSiteBranch {
  id: string;
  branchCode: string;
  name: string;
  branchType: string;
  stateCode: string;
  city: string;
  address: string;
  pincode: string;
  phone: string;
  lat: number;
  lng: number;
  isProcessingLab: boolean;
  isCollectionCentre: boolean;
  isFranchise: boolean;
  hasVerifiedNablScope: boolean;
  verifiedNablScopeCount: number;
  timings: string;
  serviceablePincodes: string[];
}

export interface PublicPathologist {
  id: number;
  primaryBranchId: string;
  fullName: string;
  qualification: string;
  specialty: string;
  councilRegNo: string;
  signingAuthority: boolean;
  allowedDisciplines: string[];
  experienceYears: number;
  status: string;
}

export interface PublicVerifiedScope {
  id: number;
  branchId: string;
  scopeType: string;
  testCode: string | null;
  department: string;
  disciplineName: string;
  accreditationBody: string;
  certificateNumber: string | null;
  status: string;
  validFrom: string | null;
  validUntil: string | null;
  documentVerified: boolean;
}

export interface PublicTestMethod {
  id: number;
  code: string;
  name: string;
  principle: string;
  standardRef: string | null;
  active: boolean;
}

export interface PublicCmsBlock {
  blockKey: string;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  metaJson: Record<string, unknown>;
  updatedAt?: string;
}

export interface PublicBlogPost {
  id: number;
  slug: string;
  category: string;
  titleEn: string;
  titleHi: string;
  excerptEn: string;
  excerptHi: string;
  bodyEn: string;
  bodyHi: string;
  authorName: string;
  readTimeMinutes: number;
  publishedAt: string;
}

export interface PublicFaqItem {
  id: number;
  category: string;
  questionEn: string;
  questionHi: string;
  answerEn: string;
  answerHi: string;
}

export interface PublicApprovedFeedback {
  id: number;
  branchId: string | null;
  patientName: string;
  city: string;
  rating: number;
  comment: string;
  verifiedVisit: boolean;
  createdAt: string;
}

export interface PublicSiteData {
  ok: boolean;
  organization: {
    name: string;
    legalName: string;
    supportEmail: string | null;
    supportPhone: string | null;
    primaryDomain: string | null;
  } | null;
  branches: PublicSiteBranch[];
  pathologists: PublicPathologist[];
  accreditation: {
    verifiedScopes: PublicVerifiedScope[];
    verifiedAccreditedCount: number;
    inAssessmentCount: number;
    totalTrackedScopes: number;
  };
  tests: Array<{
    testCode: string;
    name: string;
    nameHi: string | null;
    categoryName: string;
    methodName: string;
    sampleType: string;
    containerType: string;
    volumeRequired: string;
    fastingRequired: boolean;
    specimenRepeatability: string;
    specialtyDeck: string;
    tatHours: number;
    mrpInr: string;
    offerPriceInr: string;
    defaultPerformingLabId: string;
    isOutsourced: boolean;
    active: boolean;
  }>;
  testMethods: PublicTestMethod[];
  packages: Array<{
    id: string;
    name: string;
    nameHi: string | null;
    tagline: string;
    mrpInr: string;
    offerPriceInr: string;
    fastingRequired: boolean;
    idealFor: string;
    testCodes: string[];
    active: boolean;
  }>;
  cmsBlocks: PublicCmsBlock[];
  blogPosts: PublicBlogPost[];
  faqs: PublicFaqItem[];
  approvedFeedback: PublicApprovedFeedback[];
}

export const DEFAULT_POLICIES: Record<
  'privacy' | 'terms' | 'refund',
  { titleEn: string; titleHi: string; sectionsEn: Array<{ h: string; p: string }>; sectionsHi: Array<{ h: string; p: string }> }
> = {
  privacy: {
    titleEn: 'Privacy Policy (DPDP Act 2023)',
    titleHi: 'गोपनीयता नीति (DPDP अधिनियम 2023)',
    sectionsEn: [
      {
        h: '1. Data Collection & Purpose',
        p: 'ALPHA LAB PATHOLOGY collects only essential demographic, clinical history, and contact details required for specimen identification, diagnostic testing, pathologist verification, and secure report delivery.',
      },
      {
        h: '2. Private Medical Records',
        p: 'Patient prescriptions, imaging uploads, and pathology reports are stored behind strict authenticated access controls and Row-Level Security. Reports are never exposed through public URLs; expiring signed links are issued strictly upon authorization.',
      },
      {
        h: '3. Retention & Audit Accountability',
        p: 'Diagnostic records and immutable audit trails are retained as required by applicable Indian clinical establishment regulations. Patients may submit data correction or privacy enquiries through our Contact Us page.',
      },
    ],
    sectionsHi: [
      {
        h: '1. डेटा संग्रह एवं उद्देश्य',
        p: 'अल्फा लैब पैथोलॉजी केवल सैंपल पहचान, जांच, पैथोलॉजिस्ट सत्यापन और सुरक्षित रिपोर्ट वितरण के लिए आवश्यक विवरण एकत्र करती है।',
      },
      {
        h: '2. निजी चिकित्सा रिकॉर्ड',
        p: 'मरीज के प्रिस्क्रिप्शन, इमेजिंग और रिपोर्ट सुरक्षित प्रमाणीकरण व Row-Level Security में संग्रहीत होते हैं। किसी भी रिपोर्ट का सार्वजनिक URL नहीं बनाया जाता।',
      },
      {
        h: '3. प्रतिधारण और ऑडिट उत्तरदायित्व',
        p: 'लागू नैदानिक नियमों के अनुसार रिकॉर्ड एवं ऑडिट लॉग सुरक्षित रखे जाते हैं। डेटा सुधार अनुरोध हमारे संपर्क पृष्ठ से किए जा सकते हैं।',
      },
    ],
  },
  terms: {
    titleEn: 'Terms & Conditions',
    titleHi: 'नियम एवं शर्तें',
    sectionsEn: [
      {
        h: '1. Clinical Interpretation',
        p: 'Diagnostic laboratory reports must always be interpreted by a qualified treating physician alongside patient history and clinical examination. Critical medical findings are communicated immediately regardless of billing status.',
      },
      {
        h: '2. Specimen Integrity & Non-Repeatable Samples',
        p: 'Samples that fail pre-analytical acceptance criteria (hemolysis, clotting, insufficient volume, or cold-chain breach) may require recollection. Non-repeatable specimens (such as biopsies or CSF) are never subjected to routine recollection and are escalated to the referring clinician.',
      },
      {
        h: '3. Accreditation Scope Transparency',
        p: 'NABL accreditation claims apply strictly to verified processing laboratories and specific test methods listed in the active accreditation scope. Collection centres and non-accredited assays are explicitly identified.',
      },
    ],
    sectionsHi: [
      {
        h: '1. क्लिनिकल व्याख्या',
        p: 'पैथोलॉजी रिपोर्ट की व्याख्या हमेशा योग्य चिकित्सक द्वारा मरीज के इतिहास व नैदानिक परीक्षण के साथ की जानी चाहिए। गंभीर (Critical) परिणाम बिना बिलिंग बाधा के तुरंत साझा किए जाते हैं।',
      },
      {
        h: '2. सैंपल गुणवत्ता एवं अपुनरावर्तनीय नमूने',
        p: 'अस्वीकृत नमूनों के लिए चिकित्सकीय रूप से उपयुक्त री-कलेक्शन मांगा जा सकता है। बायोप्सी या CSF जैसे अपुनरावर्तनीय नमूनों को सीधे चिकित्सक को रेफर किया जाता है।',
      },
      {
        h: '3. मान्यता (Accreditation) पारदर्शिता',
        p: 'NABL मान्यता केवल सत्यापित प्रोसेसिंग लैब और प्रमाणपत्र के अंतर्गत शामिल विशिष्ट टेस्ट मेथड पर लागू होती है।',
      },
    ],
  },
  refund: {
    titleEn: 'Cancellation & Refund Policy',
    titleHi: 'रद्दीकरण एवं रिफंड नीति',
    sectionsEn: [
      {
        h: '1. Pre-Collection Cancellation',
        p: 'Orders cancelled prior to phlebotomy or specimen collection are eligible for full refund to the original verified payment instrument within 5–7 working days.',
      },
      {
        h: '2. Post-Collection & In-Process Orders',
        p: 'Once a specimen has been collected and accessioned or reagents consumed, cancellations are not eligible for refund unless a service failure occurs on our part.',
      },
      {
        h: '3. Verified Reversals & Credit Notes',
        p: 'All refunds, reversals, and credit notes are issued against verified payment receipts only and logged in branch-wise accounts.',
      },
    ],
    sectionsHi: [
      {
        h: '1. सैंपल कलेक्शन से पूर्व रद्दीकरण',
        p: 'सैंपल लिए जाने से पहले रद्द किए गए ऑर्डर का पूर्ण रिफंड 5–7 कार्य दिवसों में मूल भुगतान माध्यम में किया जाता है।',
      },
      {
        h: '2. सैंपल कलेक्शन के बाद',
        p: 'सैंपल एक्सेशन या जांच शुरू होने के बाद रद्दीकरण रिफंड योग्य नहीं होता, सिवाय हमारी सेवा विफलता के।',
      },
      {
        h: '3. सत्यापित रिफंड और क्रेडिट नोट',
        p: 'सभी रिफंड केवल सत्यापित रसीदों के विरुद्ध जारी किए जाते हैं और शाखा खातों में दर्ज होते हैं।',
      },
    ],
  },
};
