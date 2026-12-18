import { Router } from 'express';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, isDatabaseConfigured } from '../../src/db/index.ts';
import {
  blogPosts,
  branches,
  cmsBlocks,
  faqItems,
  healthPackages,
  nablScopeRecords,
  organizations,
  pathologists,
  patientFeedback,
  publicEnquiries,
  testCatalog,
  testMethods,
} from '../../src/db/schema.ts';
import {
  requireAuth,
  requireRoles,
  withRlsTransaction,
  writeAuditLog,
  type AuthRequest,
} from '../../src/middleware/auth.ts';
import { formatCodeWithDate } from '../../src/lib/trfLogic.ts';
import {
  isValidEnquiryTransition,
  isVerifiedPublicAccreditation,
  sanitizeExternalHttpsUrl,
  slugifyPostTitle,
  type EnquiryStatus,
} from '../../src/lib/phase08Logic.ts';
import type { UserRole } from '../../src/types/domain.ts';

export const phase08Router = Router();

const CMS_READ_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'QUALITY_MANAGER',
  'COMPLIANCE',
  'RECEPTION',
  'FRANCHISE_OWNER',
];

const CMS_WRITE_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'QUALITY_MANAGER',
  'COMPLIANCE',
];

async function resolveDefaultOrgId(): Promise<number> {
  const rows = await db
    .select({ id: organizations.id })
    .from(organizations)
    .orderBy(asc(organizations.id))
    .limit(1);
  return rows[0]?.id ?? 1;
}

// ---------------------------------------------------------------------------
// PUBLIC ENDPOINTS (No auth; strictly filtered for truth, privacy & safety)
// ---------------------------------------------------------------------------

