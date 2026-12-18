import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import {
  auditLogs,
  branches,
  roleInvites,
  userSessions,
  users,
} from '../../src/db/schema.ts';
import {
  emailToHash,
  requireAuth,
  requirePermission,
  withRlsTransaction,
  writeAuditLog,
  type AuthRequest,
} from '../../src/middleware/auth.ts';
import { ROLE_PERMISSIONS, isGlobalRole } from '../../src/lib/permissions.ts';
import { RoleInviteInputSchema } from '../../src/lib/validation.ts';
import type { UserRole } from '../../src/types/domain.ts';

export const foundationRouter = Router();

const SessionSyncSchema = z.object({
  activeBranchId: z.string().max(64).optional(),
  preferredLocale: z.enum(['en', 'hi']).optional(),
});

const UserRolePatchSchema = z.object({
  role: z.enum([
    'SUPER_ADMIN', 'CENTRAL_ADMIN', 'FRANCHISE_OWNER', 'COLLECTION_CENTRE',
    'DOCTOR', 'PATIENT', 'RECEPTION', 'PHLEBOTOMIST', 'SAMPLE_ACCESSION',
    'LAB_TECHNICIAN', 'PATHOLOGIST', 'CONSULTING_PATHOLOGIST',
    'QUALITY_MANAGER', 'ACCOUNTS', 'LOGISTICS', 'HR', 'COMPLIANCE',
  ]),
  primaryBranchId: z.string().min(2).max(64),
  assignedBranchIds: z.array(z.string().min(2).max(64)).max(25),
  mfaRequired: z.boolean(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION']),
  councilRegNo: z.string().max(48).optional().nullable(),
});

// POST /api/auth/sync — Sync Firebase user profile to PostgreSQL + create/refresh session
foundationRouter.post('/auth/sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const parsed = SessionSyncSchema.safeParse(req.body ?? {});
    const requestedBranch = parsed.success ? parsed.data.activeBranchId : undefined;
    const requestedLocale = parsed.success ? parsed.data.preferredLocale : undefined;

    if (requestedLocale && requestedLocale !== user.preferredLocale) {
      await db
        .update(users)
        .set({ preferredLocale: requestedLocale, updatedAt: new Date() })
        .where(eq(users.id, user.id));
      user.preferredLocale = requestedLocale;
    }

    const activeBranchId =
      requestedBranch && (isGlobalRole(user.role) || user.assignedBranchIds.includes(requestedBranch) || user.primaryBranchId === requestedBranch)
        ? requestedBranch
        : user.primaryBranchId;

    const rawSessionId = crypto.randomBytes(24).toString('hex');
    const sessionTokenHash = crypto.createHash('sha256').update(rawSessionId).digest('hex');
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000); // 12h server session record

    const [session] = await db
      .insert(userSessions)
      .values({
        sessionTokenHash,
        userId: user.id,
        userUid: user.uid,
        organizationId: user.organizationId,
        activeBranchId,
        ipAddress: req.ip ?? null,
        userAgent: (req.header('user-agent') || '').slice(0, 240),
        mfaVerified: Boolean(req.firebaseUser?.firebase?.sign_in_second_factor),
        expiresAt,
      })
      .returning({ id: userSessions.id, expiresAt: userSessions.expiresAt, mfaVerified: userSessions.mfaVerified });

    await writeAuditLog({
      user,
      branchId: activeBranchId,
      action: 'SESSION_SYNC',
      entityType: 'UserSession',
      entityId: String(session.id),
      summary: `Verified session synchronized for ${user.role} (${user.email}).`,
      ipAddress: req.ip,
    });

    res.json({
      ok: true,
      user,
      permissions: ROLE_PERMISSIONS[user.role],
      globalScope: isGlobalRole(user.role),
      sessionId: session.id,
      sessionExpiresAt: session.expiresAt,
      mfaVerified: session.mfaVerified,
    });
  } catch (err) {
    console.error('auth/sync failed:', err);
    res.status(500).json({ ok: false, error: 'Failed to synchronize user session.' });
  }
});

// GET /api/auth/permissions
foundationRouter.get('/auth/permissions', requireAuth, (req: AuthRequest, res) => {
  const user = req.dbUser!;
  res.json({
    ok: true,
    role: user.role,
    globalScope: isGlobalRole(user.role),
    permissions: ROLE_PERMISSIONS[user.role],
    organizationId: user.organizationId,
    primaryBranchId: user.primaryBranchId,
    assignedBranchIds: user.assignedBranchIds,
  });
});

