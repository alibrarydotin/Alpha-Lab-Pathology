import React, { useState } from 'react';
import {
  Shield,
  Lock,
  ArrowLeft,
  LogIn,
  ShieldCheck,
  Microscope,
  Users,
  Mail,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { ROLE_DEFINITIONS } from '../../lib/permissions';
import { requestPasswordReset, signInWithEmail } from '../../lib/firebase';
import { LanguageToggle, useI18n } from '../../lib/i18n';
import type { UserRole } from '../../types/domain';

const ROLE_GROUPS: {
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}[] = [
  {
    title: 'Admin & Governance Portals',
    subtitle: 'Super Admin, Central Admin, Quality, Compliance, Accounts, HR & Franchise',
    icon: ShieldCheck,
    roles: [
      'SUPER_ADMIN',
      'CENTRAL_ADMIN',
      'QUALITY_MANAGER',
      'COMPLIANCE',
      'ACCOUNTS',
      'HR',
      'FRANCHISE_OWNER',
    ],
  },
  {
    title: 'Clinical & Lab Operations Portals',
    subtitle: 'Branch-isolated pathology, LIMS, barcode, accession & phlebotomy desks',
    icon: Microscope,
    roles: [
      'PATHOLOGIST',
      'CONSULTING_PATHOLOGIST',
      'LAB_TECHNICIAN',
      'SAMPLE_ACCESSION',
      'PHLEBOTOMIST',
      'RECEPTION',
      'LOGISTICS',
      'COLLECTION_CENTRE',
    ],
  },
  {
    title: 'Doctor & Patient Portals',
    subtitle: 'Commission-free clinician CRM and DPDP-compliant patient self-service',
    icon: Users,
    roles: ['DOCTOR', 'PATIENT'],
  },
];

export function UnifiedLoginView({
  onBack,
  initialTrack,
}: {
  onBack: () => void;
  initialTrack?: 'SUPER_ADMIN' | 'CENTRAL_ADMIN' | 'STAFF' | 'PATIENT' | 'DOCTOR';
}) {
  const { signInGoogle, enterDemoRole, branches } = useAppState();
  const { t } = useI18n();
  const [authTab, setAuthTab] = useState<'google' | 'email' | 'recovery'>('google');
  const [portalTrack, setPortalTrack] = useState<'SUPER_ADMIN' | 'CENTRAL_ADMIN' | 'STAFF'>(
    initialTrack === 'CENTRAL_ADMIN'
      ? 'CENTRAL_ADMIN'
      : initialTrack === 'STAFF' || initialTrack === 'PATIENT' || initialTrack === 'DOCTOR'
        ? 'STAFF'
        : 'SUPER_ADMIN',
  );
  const [selectedRole, setSelectedRole] = useState<UserRole>(
    initialTrack === 'PATIENT'
      ? 'PATIENT'
      : initialTrack === 'DOCTOR'
        ? 'DOCTOR'
        : 'SUPER_ADMIN',
  );
  const [selectedBranch, setSelectedBranch] = useState<string>('LAB-DEL-01');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setAuthSuccess(null);
    setLoading(true);
    try {
      await signInGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to complete Google sign-in.');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);
    setLoading(true);
    try {
      await signInWithEmail(email, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      setAuthError(
        msg.includes('operation-not-allowed')
          ? 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). Use Google Sign-In or enable Email/Password.'
          : msg,
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);
    setLoading(true);
    try {
      await requestPasswordReset(email);
      setAuthSuccess(
        'If an account exists for this email, a secure password recovery link has been sent.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send reset email.';
      setAuthError(
        msg.includes('operation-not-allowed')
          ? 'Password reset requires Email/Password provider to be enabled in Firebase Console.'
          : msg,
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center py-8 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto w-full space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t('nav.backPublic')}</span>
          </button>
          <LanguageToggle />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Production Auth Card — Super Admin / Central Admin / Staff Workflows */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[#0284C7]">
                <Lock className="w-4 h-4" />
                <span className="text-xs font-semibold uppercase tracking-wide">
                  {t('auth.title')}
                </span>
              </div>
              <h1 className="text-xl font-bold text-slate-900">{t('app.name')}</h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                Server-verified Firebase Authentication synced to PostgreSQL RBAC/PBAC, Row-Level
                Security branch isolation, and append-only audit logs.
              </p>
            </div>

            {/* Workflow Track Selector */}
            <div className="grid grid-cols-3 gap-1.5 bg-slate-50 p-1 rounded border border-slate-200">
              {(
                [
                  ['SUPER_ADMIN', t('auth.superAdminPortal')],
                  ['CENTRAL_ADMIN', t('auth.centralAdminPortal')],
                  ['STAFF', t('auth.staffPortal')],
                ] as const
              ).map(([track, label]) => (
                <button
                  key={track}
                  type="button"
                  onClick={() => setPortalTrack(track)}
                  className={`py-1.5 px-1 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                    portalTrack === track
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Auth Method Tabs */}
            <div className="flex border-b border-slate-200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('google');
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`px-3 py-2 border-b-2 cursor-pointer ${
                  authTab === 'google'
                    ? 'border-[#0284C7] text-[#0284C7]'
                    : 'border-transparent text-slate-500'
                }`}
              >
                {t('auth.googleTab')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('email');
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`px-3 py-2 border-b-2 cursor-pointer ${
                  authTab === 'email'
                    ? 'border-[#0284C7] text-[#0284C7]'
                    : 'border-transparent text-slate-500'
                }`}
              >
                {t('auth.emailTab')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('recovery');
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`px-3 py-2 border-b-2 cursor-pointer ${
                  authTab === 'recovery'
                    ? 'border-[#0284C7] text-[#0284C7]'
                    : 'border-transparent text-slate-500'
                }`}
              >
                {t('auth.recoveryTab')}
              </button>
            </div>

            {authError && (
              <div className="p-3 rounded border border-rose-200 bg-rose-50 text-xs text-rose-900">
                {authError}
              </div>
            )}
            {authSuccess && (
              <div className="p-3 rounded border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authSuccess}</span>
              </div>
            )}

            {authTab === 'google' && (
              <div className="space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1.5 text-[11px] text-slate-700">
                  <div className="font-semibold text-slate-900">
                    {portalTrack === 'SUPER_ADMIN'
                      ? 'Super Admin Workflow'
                      : portalTrack === 'CENTRAL_ADMIN'
                        ? 'Central Admin Workflow'
                        : 'Staff & Clinical Workflow'}
                  </div>
                  {portalTrack === 'SUPER_ADMIN' && (
                    <div>
                      <span className="font-mono text-slate-900">alibrary.in@gmail.com</span>{' '}
                      maps to <span className="font-semibold text-[#0F766E]">SUPER_ADMIN</span>{' '}
                      with full multi-org, RBAC/PBAC, and audit access.
                    </div>
                  )}
                  {portalTrack === 'CENTRAL_ADMIN' && (
                    <div>
                      Pre-invited Central Admin Google accounts automatically sync to{' '}
                      <span className="font-semibold">CENTRAL_ADMIN</span> with network operations
                      &amp; master-data rights.
                    </div>
                  )}
                  {portalTrack === 'STAFF' && (
                    <div>
                      Pathologists, Technicians, Phlebotomists, Reception, Accounts &amp; HR
                      automatically receive branch-isolated permissions matching their invite.
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleGoogleLogin}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors cursor-pointer disabled:opacity-60"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loading ? 'Authenticating...' : t('auth.googleBtn')}</span>
                </button>
              </div>
            )}

            {authTab === 'email' && (
              <form onSubmit={handleEmailLogin} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Work Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t('auth.emailPlaceholder')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('auth.passwordPlaceholder')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-sky-700 rounded-md cursor-pointer disabled:opacity-60"
                >
                  <Mail className="w-4 h-4" />
                  <span>{loading ? 'Signing in...' : t('auth.signInBtn')}</span>
                </button>
                <p className="text-[11px] text-slate-500">
                  Requires Email/Password provider enabled in Firebase Console. Optional TOTP MFA
                  is prompted after sign-in for privileged roles.
                </p>
              </form>
            )}

            {authTab === 'recovery' && (
              <form onSubmit={handlePasswordRecovery} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Registered Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t('auth.emailPlaceholder')}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-60"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{loading ? 'Sending...' : t('auth.sendResetBtn')}</span>
                </button>
              </form>
            )}
          </div>

          {/* All 17 Role Launchpad (Demo Sandbox) */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="text-xs font-semibold text-[#D97706] flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  <span>DEMO SANDBOX — ALL 17 ROLES</span>
                </div>
                <h2 className="text-base font-bold text-slate-900 mt-1">
                  {t('auth.sandboxTitle')}
                </h2>
              </div>

              <div className="shrink-0">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Default Branch
                </label>
                <select
                  value={selectedBranch}
                  onChange={(e) => setSelectedBranch(e.target.value)}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md bg-white"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branchCode} — {b.city}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-4">
              {ROLE_GROUPS.map((group) => {
                const Icon = group.icon;
                return (
                  <div key={group.title} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Icon className="w-4 h-4 text-[#0284C7]" />
                      <div>
                        <h3 className="text-xs font-bold text-slate-900">{group.title}</h3>
                        <p className="text-[11px] text-slate-500">{group.subtitle}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {group.roles.map((r) => {
                        const def = ROLE_DEFINITIONS[r];
                        const isSelected = selectedRole === r;
                        return (
                          <div
                            key={r}
                            onClick={() => setSelectedRole(r)}
                            className={`p-2.5 rounded-lg border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                              isSelected
                                ? 'border-[#0284C7] bg-sky-50/50'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-bold text-slate-900">{def.label}</span>
                                <span className="text-[10px] font-mono text-slate-500">
                                  {def.globalScope ? 'GLOBAL' : 'BRANCH'}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                enterDemoRole(r, def.globalScope ? undefined : selectedBranch);
                              }}
                              className="w-full py-1 px-2 text-[11px] font-semibold text-white bg-slate-900 hover:bg-[#0284C7] rounded transition-colors cursor-pointer"
                            >
                              {def.label} →
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
