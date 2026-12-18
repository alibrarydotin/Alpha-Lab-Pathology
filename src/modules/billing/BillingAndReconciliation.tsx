import React, { useState } from 'react';
import { CreditCard, ShieldAlert, CheckCircle2, Lock, Unlock } from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { canAccessBranch } from '../../lib/permissions';
import { evaluateReportReleaseGate } from '../../lib/validation';
import { StatusBadge } from '../../components/common/StatusBadge';
import type { Invoice } from '../../types/domain';

export function BillingAndReconciliation() {
  const { currentUser, invoices, criticalAlerts, updateInvoice } = useAppState();
  const [utrInput, setUtrInput] = useState('UTR42991088412');
  const [notice, setNotice] = useState<string | null>(null);

  const visibleInvoices = invoices.filter((inv) => canAccessBranch(currentUser, inv.branchId));
  const isAccountsOrAdmin =
    currentUser?.role === 'ACCOUNTS' ||
    currentUser?.role === 'SUPER_ADMIN' ||
    currentUser?.role === 'CENTRAL_ADMIN';
  const canEmergencyOverride = isAccountsOrAdmin || currentUser?.role === 'PATHOLOGIST';

  const handleInitGatewayOrder = async (inv: Invoice) => {
    setNotice(null);
    const balance = Math.max(0, inv.netPayableInr - inv.paidInr);
    if (balance <= 0) return;

    const resp = await fetch('/api/payments/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoiceId: inv.id, amountInr: balance }),
    });
    const data = (await resp.json()) as {
      ok: boolean;
      orderId?: string;
      gatewayConfigured?: boolean;
      notice?: string;
    };
    setNotice(
      data.notice ||
        `Gateway order ${data.orderId} created. Settlement activates strictly upon HMAC webhook confirmation.`,
    );
  };

  const handleAccountsReconcile = async (inv: Invoice) => {
    if (!isAccountsOrAdmin) return;
    await updateInvoice(
      {
        ...inv,
        paidInr: inv.netPayableInr,
        paymentMode: 'UPI_VERIFIED',
        settlementStatus: 'PAID',
        utrReference: utrInput,
      },
      `Accounts reconciled ${inv.invoiceNumber} against bank UTR ${utrInput}.`,
    );
    setNotice(`Reconciled ${inv.invoiceNumber} via UTR ${utrInput}. Report release unlocked.`);
  };

  const handleRefund = async (inv: Invoice) => {
    if (!isAccountsOrAdmin) return;
    await updateInvoice(
      {
        ...inv,
        settlementStatus: 'REFUNDED',
        paidInr: 0,
      },
      `Refund processed for ${inv.invoiceNumber} by Accounts.`,
    );
    setNotice(`Marked ${inv.invoiceNumber} as REFUNDED.`);
  };

  const handleEmergencyOverride = async (inv: Invoice) => {
    if (!canEmergencyOverride) return;
    await updateInvoice(
      {
        ...inv,
        emergencyOverride: true,
        emergencyOverrideReason: 'Emergency clinical communication approved.',
      },
      `Emergency report release override activated for ${inv.invoiceNumber}.`,
    );
    setNotice(`Emergency medical override enabled for ${inv.orderNumber}.`);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#0284C7]" />
              <span>Billing, Gateway Verification &amp; Report-Release Financial Gate</span>
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Uploaded payment screenshots remain unverified until UTR reconciliation or gateway
              HMAC webhook confirmation. Emergency critical results override billing holds.
            </p>
          </div>
          {isAccountsOrAdmin && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-600">Bank UTR:</span>
              <input
                type="text"
                value={utrInput}
                onChange={(e) => setUtrInput(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md w-40"
              />
            </div>
          )}
        </div>

        {notice && (
          <div className="p-3 rounded border border-sky-200 bg-sky-50 text-xs text-sky-950 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#0284C7] shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      <div className="space-y-3">
        {visibleInvoices.map((inv) => {
          const hasCrit = criticalAlerts.some((a) => a.trfId === inv.trfId && !a.acknowledged);
          const gate = evaluateReportReleaseGate(inv, hasCrit);
          const due = Math.max(0, inv.netPayableInr - inv.paidInr);
          return (
            <div key={inv.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-slate-900">{inv.invoiceNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600">{inv.orderNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-800">{inv.patientName}</span>
                    <span aria-hidden="true">·</span>
                    <StatusBadge status={inv.settlementStatus} />
                  </div>
                  <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                    MRP ₹{inv.grossMrpInr} · Discount ₹{inv.discountInr} · Net ₹{inv.netPayableInr} ·
                    Paid ₹{inv.paidInr} · Balance ₹{due} · Mode: {inv.paymentMode}
                  </div>
                  {inv.screenshotFileName && !inv.gatewayVerified && inv.settlementStatus !== 'PAID' && (
                    <div className="text-[11px] text-amber-800 mt-1 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Unverified screenshot ({inv.screenshotFileName}) attached — NOT treated as
                        settled payment.
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {due > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleInitGatewayOrder(inv)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#0369A1] rounded cursor-pointer"
                    >
                      Init Gateway Order
                    </button>
                  )}
                  {isAccountsOrAdmin && inv.settlementStatus !== 'PAID' && (
                    <button
                      type="button"
                      onClick={() => void handleAccountsReconcile(inv)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded cursor-pointer"
                    >
                      Verify UTR &amp; Settle
                    </button>
                  )}
                  {!inv.emergencyOverride &&
                    (currentUser?.role === 'PATHOLOGIST' || isAccountsOrAdmin) && (
                      <button
                        type="button"
                        onClick={() => void handleEmergencyOverride(inv)}
                        className="px-3 py-1.5 text-xs font-medium bg-amber-100 hover:bg-amber-200 text-amber-900 rounded cursor-pointer"
                      >
                        Emergency Release Override
                      </button>
                    )}
                  {isAccountsOrAdmin && inv.paidInr > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleRefund(inv)}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
                    >
                      Refund
                    </button>
                  )}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-2 flex items-center gap-2 text-xs">
                {gate.canReleaseReport ? (
                  <Unlock className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                )}
                <span className={gate.canReleaseReport ? 'text-[#0F766E] font-medium' : 'text-amber-800'}>
                  {gate.reason}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
