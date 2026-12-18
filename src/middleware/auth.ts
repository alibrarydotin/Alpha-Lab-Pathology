import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { auditLogs, organizations, roleInvites, users } from '../db/schema.ts';
import {
  hasPermission,
  isGlobalRole,
  type PermissionKey,
} from '../lib/permissions.ts';
import type { UserRole } from '../types/domain.ts';

export interface DbUserContext {
  id: number;
  uid: string;
  organizationId: number;
  email: string;
  displayName: string;
  role: UserRole;
  primaryBranchId: string;
  assignedBranchIds: string[];
  mfaRequired: boolean;
  mfaEnrolled: boolean;
  councilRegNo: string | null;
  preferredLocale: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION';
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: DbUserContext;
}

const BOOTSTRAP_SUPER_ADMIN_EMAIL =
  (process.env['BOOTSTRAP_ADMIN_EMAIL'] || 'alibrary.in@gmail.com').trim().toLowerCase();

export function emailToHash(email: string): string {
  return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

export async function getDefaultOrganizationId(): Promise<number> {
  const existing = await db.select({ id: organizations.id }).from(organizations).limit(1);
  if (existing[0]) return existing[0].id;
  const [created] = await db
    .insert(organizations)
    .values({
      code: 'ALPHA-IN',
      name: 'ALPHA LAB PATHOLOGY',
      legalName: 'Alpha Lab Pathology Diagnostics Pvt. Ltd.',
      hqStateCode: 'DL',
      active: true,
    })
    .onConflictDoNothing()
    .returning({ id: organizations.id });
  if (created) return created.id;
  const retry = await db.select({ id: organizations.id }).from(organizations).limit(1);
  return retry[0].id;
}

export async function syncFirebaseUserToPg(decoded: DecodedIdToken): Promise<DbUserContext> {
  const email = (decoded.email || `${decoded.uid}@no-email.local`).trim().toLowerCase();
  const displayName = (decoded.name || email.split('@')[0] || 'Alpha Lab User').slice(0, 100);
  const isBootstrapAdmin = decoded.email_verified === true && email === BOOTSTRAP_SUPER_ADMIN_EMAIL;
  const orgId = await getDefaultOrganizationId();

  const existingRows = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
  if (existingRows[0]) {
    const row = existingRows[0];
    const [updated] = await db
      .update(users)
      .set({
        email,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, row.id))
      .returning();
    return {
      id: updated.id,
      uid: updated.uid,
      organizationId: updated.organizationId,
      email: updated.email,
      displayName: updated.displayName,
      role: updated.role as UserRole,
      primaryBranchId: updated.primaryBranchId,
      assignedBranchIds: updated.assignedBranchIds ?? [],
      mfaRequired: updated.mfaRequired,
      mfaEnrolled: updated.mfaEnrolled,
      councilRegNo: updated.councilRegNo,
      preferredLocale: updated.preferredLocale,
      status: updated.status as DbUserContext['status'],
    };
  }

  let role: UserRole = isBootstrapAdmin ? 'SUPER_ADMIN' : 'PATIENT';
  let primaryBranchId = 'LAB-DEL-01';
  let assignedBranchIds: string[] = isBootstrapAdmin
    ? ['LAB-DEL-01', 'LAB-MUM-01', 'LAB-BLR-01', 'CC-JAI-01', 'FR-PUN-01', 'REF-OUT-01']
    : [];
  let mfaRequired = isBootstrapAdmin;
  let councilRegNo: string | null = null;
  let inviteIdToAccept: number | null = null;

  if (!isBootstrapAdmin && decoded.email_verified === true) {
    const hash = emailToHash(email);
    const invRows = await db.select().from(roleInvites).where(eq(roleInvites.emailHash, hash)).limit(1);
    const inv = invRows[0];
    if (inv && inv.status === 'PENDING' && (!inv.expiresAt || inv.expiresAt > new Date())) {
      role = inv.role as UserRole;
      primaryBranchId = inv.primaryBranchId;
      assignedBranchIds = inv.assignedBranchIds ?? [inv.primaryBranchId];
      mfaRequired = inv.mfaRequired;
      councilRegNo = inv.councilRegNo ?? null;
      inviteIdToAccept = inv.id;
    }
  }

  const [created] = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      organizationId: orgId,
      email,
      displayName,
      role,
      primaryBranchId,
      assignedBranchIds,
      mfaRequired,
      mfaEnrolled: false,
      councilRegNo,
      status: 'ACTIVE',
      lastLoginAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email, lastLoginAt: new Date(), updatedAt: new Date() },
    })
    .returning();

  if (inviteIdToAccept) {
    await db
      .update(roleInvites)
      .set({ status: 'ACCEPTED', updatedAt: new Date() })
      .where(eq(roleInvites.id, inviteIdToAccept));
  }

  return {
    id: created.id,
    uid: created.uid,
    organizationId: created.organizationId,
    email: created.email,
    displayName: created.displayName,
    role: created.role as UserRole,
    primaryBranchId: created.primaryBranchId,
    assignedBranchIds: created.assignedBranchIds ?? [],
    mfaRequired: created.mfaRequired,
    mfaEnrolled: created.mfaEnrolled,
    councilRegNo: created.councilRegNo,
    preferredLocale: created.preferredLocale,
    status: created.status as DbUserContext['status'],
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, error: 'Unauthorized: Missing Bearer token.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ ok: false, error: 'Unauthorized: Empty Bearer token.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.dbUser = await syncFirebaseUserToPg(decoded);
    if (req.dbUser.status !== 'ACTIVE') {
      res.status(403).json({ ok: false, error: 'Account is suspended or pending verification.' });
      return;
    }
    next();
  } catch (error) {
    console.error('Auth verification/sync error:', error instanceof Error ? error.message : 'unknown');
    res.status(401).json({ ok: false, error: 'Unauthorized: Invalid or expired token.' });
  }
};