phase08Router.get('/public/site-data', async (_req, res) => {
  if (!isDatabaseConfigured()) {
    res.json({ ok: false, offline: true, reason: 'Database not configured; using local catalog fallback.' });
    return;
  }
  try {
    const [
      orgRows,
      branchRows,
      pathologistRows,
      scopeRows,
      testRows,
      methodRows,
      packageRows,
      blockRows,
      postRows,
      faqRows,
      feedbackRows,
    ] = await Promise.all([
      db.select().from(organizations).orderBy(asc(organizations.id)).limit(1),
      db.select().from(branches).orderBy(asc(branches.city), asc(branches.name)),
      db.select({
        id: pathologists.id,
        primaryBranchId: pathologists.primaryBranchId,
        fullName: pathologists.fullName,
        qualification: pathologists.qualification,
        specialty: pathologists.specialty,
        councilRegNo: pathologists.councilRegNo,
        signingAuthority: pathologists.signingAuthority,
        allowedDisciplines: pathologists.allowedDisciplines,
        experienceYears: pathologists.experienceYears,
        status: pathologists.status,
      }).from(pathologists),
      db.select({
        id: nablScopeRecords.id,
        branchId: nablScopeRecords.branchId,
        scopeType: nablScopeRecords.scopeType,
        testCode: nablScopeRecords.testCode,
        department: nablScopeRecords.department,
        disciplineName: nablScopeRecords.disciplineName,
        accreditationBody: nablScopeRecords.accreditationBody,
        certificateNumber: nablScopeRecords.certificateNumber,
        status: nablScopeRecords.status,
        validFrom: nablScopeRecords.validFrom,
        validUntil: nablScopeRecords.validUntil,
        documentVerified: nablScopeRecords.documentVerified,
      }).from(nablScopeRecords),
      db.select({
        testCode: testCatalog.testCode,
        name: testCatalog.name,
        nameHi: testCatalog.nameHi,
        categoryName: testCatalog.categoryName,
        methodName: testCatalog.methodName,
        sampleType: testCatalog.sampleType,
        containerType: testCatalog.containerType,
        volumeRequired: testCatalog.volumeRequired,
        fastingRequired: testCatalog.fastingRequired,
        specimenRepeatability: testCatalog.specimenRepeatability,
        specialtyDeck: testCatalog.specialtyDeck,
        tatHours: testCatalog.tatHours,
        mrpInr: testCatalog.mrpInr,
        offerPriceInr: testCatalog.offerPriceInr,
        defaultPerformingLabId: testCatalog.defaultPerformingLabId,
        isOutsourced: testCatalog.isOutsourced,
        active: testCatalog.active,
      }).from(testCatalog),
      db.select({
        id: testMethods.id,
        code: testMethods.code,
        name: testMethods.name,
        principle: testMethods.principle,
        standardRef: testMethods.standardRef,
        active: testMethods.active,
      }).from(testMethods),
      db.select({
        id: healthPackages.id,
        name: healthPackages.name,
        nameHi: healthPackages.nameHi,
        tagline: healthPackages.tagline,
        mrpInr: healthPackages.mrpInr,
        offerPriceInr: healthPackages.offerPriceInr,
        fastingRequired: healthPackages.fastingRequired,
        idealFor: healthPackages.idealFor,
        testCodes: healthPackages.testCodes,
        active: healthPackages.active,
      }).from(healthPackages),
      db.select().from(cmsBlocks).where(eq(cmsBlocks.published, true)),
      db.select().from(blogPosts).where(eq(blogPosts.published, true)).orderBy(desc(blogPosts.publishedAt), desc(blogPosts.id)),
      db.select().from(faqItems).where(eq(faqItems.published, true)).orderBy(asc(faqItems.sortOrder), asc(faqItems.id)),
      db.select({
        id: patientFeedback.id,
        branchId: patientFeedback.branchId,
        patientName: patientFeedback.patientName,
        city: patientFeedback.city,
        rating: patientFeedback.rating,
        comment: patientFeedback.comment,
        verifiedVisit: patientFeedback.verifiedVisit,
        createdAt: patientFeedback.createdAt,
      }).from(patientFeedback).where(eq(patientFeedback.approved, true)).orderBy(desc(patientFeedback.createdAt)).limit(24),
    ]);

    const now = new Date();
    const verifiedAccreditedScopes = scopeRows.filter((s) =>
      isVerifiedPublicAccreditation(s, now),
    );
    const inAssessmentCount = scopeRows.filter(
      (s) => s.status === 'PENDING' || s.status === 'APPLIED' || s.status === 'ASSESSMENT',
    ).length;

    const verifiedBranchIds = new Set(verifiedAccreditedScopes.map((s) => s.branchId));
    const org = orgRows[0] ?? null;

    res.json({
      ok: true,
      organization: org
        ? {
            name: org.name,
            legalName: org.legalName,
            supportEmail: org.supportEmail,
            supportPhone: org.supportPhone,
            primaryDomain: org.primaryDomain,
          }
        : null,
      branches: branchRows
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
          isCollectionCentre: b.isCollectionCentre,
          isFranchise: b.isFranchise,
          // Honest public accreditation: only true if branch has verified, active, non-expired scope record
          hasVerifiedNablScope: verifiedBranchIds.has(b.id),
          verifiedNablScopeCount: verifiedAccreditedScopes.filter((s) => s.branchId === b.id).length,
          timings: b.timings,
          serviceablePincodes: b.serviceablePincodes,
        })),
      pathologists: pathologistRows.filter((p) => p.status === 'ACTIVE'),
      accreditation: {
        verifiedScopes: verifiedAccreditedScopes,
        verifiedAccreditedCount: verifiedAccreditedScopes.length,
        inAssessmentCount,
        totalTrackedScopes: scopeRows.length,
      },
      tests: testRows.filter((t) => t.active),
      testMethods: methodRows.filter((m) => m.active),
      packages: packageRows.filter((p) => p.active),
      cmsBlocks: blockRows.map((blk) => ({
        blockKey: blk.blockKey,
        titleEn: blk.titleEn,
        titleHi: blk.titleHi,
        bodyEn: blk.bodyEn,
        bodyHi: blk.bodyHi,
        metaJson: blk.metaJson,
        updatedAt: blk.updatedAt,
      })),
      blogPosts: postRows.map((p) => ({
        id: p.id,
        slug: p.slug,
        category: p.category,
        titleEn: p.titleEn,
        titleHi: p.titleHi,
        excerptEn: p.excerptEn,
        excerptHi: p.excerptHi,
        bodyEn: p.bodyEn,
        bodyHi: p.bodyHi,
        authorName: p.authorName,
        readTimeMinutes: p.readTimeMinutes,
        publishedAt: p.publishedAt ?? p.createdAt,
      })),
      faqs: faqRows.map((f) => ({
        id: f.id,
        category: f.category,
        questionEn: f.questionEn,
        questionHi: f.questionHi,
        answerEn: f.answerEn,
        answerHi: f.answerHi,
      })),
      approvedFeedback: feedbackRows,
    });
  } catch (err) {
    console.error('GET /api/public/site-data error:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ ok: false, error: 'Failed to load public website data.' });
  }
});

