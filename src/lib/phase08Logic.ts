export type EnquiryType =
  | 'GENERAL'
  | 'BOOK_TEST'
  | 'HOME_COLLECTION'
  | 'CORPORATE'
  | 'HEALTH_CAMP'
  | 'FRANCHISE'
  | 'DOCTOR_REG'
  | 'CALLBACK';

export type EnquiryStatus = 'NEW' | 'CONTACTED' | 'SCHEDULED' | 'CONVERTED' | 'CLOSED';

export interface PublicScopeCandidate {
  status: string;
  documentVerified: boolean;
  certificateNumber?: string | null;
  validUntil?: string | null;
}

/**
 * Only returns true when a scope record is genuinely ACCREDITED,
 * document-verified, carries a certificate number, and is not expired.
 */
export function isVerifiedPublicAccreditation(
  scope: PublicScopeCandidate,
  now: Date = new Date(),
): boolean {
  if (scope.status !== 'ACCREDITED') return false;
  if (!scope.documentVerified) return false;
  if (!scope.certificateNumber || scope.certificateNumber.trim().length < 3) return false;
  if (scope.validUntil) {
    const expiry = new Date(`${scope.validUntil}T23:59:59Z`);
    if (Number.isNaN(expiry.getTime()) || expiry.getTime() < now.getTime()) return false;
  }
  return true;
}

/**
 * Restricts outbound social, Google Business Profile, and website links
 * to https:// or http:// URLs, blocking javascript:, data:, and relative tricks.
 */
export function sanitizeExternalHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!parsed.hostname || parsed.hostname.includes(' ')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Builds a clean wa.me deep link with an optional pre-filled message.
 */
export function buildWhatsAppLink(phoneDigits: string, message?: string): string {
  const digits = phoneDigits.replace(/\D/g, '').slice(0, 15);
  const safeDigits = digits.length >= 10 ? (digits.length === 10 ? `91${digits}` : digits) : '911140928800';
  const query = message ? `?text=${encodeURIComponent(message.slice(0, 400))}` : '';
  return `https://wa.me/${safeDigits}${query}`;
}

export function slugifyPostTitle(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || `article-${Date.now()}`;
}

const ENQUIRY_TRANSITIONS: Record<EnquiryStatus, EnquiryStatus[]> = {
  NEW: ['NEW', 'CONTACTED', 'SCHEDULED', 'CONVERTED', 'CLOSED'],
  CONTACTED: ['CONTACTED', 'SCHEDULED', 'CONVERTED', 'CLOSED'],
  SCHEDULED: ['SCHEDULED', 'CONTACTED', 'CONVERTED', 'CLOSED'],
  CONVERTED: ['CONVERTED', 'CLOSED'],
  CLOSED: ['CLOSED', 'CONTACTED'],
};

export function isValidEnquiryTransition(from: EnquiryStatus, to: EnquiryStatus): boolean {
  return ENQUIRY_TRANSITIONS[from]?.includes(to) ?? false;
}

export function buildPublicJsonLd(input: {
  orgName: string;
  url?: string;
  phone?: string;
  email?: string;
  verifiedBranches: Array<{
    name: string;
    address: string;
    city: string;
    stateCode: string;
    pincode: string;
    phone?: string;
  }>;
  faqs: Array<{ question: string; answer: string }>;
}) {
  const graph: Array<Record<string, unknown>> = [
    {
      '@type': 'DiagnosticLab',
      name: input.orgName,
      url: input.url || 'https://alphalabpathology.in',
      telephone: input.phone || '+91-11-4092-8800',
      email: input.email || 'care@alphalabpathology.in',
      areaServed: 'IN',
      availableLanguage: ['en', 'hi'],
      medicalSpecialty: ['Pathology', 'Hematology', 'ClinicalBiochemistry', 'Microbiology'],
      department: input.verifiedBranches.slice(0, 12).map((b) => ({
        '@type': 'MedicalClinic',
        name: b.name,
        telephone: b.phone || input.phone || '+91-11-4092-8800',
        address: {
          '@type': 'PostalAddress',
          streetAddress: b.address,
          addressLocality: b.city,
          addressRegion: b.stateCode,
          postalCode: b.pincode,
          addressCountry: 'IN',
        },
      })),
    },
  ];

  if (input.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: input.faqs.slice(0, 20).map((f) => ({
        '@type': 'Question',
        name: f.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: f.answer,
        },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