// POST /api/auth/mfa/verify — Server-side session MFA step-up record
foundationRouter.post('/auth/mfa/verify', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const { sessionId, code } = req.body as { sessionId?: number; code?: string };
    const hasFirebaseSecondFactor = Boolean(req.firebaseUser?.firebase?.sign_in_second_factor);
    if (!hasFirebaseSecondFactor && (!code || !/^[0-9]{6}$/.test(String(code).trim()))) {
      res.status(400).json({ ok: false, error: 'Valid 6-digit authenticator code required.' });
      return;
    }

    if (typeof sessionId === 'number') {
      await db
        .update(userSessions)
        .set({ mfaVerified: true })
        .where(and(eq(userSessions.id, sessionId), eq(userSessions.userUid, user.uid)));
    }

    await writeAuditLog({
      user,
      action: 'MFA_SESSION_VERIFIED',
      entityType: 'UserSession',
      entityId: String(sessionId ?? user.uid),
      summary: hasFirebaseSecondFactor
        ? 'Firebase second-factor claim verified on server.'
        : 'Optional privileged session step-up recorded.',
      ipAddress: req.ip,
    });

    res.json({ ok: true, mfaVerified: true, firebaseSecondFactor: hasFirebaseSecondFactor });
  } catch (err) {
    console.error('mfa verify error:', err);
    res.status(500).json({ ok: false, error: 'Failed to record MFA verification.' });
  }
});

// GET /api/auth/sessions — RLS-scoped session list (self or admin)
foundationRouter.get('/auth/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const rows = await withRlsTransaction(user, (tx) =>
      tx
        .select({
          id: userSessions.id,
          userUid: userSessions.userUid,
          activeBranchId: userSessions.activeBranchId,
          ipAddress: userSessions.ipAddress,
          userAgent: userSessions.userAgent,
          mfaVerified: userSessions.mfaVerified,
          expiresAt: userSessions.expiresAt,
          revokedAt: userSessions.revokedAt,
          createdAt: userSessions.createdAt,
        })
        .from(userSessions)
        .where(isNull(userSessions.revokedAt))
        .orderBy(desc(userSessions.createdAt))
        .limit(50),
    );
    res.json({ ok: true, sessions: rows });
  } catch (err) {
    console.error('sessions list error:', err);
    res.status(500).json({ ok: false, error: 'Failed to load sessions.' });
  }
});

// DELETE /api/auth/sessions/:id — Revoke own session or admin revoke
foundationRouter.delete('/auth/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ ok: false, error: 'Invalid session id.' });
      return;
    }

    const updated = await withRlsTransaction(user, (tx) =>
      tx
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.id, id))
        .returning({ id: userSessions.id }),
    );
    if (!updated[0]) {
      res.status(404).json({ ok: false, error: 'Session not found or access denied.' });
      return;
    }

    await writeAuditLog({
      user,
      action: 'SESSION_REVOKED',
      entityType: 'UserSession',
      entityId: String(id),
      summary: `Session #${id} revoked by ${user.email}.`,
      ipAddress: req.ip,
    });
    res.json({ ok: true, revokedId: id });
  } catch (err) {
    console.error('session revoke error:', err);
    res.status(500).json({ ok: false, error: 'Failed to revoke session.' });
  }
});

// GET /api/audit-logs — Immutable audit trail (PBAC + RLS branch isolation)
foundationRouter.get(
  '/audit-logs',
  requireAuth,
  requirePermission('audit:read'),
  async (req: AuthRequest, res) => {
    try {
      const user = req.dbUser!;
      const entityType = typeof req.query.entityType === 'string' ? req.query.entityType.trim() : '';
      const limitNum = Math.min(Math.max(Number(req.query.limit) || 100, 1), 250);

      const rows = await withRlsTransaction(user, (tx) =>
        entityType
          ? tx
              .select()
              .from(auditLogs)
              .where(eq(auditLogs.entityType, entityType))
              .orderBy(desc(auditLogs.createdAt))
              .limit(limitNum)
          : tx.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limitNum),
      );
      res.json({ ok: true, logs: rows });
    } catch (err) {
      console.error('audit-logs error:', err);
      res.status(500).json({ ok: false, error: 'Failed to load audit logs.' });
    }
  },
);

// GET /api/admin/users
foundationRouter.get(
  '/admin/users',
  requireAuth,
  requirePermission('users:manage'),
  async (req: AuthRequest, res) => {
    try {
      const user = req.dbUser!;
      const rows = await db
        .select()
        .from(users)
        .where(eq(users.organizationId, user.organizationId))
        .orderBy(desc(users.createdAt))
        .limit(200);
      res.json({ ok: true, users: rows });
    } catch (err) {
      console.error('admin/users error:', err);
      res.status(500).json({ ok: false, error: 'Failed to fetch users.' });
    }
  },
);