const PublicEnquiryBodySchema = z.object({
  enquiryType: z.enum([
    'GENERAL',
    'BOOK_TEST',
    'HOME_COLLECTION',
    'CORPORATE',
    'HEALTH_CAMP',
    'FRANCHISE',
    'DOCTOR_REG',
    'CALLBACK',
  ]),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^[0-9+\-\s]{8,20}$/, 'Enter a valid contact phone number.'),
  email: z.string().trim().email().max(140).optional().or(z.literal('')),
  city: z.string().trim().min(2).max(80),
  pincode: z.string().trim().max(10).optional().or(z.literal('')),
  branchId: z.string().trim().max(64).optional().or(z.literal('')),
  preferredDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  preferredSlot: z.string().trim().max(40).optional().or(z.literal('')),
  selectedTests: z.array(z.string().trim().max(40)).max(30).optional(),
  message: z.string().trim().max(1500).optional().or(z.literal('')),
  sourcePage: z.string().trim().max(40).optional(),
});

phase08Router.post('/public/enquiries', async (req, res) => {
  const parsed = PublicEnquiryBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: parsed.error.issues[0]?.message || 'Invalid enquiry submission.',
    });
    return;
  }

  try {
    const orgId = await resolveDefaultOrgId();
    const enquiryNumber = formatCodeWithDate('ENQ');
    await db.insert(publicEnquiries).values({
      enquiryNumber,
      organizationId: orgId,
      enquiryType: parsed.data.enquiryType,
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      email: parsed.data.email || null,
      city: parsed.data.city,
      pincode: parsed.data.pincode || null,
      branchId: parsed.data.branchId || null,
      preferredDate: parsed.data.preferredDate || null,
      preferredSlot: parsed.data.preferredSlot || null,
      selectedTestsJson: parsed.data.selectedTests ?? [],
      message: parsed.data.message || '',
      sourcePage: parsed.data.sourcePage || 'website',
      status: 'NEW', // Always forced server-side
    });
    res.status(201).json({ ok: true, enquiryNumber });
  } catch (err) {
    console.error('POST /api/public/enquiries error:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ ok: false, error: 'Unable to submit enquiry right now.' });
  }
});

const PublicFeedbackBodySchema = z.object({
  patientName: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(80),
  branchId: z.string().trim().max(64).optional().or(z.literal('')),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(10).max(1000),
  orderRef: z.string().trim().max(40).optional().or(z.literal('')),
});

phase08Router.post('/public/feedback', async (req, res) => {
  const parsed = PublicFeedbackBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: parsed.error.issues[0]?.message || 'Please complete your feedback details.',
    });
    return;
  }

  try {
    const orgId = await resolveDefaultOrgId();
    await db.insert(patientFeedback).values({
      organizationId: orgId,
      branchId: parsed.data.branchId || null,
      patientName: parsed.data.patientName,
      city: parsed.data.city,
      rating: parsed.data.rating,
      comment: parsed.data.comment,
      orderRef: parsed.data.orderRef || null,
      verifiedVisit: false,
      approved: false, // NEVER auto-publish unmoderated reviews
    });
    res.status(201).json({
      ok: true,
      message: 'Thank you. Your feedback has been submitted for quality review.',
    });
  } catch (err) {
    console.error('POST /api/public/feedback error:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ ok: false, error: 'Unable to save feedback right now.' });
  }
});

// ---------------------------------------------------------------------------
// AUTHENTICATED WEBSITE CMS & ENQUIRY MANAGEMENT
// ---------------------------------------------------------------------------

