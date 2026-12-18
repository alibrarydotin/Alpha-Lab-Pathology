import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { ROLE_DEFINITIONS } from '../lib/permissions';
import { inviteKeyFromEmail } from '../lib/validation';
import {
  ACCREDITED_SCOPES,
  DEMO_AUDIT_LOGS,
  DEMO_CRITICAL_ALERTS,
  DEMO_DOCTORS,
  DEMO_FRANCHISES,
  DEMO_INVOICES,
  DEMO_RESULTS,
  DEMO_SPECIMENS,
  DEMO_TRFS,
  DEMO_QMS_RECORDS,
  HEALTH_PACKAGES,
  NETWORK_BRANCHES,
  TEST_CATALOG,
} from '../data/networkCatalog';
import type {
  AccreditedScope,
  AuditLogEntry,
  Branch,
  CriticalAlert,
  DoctorProfile,
  FranchiseRecord,
  HealthPackage,
  Invoice,
  LabResult,
  QmsRecord,
  RoleInvite,
  Specimen,
  TestCatalogItem,
  TrfOrder,
  UserAccount,
  UserRole,
} from '../types/domain';

interface AppStateContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  currentUser: UserAccount | null;
  activeBranchId: string;
  setActiveBranchId: (branchId: string) => void;
  demoMode: boolean;
  enterDemoRole: (role: UserRole, branchId?: string) => void;
  signInGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  verifyMfaSession: () => void;
  mfaSessionVerified: boolean;

  branches: Branch[];
  accreditedScopes: AccreditedScope[];
  testCatalog: TestCatalogItem[];
  healthPackages: HealthPackage[];
  userAccounts: UserAccount[];
  roleInvites: RoleInvite[];
  trfs: TrfOrder[];
  specimens: Specimen[];
  results: LabResult[];
  invoices: Invoice[];
  criticalAlerts: CriticalAlert[];
  franchises: FranchiseRecord[];
  doctors: DoctorProfile[];
  qmsRecords: QmsRecord[];
  auditLogs: AuditLogEntry[];

  createTrfOrder: (order: TrfOrder, newSpecimens: Specimen[], newInvoice: Invoice) => Promise<void>;
  updateSpecimen: (specimen: Specimen, auditSummary: string) => Promise<void>;
  upsertLabResult: (result: LabResult, auditAction: string, auditSummary: string) => Promise<void>;
  updateInvoice: (invoice: Invoice, auditSummary: string) => Promise<void>;
  acknowledgeCriticalAlert: (alertId: string) => Promise<void>;
  addQmsRecord: (record: QmsRecord) => Promise<void>;
  updateFranchiseRecord: (record: FranchiseRecord) => Promise<void>;
  submitPublicEnquiry: (payload: {
    enquiryType: 'HOME_COLLECTION' | 'CORPORATE_CHECKUP' | 'HEALTH_CAMP' | 'DOCTOR_REG' | 'CONTACT' | 'FEEDBACK';
    name: string;
    phone: string;
    city: string;
    notes: string;
  }) => Promise<string>;
  submitFranchiseEnquiry: (payload: {
    applicantName: string;
    city: string;
    stateCode: string;
    phone: string;
    email: string;
  }) => Promise<string>;
  addBranch: (branch: Branch) => Promise<void>;
  toggleAccreditedScope: (branchId: string, testCode: string, active: boolean, certNo: string) => Promise<void>;
  upsertTestCatalogItem: (item: TestCatalogItem) => Promise<void>;
  upsertHealthPackage: (pkg: HealthPackage) => Promise<void>;
  createRoleInvite: (payload: {
    email: string;
    displayName: string;
    role: UserRole;
    primaryBranchId: string;
    assignedBranchIds: string[];
    mfaRequired: boolean;
    councilRegNo?: string;
  }) => Promise<RoleInvite>;
  revokeRoleInvite: (inviteId: string) => Promise<void>;
  updateUserAccountRole: (
    uid: string,
    updates: Pick<UserAccount, 'role' | 'primaryBranchId' | 'assignedBranchIds' | 'status' | 'mfaRequired' | 'councilRegNo'>,
  ) => Promise<void>;
  recordAuditEvent: (entry: Omit<AuditLogEntry, 'id' | 'timestamp'>) => Promise<void>;
}