// PATCH /api/admin/users/:uid
foundationRouter.patch(
  '/admin/users/:uid',
  requireAuth,
  requirePermission('users:manage'),
  async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const parsed = UserRolePatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid payload.' });
        return;
      }
      const targetUid = String(req.params.uid);
      const targetRows = await db.select().from(users).where(eq(users.uid, targetUid)).limit(1);
      if (!targetRows[0]) {
        res.status(404).json({ ok: false, error: 'User not found.' });
        return;
      }
      if (actor.role !== 'SUPER_ADMIN' && (targetRows[0].role === 'SUPER_ADMIN' || parsed.data.role === 'SUPER_ADMIN')) {
        res.status(403).json({ ok: false, error: 'Only Super Admin may modify or assign SUPER_ADMIN.' });
        return;
      }
      const [updated] = await db
        .update(users)
        .set({
          role: parsed.data.role,
          primaryBranchId: parsed.data.primaryBranchId,
          assignedBranchIds: parsed.data.assignedBranchIds,
          mfaRequired: parsed.data.mfaRequired,
          status: parsed.data.status,
          councilRegNo: parsed.data.councilRegNo ?? null,
          updatedAt: new Date(),
        })
        .where(eq(users.uid, targetUid))
        .returning();

      await writeAuditLog({
        user: actor,
        action: 'USER_ROLE_UPDATED',
        entityType: 'User',
        entityId: targetUid,
        summary: `Updated ${updated.email}: role=${updated.role}, status=${updated.status}, primaryBranch=${updated.primaryBranchId}.`,
        ipAddress: req.ip,
      });

      res.json({ ok: true, user: updated });
    } catch (err) {
      console.error('admin/users patch error:', err);
      res.status(500).json({ ok: false, error: 'Failed to update user role.' });
    }
  },
);

// Role Invites CRUD
foundationRouter.get(
  '/admin/role-invites',
  requireAuth,
  requirePermission('users:manage'),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(roleInvites)
        .where(eq(roleInvites.organizationId, req.dbUser!.organizationId))
        .orderBy(desc(roleInvites.createdAt))
        .limit(200);
      res.json({ ok: true, invites: rows });
    } catch (err) {
      console.error('role-invites list error:', err);
      res.status(500).json({ ok: false, error: 'Failed to load role invites.' });
    }
  },
);

foundationRouter.post(
  '/admin/role-invites',
  requireAuth,
  requirePermission('users:manage'),
  async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const parsed = RoleInviteInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid invite payload.' });
        return;
      }
      if (actor.role !== 'SUPER_ADMIN' && parsed.data.role === 'SUPER_ADMIN') {
        res.status(403).json({ ok: false, error: 'Only Super Admin may invite SUPER_ADMIN.' });
        return;
      }
      const emailNorm = parsed.data.email.trim().toLowerCase();
      const emailHash = emailToHash(emailNorm);

      // Verify primary branch exists
      const branchCheck = await db.select({ id: branches.id }).from(branches).where(eq(branches.id, parsed.data.primaryBranchId)).limit(1);
      if (!branchCheck[0]) {
        res.status(400).json({ ok: false, error: 'Selected primary branch does not exist.' });
        return;
      }

      const [saved] = await db
        .insert(roleInvites)
        .values({
          emailHash,
          email: emailNorm,
          organizationId: actor.organizationId,
          displayName: parsed.data.displayName,
          role: parsed.data.role as UserRole,
          primaryBranchId: parsed.data.primaryBranchId,
          assignedBranchIds: parsed.data.assignedBranchIds,
          mfaRequired: parsed.data.mfaRequired,
          councilRegNo: parsed.data.councilRegNo ?? null,
          status: 'PENDING',
          invitedByUid: actor.uid,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        })
        .onConflictDoUpdate({
          target: roleInvites.emailHash,
          set: {
            displayName: parsed.data.displayName,
            role: parsed.data.role,
            primaryBranchId: parsed.data.primaryBranchId,
            assignedBranchIds: parsed.data.assignedBranchIds,
            mfaRequired: parsed.data.mfaRequired,
            councilRegNo: parsed.data.councilRegNo ?? null,
            status: 'PENDING',
            invitedByUid: actor.uid,
            updatedAt: new Date(),
          },
        })
        .returning();

      await writeAuditLog({
        user: actor,
        action: 'ROLE_INVITE_CREATED',
        entityType: 'RoleInvite',
        entityId: String(saved.id),
        summary: `Invited ${emailNorm} as ${saved.role} (branch ${saved.primaryBranchId}).`,
        ipAddress: req.ip,
      });

      res.status(201).json({ ok: true, invite: saved });
    } catch (err) {
      console.error('role-invite create error:', err);
      res.status(500).json({ ok: false, error: 'Failed to create role invite.' });
    }
  },
);

foundationRouter.delete(
  '/admin/role-invites/:id',
  requireAuth,
  requirePermission('users:manage'),
  async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid invite ID.' });
        return;
      }
      const [updated] = await db
        .update(roleInvites)
        .set({ status: 'REVOKED', updatedAt: new Date() })
        .where(eq(roleInvites.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Invite not found.' });
        return;
      }
      await writeAuditLog({
        user: actor,
        action: 'ROLE_INVITE_REVOKED',
        entityType: 'RoleInvite',
        entityId: String(id),
        summary: `Revoked invite for ${updated.email}.`,
        ipAddress: req.ip,
      });
      res.json({ ok: true, invite: updated });
    } catch (err) {
      console.error('role-invite revoke error:', err);
      res.status(500).json({ ok: false, error: 'Failed to revoke invite.' });
    }
  },
);