phase08Router.get(
  '/cms/bootstrap',
  requireAuth,
  requireRoles(CMS_READ_ROLES),
  async (req: AuthRequest, res) => {
    const user = req.dbUser!;
    try {
      const data = await withRlsTransaction(user, async (tx) => {
        const [blocks, posts, faqs, feedback, enquiries] = await Promise.all([
          tx.select().from(cmsBlocks).orderBy(asc(cmsBlocks.blockKey)),
          tx.select().from(blogPosts).orderBy(desc(blogPosts.updatedAt)),
          tx.select().from(faqItems).orderBy(asc(faqItems.sortOrder), asc(faqItems.id)),
          tx.select().from(patientFeedback).orderBy(desc(patientFeedback.createdAt)),
          tx.select().from(publicEnquiries).orderBy(desc(publicEnquiries.createdAt)).limit(200),
        ]);
        return { blocks, posts, faqs, feedback, enquiries };
      });
      res.json({ ok: true, ...data });
    } catch (err) {
      console.error('GET /api/cms/bootstrap error:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ ok: false, error: 'Failed to load CMS workspace.' });
    }
  },
);

const CmsBlockSchema = z.object({
  blockKey: z.string().trim().regex(/^[a-z0-9_-]{2,48}$/),
  titleEn: z.string().trim().min(1).max(200),
  titleHi: z.string().trim().max(240).optional().default(''),
  bodyEn: z.string().trim().max(12000).optional().default(''),
  bodyHi: z.string().trim().max(12000).optional().default(''),
  metaJson: z.record(z.string(), z.unknown()).optional().default({}),
  published: z.boolean().optional().default(true),
});

phase08Router.post(
  '/cms/blocks',
  requireAuth,
  requireRoles(CMS_WRITE_ROLES),
  async (req: AuthRequest, res) => {
    const user = req.dbUser!;
    const parsed = CmsBlockSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid CMS block.' });
      return;
    }

    // Sanitize any URL keys inside metaJson
    const safeMeta: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed.data.metaJson)) {
      if (typeof v === 'string' && /url|link|profile|facebook|instagram|linkedin|youtube|twitter|gbp/i.test(k)) {
        safeMeta[k] = sanitizeExternalHttpsUrl(v) ?? '';
      } else {
        safeMeta[k] = v;
      }
    }

    try {
      const saved = await withRlsTransaction(user, async (tx) => {
        const existing = await tx
          .select({ id: cmsBlocks.id })
          .from(cmsBlocks)
          .where(eq(cmsBlocks.blockKey, parsed.data.blockKey))
          .limit(1);

        if (existing[0]) {
          const [row] = await tx
            .update(cmsBlocks)
            .set({
              titleEn: parsed.data.titleEn,
              titleHi: parsed.data.titleHi,
              bodyEn: parsed.data.bodyEn,
              bodyHi: parsed.data.bodyHi,
              metaJson: safeMeta,
              published: parsed.data.published,
              updatedByUid: user.uid,
              updatedByName: user.displayName,
              updatedAt: new Date(),
            })
            .where(eq(cmsBlocks.id, existing[0].id))
            .returning();
          return row;
        }

        const [row] = await tx
          .insert(cmsBlocks)
          .values({
            organizationId: user.organizationId,
            blockKey: parsed.data.blockKey,
            titleEn: parsed.data.titleEn,
            titleHi: parsed.data.titleHi,
            bodyEn: parsed.data.bodyEn,
            bodyHi: parsed.data.bodyHi,
            metaJson: safeMeta,
            published: parsed.data.published,
            updatedByUid: user.uid,
            updatedByName: user.displayName,
          })
          .returning();
        return row;
      });

      await writeAuditLog({
        user,
        action: 'CMS_BLOCK_SAVED',
        entityType: 'cms_blocks',
        entityId: parsed.data.blockKey,
        summary: `Updated CMS block "${parsed.data.blockKey}"`,
      });
      res.json({ ok: true, block: saved });
    } catch (err) {
      console.error('POST /api/cms/blocks error:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ ok: false, error: 'Failed to save CMS block.' });
    }
  },
);

const BlogPostSchema = z.object({
  id: z.number().int().positive().optional(),
  category: z.string().trim().min(2).max(60),
  titleEn: z.string().trim().min(3).max(200),
  titleHi: z.string().trim().max(240).optional().default(''),
  excerptEn: z.string().trim().min(10).max(500),
  excerptHi: z.string().trim().max(600).optional().default(''),
  bodyEn: z.string().trim().min(20).max(20000),
  bodyHi: z.string().trim().max(20000).optional().default(''),
  authorName: z.string().trim().min(2).max(100),
  readTimeMinutes: z.number().int().min(1).max(45).optional().default(4),
  published: z.boolean().optional().default(false),
});

