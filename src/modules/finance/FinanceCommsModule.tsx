import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileDown,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Building2,
  Banknote,
  ShieldCheck,
  Send,
  Link2,
  Clock,
  ReceiptText,
  CreditCard,
  Plus,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';
import { useAppState } from '../../contexts/AppStateContext';
import { useI18n } from '../../lib/i18n';

type FinTab = 'invoices' | 'recon' | 'cash' | 'comms';

interface FinanceInvoiceRow {
  id: number;
  invoiceNumber: string;
  trfId: number;
  orderNumber: string;
  branchId: string;
  patientName: string;
  patientUidCode: string;
  grossMrpInr: string;
  offerDiscountInr: string;
  extraDiscountInr: string;
  netPayableInr: string;
  paidInr: string;
  pendingInr: string;
  dueAmountInr: string;
  settlementStatus: string;
  emergencyOverride: boolean;
  agingBucket: string;
  createdAt: string;
}

interface PaymentRow {
  id: number;
  receiptNumber: string;
  invoiceId: number;
  branchId: string;
  paymentMode: string;
  amountInr: string;
  referenceNo: string | null;
  status: string;
  collectedByName: string | null;
  verifiedByName: string | null;
  createdAt: string;
}

interface BankAccountRow {
  id: number;
  branchId: string;
  accountName: string;
  bankName: string;
  accountNumberMasked: string;
  ifscCode: string;
  upiId: string | null;
  accountType: string;
  isPrimary: boolean;
}

interface CashRegisterRow {
  id: number;
  branchId: string;
  registerDate: string;
  openingBalanceInr: string;
  cashInInr: string;
  cashOutInr: string;
  expectedClosingInr: string;
  actualClosingInr: string | null;
  varianceInr: string | null;
  status: string;
  openedByName: string;
  closedByName: string | null;
}

interface CashEntryRow {
  id: number;
  registerId: number;
  entryType: string;
  amountInr: string;
  referenceNo: string | null;
  description: string;
  recordedByName: string;
  createdAt: string;
}

interface RefundRow {
  id: number;
  refundNumber: string;
  branchId: string;
  invoiceId: number;
  entryKind: string;
  amountInr: string;
  refundMode: string;
  reason: string;
  status: string;
  requestedByName: string;
  createdAt: string;
}

interface CreditNoteRow {
  id: number;
  creditNoteNumber: string;
  invoiceId: number;
  amountInr: string;
  gstAmountInr: string;
  reason: string;
  status: string;
  issuedByName: string;
  createdAt: string;
}

interface SettlementRow {
  id: number;
  settlementNumber: string;
  branchId: string;
  periodLabel: string;
  grossBilledInr: string;
  collectedInr: string;
  royaltyPercent: string;
  labShareInr: string;
  franchiseNetPayableInr: string;
  adjustmentsInr: string;
  status: string;
}

interface ClearanceRuleRow {
  id: number;
  branchId: string;
  ruleName: string;
  mode: 'FULL_PAYMENT' | 'PARTIAL_PERCENT' | 'CREDIT_ALLOWED' | 'ALWAYS_RELEASE';
  minPaidPercent: number;
  allowB2bCredit: boolean;
  allowCriticalBypass: boolean;
  requireManagerOverride: boolean;
}

interface BranchSummaryRow {
  branchId: string;
  billed: number;
  verifiedPaid: number;
  pending: number;
  due: number;
  invoicesCount: number;
}

interface MonthlyStatementRow {
  month: string;
  grossMrp: number;
  discounts: number;
  netBilled: number;
  verifiedCollected: number;
  due: number;
  invoicesCount: number;
}

interface NotificationLogRow {
  id: number;
  branchId: string;
  recipientType: string;
  recipientName: string;
  recipientContact: string;
  channel: string;
  eventType: string;
  subject: string;
  isCriticalMedical: boolean;
  bypassedBillingGate: boolean;
  status: string;
  scheduledFor: string | null;
  errorDetail: string | null;
  createdAt: string;
}

interface AccessTokenRow {
  id: number;
  caseId: number;
  purpose: string;
  recipientHint: string;
  expiresAt: string;
  maxAccesses: number;
  accessCount: number;
  revoked: boolean;
  createdByName: string;
  createdAt: string;
}

interface CommsCaseRow {
  id: number;
  caseNumber: string;
  testName: string;
  status: string;
  hasCriticalFlag: boolean;
  patientName: string;
  patientPhone: string;
  patientEmail: string | null;
}

interface ProviderReadiness {
  paymentGatewayConfigured: boolean;
  smsConfigured: boolean;
  whatsappConfigured: boolean;
  emailConfigured: boolean;
}

