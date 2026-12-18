import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  ClipboardPlus,
  Syringe,
  ScanBarcode,
  Truck,
  Cpu,
  Microscope,
  CreditCard,
  Building2,
  Stethoscope,
  UserCheck,
  ShieldCheck,
  Scale,
  Users,
  Settings,
  ScrollText,
  LogOut,
  Globe,
  Menu,
  X,
  KeyRound,
  AlertTriangle,
  Database,
  Lock,
} from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import {
  canAccessBranch,
  canAccessModule,
  ROLE_DEFINITIONS,
  type PortalModuleKey,
} from '../../lib/permissions';
import type { UserRole } from '../../types/domain';
import { StatusBadge } from '../common/StatusBadge';
import { SpecimenLogisticsModule } from '../../modules/specimens/SpecimenLogisticsModule';
import { AdvancedLisModule } from '../../modules/lis/AdvancedLisModule';
import { PatientTrfModule } from '../../modules/trf/PatientTrfModule';
import { FinanceCommsModule } from '../../modules/finance/FinanceCommsModule';
import { FranchiseQualityModule } from '../../modules/governance/FranchiseQualityModule';
import { BillingAndReconciliation } from '../../modules/billing/BillingAndReconciliation';
import {
  DoctorCrmPortal,
  FranchiseManagementPortal,
  PatientSelfServicePortal,
} from '../../modules/portals/StakeholderPortals';
import {
  AdminAndHrConsole,
  QmsAndComplianceConsole,
} from '../../modules/qms/GovernanceAndAdmin';
import { MasterDataConsole } from '../../modules/master/MasterDataConsole';
import { SecuritySessionsPanel } from '../../modules/admin/SecuritySessionsPanel';
import { WebsiteCmsModule } from '../../modules/cms/WebsiteCmsModule';
import { ProductionReadinessModule } from '../../modules/ops/ProductionReadinessModule';
import { authFetch } from '../../lib/firebase';
import { LanguageToggle, useI18n } from '../../lib/i18n';

const MODULE_META: Record<
  PortalModuleKey,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  overview: { label: 'Overview', icon: LayoutDashboard },
  reception: { label: 'Reception & TRF', icon: ClipboardPlus },
  phlebotomy: { label: 'Phlebotomy & Labels', icon: Syringe },
  accession: { label: 'Sample Accession', icon: ScanBarcode },
  logistics: { label: 'Logistics & Transit', icon: Truck },
  analyzer: { label: 'Analyzer Ingestion', icon: Cpu },
  specialty: { label: 'Specialty Reporting', icon: Microscope },
  billing: { label: 'Billing & Accounts', icon: CreditCard },
  franchise: { label: 'Franchise Ops', icon: Building2 },
  doctor_crm: { label: 'Doctor CRM', icon: Stethoscope },
  patient_portal: { label: 'Patient Portal', icon: UserCheck },
  qms: { label: 'QMS (ISO 15189)', icon: ShieldCheck },
  compliance: { label: 'Legal & DPDP', icon: Scale },
  hr: { label: 'HR & Competency', icon: Users },
  admin: { label: 'Network Admin', icon: Settings },
  master_data: { label: 'Master Data (22)', icon: Database },
  security: { label: 'Security & MFA', icon: Lock },
  audit: { label: 'Audit Trail', icon: ScrollText },
};