phase08Router.post(
  '/cms/blog',
  requireAuth,
  requireRoles(CMS_WRITE_ROLES),
  async (req: AuthRequest, res) => {
    const user = req.dbUser!;
    const parsed = BlogPostSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid blog article.' });
      return;
    }

    try {
      const saved = await withRlsTransaction(user, async (tx) => {
        if (parsed.data.id) {
          const [row] = await tx
            .update(blogPosts)
            .set({
              category: parsed.data.category,
              titleEn: parsed.data.titleEn,
              titleHi: parsed.data.titleHi,
              excerptEn: parsed.data.excerptEn,
              excerptHi: parsed.data.excerptHi,
              bodyEn: parsed.data.bodyEn,
              bodyHi: parsed.data.bodyHi,
              authorName: parsed.data.authorName,
              readTimeMinutes: parsed.data.readTimeMinutes,
              published: parsed.data.published,
              publishedAt: parsed.data.published ? new Date() : null,
              updatedAt: new Date(),
            })
            .where(eq(blogPosts.id, parsed.data.id))
            .returning();
          return row;
        }
        const slug = `${slugifyPostTitle(parsed.data.titleEn)}-${Date.now().toString(36).slice(-4)}`;
        const [row] = await tx
          .insert(blogPosts)
          .values({
            organizationId: user.organizationId,
            slug,
            category: parsed.data.category,
            titleEn: parsed.data.titleEn,
            titleHi: parsed.data.titleHi,
            excerptEn: parsed.data.excerptEn,
            excerptHi: parsed.data.excerptHi,
            bodyEn: parsed.data.bodyEn,
            bodyHi: parsed.data.bodyHi,
            authorName: parsed.data.authorName,
            readTimeMinutes: parsed.data.readTimeMinutes,
            published: parsed.data.published,
            publishedAt: parsed.data.published ? new Date() : null,
            createdByUid: user.uid,
          })
          .returning();
        return row;
      });

      await writeAuditLog({
        user,
        action: 'CMS_BLOG_SAVED',
        entityType: 'blog_posts',
        entityId: String(saved?.id ?? 'new'),
        summary: `Saved blog post "${parsed.data.titleEn}" (published=${parsed.data.published})`,
      });
      res.json({ ok: true, post: saved });
    } catch (err) {
      console.error('POST /api/cms/blog error:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ ok: false, error: 'Failed to save blog article.' });
    }
  },
);

const FaqItemSchema = z.object({
  id: z.number().int().positive().optional(),
  category: z.string().trim().min(2).max(60),
  questionEn: z.string().trim().min(5).max(300),
  questionHi: z.string().trim().max(360).optional().default(''),
  answerEn: z.string().trim().min(5).max(2000),
  answerHi: z.string().trim().max(2400).optional().default(''),
  sortOrder: z.number().int().min(0).max(999).optional().default(0),
  published: z.boolean().optional().default(true),
});

phase08Router.post(
  '/cms/faqs',
  requireAuth,
  requireRoles(CMS_WRITE_ROLES),
  async (req: AuthRequest, res) => {
    const user = req.dbUser!;
    const parsed = FaqItemSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid FAQ item.' });
      return;
    }

    try {
      const saved = await withRlsTransaction(user, async (tx) => {
        if (parsed.data.id) {
          const [row] = await tx
            .update(faqItems)
            .set({
              category: parsed.data.category,
              questionEn: parsed.data.questionEn,
              questionHi: parsed.data.questionHi,
              answerEn: parsed.data.answerEn,
              answerHi: parsed.data.answerHi,
              sortOrder: parsed.data.sortOrder,
              published: parsed.data.published,
              updatedAt: new Date(),
            })
            .where(eq(faqItems.id, parsed.data.id))
            .returning();
          return row;
        }
        const [row] = await tx
          .insert(faqItems)
          .values({
            organizationId: user.organizationId,
            category: parsed.data.category,
            questionEn: parsed.data.questionEn,
            questionHi: parsed.data.questionHi,
            answerEn: parsed.data.answerEn,
            answerHi: parsed.data.answerHi,
            sortOrder: parsed.data.sortOrder,
            published: parsed.data.published,
            createdByUid: user.uid,
          })
          .returning();
        return row;
      });

      await writeAuditLog({
        user,
        action: 'CMS_FAQ_SAVED',
        entityType: 'faq_items',
        entityId: String(saved?.id ?? 'new'),
        summary: `Saved FAQ "${parsed.data.questionEn.slice(0, 60)}"`,
      });
      res.json({ ok: true, faq: saved });
    } catch (err) {
      console.error('POST /api/cms/faqs error:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ ok: false, error: 'Failed to save FAQ.' });
    }
  },
);