const fmtInr = (val: string | number) =>
  `INR ${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_BADGE: Record<string, string> = {
  PAID: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  VERIFIED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  SENT: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  PROCESSED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  APPROVED: 'bg-sky-50 text-sky-800 border-sky-200',
  PARTIAL: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDING_VERIFICATION: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  CONFIG_PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  SCHEDULED: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  QUEUED: 'bg-sky-50 text-sky-800 border-sky-200',
  UNPAID: 'bg-rose-50 text-rose-800 border-rose-200',
  REJECTED: 'bg-rose-50 text-rose-800 border-rose-200',
  REFUNDED: 'bg-slate-100 text-slate-700 border-slate-200',
  OPEN: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  CLOSED: 'bg-slate-100 text-slate-700 border-slate-200',
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  CLEARED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

const AGING_BADGE: Record<string, string> = {
  CLEARED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  '0-7d': 'bg-sky-50 text-sky-700 border-sky-200',
  '8-30d': 'bg-amber-50 text-amber-800 border-amber-200',
  '31-60d': 'bg-orange-50 text-orange-800 border-orange-200',
  '60+d': 'bg-rose-50 text-rose-800 border-rose-200',
};

export function FinanceCommsModule() {
  const { demoMode, currentUser, activeBranchId } = useAppState();
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<FinTab>('invoices');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [invoices, setInvoices] = useState<FinanceInvoiceRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRow[]>([]);
  const [cashRegisters, setCashRegisters] = useState<CashRegisterRow[]>([]);
  const [cashEntries, setCashEntries] = useState<CashEntryRow[]>([]);
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNoteRow[]>([]);
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  const [clearanceRules, setClearanceRules] = useState<ClearanceRuleRow[]>([]);
  const [branchSummary, setBranchSummary] = useState<BranchSummaryRow[]>([]);
  const [monthlyStatements, setMonthlyStatements] = useState<MonthlyStatementRow[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; branchCode: string }>>([]);
  const [providers, setProviders] = useState<ProviderReadiness>({
    paymentGatewayConfigured: false,
    smsConfigured: false,
    whatsappConfigured: false,
    emailConfigured: false,
  });

  const [notifLogs, setNotifLogs] = useState<NotificationLogRow[]>([]);
  const [accessTokens, setAccessTokens] = useState<AccessTokenRow[]>([]);
  const [commsCases, setCommsCases] = useState<CommsCaseRow[]>([]);
  const [latestSecureLink, setLatestSecureLink] = useState<string | null>(null);

  // Filters & forms
  const [invoiceQuery, setInvoiceQuery] = useState('');
  const [agingFilter, setAgingFilter] = useState('ALL');
  const [selectedInvoiceForAction, setSelectedInvoiceForAction] = useState<FinanceInvoiceRow | null>(null);
  const [cnAmount, setCnAmount] = useState('');
  const [cnGst, setCnGst] = useState('0');
  const [cnReason, setCnReason] = useState('');
  const [rfAmount, setRfAmount] = useState('');
  const [rfKind, setRfKind] = useState<'REFUND' | 'REVERSAL'>('REFUND');
  const [rfMode, setRfMode] = useState<'CASH' | 'UPI' | 'BANK_TRANSFER' | 'GATEWAY_REVERSAL'>('BANK_TRANSFER');
  const [rfReason, setRfReason] = useState('');

  // Bank form
  const [bankForm, setBankForm] = useState({
    branchId: activeBranchId || 'BR-DEL-01',
    accountName: '',
    bankName: '',
    accountNumberLast4: '',
    ifscCode: '',
    upiId: '',
    accountType: 'CURRENT' as 'CURRENT' | 'ESCROW' | 'NODAL' | 'COLLECTION',
    isPrimary: false,
  });

  // Cash Register forms
  const [regDate, setRegDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [regBranch, setRegBranch] = useState(activeBranchId || 'BR-DEL-01');
  const [openingBal, setOpeningBal] = useState('0');
  const [activeRegId, setActiveRegId] = useState<number | null>(null);
  const [entryType, setEntryType] = useState<'CASH_IN' | 'CASH_OUT' | 'BANK_DROP' | 'REFUND_CASH' | 'EXPENSE'>('CASH_IN');
  const [entryAmt, setEntryAmt] = useState('');
  const [entryRef, setEntryRef] = useState('');
  const [entryDesc, setEntryDesc] = useState('');
  const [closeActual, setCloseActual] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  // Settlement form
  const [settleForm, setSettleForm] = useState({
    branchId: activeBranchId || 'BR-DEL-01',
    periodLabel: new Date().toISOString().slice(0, 7),
    grossBilledInr: '',
    collectedInr: '',
    royaltyPercent: '15',
    adjustmentsInr: '0',
    notes: '',
  });

  // Clearance Rule form
  const [ruleForm, setRuleForm] = useState({
    branchId: 'DEFAULT',
    ruleName: 'Standard Network Clearance Policy',
    mode: 'FULL_PAYMENT' as 'FULL_PAYMENT' | 'PARTIAL_PERCENT' | 'CREDIT_ALLOWED' | 'ALWAYS_RELEASE',
    minPaidPercent: '100',
    allowB2bCredit: true,
    requireManagerOverride: true,
  });

  // Notification form
  const [notifForm, setNotifForm] = useState({
    recipientType: 'PATIENT' as 'PATIENT' | 'DOCTOR' | 'STAFF' | 'CLINICIAN',
    recipientName: '',
    recipientContact: '',
    channel: 'SMS' as 'SMS' | 'WHATSAPP' | 'EMAIL' | 'IN_APP',
    eventType: 'REPORT_READY' as 'REPORT_READY' | 'CRITICAL_ALERT' | 'INVOICE_RECEIPT' | 'DUE_REMINDER' | 'APPOINTMENT',
    subject: '',
    messageBody: '',
    isCriticalMedical: false,
    caseId: '',
    scheduledFor: '',
    generateExpiringLink: true,
  });

  const canFinanceAdmin =
    currentUser?.role === 'SUPER_ADMIN' ||
    currentUser?.role === 'CENTRAL_ADMIN' ||
    currentUser?.role === 'ACCOUNTS';

  const loadFinance = useCallback(async () => {
    if (demoMode) return;
    setLoading(true);
    try {
      const res = await authFetch('/api/finance/bootstrap');
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setBanner({ kind: 'err', text: data.error || 'Could not load finance data.' });
        return;
      }
      setInvoices(data.invoices || []);
      setPayments(data.payments || []);
      setBankAccounts(data.bankAccounts || []);
      setCashRegisters(data.cashRegisters || []);
      setCashEntries(data.cashRegisterEntries || []);
      setRefunds(data.refunds || []);
      setCreditNotes(data.creditNotes || []);
      setSettlements(data.franchiseSettlements || []);
      setClearanceRules(data.clearanceRules || []);
      setBranchSummary(data.branchSummary || []);
      setMonthlyStatements(data.monthlyStatements || []);
      setBranches(data.branches || []);
      if (data.providers) setProviders(data.providers);
      if (data.cashRegisters?.length && !activeRegId) {
        const openReg = data.cashRegisters.find((r: CashRegisterRow) => r.status === 'OPEN');
        setActiveRegId(openReg ? openReg.id : data.cashRegisters[0].id);
      }
    } catch {
      setBanner({ kind: 'err', text: 'Network error while loading finance dashboard.' });
    } finally {
      setLoading(false);
    }
  }, [demoMode, activeRegId]);

  const loadComms = useCallback(async () => {
    if (demoMode) return;
    try {
      const res = await authFetch('/api/comms/bootstrap');
      const data = await res.json();
      if (res.ok && data.ok) {
        setNotifLogs(data.logs || []);
        setAccessTokens(data.accessTokens || []);
        setCommsCases(data.cases || []);
        if (data.providers) setProviders(data.providers);
      }
    } catch {
      // handled silently to avoid overriding finance error
    }
  }, [demoMode]);

  useEffect(() => {
    void loadFinance();
    void loadComms();
  }, [loadFinance, loadComms]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (agingFilter !== 'ALL' && inv.agingBucket !== agingFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.orderNumber.toLowerCase().includes(q) ||
        inv.patientName.toLowerCase().includes(q) ||
        inv.patientUidCode.toLowerCase().includes(q) ||
        inv.branchId.toLowerCase().includes(q)
      );
    });
  }, [invoices, invoiceQuery, agingFilter]);

  const pendingPayments = useMemo(
    () => payments.filter((p) => p.status === 'PENDING_VERIFICATION'),
    [payments],
  );

  const summaryTotals = useMemo(() => {
    return invoices.reduce(
      (acc, i) => ({
        net: acc.net + Number(i.netPayableInr || 0),
        paid: acc.paid + Number(i.paidInr || 0),
        pending: acc.pending + Number(i.pendingInr || 0),
        due: acc.due + Number(i.dueAmountInr || 0),
      }),
      { net: 0, paid: 0, pending: 0, due: 0 },
    );
  }, [invoices]);

  const notify = (kind: 'ok' | 'err', text: string) => setBanner({ kind, text });

  const handleDownloadPdf = async (inv: FinanceInvoiceRow) => {
    try {
      const res = await authFetch(`/api/finance/invoices/${inv.id}/pdf`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({ error: 'PDF download failed.' }));
        notify('err', d.error || 'Could not generate PDF invoice.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${inv.invoiceNumber}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('ok', `Downloaded PDF invoice ${inv.invoiceNumber}.pdf`);
    } catch {
      notify('err', 'Failed to download invoice PDF.');
    }
  };

  const handleIssueCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoiceForAction) return;
    const res = await authFetch('/api/finance/credit-notes', {
      method: 'POST',
      body: JSON.stringify({
        invoiceId: selectedInvoiceForAction.id,
        amountInr: Number(cnAmount),
        gstAmountInr: Number(cnGst || 0),
        reason: cnReason,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Credit note failed.');
    notify('ok', `Issued Credit Note ${data.creditNote.creditNoteNumber}.`);
    setCnAmount('');
    setCnReason('');
    setSelectedInvoiceForAction(null);
    await loadFinance();
  };

  const handleRequestRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoiceForAction) return;
    const res = await authFetch('/api/finance/refunds', {
      method: 'POST',
      body: JSON.stringify({
        invoiceId: selectedInvoiceForAction.id,
        entryKind: rfKind,
        amountInr: Number(rfAmount),
        refundMode: rfMode,
        reason: rfReason,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Refund request failed.');
    notify('ok', `Submitted ${rfKind} ${data.refund.refundNumber}.`);
    setRfAmount('');
    setRfReason('');
    setSelectedInvoiceForAction(null);
    await loadFinance();
  };

  const handleDecideRefund = async (id: number, status: 'APPROVED' | 'PROCESSED' | 'REJECTED') => {
    const res = await authFetch(`/api/finance/refunds/${id}/decide`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Refund decision failed.');
    notify('ok', `Refund marked ${status}.`);
    await loadFinance();
  };

  const handleReconcile = async (id: number, decision: 'VERIFIED' | 'REJECTED') => {
    const res = await authFetch(`/api/finance/payments/${id}/reconcile`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Reconciliation failed.');
    notify('ok', `Payment marked ${decision}.`);
    await loadFinance();
  };

  const handleAddBank = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/finance/bank-accounts', {
      method: 'POST',
      body: JSON.stringify(bankForm),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Failed to add bank account.');
    notify('ok', `Added bank account ${data.bankAccount.bankName}.`);
    setBankForm({ ...bankForm, accountName: '', bankName: '', accountNumberLast4: '', ifscCode: '', upiId: '' });
    await loadFinance();
  };

  const handleOpenRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/finance/cash-registers/open', {
      method: 'POST',
      body: JSON.stringify({
        branchId: regBranch,
        registerDate: regDate,
        openingBalanceInr: Number(openingBal || 0),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Failed to open register.');
    notify('ok', `Opened cash register for ${regDate}.`);
    setActiveRegId(data.register.id);
    await loadFinance();
  };

  const handleAddCashEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRegId) return;
    const res = await authFetch(`/api/finance/cash-registers/${activeRegId}/entries`, {
      method: 'POST',
      body: JSON.stringify({
        entryType,
        amountInr: Number(entryAmt),
        referenceNo: entryRef || undefined,
        description: entryDesc,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Cash entry failed.');
    notify('ok', `Recorded ${entryType} entry.`);
    setEntryAmt('');
    setEntryRef('');
    setEntryDesc('');
    await loadFinance();
  };

  const handleCloseRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRegId) return;
    const res = await authFetch(`/api/finance/cash-registers/${activeRegId}/close`, {
      method: 'POST',
      body: JSON.stringify({
        actualClosingInr: Number(closeActual),
        notes: closeNotes || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Register close failed.');
    notify('ok', `Closed register. Variance: ${fmtInr(data.register.varianceInr)}.`);
    setCloseActual('');
    setCloseNotes('');
    await loadFinance();
  };

  const handleCreateSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/finance/franchise-settlements', {
      method: 'POST',
      body: JSON.stringify({
        branchId: settleForm.branchId,
        periodLabel: settleForm.periodLabel,
        grossBilledInr: Number(settleForm.grossBilledInr || 0),
        collectedInr: Number(settleForm.collectedInr || 0),
        royaltyPercent: Number(settleForm.royaltyPercent || 15),
        adjustmentsInr: Number(settleForm.adjustmentsInr || 0),
        notes: settleForm.notes || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Settlement creation failed.');
    notify('ok', `Created settlement ${data.settlement.settlementNumber}.`);
    setSettleForm({ ...settleForm, grossBilledInr: '', collectedInr: '', adjustmentsInr: '0', notes: '' });
    await loadFinance();
  };

  const handleSettlementStatus = async (id: number, status: 'APPROVED' | 'PAID') => {
    const res = await authFetch(`/api/finance/franchise-settlements/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Status update failed.');
    notify('ok', `Settlement marked ${status}.`);
    await loadFinance();
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/finance/clearance-rules', {
      method: 'POST',
      body: JSON.stringify({
        branchId: ruleForm.branchId,
        ruleName: ruleForm.ruleName,
        mode: ruleForm.mode,
        minPaidPercent: Number(ruleForm.minPaidPercent || 100),
        allowB2bCredit: ruleForm.allowB2bCredit,
        requireManagerOverride: ruleForm.requireManagerOverride,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Failed to save clearance rule.');
    notify('ok', `Clearance rule saved for ${data.rule.branchId}. Critical medical bypass remains enforced.`);
    await loadFinance();
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      recipientType: notifForm.recipientType,
      recipientName: notifForm.recipientName,
      recipientContact: notifForm.recipientContact,
      channel: notifForm.channel,
      eventType: notifForm.eventType,
      subject: notifForm.subject,
      messageBody: notifForm.messageBody,
      isCriticalMedical: notifForm.isCriticalMedical || notifForm.eventType === 'CRITICAL_ALERT',
      generateExpiringLink: notifForm.generateExpiringLink && Boolean(notifForm.caseId),
    };
    if (notifForm.caseId) payload.caseId = Number(notifForm.caseId);
    if (notifForm.scheduledFor) payload.scheduledFor = new Date(notifForm.scheduledFor).toISOString();

    const res = await authFetch('/api/comms/notifications', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Failed to log notification.');
    notify('ok', `Notification logged (${data.notification.status}${data.notification.bypassedBillingGate ? ' · billing gate bypassed for critical care' : ''}).`);
    setNotifForm({ ...notifForm, subject: '', messageBody: '', scheduledFor: '' });
    await loadComms();
  };

  const handleGenerateToken = async (caseId: number, purpose: 'PATIENT_REPORT' | 'DOCTOR_REPORT' | 'CRITICAL_ALERT', hint: string) => {
    const res = await authFetch('/api/comms/access-tokens', {
      method: 'POST',
      body: JSON.stringify({ caseId, purpose, recipientHint: hint, ttlHours: 48, maxAccesses: 5 }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Could not generate secure link.');
    setLatestSecureLink(`${window.location.origin}${data.securePath}`);
    notify('ok', data.bypassedForCritical ? 'Expiring critical report link generated (billing gate bypassed).' : 'Expiring 48-hour report link generated.');
    await loadComms();
  };

  const handleRevokeToken = async (id: number) => {
    const res = await authFetch(`/api/comms/access-tokens/${id}/revoke`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Revoke failed.');
    notify('ok', 'Access link revoked.');
    await loadComms();
  };

  const handleDispatchDue = async () => {
    const res = await authFetch('/api/comms/notifications/dispatch-due', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data.ok) return notify('err', data.error || 'Dispatch failed.');
    notify('ok', `Processed ${data.dispatched} due scheduled notification(s).`);
    await loadComms();
  };

  const selectedRegister = cashRegisters.find((r) => r.id === activeRegId) || null;
  const selectedEntries = cashEntries.filter((e) => e.registerId === activeRegId);

  if (demoMode) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
        <div className="flex items-center gap-2 text-amber-800">
          <AlertTriangle className="w-5 h-5" />
          <h2 className="text-base font-bold">{t('fin.title')}</h2>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          You are viewing the isolated Demo Sandbox. Sign in with a verified staff, accounts, or
          admin account to access live PostgreSQL invoices, binary PDF receipts, daily cash
          registers, payment reconciliation, clearance policies, and expiring report links.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{t('fin.title')}</h2>
          <p className="text-xs text-slate-600 mt-1">{t('fin.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
            <ShieldCheck className="w-3.5 h-3.5" />
            Critical Alerts Never Blocked
          </span>
          <button
            type="button"
            onClick={() => {
              void loadFinance();
              void loadComms();
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('common.refresh')}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-medium text-slate-500">Net Billed</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">{fmtInr(summaryTotals.net)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{invoices.length} invoice(s)</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-medium text-slate-500">Verified Collected</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#0F766E] mt-1">{fmtInr(summaryTotals.paid)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Reconciled / confirmed cash</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-medium text-slate-500">Pending Verification</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">{fmtInr(summaryTotals.pending)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{pendingPayments.length} awaiting UTR/bank check</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-medium text-slate-500">Outstanding Dues</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#DC2626] mt-1">{fmtInr(summaryTotals.due)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{invoices.filter((i) => Number(i.dueAmountInr) > 0).length} due invoice(s)</div>
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            banner.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {(
          [
            { key: 'invoices', label: t('fin.tabInvoices'), icon: ReceiptText },
            { key: 'recon', label: t('fin.tabRecon'), icon: CreditCard },
            { key: 'cash', label: t('fin.tabCash'), icon: Banknote },
            { key: 'comms', label: t('fin.tabComms'), icon: Send },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
              {tab.key === 'recon' && pendingPayments.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-[10px] rounded bg-amber-400 text-slate-900 font-bold">
                  {pendingPayments.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: INVOICES, DUES, PDF, CREDIT NOTES & REFUNDS */}
      {activeTab === 'invoices' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 justify-between">
              <input
                type="text"
                placeholder="Search invoice, TRF order, patient name or ID..."
                value={invoiceQuery}
                onChange={(e) => setInvoiceQuery(e.target.value)}
                className="flex-1 max-w-md px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
              <div className="flex flex-wrap gap-1.5">
                {['ALL', '0-7d', '8-30d', '31-60d', '60+d', 'CLEARED'].map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setAgingFilter(b)}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded border cursor-pointer ${
                      agingFilter === b
                        ? 'bg-[#0284C7] text-white border-[#0284C7]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {b === 'ALL' ? 'All Aging' : b}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Invoice / Order</th>
                    <th className="py-2.5 px-3 font-semibold">Patient</th>
                    <th className="py-2.5 px-3 font-semibold">Branch</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Net Payable</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Verified Paid</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Due</th>
                    <th className="py-2.5 px-3 font-semibold">Aging</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        {t('common.noRecords')}
                      </td>
                    </tr>
                  ) : (
                    filteredInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</div>
                          <div className="text-[11px] font-mono text-slate-500">{inv.orderNumber}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{inv.patientName}</div>
                          <div className="text-[11px] font-mono text-slate-500">{inv.patientUidCode}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">{inv.branchId}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtInr(inv.netPayableInr)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0F766E]">{fmtInr(inv.paidInr)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#DC2626] font-semibold">
                          {fmtInr(inv.dueAmountInr)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-block px-2 py-0.5 text-[10px] font-semibold rounded border ${AGING_BADGE[inv.agingBucket] || 'bg-slate-100 text-slate-600'}`}>
                            {inv.agingBucket}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-block px-2 py-0.5 text-[10px] font-semibold rounded border ${STATUS_BADGE[inv.settlementStatus] || 'bg-slate-100 text-slate-600'}`}>
                            {inv.settlementStatus}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDownloadPdf(inv)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#0284C7] border border-sky-200 bg-sky-50 hover:bg-sky-100 rounded cursor-pointer"
                            >
                              <FileDown className="w-3 h-3" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedInvoiceForAction(inv)}
                              className="px-2 py-1 text-[11px] font-semibold text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded cursor-pointer"
                            >
                              Adjust
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {selectedInvoiceForAction && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-4">
              <div className="lg:col-span-2 flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900">
                  Adjustments for {selectedInvoiceForAction.invoiceNumber} — {selectedInvoiceForAction.patientName} (Due {fmtInr(selectedInvoiceForAction.dueAmountInr)})
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedInvoiceForAction(null)}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Close
                </button>
              </div>

              <form onSubmit={handleRequestRefund} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
                <div className="text-xs font-bold text-slate-900">Request Refund / Reversal</div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={rfKind} onChange={(e) => setRfKind(e.target.value as 'REFUND' | 'REVERSAL')} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                    <option value="REFUND">Refund</option>
                    <option value="REVERSAL">Reversal</option>
                  </select>
                  <select value={rfMode} onChange={(e) => setRfMode(e.target.value as 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'GATEWAY_REVERSAL')} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="GATEWAY_REVERSAL">Gateway Reversal</option>
                  </select>
                </div>
                <input type="number" step="0.01" required placeholder="Amount (INR)" value={rfAmount} onChange={(e) => setRfAmount(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <input type="text" required placeholder="Reason for refund / reversal" value={rfReason} onChange={(e) => setRfReason(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer">
                  Submit Refund Request
                </button>
              </form>

              <form onSubmit={handleIssueCreditNote} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
                <div className="text-xs font-bold text-slate-900">Issue Credit Note (Accounts / Admin)</div>
                <div className="grid grid-cols-2 gap-2">
                  <input type="number" step="0.01" required placeholder="Credit Amount (INR)" value={cnAmount} onChange={(e) => setCnAmount(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                  <input type="number" step="0.01" placeholder="GST Component (INR)" value={cnGst} onChange={(e) => setCnGst(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                </div>
                <input type="text" required placeholder="Reason for credit note" value={cnReason} onChange={(e) => setCnReason(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <button type="submit" disabled={!canFinanceAdmin} className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-sky-700 disabled:opacity-50 rounded cursor-pointer">
                  Issue Credit Note
                </button>
              </form>
            </div>
          )}

          {/* Refunds & Credit Notes Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="text-xs font-bold text-slate-900">Refunds &amp; Reversals ({refunds.length})</div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2">Number</th>
                      <th className="py-2 px-2">Amount</th>
                      <th className="py-2 px-2">Status</th>
                      <th className="py-2 px-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {refunds.length === 0 ? (
                      <tr><td colSpan={4} className="py-4 text-center text-slate-500">No refunds recorded.</td></tr>
                    ) : refunds.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 px-2 font-mono">{r.refundNumber}<div className="text-slate-500 font-sans truncate max-w-[160px]">{r.reason}</div></td>
                        <td className="py-2 px-2 font-mono">{fmtInr(r.amountInr)}</td>
                        <td className="py-2 px-2"><span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${STATUS_BADGE[r.status] || ''}`}>{r.status}</span></td>
                        <td className="py-2 px-2 text-right">
                          {canFinanceAdmin && r.status === 'PENDING' && (
                            <div className="inline-flex gap-1">
                              <button type="button" onClick={() => void handleDecideRefund(r.id, 'PROCESSED')} className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-semibold cursor-pointer">Approve</button>
                              <button type="button" onClick={() => void handleDecideRefund(r.id, 'REJECTED')} className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-semibold cursor-pointer">Reject</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="text-xs font-bold text-slate-900">Issued Credit Notes ({creditNotes.length})</div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2">Credit Note</th>
                      <th className="py-2 px-2">Amount</th>
                      <th className="py-2 px-2">Issued By</th>
                      <th className="py-2 px-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {creditNotes.length === 0 ? (
                      <tr><td colSpan={4} className="py-4 text-center text-slate-500">No credit notes issued.</td></tr>
                    ) : creditNotes.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 px-2 font-mono">{c.creditNoteNumber}<div className="text-slate-500 font-sans truncate max-w-[160px]">{c.reason}</div></td>
                        <td className="py-2 px-2 font-mono">{fmtInr(c.amountInr)}</td>
                        <td className="py-2 px-2">{c.issuedByName}</td>
                        <td className="py-2 px-2"><span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${STATUS_BADGE[c.status] || 'bg-sky-50 text-sky-700 border-sky-200'}`}>{c.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: RECONCILIATION & BANK ACCOUNTS */}
      {activeTab === 'recon' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Payment Reconciliation Queue</h3>
                <p className="text-[11px] text-slate-500">UPI, Bank Transfer, and Gateway payments remain unverified until confirmed here or via HMAC webhook.</p>
              </div>
              <span className={`px-2 py-1 rounded border text-[11px] font-semibold ${providers.paymentGatewayConfigured ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                Gateway Webhook: {providers.paymentGatewayConfigured ? 'Configured' : 'Awaiting Keys'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Receipt</th>
                    <th className="py-2 px-3">Mode</th>
                    <th className="py-2 px-3">Reference / UTR</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3 text-right">Reconcile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.length === 0 ? (
                    <tr><td colSpan={6} className="py-6 text-center text-slate-500">No payments recorded.</td></tr>
                  ) : payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 px-3 font-mono font-semibold">{p.receiptNumber}</td>
                      <td className="py-2 px-3">{p.paymentMode}</td>
                      <td className="py-2 px-3 font-mono text-[11px]">{p.referenceNo || '—'}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{fmtInr(p.amountInr)}</td>
                      <td className="py-2 px-3"><span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${STATUS_BADGE[p.status] || ''}`}>{p.status}</span></td>
                      <td className="py-2 px-3 text-right">
                        {canFinanceAdmin && p.status === 'PENDING_VERIFICATION' ? (
                          <div className="inline-flex gap-1.5">
                            <button type="button" onClick={() => void handleReconcile(p.id, 'VERIFIED')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0F766E] text-white text-[11px] font-semibold cursor-pointer">
                              <CheckCircle2 className="w-3 h-3" /> Verify
                            </button>
                            <button type="button" onClick={() => void handleReconcile(p.id, 'REJECTED')} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#DC2626] text-white text-[11px] font-semibold cursor-pointer">
                              <XCircle className="w-3 h-3" /> Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">{p.verifiedByName || '—'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bank Accounts */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Building2 className="w-4 h-4 text-[#0284C7]" />
                Registered Bank &amp; UPI Accounts ({bankAccounts.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">Account</th>
                      <th className="py-2 px-3">Bank / IFSC</th>
                      <th className="py-2 px-3">Masked No</th>
                      <th className="py-2 px-3">UPI ID</th>
                      <th className="py-2 px-3">Branch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bankAccounts.length === 0 ? (
                      <tr><td colSpan={5} className="py-5 text-center text-slate-500">No bank accounts added yet.</td></tr>
                    ) : bankAccounts.map((acc) => (
                      <tr key={acc.id}>
                        <td className="py-2 px-3 font-medium">{acc.accountName}{acc.isPrimary && <span className="ml-1.5 px-1.5 py-0.5 text-[9px] font-bold bg-sky-50 text-sky-700 border border-sky-200 rounded">PRIMARY</span>}</td>
                        <td className="py-2 px-3">{acc.bankName}<div className="text-[11px] font-mono text-slate-500">{acc.ifscCode}</div></td>
                        <td className="py-2 px-3 font-mono">{acc.accountNumberMasked}</td>
                        <td className="py-2 px-3 font-mono text-[11px]">{acc.upiId || '—'}</td>
                        <td className="py-2 px-3 font-mono text-[11px]">{acc.branchId}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <form onSubmit={handleAddBank} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Add Bank Account
              </div>
              <select value={bankForm.branchId} onChange={(e) => setBankForm({ ...bankForm, branchId: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                {branches.length > 0 ? branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode} — {b.name}</option>) : <option value={bankForm.branchId}>{bankForm.branchId}</option>}
              </select>
              <input required placeholder="Account Holder Name" value={bankForm.accountName} onChange={(e) => setBankForm({ ...bankForm, accountName: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <input required placeholder="Bank Name" value={bankForm.bankName} onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Last 4 digits" value={bankForm.accountNumberLast4} onChange={(e) => setBankForm({ ...bankForm, accountNumberLast4: e.target.value })} maxLength={6} className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded" />
                <input required placeholder="IFSC (e.g. HDFC0001234)" value={bankForm.ifscCode} onChange={(e) => setBankForm({ ...bankForm, ifscCode: e.target.value.toUpperCase() })} className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded" />
              </div>
              <input placeholder="UPI ID (optional)" value={bankForm.upiId} onChange={(e) => setBankForm({ ...bankForm, upiId: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <select value={bankForm.accountType} onChange={(e) => setBankForm({ ...bankForm, accountType: e.target.value as 'CURRENT' | 'ESCROW' | 'NODAL' | 'COLLECTION' })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                <option value="CURRENT">Current</option>
                <option value="COLLECTION">Collection</option>
                <option value="NODAL">Nodal</option>
                <option value="ESCROW">Escrow</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={bankForm.isPrimary} onChange={(e) => setBankForm({ ...bankForm, isPrimary: e.target.checked })} />
                Mark as primary branch account
              </label>
              <button type="submit" disabled={!canFinanceAdmin} className="w-full py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded cursor-pointer">
                Save Bank Account
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: CASH REGISTER, BRANCH ACCOUNTS, MONTHLY STATEMENTS & FRANCHISE SETTLEMENTS */}
      {activeTab === 'cash' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <form onSubmit={handleOpenRegister} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="text-xs font-bold text-slate-900">Open Daily Cash Register</div>
              <select value={regBranch} onChange={(e) => setRegBranch(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                {branches.length > 0 ? branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode} — {b.name}</option>) : <option value={regBranch}>{regBranch}</option>}
              </select>
              <input type="date" required value={regDate} onChange={(e) => setRegDate(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <input type="number" step="0.01" required placeholder="Opening Cash Balance (INR)" value={openingBal} onChange={(e) => setOpeningBal(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <button type="submit" className="w-full py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-teal-800 rounded cursor-pointer">
                Open Register
              </button>
            </form>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="text-xs font-bold text-slate-900">Daily Cash Registers ({cashRegisters.length})</div>
              <div className="flex flex-wrap gap-1.5">
                {cashRegisters.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setActiveRegId(r.id)}
                    className={`px-2.5 py-1.5 rounded border text-[11px] font-mono cursor-pointer ${
                      activeRegId === r.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {r.registerDate} · {r.branchId} ({r.status})
                  </button>
                ))}
              </div>
              {selectedRegister ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-200"><div className="text-[10px] text-slate-500">Opening</div><div className="font-mono font-bold">{fmtInr(selectedRegister.openingBalanceInr)}</div></div>
                    <div className="p-2.5 bg-emerald-50 rounded border border-emerald-200"><div className="text-[10px] text-emerald-700">Cash In</div><div className="font-mono font-bold text-emerald-900">{fmtInr(selectedRegister.cashInInr)}</div></div>
                    <div className="p-2.5 bg-rose-50 rounded border border-rose-200"><div className="text-[10px] text-rose-700">Cash Out / Drops</div><div className="font-mono font-bold text-rose-900">{fmtInr(selectedRegister.cashOutInr)}</div></div>
                    <div className="p-2.5 bg-sky-50 rounded border border-sky-200"><div className="text-[10px] text-sky-700">Expected Closing</div><div className="font-mono font-bold text-sky-900">{fmtInr(selectedRegister.expectedClosingInr)}</div></div>
                  </div>
                  {selectedRegister.status === 'OPEN' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <form onSubmit={handleAddCashEntry} className="p-3 bg-slate-50 border border-slate-200 rounded space-y-2">
                        <div className="text-[11px] font-bold">Record Entry</div>
                        <div className="grid grid-cols-2 gap-2">
                          <select value={entryType} onChange={(e) => setEntryType(e.target.value as 'CASH_IN' | 'CASH_OUT' | 'BANK_DROP' | 'REFUND_CASH' | 'EXPENSE')} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white">
                            <option value="CASH_IN">Cash In</option>
                            <option value="CASH_OUT">Cash Out</option>
                            <option value="BANK_DROP">Bank Drop</option>
                            <option value="EXPENSE">Expense</option>
                            <option value="REFUND_CASH">Cash Refund</option>
                          </select>
                          <input type="number" step="0.01" required placeholder="Amount" value={entryAmt} onChange={(e) => setEntryAmt(e.target.value)} className="px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                        </div>
                        <input required placeholder="Description" value={entryDesc} onChange={(e) => setEntryDesc(e.target.value)} className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                        <input placeholder="Ref No (optional)" value={entryRef} onChange={(e) => setEntryRef(e.target.value)} className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white" />
                        <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded cursor-pointer">Add Entry</button>
                      </form>
                      <form onSubmit={handleCloseRegister} className="p-3 bg-amber-50/50 border border-amber-200 rounded space-y-2">
                        <div className="text-[11px] font-bold text-amber-900">Close Register &amp; Count Variance</div>
                        <input type="number" step="0.01" required placeholder="Actual Counted Cash (INR)" value={closeActual} onChange={(e) => setCloseActual(e.target.value)} className="w-full px-2 py-1 text-xs border border-amber-300 rounded bg-white" />
                        <input placeholder="Closing notes" value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)} className="w-full px-2 py-1 text-xs border border-amber-300 rounded bg-white" />
                        <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded cursor-pointer">Close Register</button>
                      </form>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-600 p-2.5 bg-slate-50 border border-slate-200 rounded">
                      Closed by {selectedRegister.closedByName} · Actual: <strong>{fmtInr(selectedRegister.actualClosingInr || 0)}</strong> · Variance: <strong className={Number(selectedRegister.varianceInr || 0) === 0 ? 'text-emerald-700' : 'text-[#DC2626]'}>{fmtInr(selectedRegister.varianceInr || 0)}</strong>
                    </div>
                  )}
                  {selectedEntries.length > 0 && (
                    <div className="max-h-36 overflow-y-auto border border-slate-200 rounded">
                      <table className="w-full text-[11px]">
                        <tbody className="divide-y divide-slate-100">
                          {selectedEntries.map((ce) => (
                            <tr key={ce.id}>
                              <td className="py-1.5 px-2 font-semibold">{ce.entryType}</td>
                              <td className="py-1.5 px-2">{ce.description}</td>
                              <td className="py-1.5 px-2 text-right font-mono">{fmtInr(ce.amountInr)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs text-slate-500 py-4">Open a daily register to begin tracking drawer cash.</div>
              )}
            </div>
          </div>

          {/* Branch-wise & Monthly Statements */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="text-xs font-bold text-slate-900">Branch-Wise Accounts Summary</div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2">Branch</th>
                      <th className="py-2 px-2 text-right">Billed</th>
                      <th className="py-2 px-2 text-right">Collected</th>
                      <th className="py-2 px-2 text-right">Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {branchSummary.length === 0 ? (
                      <tr><td colSpan={4} className="py-4 text-center text-slate-500">No branch data yet.</td></tr>
                    ) : branchSummary.map((b) => (
                      <tr key={b.branchId}>
                        <td className="py-2 px-2 font-mono font-semibold">{b.branchId} ({b.invoicesCount})</td>
                        <td className="py-2 px-2 text-right font-mono">{fmtInr(b.billed)}</td>
                        <td className="py-2 px-2 text-right font-mono text-[#0F766E]">{fmtInr(b.verifiedPaid)}</td>
                        <td className="py-2 px-2 text-right font-mono text-[#DC2626]">{fmtInr(b.due)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="text-xs font-bold text-slate-900">Monthly Financial Statements</div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2">Month</th>
                      <th className="py-2 px-2 text-right">Net Billed</th>
                      <th className="py-2 px-2 text-right">Collected</th>
                      <th className="py-2 px-2 text-right">Discounts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthlyStatements.length === 0 ? (
                      <tr><td colSpan={4} className="py-4 text-center text-slate-500">No monthly statements yet.</td></tr>
                    ) : monthlyStatements.map((m) => (
                      <tr key={m.month}>
                        <td className="py-2 px-2 font-mono font-semibold">{m.month} ({m.invoicesCount})</td>
                        <td className="py-2 px-2 text-right font-mono">{fmtInr(m.netBilled)}</td>
                        <td className="py-2 px-2 text-right font-mono text-[#0F766E]">{fmtInr(m.verifiedCollected)}</td>
                        <td className="py-2 px-2 text-right font-mono text-slate-600">{fmtInr(m.discounts)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Franchise Settlements */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="text-xs font-bold text-slate-900">Franchise Settlements ({settlements.length})</div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2">Ref / Period</th>
                      <th className="py-2 px-2">Branch</th>
                      <th className="py-2 px-2 text-right">Collected</th>
                      <th className="py-2 px-2 text-right">Lab Share</th>
                      <th className="py-2 px-2 text-right">Net Payable</th>
                      <th className="py-2 px-2">Status</th>
                      <th className="py-2 px-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {settlements.length === 0 ? (
                      <tr><td colSpan={7} className="py-4 text-center text-slate-500">No franchise settlements recorded.</td></tr>
                    ) : settlements.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 px-2 font-mono">{s.settlementNumber}<div className="text-slate-500">{s.periodLabel}</div></td>
                        <td className="py-2 px-2 font-mono">{s.branchId}</td>
                        <td className="py-2 px-2 text-right font-mono">{fmtInr(s.collectedInr)}</td>
                        <td className="py-2 px-2 text-right font-mono">{fmtInr(s.labShareInr)} ({s.royaltyPercent}%)</td>
                        <td className="py-2 px-2 text-right font-mono font-bold">{fmtInr(s.franchiseNetPayableInr)}</td>
                        <td className="py-2 px-2"><span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${STATUS_BADGE[s.status] || ''}`}>{s.status}</span></td>
                        <td className="py-2 px-2 text-right">
                          {canFinanceAdmin && s.status === 'DRAFT' && (
                            <button type="button" onClick={() => void handleSettlementStatus(s.id, 'APPROVED')} className="px-2 py-0.5 rounded bg-sky-600 text-white font-semibold cursor-pointer">Approve</button>
                          )}
                          {canFinanceAdmin && s.status === 'APPROVED' && (
                            <button type="button" onClick={() => void handleSettlementStatus(s.id, 'PAID')} className="px-2 py-0.5 rounded bg-emerald-600 text-white font-semibold cursor-pointer">Mark Paid</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <form onSubmit={handleCreateSettlement} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="text-xs font-bold text-slate-900">Create Franchise Settlement</div>
              <select value={settleForm.branchId} onChange={(e) => setSettleForm({ ...settleForm, branchId: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                {branches.length > 0 ? branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode} — {b.name}</option>) : <option value={settleForm.branchId}>{settleForm.branchId}</option>}
              </select>
              <input required pattern="\d{4}-\d{2}" placeholder="YYYY-MM" value={settleForm.periodLabel} onChange={(e) => setSettleForm({ ...settleForm, periodLabel: e.target.value })} className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" step="0.01" required placeholder="Gross Billed" value={settleForm.grossBilledInr} onChange={(e) => setSettleForm({ ...settleForm, grossBilledInr: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <input type="number" step="0.01" required placeholder="Collected" value={settleForm.collectedInr} onChange={(e) => setSettleForm({ ...settleForm, collectedInr: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" step="0.01" required placeholder="Royalty %" value={settleForm.royaltyPercent} onChange={(e) => setSettleForm({ ...settleForm, royaltyPercent: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <input type="number" step="0.01" placeholder="Adjustments (+/-)" value={settleForm.adjustmentsInr} onChange={(e) => setSettleForm({ ...settleForm, adjustmentsInr: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              </div>
              <button type="submit" disabled={!canFinanceAdmin} className="w-full py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded cursor-pointer">
                Calculate &amp; Save Draft
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 4: CLEARANCE RULES, PROVIDERS, EXPIRING LINKS & NOTIFICATIONS */}
      {activeTab === 'comms' && (
        <div className="space-y-5">
          {/* Provider Readiness Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Payment Gateway', ok: providers.paymentGatewayConfigured },
              { label: 'SMS Gateway', ok: providers.smsConfigured },
              { label: 'WhatsApp Business', ok: providers.whatsappConfigured },
              { label: 'Email Provider', ok: providers.emailConfigured },
            ].map((p) => (
              <div key={p.label} className={`p-3 rounded-lg border text-xs ${p.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                <div className="font-semibold">{p.label}</div>
                <div className="text-[11px] mt-0.5">{p.ok ? 'Credentials configured' : 'Config pending (logged safely)'}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Clearance Rules */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
                Report Release Financial Clearance Rules
              </div>
              <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                <strong>Mandatory Safety Invariant:</strong> Critical / panic medical alerts and reports ALWAYS bypass unpaid billing restrictions and are never delayed.
              </div>
              <form onSubmit={handleSaveRule} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <select value={ruleForm.branchId} onChange={(e) => setRuleForm({ ...ruleForm, branchId: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                    <option value="DEFAULT">DEFAULT (Network)</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.branchCode} — {b.name}</option>)}
                  </select>
                  <select value={ruleForm.mode} onChange={(e) => setRuleForm({ ...ruleForm, mode: e.target.value as ClearanceRuleRow['mode'] })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                    <option value="FULL_PAYMENT">Full Payment Required</option>
                    <option value="PARTIAL_PERCENT">Partial % Threshold</option>
                    <option value="CREDIT_ALLOWED">Credit Allowed</option>
                    <option value="ALWAYS_RELEASE">Always Release</option>
                  </select>
                </div>
                <input required placeholder="Policy Name" value={ruleForm.ruleName} onChange={(e) => setRuleForm({ ...ruleForm, ruleName: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                {ruleForm.mode === 'PARTIAL_PERCENT' && (
                  <input type="number" min={1} max={100} value={ruleForm.minPaidPercent} onChange={(e) => setRuleForm({ ...ruleForm, minPaidPercent: e.target.value })} placeholder="Minimum paid %" className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                )}
                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={ruleForm.allowB2bCredit} onChange={(e) => setRuleForm({ ...ruleForm, allowB2bCredit: e.target.checked })} /> Allow B2B Credit</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={ruleForm.requireManagerOverride} onChange={(e) => setRuleForm({ ...ruleForm, requireManagerOverride: e.target.checked })} /> Allow Manager Override</label>
                </div>
                <button type="submit" disabled={!canFinanceAdmin} className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded cursor-pointer">
                  Save Clearance Rule
                </button>
              </form>
              {clearanceRules.length > 0 && (
                <div className="border-t border-slate-100 pt-2 space-y-1.5">
                  {clearanceRules.map((cr) => (
                    <div key={cr.id} className="text-[11px] flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200">
                      <span><strong className="font-mono">{cr.branchId}</strong> — {cr.mode} ({cr.minPaidPercent}%)</span>
                      <span className="text-emerald-700 font-semibold">Critical Bypass ON</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Send / Schedule Notification */}
            <form onSubmit={handleSendNotification} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Send className="w-4 h-4 text-[#0284C7]" />
                Send or Schedule Notification
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={notifForm.recipientType} onChange={(e) => setNotifForm({ ...notifForm, recipientType: e.target.value as typeof notifForm.recipientType })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                  <option value="PATIENT">Patient</option>
                  <option value="DOCTOR">Doctor</option>
                  <option value="CLINICIAN">Clinician</option>
                  <option value="STAFF">Staff</option>
                </select>
                <select value={notifForm.channel} onChange={(e) => setNotifForm({ ...notifForm, channel: e.target.value as typeof notifForm.channel })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                  <option value="IN_APP">In-App</option>
                  <option value="SMS">SMS</option>
                  <option value="WHATSAPP">WhatsApp Business</option>
                  <option value="EMAIL">Email</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Recipient Name" value={notifForm.recipientName} onChange={(e) => setNotifForm({ ...notifForm, recipientName: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <input required placeholder="Phone / Email" value={notifForm.recipientContact} onChange={(e) => setNotifForm({ ...notifForm, recipientContact: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={notifForm.eventType} onChange={(e) => setNotifForm({ ...notifForm, eventType: e.target.value as typeof notifForm.eventType })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                  <option value="REPORT_READY">Report Ready</option>
                  <option value="CRITICAL_ALERT">Critical Alert (Bypass Dues)</option>
                  <option value="INVOICE_RECEIPT">Invoice Receipt</option>
                  <option value="DUE_REMINDER">Due Reminder</option>
                  <option value="APPOINTMENT">Appointment</option>
                </select>
                <select value={notifForm.caseId} onChange={(e) => setNotifForm({ ...notifForm, caseId: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded">
                  <option value="">Link LIS Case (optional)</option>
                  {commsCases.map((c) => <option key={c.id} value={c.id}>{c.caseNumber} — {c.patientName}{c.hasCriticalFlag ? ' [CRIT]' : ''}</option>)}
                </select>
              </div>
              <input required placeholder="Subject" value={notifForm.subject} onChange={(e) => setNotifForm({ ...notifForm, subject: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <textarea required rows={2} placeholder="Message body..." value={notifForm.messageBody} onChange={(e) => setNotifForm({ ...notifForm, messageBody: e.target.value })} className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center text-[11px]">
                <label className="flex items-center gap-1.5 text-rose-700 font-semibold">
                  <input type="checkbox" checked={notifForm.isCriticalMedical} onChange={(e) => setNotifForm({ ...notifForm, isCriticalMedical: e.target.checked })} />
                  Critical medical alert
                </label>
                <label className="flex items-center gap-1.5 text-slate-700">
                  <input type="checkbox" checked={notifForm.generateExpiringLink} onChange={(e) => setNotifForm({ ...notifForm, generateExpiringLink: e.target.checked })} />
                  Attach 48h expiring link
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input type="datetime-local" value={notifForm.scheduledFor} onChange={(e) => setNotifForm({ ...notifForm, scheduledFor: e.target.value })} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded" />
                <button type="submit" className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-sky-700 rounded cursor-pointer">
                  {notifForm.scheduledFor ? 'Schedule' : 'Send / Queue'}
                </button>
              </div>
            </form>
          </div>

          {/* Expiring Report Access Tokens */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-[#0284C7]" />
                Secure Expiring Report Links (SHA-256 Hashed — No Public URLs)
              </div>
              {commsCases.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleGenerateToken(commsCases[0].id, commsCases[0].hasCriticalFlag ? 'CRITICAL_ALERT' : 'PATIENT_REPORT', commsCases[0].patientName)}
                  className="px-2.5 py-1 text-[11px] font-semibold text-[#0284C7] border border-sky-200 bg-sky-50 hover:bg-sky-100 rounded cursor-pointer"
                >
                  Generate 48h Link for Latest Case
                </button>
              )}
            </div>
            {latestSecureLink && (
              <div className="p-2.5 bg-sky-50 border border-sky-200 rounded text-[11px] break-all font-mono text-sky-900">
                One-time display URL: {latestSecureLink}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2">Case</th>
                    <th className="py-2 px-2">Recipient</th>
                    <th className="py-2 px-2">Purpose</th>
                    <th className="py-2 px-2">Views</th>
                    <th className="py-2 px-2">Expires</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {accessTokens.length === 0 ? (
                    <tr><td colSpan={7} className="py-4 text-center text-slate-500">No expiring report links generated.</td></tr>
                  ) : accessTokens.map((tok) => (
                    <tr key={tok.id}>
                      <td className="py-2 px-2 font-mono">#{tok.caseId}</td>
                      <td className="py-2 px-2">{tok.recipientHint}</td>
                      <td className="py-2 px-2">{tok.purpose}</td>
                      <td className="py-2 px-2 font-mono">{tok.accessCount} / {tok.maxAccesses}</td>
                      <td className="py-2 px-2 font-mono">{new Date(tok.expiresAt).toLocaleString()}</td>
                      <td className="py-2 px-2">{tok.revoked ? <span className="text-rose-700 font-semibold">REVOKED</span> : <span className="text-emerald-700 font-semibold">ACTIVE</span>}</td>
                      <td className="py-2 px-2 text-right">
                        {!tok.revoked && (
                          <button type="button" onClick={() => void handleRevokeToken(tok.id)} className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold cursor-pointer">
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Delivery Logs */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-slate-600" />
                Notification Delivery Logs ({notifLogs.length})
              </div>
              <button
                type="button"
                onClick={() => void handleDispatchDue()}
                className="px-3 py-1.5 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer"
              >
                Dispatch Due Scheduled
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2">Channel</th>
                    <th className="py-2 px-2">Recipient</th>
                    <th className="py-2 px-2">Event / Subject</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {notifLogs.length === 0 ? (
                    <tr><td colSpan={5} className="py-5 text-center text-slate-500">No notifications logged yet.</td></tr>
                  ) : notifLogs.map((n) => (
                    <tr key={n.id}>
                      <td className="py-2 px-2 font-semibold">{n.channel}</td>
                      <td className="py-2 px-2">{n.recipientName}<div className="text-slate-500 font-mono">{n.recipientContact}</div></td>
                      <td className="py-2 px-2">
                        <span className="font-semibold">{n.eventType}</span>
                        {n.isCriticalMedical && <span className="ml-1.5 px-1 py-0.5 bg-rose-100 text-rose-800 rounded text-[9px] font-bold">CRITICAL</span>}
                        {n.bypassedBillingGate && <span className="ml-1 px-1 py-0.5 bg-emerald-100 text-emerald-800 rounded text-[9px] font-bold">BYPASSED DUES</span>}
                        <div className="text-slate-500 truncate max-w-[260px]">{n.subject}</div>
                      </td>
                      <td className="py-2 px-2"><span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${STATUS_BADGE[n.status] || ''}`}>{n.status}</span></td>
                      <td className="py-2 px-2 text-slate-500 max-w-[220px] truncate">{n.errorDetail || (n.scheduledFor ? `Scheduled: ${new Date(n.scheduledFor).toLocaleString()}` : '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
