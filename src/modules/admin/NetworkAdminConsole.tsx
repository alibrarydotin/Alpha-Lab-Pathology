import React, { useMemo, useState } from 'react';
import {
  Building2,
  FlaskConical,
  PackagePlus,
  ShieldCheck,
  UserPlus,
  Trash2,
  Pencil,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { ROLE_DEFINITIONS } from '../../lib/permissions';
import {
  HealthPackageInputSchema,
  RoleInviteInputSchema,
  TestCatalogInputSchema,
} from '../../lib/validation';
import { StatusBadge } from '../../components/common/StatusBadge';
import type {
  HealthPackage,
  SpecimenRepeatability,
  SpecialtyDeck,
  TestCatalogItem,
  UserAccount,
  UserRole,
} from '../../types/domain';

type AdminTab = 'roles' | 'tests' | 'packages' | 'branches';

const ALL_ROLES = Object.keys(ROLE_DEFINITIONS) as UserRole[];
const ALL_DECKS: SpecialtyDeck[] = [
  'HEMATOLOGY',
  'CLINICAL_PATHOLOGY',
  'CYTOPATHOLOGY',
  'HISTOPATHOLOGY',
  'MICROBIOLOGY',
  'BIOCHEMISTRY',
  'IMMUNOLOGY',
];
const INDIAN_STATES = ['DL', 'MH', 'KA', 'RJ', 'UP', 'HR', 'GJ', 'TN', 'WB', 'TS', 'PB', 'MP'];

export function NetworkAdminConsole() {
  const {
    currentUser,
    branches,
    testCatalog,
    healthPackages,
    accreditedScopes,
    userAccounts,
    roleInvites,
    addBranch,
    toggleAccreditedScope,
    upsertTestCatalogItem,
    upsertHealthPackage,
    createRoleInvite,
    revokeRoleInvite,
    updateUserAccountRole,
  } = useAppState();

  const [tab, setTab] = useState<AdminTab>('roles');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';
  const assignableRoles = isSuperAdmin
    ? ALL_ROLES
    : ALL_ROLES.filter((r) => r !== 'SUPER_ADMIN');

  // --- Roles & Invites state ---
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState<UserRole>('CENTRAL_ADMIN');
  const [invBranch, setInvBranch] = useState('LAB-DEL-01');
  const [invAssignedBranches, setInvAssignedBranches] = useState<string[]>(['LAB-DEL-01']);
  const [invCouncilReg, setInvCouncilReg] = useState('');
  const [invMfa, setInvMfa] = useState(true);

  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editUserRole, setEditUserRole] = useState<UserRole>('RECEPTION');
  const [editUserBranch, setEditUserBranch] = useState('LAB-DEL-01');
  const [editUserStatus, setEditUserStatus] = useState<UserAccount['status']>('ACTIVE');

  // --- Test Catalogue state ---
  const [testSearch, setTestSearch] = useState('');
  const [tCode, setTCode] = useState('');
  const [tName, setTName] = useState('');
  const [tCategory, setTCategory] = useState('Biochemistry');
  const [tDeck, setTDeck] = useState<SpecialtyDeck>('BIOCHEMISTRY');
  const [tMethod, setTMethod] = useState('CLIA / Photometry');
  const [tSample, setTSample] = useState('Serum');
  const [tContainer, setTContainer] = useState('SST Yellow Top');
  const [tVolume, setTVolume] = useState('3 mL');
  const [tRepeat, setTRepeat] = useState<SpecimenRepeatability>('REPEATABLE');
  const [tTat, setTTat] = useState('8');
  const [tMrp, setTMrp] = useState('600');
  const [tOffer, setTOffer] = useState('450');
  const [tLab, setTLab] = useState('LAB-DEL-01');
  const [tOutsourced, setTOutsourced] = useState(false);
  const [tFasting, setTFasting] = useState(false);
  const [tInstructions, setTInstructions] = useState('Standard aseptic collection; centrifuge within 2 hours.');

  // --- Health Package state ---
  const [pId, setPId] = useState('');
  const [pName, setPName] = useState('');
  const [pTagline, setPTagline] = useState('');
  const [pIdealFor, setPIdealFor] = useState('Adults 21–60 yrs · Preventive wellness check');
  const [pTests, setPTests] = useState<string[]>(['CBC-01']);
  const [pMrp, setPMrp] = useState('2000');
  const [pOffer, setPOffer] = useState('1299');
  const [pFasting, setPFasting] = useState(true);
  const [pStates, setPStates] = useState<string[]>(['DL', 'MH', 'KA', 'RJ']);

  // --- Branch & NABL state ---
  const [bCode, setBCode] = useState('');
  const [bName, setBName] = useState('');
  const [bCity, setBCity] = useState('');
  const [bState, setBState] = useState('MH');
  const [bPin, setBPin] = useState('400001');
  const [bType, setBType] = useState<'COLLECTION_CENTRE' | 'REGIONAL_LAB' | 'FRANCHISE_CENTRE'>('COLLECTION_CENTRE');
  const [selectedScopeLabId, setSelectedScopeLabId] = useState('LAB-DEL-01');

  const processingLabs = useMemo(() => branches.filter((b) => b.isProcessingLab), [branches]);
  const selectedScopeLab = processingLabs.find((l) => l.id === selectedScopeLabId) || processingLabs[0];

  const filteredTests = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    if (!q) return testCatalog;
    return testCatalog.filter(
      (t) =>
        t.testCode.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q),
    );
  }, [testCatalog, testSearch]);

  const showToast = (ok: boolean, text: string) => {
    setFeedback({ ok, text });
    window.setTimeout(() => setFeedback(null), 5000);
  };

  // --- Handlers ---
  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveBranches = ROLE_DEFINITIONS[invRole].globalScope
      ? branches.map((b) => b.id)
      : Array.from(new Set([invBranch, ...invAssignedBranches]));

    const parsed = RoleInviteInputSchema.safeParse({
      email: invEmail,
      displayName: invName,
      role: invRole,
      primaryBranchId: invBranch,
      assignedBranchIds: effectiveBranches,
      mfaRequired: invMfa,
      councilRegNo: invCouncilReg.trim() || undefined,
    });

    if (!parsed.success) {
      showToast(false, parsed.error.issues[0]?.message || 'Check invitation fields.');
      return;
    }

    await createRoleInvite(parsed.data);
    showToast(true, `Role invite created: ${parsed.data.email} → ${ROLE_DEFINITIONS[parsed.data.role].label}`);
    setInvEmail('');
    setInvName('');
    setInvCouncilReg('');
  };

  const handleSaveUserEdit = async (u: UserAccount) => {
    const effectiveBranches = ROLE_DEFINITIONS[editUserRole].globalScope
      ? branches.map((b) => b.id)
      : Array.from(new Set([editUserBranch, ...u.assignedBranchIds]));
    await updateUserAccountRole(u.uid, {
      role: editUserRole,
      primaryBranchId: editUserBranch,
      assignedBranchIds: effectiveBranches,
      status: editUserStatus,
      mfaRequired: ROLE_DEFINITIONS[editUserRole].mfaRecommended,
      councilRegNo: u.councilRegNo,
    });
    setEditingUid(null);
    showToast(true, `Updated ${u.displayName} → ${ROLE_DEFINITIONS[editUserRole].label} (${editUserStatus})`);
  };

  const handleTestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = TestCatalogInputSchema.safeParse({
      testCode: tCode,
      name: tName,
      category: tCategory,
      method: tMethod,
      sampleType: tSample,
      containerType: tContainer,
      volumeRequired: tVolume,
      fastingRequired: tFasting,
      collectionInstructions: tInstructions,
      specimenRepeatability: tRepeat,
      specialtyDeck: tDeck,
      tatHours: Number(tTat),
      mrpInr: Number(tMrp),
      offerPriceInr: Number(tOffer),
      defaultPerformingLabId: tLab,
      isOutsourced: tOutsourced,
    });

    if (!parsed.success) {
      showToast(false, parsed.error.issues[0]?.message || 'Please check test details.');
      return;
    }

    const existing = testCatalog.find((t) => t.testCode === parsed.data.testCode);
    const item: TestCatalogItem = {
      ...parsed.data,
      active: true,
      parameters: existing?.parameters || [
        { code: 'RESULT', label: parsed.data.name, unit: 'See Report', refRange: 'Lab-validated' },
      ],
    };

    await upsertTestCatalogItem(item);
    showToast(true, `Saved test ${item.testCode} — ${item.name}. Now live across catalogue & TRF booking.`);
    setTCode('');
    setTName('');
  };

  const loadTestForEdit = (t: TestCatalogItem) => {
    setTCode(t.testCode);
    setTName(t.name);
    setTCategory(t.category);
    setTDeck(t.specialtyDeck);
    setTMethod(t.method);
    setTSample(t.sampleType);
    setTContainer(t.containerType);
    setTVolume(t.volumeRequired);
    setTRepeat(t.specimenRepeatability);
    setTTat(String(t.tatHours));
    setTMrp(String(t.mrpInr));
    setTOffer(String(t.offerPriceInr));
    setTLab(t.defaultPerformingLabId);
    setTOutsourced(t.isOutsourced);
    setTFasting(t.fastingRequired);
    setTInstructions(t.collectionInstructions);
  };

  const handlePackageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = HealthPackageInputSchema.safeParse({
      id: pId,
      name: pName,
      tagline: pTagline,
      testCodes: pTests,
      mrpInr: Number(pMrp),
      offerPriceInr: Number(pOffer),
      fastingRequired: pFasting,
      idealFor: pIdealFor,
      applicableStates: pStates,
    });

    if (!parsed.success) {
      showToast(false, parsed.error.issues[0]?.message || 'Please check package details.');
      return;
    }

    const pkg: HealthPackage = {
      ...parsed.data,
      active: true,
    };

    await upsertHealthPackage(pkg);
    showToast(true, `Saved package ${pkg.id} — ${pkg.name}. Now live on Public Website.`);
    setPId('');
    setPName('');
    setPTagline('');
  };

  const loadPackageForEdit = (pkg: HealthPackage) => {
    setPId(pkg.id);
    setPName(pkg.name);
    setPTagline(pkg.tagline);
    setPIdealFor(pkg.idealFor);
    setPTests(pkg.testCodes);
    setPMrp(String(pkg.mrpInr));
    setPOffer(String(pkg.offerPriceInr));
    setPFasting(pkg.fastingRequired);
    setPStates(pkg.applicableStates);
  };

  const autoCalculatePackageMrp = () => {
    const sum = testCatalog
      .filter((t) => pTests.includes(t.testCode))
      .reduce((acc, t) => acc + t.mrpInr, 0);
    setPMrp(String(sum));
    if (Number(pOffer) > sum) {
      setPOffer(String(Math.round(sum * 0.75)));
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bCode.trim() || !bName.trim()) return;
    await addBranch({
      id: `BR-${Date.now().toString().slice(-5)}`,
      branchCode: bCode.trim().toUpperCase(),
      name: bName.trim(),
      branchType: bType,
      stateCode: bState.trim().toUpperCase(),
      city: bCity.trim(),
      address: `${bCity.trim()} Diagnostic Hub`,
      pincode: bPin.trim(),
      phone: '+91-22-4000-0000',
      lat: 19.076,
      lng: 72.8777,
      isProcessingLab: bType === 'REGIONAL_LAB',
      isNablAccredited: false,
      serviceablePincodes: [bPin.trim()],
      timings: 'Mon–Sun · 07:00 – 20:00 IST',
      status: 'ACTIVE',
    });
    showToast(true, `Provisioned network node ${bCode.trim().toUpperCase()}.`);
    setBCode('');
    setBName('');
    setBCity('');
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation tabs */}
      <div className="bg-white border border-slate-200 rounded-lg p-2 flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: 'roles', label: 'Admins, Staff & Roles', icon: UserPlus },
            { key: 'tests', label: `Tests Catalogue (${testCatalog.length})`, icon: FlaskConical },
            { key: 'packages', label: `Health Packages (${healthPackages.length})`, icon: PackagePlus },
            { key: 'branches', label: `Branches & NABL (${branches.length})`, icon: Building2 },
          ] as { key: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-xs font-medium ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: ADMINS, STAFF & ROLES */}
      {tab === 'roles' && (
        <div className="space-y-6">
          <form
            onSubmit={handleInviteSubmit}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#0284C7]" />
                <span>Create Admin / Staff Login Invite &amp; Assign Role</span>
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Pre-assign any Google email to an Admin, Clinical, or Operational role. When that
                person signs in with Google, their exact role, branches, and MFA gate activate automatically.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Google Email *
                </label>
                <input
                  type="email"
                  required
                  value={invEmail}
                  onChange={(e) => setInvEmail(e.target.value)}
                  placeholder="name@alphalabpathology.in"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={invName}
                  onChange={(e) => setInvName(e.target.value)}
                  placeholder="Dr. / Staff Full Name"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Portal Role *
                </label>
                <select
                  value={invRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRole;
                    setInvRole(nextRole);
                    setInvMfa(ROLE_DEFINITIONS[nextRole].mfaRecommended);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                >
                  {assignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_DEFINITIONS[r].label} ({ROLE_DEFINITIONS[r].globalScope ? 'Global' : 'Branch'})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Primary Branch *
                </label>
                <select
                  value={invBranch}
                  onChange={(e) => setInvBranch(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branchCode} — {b.city}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
              <div className="md:col-span-6">
                <div className="text-[11px] font-semibold text-slate-700 mb-1.5">
                  Assigned Branches ({ROLE_DEFINITIONS[invRole].globalScope ? 'All Network Locations' : 'Select accessible centres'})
                </div>
                <div className="flex flex-wrap gap-2">
                  {branches.map((b) => {
                    const checked =
                      ROLE_DEFINITIONS[invRole].globalScope ||
                      b.id === invBranch ||
                      invAssignedBranches.includes(b.id);
                    return (
                      <label
                        key={b.id}
                        className="inline-flex items-center gap-1.5 text-[11px] bg-slate-50 border border-slate-200 px-2.5 py-1 rounded cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          disabled={ROLE_DEFINITIONS[invRole].globalScope || b.id === invBranch}
                          checked={checked}
                          onChange={(e) => {
                            setInvAssignedBranches((prev) =>
                              e.target.checked ? [...prev, b.id] : prev.filter((id) => id !== b.id),
                            );
                          }}
                        />
                        <span className="font-mono">{b.branchCode}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Medical Council Reg No (Optional)
                </label>
                <input
                  type="text"
                  value={invCouncilReg}
                  onChange={(e) => setInvCouncilReg(e.target.value)}
                  placeholder="e.g. DMC-41892"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>

              <div className="md:col-span-3 flex flex-col justify-end gap-2 pt-5">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invMfa}
                    onChange={(e) => setInvMfa(e.target.checked)}
                  />
                  <span>Require MFA gate on login</span>
                </label>
                <button
                  type="submit"
                  className="w-full py-2 px-4 text-xs font-semibold text-white bg-slate-900 hover:bg-[#0284C7] rounded-md cursor-pointer"
                >
                  Create Role Login Invite
                </button>
              </div>
            </div>
          </form>

          {/* Pending Role Invites */}
          {roleInvites.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-100 text-xs font-bold text-slate-900">
                Pre-Assigned Role Login Invites ({roleInvites.length})
              </div>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-4 font-semibold">Google Email</th>
                    <th className="py-2 px-4 font-semibold">Name</th>
                    <th className="py-2 px-4 font-semibold">Role</th>
                    <th className="py-2 px-4 font-semibold">Primary Branch</th>
                    <th className="py-2 px-4 font-semibold">Status</th>
                    <th className="py-2 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {roleInvites.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-2.5 px-4 font-mono text-slate-800">{inv.email}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{inv.displayName}</td>
                      <td className="py-2.5 px-4 font-mono">{inv.role}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{inv.primaryBranchId}</td>
                      <td className="py-2.5 px-4">
                        <StatusBadge status={inv.status} />
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void revokeRoleInvite(inv.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Revoke</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Active User Accounts */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-100 text-xs font-bold text-slate-900">
              Registered Admin &amp; Staff Accounts ({userAccounts.length})
            </div>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4 font-semibold">User</th>
                  <th className="py-2.5 px-4 font-semibold">Role</th>
                  <th className="py-2.5 px-4 font-semibold">Primary Branch</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {userAccounts.map((u) => {
                  const isEditing = editingUid === u.uid;
                  const canEdit = isSuperAdmin || u.role !== 'SUPER_ADMIN';
                  return (
                    <tr key={u.uid}>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{u.displayName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {u.email || u.uid}
                          {u.councilRegNo ? ` · ${u.councilRegNo}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        {isEditing ? (
                          <select
                            value={editUserRole}
                            onChange={(e) => setEditUserRole(e.target.value as UserRole)}
                            className="px-2 py-1 text-xs border border-slate-200 rounded"
                          >
                            {assignableRoles.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_DEFINITIONS[r].label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-mono font-semibold text-slate-800">
                            {ROLE_DEFINITIONS[u.role].label}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {isEditing ? (
                          <select
                            value={editUserBranch}
                            onChange={(e) => setEditUserBranch(e.target.value)}
                            className="px-2 py-1 text-xs border border-slate-200 rounded"
                          >
                            {branches.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.branchCode}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-mono text-slate-700">{u.primaryBranchId}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {isEditing ? (
                          <select
                            value={editUserStatus}
                            onChange={(e) => setEditUserStatus(e.target.value as UserAccount['status'])}
                            className="px-2 py-1 text-xs border border-slate-200 rounded"
                          >
                            <option value="ACTIVE">ACTIVE</option>
                            <option value="SUSPENDED">SUSPENDED</option>
                            <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
                          </select>
                        ) : (
                          <StatusBadge status={u.status} />
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex gap-2">
                            <button
                              type="button"
                              onClick={() => void handleSaveUserEdit(u)}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-[#0F766E] text-white rounded cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingUid(null)}
                              className="px-2 py-1 text-[11px] text-slate-600 hover:underline cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : canEdit ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUid(u.uid);
                              setEditUserRole(u.role);
                              setEditUserBranch(u.primaryBranchId);
                              setEditUserStatus(u.status);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit Role</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Super Admin Only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 17-Role Permission Matrix */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-100 text-xs font-bold text-slate-900">
              Complete 17-Role Access &amp; Security Matrix
            </div>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2 px-4 font-semibold">Role</th>
                  <th className="py-2 px-4 font-semibold">Scope</th>
                  <th className="py-2 px-4 font-semibold">MFA</th>
                  <th className="py-2 px-4 font-semibold">Authorized Modules</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ALL_ROLES.map((r) => {
                  const def = ROLE_DEFINITIONS[r];
                  return (
                    <tr key={r}>
                      <td className="py-2 px-4">
                        <div className="font-semibold text-slate-900">{def.label}</div>
                        <div className="text-[10px] font-mono text-slate-500">{r}</div>
                      </td>
                      <td className="py-2 px-4 font-mono text-slate-700">
                        {def.globalScope ? 'GLOBAL' : 'BRANCH'}
                      </td>
                      <td className="py-2 px-4 font-mono text-slate-700">
                        {def.mfaRecommended ? 'Required' : 'Optional'}
                      </td>
                      <td className="py-2 px-4 text-[11px] font-mono text-slate-600">
                        {def.modules.join(' · ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: TESTS CATALOGUE MANAGEMENT */}
      {tab === 'tests' && (
        <div className="space-y-6">
          <form
            onSubmit={handleTestSubmit}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[#0284C7]" />
                <span>Add / Update Diagnostic Test</span>
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Changes reflect immediately in the Public Tests Catalogue, Online Booking, and Reception TRF Desk.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
              <input
                type="text"
                required
                value={tCode}
                onChange={(e) => setTCode(e.target.value.toUpperCase())}
                placeholder="Test Code (e.g. VITD-01)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={tName}
                onChange={(e) => setTName(e.target.value)}
                placeholder="Diagnostic Test Name"
                className="md:col-span-3 px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={tCategory}
                onChange={(e) => setTCategory(e.target.value)}
                placeholder="Category"
                className="px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <select
                value={tDeck}
                onChange={(e) => setTDeck(e.target.value as SpecialtyDeck)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
              >
                {ALL_DECKS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <input
                type="text"
                required
                value={tMethod}
                onChange={(e) => setTMethod(e.target.value)}
                placeholder="Method (e.g. CLIA)"
                className="md:col-span-2 px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={tSample}
                onChange={(e) => setTSample(e.target.value)}
                placeholder="Sample Type"
                className="px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={tContainer}
                onChange={(e) => setTContainer(e.target.value)}
                placeholder="Container"
                className="px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={tVolume}
                onChange={(e) => setTVolume(e.target.value)}
                placeholder="Volume (3 mL)"
                className="px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <select
                value={tRepeat}
                onChange={(e) => setTRepeat(e.target.value as SpecimenRepeatability)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="REPEATABLE">REPEATABLE</option>
                <option value="LIMITED_REPEAT">LIMITED_REPEAT</option>
                <option value="NON_REPEATABLE">NON_REPEATABLE (Biopsy/CSF)</option>
              </select>

              <input
                type="number"
                required
                min={1}
                max={720}
                value={tTat}
                onChange={(e) => setTTat(e.target.value)}
                placeholder="TAT (hrs)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />
              <input
                type="number"
                required
                min={0}
                value={tMrp}
                onChange={(e) => setTMrp(e.target.value)}
                placeholder="MRP (INR)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />
              <input
                type="number"
                required
                min={0}
                value={tOffer}
                onChange={(e) => setTOffer(e.target.value)}
                placeholder="Offer Price (INR)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />
              <select
                value={tLab}
                onChange={(e) => setTLab(e.target.value)}
                className="md:col-span-2 px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
              >
                {processingLabs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.branchCode} — {l.city}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-[#0284C7] rounded-md cursor-pointer"
              >
                Save Test
              </button>

              <input
                type="text"
                value={tInstructions}
                onChange={(e) => setTInstructions(e.target.value)}
                placeholder="Collection & handling instructions"
                className="md:col-span-4 px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tFasting}
                  onChange={(e) => setTFasting(e.target.checked)}
                />
                <span>Fasting Required</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tOutsourced}
                  onChange={(e) => setTOutsourced(e.target.checked)}
                />
                <span>Outsourced Assay</span>
              </label>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900">
                Master Tests Catalogue ({filteredTests.length})
              </div>
              <input
                type="text"
                value={testSearch}
                onChange={(e) => setTestSearch(e.target.value)}
                placeholder="Filter by code, name or category..."
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-md w-full sm:w-64"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4 font-semibold">Code</th>
                    <th className="py-2.5 px-4 font-semibold">Test &amp; Method</th>
                    <th className="py-2.5 px-4 font-semibold">Performing Lab</th>
                    <th className="py-2.5 px-4 font-semibold">MRP / Offer</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTests.map((t) => (
                    <tr key={t.testCode}>
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-900">{t.testCode}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{t.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {t.category} · {t.method} · {t.specimenRepeatability}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700">
                        {t.defaultPerformingLabId}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">
                        ₹{t.mrpInr} / <span className="font-bold text-[#0F766E]">₹{t.offerPriceInr}</span>
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusBadge status={t.active ? 'ACTIVE' : 'SUSPENDED'} />
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => loadTestForEdit(t)}
                          className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void upsertTestCatalogItem({ ...t, active: !t.active })}
                          className="text-[11px] font-semibold text-slate-600 hover:underline cursor-pointer"
                        >
                          {t.active ? 'Disable' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: HEALTH PACKAGES MANAGEMENT */}
      {tab === 'packages' && (
        <div className="space-y-6">
          <form
            onSubmit={handlePackageSubmit}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <PackagePlus className="w-4 h-4 text-[#0284C7]" />
                <span>Add / Update Preventive Health Package</span>
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Bundle multiple master tests into a preventive health package published on the Public Website.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
              <input
                type="text"
                required
                value={pId}
                onChange={(e) => setPId(e.target.value.toUpperCase())}
                placeholder="Package ID (PKG-SENIOR)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="Package Name"
                className="md:col-span-3 px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <input
                type="number"
                required
                min={0}
                value={pMrp}
                onChange={(e) => setPMrp(e.target.value)}
                placeholder="MRP (INR)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />
              <input
                type="number"
                required
                min={0}
                value={pOffer}
                onChange={(e) => setPOffer(e.target.value)}
                placeholder="Offer Price (INR)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />

              <input
                type="text"
                required
                value={pTagline}
                onChange={(e) => setPTagline(e.target.value)}
                placeholder="Short clinical description / tagline"
                className="md:col-span-3 px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={pIdealFor}
                onChange={(e) => setPIdealFor(e.target.value)}
                placeholder="Ideal for (age/profile)"
                className="md:col-span-2 px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pFasting}
                  onChange={(e) => setPFasting(e.target.checked)}
                />
                <span>Fasting Required</span>
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700">
                  Included Tests ({pTests.length} selected)
                </span>
                <button
                  type="button"
                  onClick={autoCalculatePackageMrp}
                  className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                >
                  Auto-sum MRP from selected tests
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {testCatalog.map((t) => {
                  const checked = pTests.includes(t.testCode);
                  return (
                    <label
                      key={t.testCode}
                      className={`inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded border cursor-pointer ${
                        checked
                          ? 'bg-sky-50 border-[#0284C7] text-slate-900 font-medium'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setPTests((prev) =>
                            e.target.checked
                              ? [...prev, t.testCode]
                              : prev.filter((code) => code !== t.testCode),
                          )
                        }
                      />
                      <span className="font-mono">{t.testCode}</span>
                      <span>(₹{t.mrpInr})</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap gap-1.5 items-center">
                <span className="text-[11px] font-semibold text-slate-700 mr-1">States:</span>
                {INDIAN_STATES.map((st) => {
                  const checked = pStates.includes(st);
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        setPStates((prev) =>
                          prev.includes(st) ? prev.filter((s) => s !== st) : [...prev, st],
                        )
                      }
                      className={`px-2 py-0.5 text-[10px] font-mono rounded border cursor-pointer ${
                        checked
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-[#0284C7] rounded-md cursor-pointer shrink-0"
              >
                Save Health Package
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {healthPackages.map((pkg) => (
              <div
                key={pkg.id}
                className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#0284C7]">{pkg.id}</span>
                    <StatusBadge status={pkg.active !== false ? 'ACTIVE' : 'SUSPENDED'} />
                  </div>
                  <div className="text-sm font-bold text-slate-900">{pkg.name}</div>
                  <p className="text-xs text-slate-600">{pkg.tagline}</p>
                  <div className="text-[11px] font-mono text-slate-700 pt-1">
                    Tests: {pkg.testCodes.join(', ')}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                  <div className="font-mono tabular-nums">
                    <span className="font-bold text-slate-900">₹{pkg.offerPriceInr}</span>
                    <span className="text-slate-400 line-through ml-1.5">₹{pkg.mrpInr}</span>
                  </div>
                  <div className="space-x-3">
                    <button
                      type="button"
                      onClick={() => loadPackageForEdit(pkg)}
                      className="font-semibold text-[#0284C7] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void upsertHealthPackage({ ...pkg, active: pkg.active === false })
                      }
                      className="font-semibold text-slate-600 hover:underline cursor-pointer"
                    >
                      {pkg.active !== false ? 'Disable' : 'Activate'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: BRANCHES & NABL SCOPE */}
      {tab === 'branches' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateBranch}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
          >
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#0284C7]" />
              <span>Provision Branch / Processing Laboratory</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
              <input
                type="text"
                required
                value={bCode}
                onChange={(e) => setBCode(e.target.value)}
                placeholder="Code (ALP-HYD-CC1)"
                className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-md"
              />
              <input
                type="text"
                required
                value={bName}
                onChange={(e) => setBName(e.target.value)}
                placeholder="Centre / Lab Legal Name"
                className="md:col-span-2 px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <select
                value={bType}
                onChange={(e) =>
                  setBType(e.target.value as 'COLLECTION_CENTRE' | 'REGIONAL_LAB' | 'FRANCHISE_CENTRE')
                }
                className="px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="COLLECTION_CENTRE">Collection Centre</option>
                <option value="FRANCHISE_CENTRE">Franchise Centre</option>
                <option value="REGIONAL_LAB">Regional Processing Lab</option>
              </select>
              <input
                type="text"
                required
                value={bCity}
                onChange={(e) => setBCity(e.target.value)}
                placeholder="City"
                className="px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={bState}
                  onChange={(e) => setBState(e.target.value)}
                  placeholder="State"
                  className="w-16 px-2 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
                <input
                  type="text"
                  required
                  value={bPin}
                  onChange={(e) => setBPin(e.target.value)}
                  placeholder="Pincode"
                  className="w-24 px-2 py-2 text-xs font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
            >
              Provision Network Location
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-sm font-bold text-slate-900">
                  Test-Specific NABL Scope Control
                </h3>
              </div>
              <select
                value={selectedScopeLab?.id || ''}
                onChange={(e) => setSelectedScopeLabId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                {processingLabs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.branchCode} — {l.city} {l.nablCertNo ? `(${l.nablCertNo})` : '(Non-NABL)'}
                  </option>
                ))}
              </select>
            </div>
            {selectedScopeLab && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                {testCatalog.map((t) => {
                  const active = accreditedScopes.some(
                    (s) =>
                      s.branchId === selectedScopeLab.id &&
                      s.testCode === t.testCode &&
                      s.active,
                  );
                  return (
                    <div
                      key={t.testCode}
                      className="flex items-center justify-between border border-slate-200 rounded px-3 py-2"
                    >
                      <div>
                        <span className="font-mono font-bold text-slate-900">{t.testCode}</span>{' '}
                        <span className="text-slate-600">— {t.name.slice(0, 42)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void toggleAccreditedScope(
                            selectedScopeLab.id,
                            t.testCode,
                            !active,
                            selectedScopeLab.nablCertNo || 'PENDING-CERT',
                          )
                        }
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                          active
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {active ? 'NABL Active' : 'Outside Scope'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4 font-semibold">Code</th>
                  <th className="py-2.5 px-4 font-semibold">Facility Name</th>
                  <th className="py-2.5 px-4 font-semibold">Type</th>
                  <th className="py-2.5 px-4 font-semibold">Location</th>
                  <th className="py-2.5 px-4 font-semibold">NABL Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {branches.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 px-4 font-mono font-bold">{b.branchCode}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{b.name}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{b.branchType}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {b.city}, {b.stateCode} ({b.pincode})
                    </td>
                    <td className="py-2.5 px-4">
                      {b.isNablAccredited ? (
                        <span className="text-[#0F766E] font-semibold">● {b.nablCertNo}</span>
                      ) : (
                        <span className="text-slate-500">○ Non-NABL</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