const FeedbackModerationSchema = z.object({
  approved: z.boolean(),
  verifiedVisit: z.boolean().optional(),
});

phase08Router.post(
  '/cms/feedback/:id/approve',
  requireAuth,
  requireRoles(CMS_WRITE_ROLES),
  async (req: AuthRequest, res) => {
    const user = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ ok: false, error: 'Invalid feedback id.' });
      return;
    }
    const parsed = FeedbackModerationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid moderation payload.' });
      return;
    }

    try {
      const updated = await withRlsTransaction(user, async (tx) => {
        const [row] = await tx
          .update(patientFeedback)
          .set({
            approved: parsed.data.approved,
            verifiedVisit: parsed.data.verifiedVisit ?? false,
            moderatedByUid: user.uid,
            moderatedByName: user.displayName,
            moderatedAt: new Date(),
          })
          .where(eq(patientFeedback.id, id))
          .returning();
        return row;
      });
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Feedback record not found.' });
        return;
      }
      await writeAuditLog({
        user,
        action: parsed.data.approved ? 'CMS_FEEDBACK_APPROVED' : 'CMS_FEEDBACK_HIDDEN',
        entityType: 'patient_feedback',
        entityId: String(id),
        summary: `Set feedback #${id} approved=${parsed.data.approved}`,
      });
      res.json({ ok: true, feedback: updated });
    } catch (err) {
      console.error('POST /api/cms/feedback/approve error:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ ok: false, error: 'Failed to moderate feedback.' });
    }
  },
);

const EnquiryUpdateSchema = z.object({
  status: z.enum(['NEW', 'CONTACTED', 'SCHEDULED', 'CONVERTED', 'CLOSED']),
  assignedToName: z.string().trim().max(100).optional(),
  staffNotes: z.string().trim().max(1000).optional(),
});

phase08Router.post(
  '/cms/enquiries/:id/update',
  requireAuth,
  requireRoles(CMS_READ_ROLES),
  async (req: AuthRequest, res) => {
    const user = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ ok: false, error: 'Invalid enquiry id.' });
      return;
    }
    const parsed = EnquiryUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid enquiry update payload.' });
      return;
    }

    try {
      const result = await withRlsTransaction(user, async (tx) => {
        const [existing] = await tx
          .select()
          .from(publicEnquiries)
          .where(eq(publicEnquiries.id, id))
          .limit(1);
        if (!existing) return { error: 'NOT_FOUND' as const };
        if (!isValidEnquiryTransition(existing.status as EnquiryStatus, parsed.data.status)) {
          return { error: 'INVALID_TRANSITION' as const };
        }
        const [row] = await tx
          .update(publicEnquiries)
          .set({
            status: parsed.data.status,
            assignedToName: parsed.data.assignedToName ?? existing.assignedToName,
            staffNotes: parsed.data.staffNotes ?? existing.staffNotes,
            updatedAt: new Date(),
          })
          .where(eq(publicEnquiries.id, id))
          .returning();
        return { row };
      });

      if ('error' in result) {
        res.status(result.error === 'NOT_FOUND' ? 404 : 400).json({
          ok: false,
          error: result.error === 'NOT_FOUND' ? 'Enquiry not found.' : 'Invalid status transition.',
        });
        return;
      }

      await writeAuditLog({
        user,
        action: 'CMS_ENQUIRY_UPDATED',
        entityType: 'public_enquiries',
        entityId: String(id),
        summary: `Updated enquiry #${id} status to ${parsed.data.status}`,
      });
      res.json({ ok: true, enquiry: result.row });
    } catch (err) {
      console.error('POST /api/cms/enquiries/update error:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ ok: false, error: 'Failed to update enquiry.' });
    }
  },
);