export function requirePermission(permission: PermissionKey) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.dbUser;
    if (!user) {
      res.status(401).json({ ok: false, error: 'Unauthorized.' });
      return;
    }
    if (!hasPermission(user, permission)) {
      res.status(403).json({
        ok: false,
        error: `Forbidden: Missing required permission '${permission}'.`,
      });
      return;
    }
    next();
  };
}

export function requireRoles(allowed: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.dbUser;
    if (!user) {
      res.status(401).json({ ok: false, error: 'Unauthorized.' });
      return;
    }
    if (!allowed.includes(user.role)) {
      res.status(403).json({ ok: false, error: 'Forbidden: Role does not permit this action.' });
      return;
    }
    next();
  };
}

/**
 * Executes a callback inside a PostgreSQL transaction with RLS session GUCs
 * scoped strictly via parameterized set_config(..., true).
 */
export async function withRlsTransaction<T>(
  user: DbUserContext,
  fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>,
): Promise<T> {
  const globalFlag = isGlobalRole(user.role) ? 'true' : 'false';
  const branchList =
    user.role === 'PATIENT'
      ? user.assignedBranchIds.join(',')
      : Array.from(new Set([user.primaryBranchId, ...user.assignedBranchIds])).join(',');
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_org_id', ${String(user.organizationId)}, true)`);
    await tx.execute(sql`SELECT set_config('app.current_user_uid', ${user.uid}, true)`);
    await tx.execute(sql`SELECT set_config('app.current_role', ${user.role}, true)`);
    await tx.execute(sql`SELECT set_config('app.is_global_scope', ${globalFlag}, true)`);
    await tx.execute(sql`SELECT set_config('app.allowed_branch_ids', ${branchList}, true)`);
    return fn(tx);
  });
}

export async function writeAuditLog(params: {
  user: DbUserContext;
  branchId?: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      organizationId: params.user.organizationId,
      branchId: params.branchId || params.user.primaryBranchId || 'GLOBAL',
      actorUid: params.user.uid,
      actorEmail: params.user.email,
      actorRole: params.user.role,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      summary: params.summary.slice(0, 500),
      metadata: params.metadata ?? {},
      ipAddress: params.ipAddress ?? null,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err instanceof Error ? err.message : 'unknown');
  }
}