const DEMO_USERS: UserAccount[] = [
  {
    uid: 'USR-SUPER-01',
    displayName: 'Network Super Admin',
    email: 'alibrary.in@gmail.com',
    role: 'SUPER_ADMIN',
    primaryBranchId: 'LAB-DEL-01',
    assignedBranchIds: ['LAB-DEL-01', 'LAB-MUM-01', 'LAB-BLR-01', 'CC-JAI-01', 'FR-PUN-01', 'REF-OUT-01'],
    mfaRequired: true,
    mfaEnrolled: true,
    status: 'ACTIVE',
  },
  {
    uid: 'USR-CENTRAL-01',
    displayName: 'Central Operations Admin',
    email: 'central.admin@alphalabpathology.in',
    role: 'CENTRAL_ADMIN',
    primaryBranchId: 'LAB-DEL-01',
    assignedBranchIds: ['LAB-DEL-01', 'LAB-MUM-01', 'LAB-BLR-01', 'CC-JAI-01', 'FR-PUN-01'],
    mfaRequired: true,
    mfaEnrolled: true,
    status: 'ACTIVE',
  },
  {
    uid: 'USR-PATH-01',
    displayName: 'Dr. Arvind Narayanan',
    email: 'dr.arvind@alphalabpathology.in',
    role: 'PATHOLOGIST',
    primaryBranchId: 'LAB-DEL-01',
    assignedBranchIds: ['LAB-DEL-01'],
    mfaRequired: true,
    mfaEnrolled: true,
    councilRegNo: 'DMC-41892',
    status: 'ACTIVE',
  },
  {
    uid: 'USR-QM-01',
    displayName: 'Quality Manager (ISO 15189)',
    email: 'qms@alphalabpathology.in',
    role: 'QUALITY_MANAGER',
    primaryBranchId: 'LAB-DEL-01',
    assignedBranchIds: ['LAB-DEL-01', 'LAB-MUM-01', 'LAB-BLR-01'],
    mfaRequired: true,
    mfaEnrolled: true,
    status: 'ACTIVE',
  },
  {
    uid: 'USR-ACC-01',
    displayName: 'Accounts & Reconciliation Lead',
    email: 'accounts@alphalabpathology.in',
    role: 'ACCOUNTS',
    primaryBranchId: 'LAB-DEL-01',
    assignedBranchIds: ['LAB-DEL-01', 'LAB-MUM-01', 'CC-JAI-01', 'FR-PUN-01'],
    mfaRequired: true,
    mfaEnrolled: true,
    status: 'ACTIVE',
  },
];

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [activeBranchId, setActiveBranchId] = useState<string>('LAB-DEL-01');
  const [mfaSessionVerified, setMfaSessionVerified] = useState(false);

  const [branches, setBranches] = useState<Branch[]>(NETWORK_BRANCHES);
  const [accreditedScopes, setAccreditedScopes] = useState<AccreditedScope[]>(ACCREDITED_SCOPES);
  const [testCatalog, setTestCatalog] = useState<TestCatalogItem[]>(TEST_CATALOG);
  const [healthPackages, setHealthPackages] = useState<HealthPackage[]>(
    HEALTH_PACKAGES.map((p) => ({ ...p, active: p.active ?? true })),
  );
  const [userAccounts, setUserAccounts] = useState<UserAccount[]>(DEMO_USERS);
  const [roleInvites, setRoleInvites] = useState<RoleInvite[]>([]);
  const [trfs, setTrfs] = useState<TrfOrder[]>(DEMO_TRFS);
  const [specimens, setSpecimens] = useState<Specimen[]>(DEMO_SPECIMENS);
  const [results, setResults] = useState<LabResult[]>(DEMO_RESULTS);
  const [invoices, setInvoices] = useState<Invoice[]>(DEMO_INVOICES);
  const [criticalAlerts, setCriticalAlerts] = useState<CriticalAlert[]>(DEMO_CRITICAL_ALERTS);
  const [franchises, setFranchises] = useState<FranchiseRecord[]>(DEMO_FRANCHISES);
  const [doctors] = useState<DoctorProfile[]>(DEMO_DOCTORS);
  const [qmsRecords, setQmsRecords] = useState<QmsRecord[]>(DEMO_QMS_RECORDS);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(DEMO_AUDIT_LOGS);

  // Hydrate public catalog items if present in Firestore
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [tSnap, pSnap] = await Promise.all([
          getDocs(query(collection(db, 'testCatalog'), where('active', '==', true), limit(100))),
          getDocs(query(collection(db, 'healthPackages'), where('active', '==', true), limit(50))),
        ]);
        if (!active) return;
        if (!tSnap.empty) {
          setTestCatalog((prev) => {
            const byCode = new Map(prev.map((t) => [t.testCode, t]));
            for (const d of tSnap.docs) {
              const raw = d.data() as Omit<TestCatalogItem, 'parameters' | 'volumeRequired' | 'fastingRequired' | 'collectionInstructions'>;
              const existing = byCode.get(raw.testCode);
              byCode.set(raw.testCode, {
                ...raw,
                volumeRequired: existing?.volumeRequired || '3 mL',
                fastingRequired: existing?.fastingRequired ?? false,
                collectionInstructions: existing?.collectionInstructions || 'Standard aseptic collection protocol.',
                parameters: existing?.parameters || [
                  { code: 'RESULT', label: raw.name, unit: 'See Report', refRange: 'Method-specific' },
                ],
              });
            }
            return Array.from(byCode.values());
          });
        }
        if (!pSnap.empty) {
          setHealthPackages((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            for (const d of pSnap.docs) {
              const raw = d.data() as HealthPackage;
              byId.set(raw.id, raw);
            }
            return Array.from(byId.values());
          });
        }
      } catch {
        // Fallback to local master catalog when offline or before rules/seed exist
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Hydrate authenticated Firebase user profile cleanly (with RoleInvite lookup)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        if (!demoMode) {
          setCurrentUser(null);
          setMfaSessionVerified(false);
        }
        setAuthReady(true);
        return;
      }

      setDemoMode(false);
      try {
        const userRef = doc(db, 'users', fbUser.uid);
        const snap = await getDoc(userRef);
        let resolvedUser: UserAccount;

        if (snap.exists()) {
          const data = snap.data() as UserAccount;
          resolvedUser = {
            ...data,
            email: fbUser.email || data.email,
          };
          setCurrentUser(resolvedUser);
          setActiveBranchId(resolvedUser.primaryBranchId || 'LAB-DEL-01');
        } else {
          const isRootAdmin =
            fbUser.email === 'alibrary.in@gmail.com' && fbUser.emailVerified;

          let invitedProfile: RoleInvite | null = null;
          let inviteKey = '';
          if (!isRootAdmin && fbUser.email && fbUser.emailVerified) {
            inviteKey = inviteKeyFromEmail(fbUser.email);
            try {
              const invSnap = await getDoc(doc(db, 'roleInvites', inviteKey));
              if (invSnap.exists()) {
                const candidate = invSnap.data() as RoleInvite;
                if (candidate.status === 'PENDING' && candidate.email === fbUser.email.toLowerCase()) {
                  invitedProfile = { ...candidate, id: invSnap.id };
                }
              }
            } catch {
              // No invite accessible
            }
          }

          resolvedUser = isRootAdmin
            ? {
                uid: fbUser.uid,
                displayName: fbUser.displayName || 'Super Admin',
                email: fbUser.email || undefined,
                role: 'SUPER_ADMIN',
                primaryBranchId: 'LAB-DEL-01',
                assignedBranchIds: ['LAB-DEL-01', 'LAB-MUM-01', 'LAB-BLR-01', 'CC-JAI-01', 'FR-PUN-01', 'REF-OUT-01'],
                mfaRequired: true,
                mfaEnrolled: true,
                status: 'ACTIVE',
              }
            : invitedProfile
              ? {
                  uid: fbUser.uid,
                  displayName: fbUser.displayName || invitedProfile.displayName,
                  email: fbUser.email || invitedProfile.email,
                  role: invitedProfile.role,
                  primaryBranchId: invitedProfile.primaryBranchId,
                  assignedBranchIds: invitedProfile.assignedBranchIds,
                  mfaRequired: invitedProfile.mfaRequired,
                  mfaEnrolled: true,
                  councilRegNo: invitedProfile.councilRegNo,
                  status: 'ACTIVE',
                }
              : {
                  uid: fbUser.uid,
                  displayName: fbUser.displayName || 'Portal User',
                  email: fbUser.email || undefined,
                  role: 'PATIENT',
                  primaryBranchId: 'LAB-DEL-01',
                  assignedBranchIds: [],
                  mfaRequired: false,
                  mfaEnrolled: true,
                  status: 'ACTIVE',
                };

          const writePayload: Record<string, unknown> = {
            uid: resolvedUser.uid,
            displayName: resolvedUser.displayName.slice(0, 100),
            role: resolvedUser.role,
            primaryBranchId: resolvedUser.primaryBranchId,
            assignedBranchIds: resolvedUser.assignedBranchIds.slice(0, 25),
            mfaRequired: resolvedUser.mfaRequired,
            mfaEnrolled: resolvedUser.mfaEnrolled,
            status: resolvedUser.status,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (resolvedUser.councilRegNo) {
            writePayload.councilRegNo = resolvedUser.councilRegNo.slice(0, 48);
          }

          await setDoc(userRef, writePayload);

          if (invitedProfile && inviteKey) {
            try {
              await updateDoc(doc(db, 'roleInvites', inviteKey), {
                status: 'ACCEPTED',
                updatedAt: serverTimestamp(),
              });
            } catch {
              // Best effort marking invite accepted
            }
          }

          setCurrentUser(resolvedUser);
          setActiveBranchId(resolvedUser.primaryBranchId);
        }

        // Load active branches if present in Firestore
        const bSnap = await getDocs(
          query(collection(db, 'branches'), where('status', '==', 'ACTIVE'), limit(25)),
        );
        if (!bSnap.empty) {
          const fetchedBranches = bSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Branch, 'id'>),
          }));
          setBranches((prev) => {
            const byId = new Map(prev.map((b) => [b.id, b]));
            for (const fb of fetchedBranches) {
              byId.set(fb.id, fb);
            }
            return Array.from(byId.values());
          });
        }

        // Admin/HR hydrate user accounts & role invites
        if (
          resolvedUser.role === 'SUPER_ADMIN' ||
          resolvedUser.role === 'CENTRAL_ADMIN' ||
          resolvedUser.role === 'HR'
        ) {
          try {
            const uSnap = await getDocs(query(collection(db, 'users'), limit(100)));
            if (!uSnap.empty) {
              const fetchedUsers = uSnap.docs.map((d) => d.data() as UserAccount);
              setUserAccounts(fetchedUsers);
            }
          } catch {
            // Keep fallback roster
          }
          if (resolvedUser.role !== 'HR') {
            try {
              const iSnap = await getDocs(query(collection(db, 'roleInvites'), limit(100)));
              if (!iSnap.empty) {
                const fetchedInvites = iSnap.docs.map((d) => ({
                  ...(d.data() as Omit<RoleInvite, 'id'>),
                  id: d.id,
                }));
                setRoleInvites(fetchedInvites);
              }
            } catch {
              // Keep empty list if none
            }
          }
        }
      } catch (err) {
        console.warn('Profile hydration fallback active:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [demoMode]);

  const signInGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const logout = useCallback(async () => {
    setDemoMode(false);
    setCurrentUser(null);
    setMfaSessionVerified(false);
    if (auth.currentUser) {
      await signOut(auth);
    }
  }, []);

  const enterDemoRole = useCallback((role: UserRole, branchId?: string) => {
    const def = ROLE_DEFINITIONS[role];
    const targetBranch =
      branchId ||
      (role === 'COLLECTION_CENTRE'
        ? 'CC-JAI-01'
        : role === 'FRANCHISE_OWNER'
          ? 'FR-PUN-01'
          : role === 'CONSULTING_PATHOLOGIST'
            ? 'LAB-BLR-01'
            : 'LAB-DEL-01');

    setDemoMode(true);
    setMfaSessionVerified(!def.mfaRecommended);
    setActiveBranchId(targetBranch);
    setCurrentUser({
      uid: `DEMO-${role}`,
      displayName: `Demo ${def.label}`,
      role,
      primaryBranchId: targetBranch,
      assignedBranchIds: def.globalScope
        ? ['LAB-DEL-01', 'LAB-MUM-01', 'LAB-BLR-01', 'CC-JAI-01', 'FR-PUN-01', 'REF-OUT-01']
        : [targetBranch],
      mfaRequired: def.mfaRecommended,
      mfaEnrolled: true,
      councilRegNo:
        role === 'PATHOLOGIST'
          ? 'DMC-41892'
          : role === 'CONSULTING_PATHOLOGIST'
            ? 'KMC-77410'
            : undefined,
      status: 'ACTIVE',
    });
  }, []);

  const verifyMfaSession = useCallback(() => {
    setMfaSessionVerified(true);
  }, []);

  const recordAuditEvent = useCallback(
    async (entry: Omit<AuditLogEntry, 'id' | 'timestamp'>) => {
      const full: AuditLogEntry = {
        ...entry,
        id: `AUD-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
      };
      setAuditLogs((prev) => [full, ...prev]);

      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          await addDoc(collection(db, 'auditLogs'), {
            actorUid: auth.currentUser.uid,
            actorRole: entry.actorRole,
            branchId: entry.branchId,
            entityType: entry.entityType,
            entityId: entry.entityId,
            action: entry.action,
            summary: entry.summary.slice(0, 500),
            timestamp: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'auditLogs');
        }
      }
    },
    [demoMode],
  );

  const createTrfOrder = useCallback(
    async (order: TrfOrder, newSpecimens: Specimen[], newInvoice: Invoice) => {
      setTrfs((prev) => [order, ...prev]);
      setSpecimens((prev) => [...newSpecimens, ...prev]);
      setInvoices((prev) => [newInvoice, ...prev]);

      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          await setDoc(doc(db, 'trfs', order.id), {
            orderNumber: order.orderNumber,
            branchId: order.branchId,
            patientUid: auth.currentUser.uid,
            patientName: order.patientName.slice(0, 120),
            patientAge: order.patientAge,
            patientGender: order.patientGender,
            clinicalHistory: order.clinicalHistory.slice(0, 1000),
            testCodes: order.testCodes.slice(0, 30),
            collectionMode: order.collectionMode,
            status: order.status,
            billingStatus: order.billingStatus,
            netPayableInr: order.netPayableInr,
            paidAmountInr: order.paidAmountInr,
            dpdpConsentAccepted: true,
            createdByUid: auth.currentUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          const canCreateStaffRecords =
            currentUser?.role &&
            ['SUPER_ADMIN', 'CENTRAL_ADMIN', 'RECEPTION', 'COLLECTION_CENTRE', 'PHLEBOTOMIST', 'SAMPLE_ACCESSION'].includes(
              currentUser.role,
            );
          if (canCreateStaffRecords) {
            for (const sp of newSpecimens) {
              await setDoc(doc(db, 'specimens', sp.id), {
                trfId: order.id,
                barcodeValue: sp.barcodeValue.slice(0, 48),
                branchId: sp.branchId,
                destinationLabId: sp.destinationLabId,
                sampleType: sp.sampleType.slice(0, 80),
                repeatability: sp.repeatability,
                status: sp.status,
                repeatBlocked: sp.repeatBlocked,
                createdByUid: auth.currentUser.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          }
          const canCreateInvoice =
            currentUser?.role &&
            ['SUPER_ADMIN', 'CENTRAL_ADMIN', 'RECEPTION', 'COLLECTION_CENTRE', 'ACCOUNTS'].includes(
              currentUser.role,
            );
          if (canCreateInvoice) {
            await setDoc(doc(db, 'invoices', newInvoice.id), {
              trfId: order.id,
              branchId: newInvoice.branchId,
              grossMrpInr: newInvoice.grossMrpInr,
              discountInr: newInvoice.discountInr,
              netPayableInr: newInvoice.netPayableInr,
              paidInr: newInvoice.paidInr,
              paymentMode: newInvoice.paymentMode,
              settlementStatus: newInvoice.settlementStatus,
              gatewayVerified: false,
              emergencyOverride: newInvoice.emergencyOverride,
              createdByUid: auth.currentUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `trfs/${order.id}`);
        }
      }

      await recordAuditEvent({
        actorName: currentUser?.displayName || 'System',
        actorRole: currentUser?.role || 'RECEPTION',
        branchId: order.branchId,
        entityType: 'TrfOrder',
        entityId: order.orderNumber,
        action: 'TRF_REGISTERED',
        summary: `Registered ${order.testCodes.join(', ')} (${order.collectionMode}); DPDP consent accepted.`,
      });
    },
    [currentUser, demoMode, recordAuditEvent],
  );

  const updateSpecimen = useCallback(
    async (specimen: Specimen, auditSummary: string) => {
      setSpecimens((prev) => prev.map((s) => (s.id === specimen.id ? specimen : s)));
      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          const patch: Record<string, unknown> = {
            status: specimen.status,
            repeatBlocked: specimen.repeatBlocked,
            destinationLabId: specimen.destinationLabId,
            updatedAt: serverTimestamp(),
          };
          if (specimen.rejectionReason) {
            patch.rejectionReason = specimen.rejectionReason.slice(0, 240);
          }
          await updateDoc(doc(db, 'specimens', specimen.id), patch);
        } catch (err) {
          console.warn('Specimen sync skipped (demo/unseeded doc):', err);
        }
      }
      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Staff',
        actorRole: currentUser?.role || 'SAMPLE_ACCESSION',
        branchId: specimen.branchId,
        entityType: 'Specimen',
        entityId: specimen.barcodeValue,
        action: `SPECIMEN_${specimen.status}`,
        summary: auditSummary,
      });
    },
    [currentUser, demoMode, recordAuditEvent],
  );

  const upsertLabResult = useCallback(
    async (result: LabResult, auditAction: string, auditSummary: string) => {
      setResults((prev) => {
        const exists = prev.some((r) => r.id === result.id);
        return exists ? prev.map((r) => (r.id === result.id ? result : r)) : [result, ...prev];
      });

      if (result.criticalFlag !== 'NONE') {
        const param = result.parameters.find((p) => p.flag === 'CRITICAL') || result.parameters[0];
        setCriticalAlerts((prev) => {
          if (prev.some((a) => a.resultId === result.id)) return prev;
          return [
            {
              id: `CA-${Date.now()}`,
              resultId: result.id,
              trfId: result.trfId,
              orderNumber: result.orderNumber,
              branchId: result.branchId,
              patientName: trfs.find((t) => t.id === result.trfId)?.patientName || 'Patient',
              testName: result.testName,
              parameter: param?.label || 'Critical Finding',
              observedValue: param ? `${param.value} ${param.unit}` : result.summaryImpression,
              notifiedTo: trfs.find((t) => t.id === result.trfId)?.doctorName || 'Ordering Physician',
              acknowledged: false,
              bypassBillingHold: true,
            },
            ...prev,
          ];
        });
      }

      if (result.status === 'VERIFIED' || result.status === 'AMENDED') {
        setTrfs((prev) =>
          prev.map((t) => (t.id === result.trfId ? { ...t, status: 'VERIFIED' } : t)),
        );
      }

      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          const docRef = doc(db, 'labResults', result.id);
          const existingSnap = await getDoc(docRef);
          if (existingSnap.exists()) {
            const patch: Record<string, unknown> = {
              summaryImpression: result.summaryImpression.slice(0, 2000),
              criticalFlag: result.criticalFlag,
              status: result.status,
              version: result.version,
              updatedAt: serverTimestamp(),
            };
            if (currentUser?.role === 'PATHOLOGIST' || currentUser?.role === 'CONSULTING_PATHOLOGIST') {
              patch.verifiedByPathologistUid = auth.currentUser.uid;
            }
            await updateDoc(docRef, patch);
          } else if (result.status === 'DRAFT' || result.status === 'TECH_SUBMITTED') {
            await setDoc(docRef, {
              trfId: result.trfId,
              specimenId: result.specimenId,
              branchId: result.branchId,
              performingLabId: result.performingLabId,
              performingLabName: result.performingLabName.slice(0, 160),
              performingLabAddress: result.performingLabAddress.slice(0, 260),
              isNablAccreditedForTest: result.isNablAccreditedForTest,
              testCode: result.testCode.slice(0, 32),
              specialtyDeck: result.specialtyDeck.slice(0, 48),
              summaryImpression: result.summaryImpression.slice(0, 2000),
              criticalFlag: result.criticalFlag,
              status: result.status,
              techUid: auth.currentUser.uid,
              version: result.version,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          console.warn('Lab result sync skipped (demo/unseeded doc):', err);
        }
      }

      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Clinician',
        actorRole: currentUser?.role || 'PATHOLOGIST',
        branchId: result.performingLabId,
        entityType: 'LabResult',
        entityId: result.id,
        action: auditAction,
        summary: auditSummary,
      });
    },
    [currentUser, demoMode, recordAuditEvent, trfs],
  );

  const updateInvoice = useCallback(
    async (invoice: Invoice, auditSummary: string) => {
      setInvoices((prev) => prev.map((inv) => (inv.id === invoice.id ? invoice : inv)));
      setTrfs((prev) =>
        prev.map((t) =>
          t.id === invoice.trfId
            ? {
                ...t,
                paidAmountInr: invoice.paidInr,
                billingStatus: invoice.emergencyOverride
                  ? 'EMERGENCY_OVERRIDE'
                  : invoice.settlementStatus === 'PAID'
                    ? 'PAID'
                    : invoice.settlementStatus === 'PARTIAL'
                      ? 'PARTIAL'
                      : 'UNPAID',
              }
            : t,
        ),
      );
      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          await updateDoc(doc(db, 'invoices', invoice.id), {
            paidInr: invoice.paidInr,
            paymentMode: invoice.paymentMode,
            settlementStatus: invoice.settlementStatus,
            gatewayVerified: invoice.gatewayVerified,
            emergencyOverride: invoice.emergencyOverride,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          console.warn('Invoice sync skipped (demo/unseeded doc):', err);
        }
      }
      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Accounts',
        actorRole: currentUser?.role || 'ACCOUNTS',
        branchId: invoice.branchId,
        entityType: 'Invoice',
        entityId: invoice.invoiceNumber,
        action: 'BILLING_UPDATED',
        summary: auditSummary,
      });
    },
    [currentUser, demoMode, recordAuditEvent],
  );

  const acknowledgeCriticalAlert = useCallback(
    async (alertId: string) => {
      const target = criticalAlerts.find((a) => a.id === alertId);
      setCriticalAlerts((prev) =>
        prev.map((a) =>
          a.id === alertId
            ? {
                ...a,
                acknowledged: true,
                acknowledgedBy: currentUser?.displayName || 'Pathologist',
                acknowledgedAt: new Date().toISOString().slice(11, 19) + ' UTC',
              }
            : a,
        ),
      );
      if (target) {
        await recordAuditEvent({
          actorName: currentUser?.displayName || 'Pathologist',
          actorRole: currentUser?.role || 'PATHOLOGIST',
          branchId: target.branchId,
          entityType: 'CriticalAlert',
          entityId: alertId,
          action: 'CRITICAL_ALERT_ACKNOWLEDGED',
          summary: `Critical finding communicated to ${target.notifiedTo} for ${target.orderNumber}.`,
        });
      }
    },
    [criticalAlerts, currentUser, recordAuditEvent],
  );

  const addQmsRecord = useCallback(
    async (record: QmsRecord) => {
      setQmsRecords((prev) => [record, ...prev]);
      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          await setDoc(doc(db, 'qmsRecords', record.id), {
            recordType: record.recordType,
            branchId: record.branchId,
            title: record.title.slice(0, 180),
            status: record.status,
            dueDate: record.dueDate.slice(0, 32),
            details: record.details.slice(0, 1500),
            createdByUid: auth.currentUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `qmsRecords/${record.id}`);
        }
      }
      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Quality Manager',
        actorRole: currentUser?.role || 'QUALITY_MANAGER',
        branchId: record.branchId,
        entityType: 'QmsRecord',
        entityId: record.code,
        action: `QMS_${record.recordType}_LOGGED`,
        summary: `${record.title} [${record.status}]`,
      });
    },
    [currentUser, demoMode, recordAuditEvent],
  );

  const updateFranchiseRecord = useCallback(
    async (record: FranchiseRecord) => {
      setFranchises((prev) => {
        const exists = prev.some((f) => f.id === record.id);
        return exists ? prev.map((f) => (f.id === record.id ? record : f)) : [record, ...prev];
      });
      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          const patch: Record<string, unknown> = {
            applicantName: record.applicantName.slice(0, 120),
            city: record.city.slice(0, 80),
            stateCode: record.stateCode.slice(0, 10),
            phone: record.phone.slice(0, 24),
            email: record.email.slice(0, 140),
            status: record.status,
            updatedAt: serverTimestamp(),
          };
          if (record.allocatedBranchCode) {
            patch.allocatedBranchCode = record.allocatedBranchCode.slice(0, 24);
          }
          await updateDoc(doc(db, 'franchiseApplications', record.id), patch);
        } catch (err) {
          console.warn('Franchise sync skipped (demo/unseeded doc):', err);
        }
      }
      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Admin',
        actorRole: currentUser?.role || 'CENTRAL_ADMIN',
        branchId: 'LAB-DEL-01',
        entityType: 'FranchiseApplication',
        entityId: record.id,
        action: `FRANCHISE_STATUS_${record.status}`,
        summary: `${record.applicantName} (${record.city}, ${record.stateCode}) -> ${record.status}`,
      });
    },
    [currentUser, demoMode, recordAuditEvent],
  );

  const submitPublicEnquiry = useCallback(
    async (payload: {
      enquiryType: 'HOME_COLLECTION' | 'CORPORATE_CHECKUP' | 'HEALTH_CAMP' | 'DOCTOR_REG' | 'CONTACT' | 'FEEDBACK';
      name: string;
      phone: string;
      city: string;
      notes: string;
    }): Promise<string> => {
      const refId = `ENQ-${Date.now().toString().slice(-6)}`;
      try {
        await setDoc(doc(db, 'publicEnquiries', refId), {
          enquiryType: payload.enquiryType,
          name: payload.name.slice(0, 120),
          phone: payload.phone.slice(0, 24),
          city: payload.city.slice(0, 80),
          notes: payload.notes.slice(0, 1000),
          status: 'NEW',
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `publicEnquiries/${refId}`);
      }
      return refId;
    },
    [],
  );

  const submitFranchiseEnquiry = useCallback(
    async (payload: {
      applicantName: string;
      city: string;
      stateCode: string;
      phone: string;
      email: string;
    }): Promise<string> => {
      const appId = `FR-${Date.now().toString().slice(-6)}`;
      try {
        await setDoc(doc(db, 'franchiseApplications', appId), {
          applicantName: payload.applicantName.slice(0, 120),
          city: payload.city.slice(0, 80),
          stateCode: payload.stateCode.slice(0, 10),
          phone: payload.phone.slice(0, 24),
          email: payload.email.slice(0, 140),
          status: 'ENQUIRY',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `franchiseApplications/${appId}`);
      }

      setFranchises((prev) => [
        {
          id: appId,
          applicantName: payload.applicantName,
          city: payload.city,
          stateCode: payload.stateCode,
          phone: payload.phone,
          email: payload.email,
          status: 'ENQUIRY',
          complianceVerified: false,
        },
        ...prev,
      ]);

      return appId;
    },
    [],
  );

  const addBranch = useCallback(
    async (branch: Branch) => {
      setBranches((prev) => [...prev, branch]);
      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          const payload: Record<string, unknown> = {
            branchCode: branch.branchCode.slice(0, 24),
            name: branch.name.slice(0, 140),
            branchType: branch.branchType,
            stateCode: branch.stateCode.slice(0, 10),
            city: branch.city.slice(0, 80),
            address: branch.address.slice(0, 260),
            pincode: branch.pincode,
            phone: branch.phone.slice(0, 24),
            lat: branch.lat,
            lng: branch.lng,
            isProcessingLab: branch.isProcessingLab,
            isNablAccredited: branch.isNablAccredited,
            status: branch.status,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (branch.nablCertNo) payload.nablCertNo = branch.nablCertNo.slice(0, 48);
          await setDoc(doc(db, 'branches', branch.id), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `branches/${branch.id}`);
        }
      }
      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Admin',
        actorRole: currentUser?.role || 'SUPER_ADMIN',
        branchId: branch.id,
        entityType: 'Branch',
        entityId: branch.branchCode,
        action: 'BRANCH_CREATED',
        summary: `Added ${branch.branchType} ${branch.name} (${branch.city}, ${branch.stateCode}).`,
      });
    },
    [currentUser, demoMode, recordAuditEvent],
  );

  const toggleAccreditedScope = useCallback(
    async (branchId: string, testCode: string, active: boolean, certNo: string) => {
      const methodName = testCatalog.find((t) => t.testCode === testCode)?.method || 'Standard Method';
      setAccreditedScopes((prev) => {
        const idx = prev.findIndex((s) => s.branchId === branchId && s.testCode === testCode);
        if (idx >= 0) {
          return prev.map((s, i) => (i === idx ? { ...s, active, nablCertNo: certNo } : s));
        }
        return [
          ...prev,
          {
            branchId,
            testCode,
            nablCertNo: certNo,
            discipline: 'Clinical Diagnostics',
            methodName,
            validFrom: '2026-01-01',
            validUntil: '2027-12-31',
            verifiedByUid: currentUser?.uid || 'COMPLIANCE',
            active,
          },
        ];
      });
      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          await setDoc(doc(db, 'branches', branchId, 'accreditedScopes', testCode), {
            branchId,
            testCode,
            nablCertNo: certNo.slice(0, 48),
            discipline: 'Clinical Diagnostics',
            methodName: methodName.slice(0, 140),
            validUntil: '2027-12-31',
            verifiedByUid: auth.currentUser.uid,
            active,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `branches/${branchId}/accreditedScopes/${testCode}`);
        }
      }
      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Quality Manager',
        actorRole: currentUser?.role || 'QUALITY_MANAGER',
        branchId,
        entityType: 'AccreditedScope',
        entityId: `${branchId}:${testCode}`,
        action: active ? 'NABL_SCOPE_ENABLED' : 'NABL_SCOPE_REVOKED',
        summary: `${testCode} at ${branchId} NABL scope set to ${active ? 'ACTIVE' : 'INACTIVE'} (${certNo}).`,
      });
    },
    [currentUser, demoMode, recordAuditEvent, testCatalog],
  );

  const upsertTestCatalogItem = useCallback(
    async (item: TestCatalogItem) => {
      setTestCatalog((prev) => {
        const exists = prev.some((t) => t.testCode === item.testCode);
        return exists ? prev.map((t) => (t.testCode === item.testCode ? item : t)) : [item, ...prev];
      });

      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          await setDoc(doc(db, 'testCatalog', item.testCode), {
            testCode: item.testCode,
            name: item.name.slice(0, 140),
            category: item.category.slice(0, 64),
            method: item.method.slice(0, 120),
            sampleType: item.sampleType.slice(0, 80),
            containerType: item.containerType.slice(0, 80),
            specimenRepeatability: item.specimenRepeatability,
            specialtyDeck: item.specialtyDeck,
            tatHours: item.tatHours,
            mrpInr: item.mrpInr,
            offerPriceInr: item.offerPriceInr,
            defaultPerformingLabId: item.defaultPerformingLabId,
            isOutsourced: item.isOutsourced,
            active: item.active,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `testCatalog/${item.testCode}`);
        }
      }

      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Admin',
        actorRole: currentUser?.role || 'SUPER_ADMIN',
        branchId: item.defaultPerformingLabId,
        entityType: 'TestCatalogItem',
        entityId: item.testCode,
        action: 'TEST_CATALOG_SAVED',
        summary: `${item.name} (${item.mrpInr}/${item.offerPriceInr} INR, ${item.active ? 'ACTIVE' : 'INACTIVE'}).`,
      });
    },
    [currentUser, demoMode, recordAuditEvent],
  );

  const upsertHealthPackage = useCallback(
    async (pkg: HealthPackage) => {
      const normalized: HealthPackage = { ...pkg, active: pkg.active ?? true };
      setHealthPackages((prev) => {
        const exists = prev.some((p) => p.id === normalized.id);
        return exists ? prev.map((p) => (p.id === normalized.id ? normalized : p)) : [normalized, ...prev];
      });

      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          await setDoc(doc(db, 'healthPackages', normalized.id), {
            id: normalized.id,
            name: normalized.name.slice(0, 140),
            tagline: normalized.tagline.slice(0, 240),
            testCodes: normalized.testCodes.slice(0, 40),
            mrpInr: normalized.mrpInr,
            offerPriceInr: normalized.offerPriceInr,
            fastingRequired: normalized.fastingRequired,
            idealFor: normalized.idealFor.slice(0, 160),
            applicableStates: normalized.applicableStates.slice(0, 36),
            active: normalized.active,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `healthPackages/${normalized.id}`);
        }
      }

      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Admin',
        actorRole: currentUser?.role || 'SUPER_ADMIN',
        branchId: activeBranchId,
        entityType: 'HealthPackage',
        entityId: normalized.id,
        action: 'HEALTH_PACKAGE_SAVED',
        summary: `${normalized.name} (${normalized.testCodes.length} tests, ₹${normalized.offerPriceInr}).`,
      });
    },
    [activeBranchId, currentUser, demoMode, recordAuditEvent],
  );

  const createRoleInvite = useCallback(
    async (payload: {
      email: string;
      displayName: string;
      role: UserRole;
      primaryBranchId: string;
      assignedBranchIds: string[];
      mfaRequired: boolean;
      councilRegNo?: string;
    }): Promise<RoleInvite> => {
      const normalizedEmail = payload.email.trim().toLowerCase();
      const inviteId = inviteKeyFromEmail(normalizedEmail);
      const invite: RoleInvite = {
        id: inviteId,
        email: normalizedEmail,
        displayName: payload.displayName.trim().slice(0, 100),
        role: payload.role,
        primaryBranchId: payload.primaryBranchId,
        assignedBranchIds: payload.assignedBranchIds.slice(0, 25),
        mfaRequired: payload.mfaRequired,
        councilRegNo: payload.councilRegNo?.trim().slice(0, 48) || undefined,
        status: 'PENDING',
        invitedByUid: currentUser?.uid || 'SUPER_ADMIN',
        createdAt: new Date().toISOString().slice(0, 10),
      };

      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          const docData: Record<string, unknown> = {
            email: invite.email,
            displayName: invite.displayName,
            role: invite.role,
            primaryBranchId: invite.primaryBranchId,
            assignedBranchIds: invite.assignedBranchIds,
            mfaRequired: invite.mfaRequired,
            status: 'PENDING',
            invitedByUid: auth.currentUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (invite.councilRegNo) {
            docData.councilRegNo = invite.councilRegNo;
          }
          await setDoc(doc(db, 'roleInvites', inviteId), docData);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `roleInvites/${inviteId}`);
        }
      }

      setRoleInvites((prev) => [invite, ...prev.filter((i) => i.id !== inviteId)]);
      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Admin',
        actorRole: currentUser?.role || 'SUPER_ADMIN',
        branchId: invite.primaryBranchId,
        entityType: 'RoleInvite',
        entityId: inviteId,
        action: 'ROLE_INVITE_CREATED',
        summary: `Pre-assigned ${invite.role} for ${invite.email} (${invite.primaryBranchId}).`,
      });
      return invite;
    },
    [currentUser, demoMode, recordAuditEvent],
  );

  const revokeRoleInvite = useCallback(
    async (inviteId: string) => {
      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          await deleteDoc(doc(db, 'roleInvites', inviteId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `roleInvites/${inviteId}`);
        }
      }
      setRoleInvites((prev) => prev.filter((i) => i.id !== inviteId));
      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Admin',
        actorRole: currentUser?.role || 'SUPER_ADMIN',
        branchId: activeBranchId,
        entityType: 'RoleInvite',
        entityId: inviteId,
        action: 'ROLE_INVITE_REVOKED',
        summary: `Revoked pending role invitation ${inviteId}.`,
      });
    },
    [activeBranchId, currentUser, demoMode, recordAuditEvent],
  );

  const updateUserAccountRole = useCallback(
    async (
      uid: string,
      updates: Pick<UserAccount, 'role' | 'primaryBranchId' | 'assignedBranchIds' | 'status' | 'mfaRequired' | 'councilRegNo'>,
    ) => {
      setUserAccounts((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, ...updates } : u)),
      );
      if (!demoMode && auth.currentUser?.emailVerified) {
        try {
          const patch: Record<string, unknown> = {
            role: updates.role,
            primaryBranchId: updates.primaryBranchId,
            assignedBranchIds: updates.assignedBranchIds.slice(0, 25),
            status: updates.status,
            mfaRequired: updates.mfaRequired,
            updatedAt: serverTimestamp(),
          };
          if (updates.councilRegNo) {
            patch.councilRegNo = updates.councilRegNo.slice(0, 48);
          }
          await updateDoc(doc(db, 'users', uid), patch);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
        }
      }
      await recordAuditEvent({
        actorName: currentUser?.displayName || 'Admin',
        actorRole: currentUser?.role || 'SUPER_ADMIN',
        branchId: updates.primaryBranchId,
        entityType: 'UserAccount',
        entityId: uid,
        action: 'USER_ROLE_UPDATED',
        summary: `Updated ${uid} -> ${updates.role} (${updates.status}, ${updates.primaryBranchId}).`,
      });
    },
    [currentUser, demoMode, recordAuditEvent],
  );

  return (
    <AppStateContext.Provider
      value={{
        firebaseUser,
        authReady,
        currentUser,
        activeBranchId,
        setActiveBranchId,
        demoMode,
        enterDemoRole,
        signInGoogle,
        logout,
        verifyMfaSession,
        mfaSessionVerified,
        branches,
        accreditedScopes,
        testCatalog,
        healthPackages,
        userAccounts,
        roleInvites,
        trfs,
        specimens,
        results,
        invoices,
        criticalAlerts,
        franchises,
        doctors,
        qmsRecords,
        auditLogs,
        createTrfOrder,
        updateSpecimen,
        upsertLabResult,
        updateInvoice,
        acknowledgeCriticalAlert,
        addQmsRecord,
        updateFranchiseRecord,
        submitPublicEnquiry,
        submitFranchiseEnquiry,
        addBranch,
        toggleAccreditedScope,
        upsertTestCatalogItem,
        upsertHealthPackage,
        createRoleInvite,
        revokeRoleInvite,
        updateUserAccountRole,
        recordAuditEvent,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