export function PortalShell({ onSwitchToPublic }: { onSwitchToPublic: () => void }) {
  const {
    currentUser,
    firebaseUser,
    activeBranchId,
    setActiveBranchId,
    demoMode,
    enterDemoRole,
    logout,
    mfaSessionVerified,
    verifyMfaSession,
    branches,
    trfs,
    specimens,
    results,
    invoices,
    criticalAlerts,
    recordAuditEvent,
  } = useAppState();
  const { t, locale } = useI18n();

  const [selectedModule, setSelectedModule] = useState<PortalModuleKey>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);

  useEffect(() => {
    if (demoMode || !firebaseUser) return;
    void authFetch('/api/auth/sync', {
      method: 'POST',
      body: JSON.stringify({ activeBranchId, preferredLocale: locale }),
    }).catch((err) => console.error('Session sync warning:', err instanceof Error ? err.message : 'error'));
  }, [demoMode, firebaseUser, activeBranchId, locale]);

  const allowedModules = useMemo(() => {
    if (!currentUser) return [] as PortalModuleKey[];
    return ROLE_DEFINITIONS[currentUser.role].modules;
  }, [currentUser]);

  const activeModule: PortalModuleKey =
    currentUser && canAccessModule(currentUser, selectedModule)
      ? selectedModule
      : allowedModules[0] || 'overview';

  const accessibleBranches = useMemo(
    () => branches.filter((b) => canAccessBranch(currentUser, b.id)),
    [branches, currentUser],
  );

  if (!currentUser) return null;

  const roleDef = ROLE_DEFINITIONS[currentUser.role];
  const isGlobal = roleDef.globalScope;

  const scopedTrfs = trfs.filter((t) => isGlobal || canAccessBranch(currentUser, t.branchId));
  const scopedSpecimens = specimens.filter(
    (s) => isGlobal || canAccessBranch(currentUser, s.branchId) || canAccessBranch(currentUser, s.destinationLabId),
  );
  const scopedResults = results.filter(
    (r) => isGlobal || canAccessBranch(currentUser, r.branchId) || canAccessBranch(currentUser, r.performingLabId),
  );
  const scopedInvoices = invoices.filter((i) => isGlobal || canAccessBranch(currentUser, i.branchId));
  const unackAlerts = criticalAlerts.filter(
    (a) => !a.acknowledged && (isGlobal || canAccessBranch(currentUser, a.branchId)),
  );

  const totalNetBilled = scopedInvoices.reduce((acc, inv) => acc + inv.netPayableInr, 0);
  const activeBranch = branches.find((b) => b.id === activeBranchId);

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[0-9]{6}$/.test(mfaCode.trim())) {
      setMfaError('Enter a valid 6-digit authenticator verification code.');
      return;
    }
    setMfaError(null);
    verifyMfaSession();
    await recordAuditEvent({
      actorName: currentUser.displayName,
      actorRole: currentUser.role,
      branchId: activeBranchId,
      entityType: 'SessionMfa',
      entityId: currentUser.uid,
      action: 'MFA_SESSION_VERIFIED',
      summary: `Privileged ${roleDef.label} session verified second factor.`,
    });
  };

  const renderOverview = () => (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-slate-500">
            {roleDef.label} · {isGlobal ? 'All Network Locations' : activeBranch?.name || activeBranchId}
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-0.5">
            Operational &amp; Clinical Overview
          </h2>
          <p className="text-xs text-slate-600 mt-1">{roleDef.description}</p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {currentUser.councilRegNo && (
            <div className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs font-mono text-slate-700">
              Reg: {currentUser.councilRegNo}
            </div>
          )}
          <StatusBadge tone="nominal" status={currentUser.status} />
        </div>
      </div>

      {unackAlerts.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-bold text-rose-900">
                {unackAlerts.length} Unacknowledged Critical / Panic Value Alert(s)
              </div>
              <div className="text-xs text-rose-800 mt-0.5">
                {unackAlerts[0].orderNumber} · {unackAlerts[0].testName}: {unackAlerts[0].observedValue} (Notify {unackAlerts[0].notifiedTo})
              </div>
            </div>
          </div>
          {canAccessModule(currentUser, 'specialty') && (
            <button
              type="button"
              onClick={() => setSelectedModule('specialty')}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-rose-700 rounded cursor-pointer whitespace-nowrap"
            >
              Open Reporting Desk
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Scoped TRF Orders</div>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {scopedTrfs.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {scopedTrfs.filter((t) => t.status === 'VERIFIED' || t.status === 'RELEASED').length} verified
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Tracked Specimens</div>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {scopedSpecimens.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {scopedSpecimens.filter((s) => s.status === 'REJECTED').length} rejected / escalated
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Clinical Reports</div>
          <div className="text-2xl font-bold font-mono text-[#0F766E] mt-1 tabular-nums">
            {scopedResults.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {scopedResults.filter((r) => r.status === 'TECH_SUBMITTED' || r.status === 'SECOND_OPINION').length} awaiting pathologist sign-off
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Scoped Billing Volume</div>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            INR {totalNetBilled.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {scopedInvoices.filter((i) => i.settlementStatus === 'PENDING_VERIFICATION').length} pending UTR verification
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="text-xs font-semibold text-slate-900">
          Authorized Workstations for {roleDef.label}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {allowedModules
            .filter((m) => m !== 'overview')
            .map((mod) => {
              const meta = MODULE_META[mod];
              const Icon = meta.icon;
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setSelectedModule(mod)}
                  className="p-3.5 text-left border border-slate-200 hover:border-[#0284C7] hover:bg-sky-50/40 rounded-lg transition-colors flex items-center gap-3 cursor-pointer"
                >
                  <div className="p-2 rounded bg-slate-100 text-[#0284C7]">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">{meta.label}</div>
                    <div className="text-[11px] text-slate-500">Open workstation →</div>
                  </div>
                </button>
              );
            })}
        </div>
      </div>
    </div>
  );

  const renderModule = () => {
    if (currentUser.mfaRequired && !mfaSessionVerified && activeModule !== 'overview') {
      return (
        <div className="max-w-md mx-auto bg-white border border-slate-200 rounded-lg p-6 space-y-4 my-8">
          <div className="flex items-center gap-2 text-[#0284C7]">
            <KeyRound className="w-5 h-5" />
            <h2 className="text-base font-bold text-slate-900">
              Second-Factor Verification Required
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Privileged clinical, quality, financial, and administrative roles require MFA session
            confirmation before accessing protected records.
          </p>
          <form onSubmit={handleMfaVerify} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                6-Digit Authenticator OTP
              </label>
              <input
                type="text"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                maxLength={6}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
              />
            </div>
            {mfaError && <div className="text-xs text-[#DC2626]">{mfaError}</div>}
            <button
              type="submit"
              className="w-full py-2 px-4 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
            >
              Verify Session &amp; Unlock Workstation
            </button>
          </form>
        </div>
      );
    }

    switch (activeModule) {
      case 'overview':
        return renderOverview();
      case 'reception':
        return <PatientTrfModule initialTab="register" />;
      case 'phlebotomy':
        return <SpecimenLogisticsModule initialTab="phlebotomy" />;
      case 'accession':
        return <SpecimenLogisticsModule initialTab="accession" />;
      case 'logistics':
        return <SpecimenLogisticsModule initialTab="logistics" />;
      case 'analyzer':
        return <AdvancedLisModule initialMode="analyzer" />;
      case 'specialty':
        return <AdvancedLisModule initialMode="departments" />;
      case 'billing':
        return (
          <div className="space-y-6">
            <FinanceCommsModule />
            <details className="bg-white border border-slate-200 rounded-lg">
              <summary className="px-4 py-3 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                Reception Payments &amp; Legacy Reconciliation Queue
              </summary>
              <div className="p-4 border-t border-slate-200 space-y-6">
                <PatientTrfModule initialTab="payments" />
                <div className="border-t border-slate-200 pt-6">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-3">
                    Legacy Operational Billing Queue
                  </div>
                  <BillingAndReconciliation />
                </div>
              </div>
            </details>
          </div>
        );
      case 'franchise':
        return (
          <div className="space-y-6">
            <FranchiseQualityModule mode="franchise" />
            <details className="bg-white border border-slate-200 rounded-lg">
              <summary className="px-4 py-3 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                Legacy Franchise Operational Portal
              </summary>
              <div className="p-4 border-t border-slate-200"><FranchiseManagementPortal /></div>
            </details>
          </div>
        );
      case 'doctor_crm':
        return <DoctorCrmPortal />;
      case 'patient_portal':
        return <PatientSelfServicePortal />;
      case 'qms':
        return (
          <div className="space-y-6">
            <FranchiseQualityModule mode="qms" />
            <details className="bg-white border border-slate-200 rounded-lg">
              <summary className="px-4 py-3 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                Legacy QMS Console
              </summary>
              <div className="p-4 border-t border-slate-200"><QmsAndComplianceConsole mode="qms" /></div>
            </details>
          </div>
        );
      case 'compliance':
        return (
          <div className="space-y-6">
            <FranchiseQualityModule mode="compliance" />
            <details className="bg-white border border-slate-200 rounded-lg">
              <summary className="px-4 py-3 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                Legacy Compliance Console
              </summary>
              <div className="p-4 border-t border-slate-200"><QmsAndComplianceConsole mode="compliance" /></div>
            </details>
          </div>
        );
      case 'hr':
        return <AdminAndHrConsole mode="hr" />;
      case 'admin':
        return (
          <div className="space-y-6">
            <ProductionReadinessModule />
            <WebsiteCmsModule />
            <details open className="bg-white border border-slate-200 rounded-lg">
              <summary className="px-4 py-3 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                Network Administration &amp; User Provisioning
              </summary>
              <div className="p-4 border-t border-slate-200">
                <AdminAndHrConsole mode="admin" />
              </div>
            </details>
          </div>
        );
      case 'master_data':
        return <MasterDataConsole />;
      case 'security':
        return <SecuritySessionsPanel />;
      case 'audit':
        return <AdminAndHrConsole mode="audit" />;
      default:
        return renderOverview();
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {demoMode && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>DEMO SANDBOX ACTIVE</strong> — Role: {roleDef.label} ({isGlobal ? 'Global' : activeBranchId}). Isolated from verified production Firestore records.
          </span>
          <div className="flex items-center gap-2">
            <select
              aria-label="Switch demo role"
              value={currentUser.role}
              onChange={(e) => {
                const nextRole = e.target.value as UserRole;
                enterDemoRole(nextRole);
                setSelectedModule('overview');
              }}
              className="px-2 py-0.5 text-[11px] font-semibold bg-white border border-amber-300 rounded text-slate-900"
            >
              {(Object.keys(ROLE_DEFINITIONS) as UserRole[]).map((r) => (
                <option key={r} value={r}>
                  Switch to: {ROLE_DEFINITIONS[r].label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={logout}
              className="underline font-semibold cursor-pointer"
            >
              Exit Sandbox
            </button>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 h-14 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            className="lg:hidden p-1.5 rounded border border-slate-200 text-slate-700 cursor-pointer"
            aria-label="Toggle workspace navigation"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <div className="font-bold text-sm text-slate-900 truncate">
            ALPHA LAB PATHOLOGY <span className="text-slate-400 font-normal">|</span>{' '}
            <span className="text-[#0284C7]">{roleDef.label}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <select
            aria-label="Active branch"
            value={activeBranchId}
            disabled={accessibleBranches.length <= 1}
            onChange={(e) => setActiveBranchId(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded bg-white max-w-[190px] disabled:bg-slate-50"
          >
            {accessibleBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.branchCode} ({b.city})
              </option>
            ))}
          </select>

          <LanguageToggle compact />

          <button
            type="button"
            onClick={onSwitchToPublic}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{t('nav.publicSite')}</span>
          </button>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('nav.signOut')}</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex relative">
        {/* Desktop Sidebar & Mobile Drawer */}
        <aside
          className={`${
            mobileNavOpen ? 'fixed inset-y-14 left-0 z-40 block' : 'hidden'
          } lg:block lg:static w-60 shrink-0 bg-white border-r border-slate-200 p-3 space-y-1 overflow-y-auto`}
        >
          <div className="px-2.5 py-2 mb-2 bg-slate-50 border border-slate-200 rounded text-[11px] space-y-0.5">
            <div className="font-semibold text-slate-900 truncate">{currentUser.displayName}</div>
            <div className="text-slate-500 font-mono truncate">{currentUser.uid}</div>
          </div>

          {allowedModules.map((mod) => {
            const meta = MODULE_META[mod];
            const Icon = meta.icon;
            const active = activeModule === mod;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => {
                  setSelectedModule(mod);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{t(`nav.${mod}`, meta.label)}</span>
              </button>
            );
          })}

          <div className="pt-4 mt-4 border-t border-slate-100 sm:hidden">
            <button
              type="button"
              onClick={onSwitchToPublic}
              className="w-full flex items-center gap-2 px-3 py-2 rounded text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Globe className="w-4 h-4" />
              <span>Public Website</span>
            </button>
          </div>
        </aside>

        <main className="flex-1 p-4 sm:p-6 overflow-x-hidden">
          <div className="max-w-7xl mx-auto">{renderModule()}</div>
        </main>
      </div>
    </div>
  );
}
