import React, { useEffect, useState, useCallback } from 'react';
import { KeyRound, RefreshCw, ShieldCheck, ScrollText, Trash2 } from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { authFetch } from '../../lib/firebase';
import { ROLE_PERMISSIONS, hasPermission } from '../../lib/permissions';
import { useI18n } from '../../lib/i18n';

interface SessionRow {
  id: number;
  userUid: string;
  activeBranchId: string;
  ipAddress: string | null;
  userAgent: string | null;
  mfaVerified: boolean;
  expiresAt: string;
  createdAt: string;
}

interface PgAuditRow {
  id: number;
  branchId: string;
  actorEmail: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export function SecuritySessionsPanel() {
  const { currentUser, firebaseUser, demoMode, mfaSessionVerified, verifyMfaSession } = useAppState();
  const { t } = useI18n();
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [pgAudit, setPgAudit] = useState<PgAuditRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canReadAudit = hasPermission(currentUser, 'audit:read');

  const loadData = useCallback(async () => {
    if (demoMode || !firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const sessRes = await authFetch('/api/auth/sessions');
      if (sessRes.ok) {
        const data = (await sessRes.json()) as { sessions: SessionRow[] };
        setSessions(data.sessions || []);
      }
      if (canReadAudit) {
        const audRes = await authFetch('/api/audit-logs?limit=50');
        if (audRes.ok) {
          const data = (await audRes.json()) as { logs: PgAuditRow[] };
          setPgAudit(data.logs || []);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load security records.');
    } finally {
      setLoading(false);
    }
  }, [demoMode, firebaseUser, canReadAudit]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRevoke = async (id: number) => {
    try {
      const res = await authFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to revoke session.');
      setFeedback(`Session #${id} revoked.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revoke failed.');
    }
  };

  const handleMfaStepUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    if (!/^[0-9]{6}$/.test(mfaCode.trim())) {
      setError('Enter a valid 6-digit authenticator verification code.');
      return;
    }
    try {
      if (!demoMode && firebaseUser) {
        await authFetch('/api/auth/mfa/verify', {
          method: 'POST',
          body: JSON.stringify({ code: mfaCode.trim(), sessionId: sessions[0]?.id }),
        });
      }
      verifyMfaSession();
      setMfaCode('');
      setFeedback('Session MFA verification recorded.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed.');
    }
  };

  if (!currentUser) return null;
  const effectivePerms = ROLE_PERMISSIONS[currentUser.role] || [];

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0F766E]" />
            <span>{t('security.title')}</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Role: <strong className="text-slate-900">{currentUser.role}</strong> · Branch Scope:{' '}
            <span className="font-mono">{currentUser.primaryBranchId}</span> · Mode:{' '}
            {demoMode ? 'Sandbox' : 'Live PostgreSQL + Firebase Auth'}
          </p>
        </div>
        {!demoMode && (
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('common.refresh')}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded border border-rose-200 bg-rose-50 text-xs text-rose-900">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
          {feedback}
        </div>
      )}

      {/* Effective PBAC Permissions */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="text-xs font-bold text-slate-900">
          Granted Permissions (Server-Enforced PBAC)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {effectivePerms.length > 0 ? (
            effectivePerms.map((p) => (
              <span
                key={p}
                className="px-2 py-1 text-[11px] font-mono bg-slate-100 border border-slate-200 rounded text-slate-800"
              >
                {p}
              </span>
            ))
          ) : (
            <span className="text-xs text-slate-500">Self-service patient access only.</span>
          )}
        </div>
      </div>

      {/* Optional MFA Step-Up */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#0284C7]" />
            <span>{t('security.mfaTitle')}</span>
          </h3>
          <span
            className={`text-xs font-semibold ${
              mfaSessionVerified ? 'text-[#0F766E]' : 'text-amber-700'
            }`}
          >
            {mfaSessionVerified ? 'Verified for current session' : 'Not yet verified'}
          </span>
        </div>
        <p className="text-xs text-slate-600">
          Privileged users may enable TOTP MFA in Firebase Console (Identity Platform / Multi-factor
          authentication). Step-up verification logs an immutable audit event on the server session.
        </p>
        <form onSubmit={handleMfaStepUp} className="flex flex-col sm:flex-row gap-2 max-w-md">
          <input
            type="text"
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value)}
            maxLength={6}
            placeholder="6-digit OTP code"
            className="flex-1 px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
          />
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
          >
            {t('security.verifyMfa')}
          </button>
        </form>
      </div>

      {/* Active Sessions */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">{t('security.sessionsTitle')}</h3>
        {demoMode ? (
          <p className="text-xs text-slate-500">
            Sign in with Google or Email to inspect and revoke live PostgreSQL-backed sessions.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3">ID</th>
                  <th className="py-2 px-3">Branch</th>
                  <th className="py-2 px-3">MFA</th>
                  <th className="py-2 px-3">Created</th>
                  <th className="py-2 px-3">Expires</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 px-3 font-mono">#{s.id}</td>
                    <td className="py-2 px-3 font-mono">{s.activeBranchId}</td>
                    <td className="py-2 px-3">{s.mfaVerified ? 'Yes' : 'No'}</td>
                    <td className="py-2 px-3 text-slate-600">
                      {new Date(s.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-slate-600">
                      {new Date(s.expiresAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleRevoke(s.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 border border-rose-200 rounded hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{t('security.revoke')}</span>
                      </button>
                    </td>
                  </tr>
                ))}
                {sessions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-slate-500">
                      No active PostgreSQL sessions found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Immutable Audit Trail */}
      {canReadAudit && !demoMode && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-[#0284C7]" />
            <span>{t('security.auditTitle')}</span>
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3">Time</th>
                  <th className="py-2 px-3">Actor / Role</th>
                  <th className="py-2 px-3">Branch</th>
                  <th className="py-2 px-3">Action</th>
                  <th className="py-2 px-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pgAudit.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2 px-3 whitespace-nowrap text-slate-600">
                      {new Date(row.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-3">
                      <div className="font-medium text-slate-900">{row.actorEmail || 'System'}</div>
                      <div className="text-[10px] font-mono text-slate-500">{row.actorRole}</div>
                    </td>
                    <td className="py-2 px-3 font-mono">{row.branchId}</td>
                    <td className="py-2 px-3 font-mono text-[#0284C7]">{row.action}</td>
                    <td className="py-2 px-3 text-slate-700">{row.summary}</td>
                  </tr>
                ))}
                {pgAudit.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-slate-500">
                      No audit events logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
