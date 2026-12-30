import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BadgePercent,
  Building,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AcademicDemoNotice } from '../../components/common/AcademicDemoNotice';
import { AuthorizationSheet, AuthorizedGrantPayload } from '../../components/common/AuthorizationSheet';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { PaymentResultView } from '../../components/common/PaymentResultView';
import { QrScannerViewport } from '../../components/common/QrScannerViewport';
import { TxnCategoryIcon } from '../../components/common/TxnCategoryIcon';
import { useApp } from '../../context/AppContext';
import { usePaymentProcessor } from '../../hooks/usePaymentProcessor';
import { paymentService, type ResolveRecipientResponse } from '../../services/paymentService';
import type { BillCategory, RecentPayee, Transaction, TransactionKind, TransactionStatus } from '../../types';
import { evaluateUpiCashback } from '../../utils/cashback';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';
import { sanitizeUpiAmountInput, validateUpiAmountInput } from '../../../shared/paymentValidation';
import {
  formatTxnAmountDisplay,
  getTxnAmountColorClass,
  getTxnReceiptHeaderClass,
  getTxnStatusTextClass,
  shouldShowTxnRowStatus,
} from '../../utils/transactionDisplay';

const INDIAN_BANKS = [
  'HDFC Bank',
  'ICICI Bank',
  'State Bank of India',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'IDFC FIRST Bank',
  'Federal Bank',
];

const MERCHANT_MONOGRAM: Record<string, { short: string; style: string }> = {
  'camp-swiggy': { short: 'SW', style: 'bg-[#2A2016] border-[#D6C28A]/25 text-[#E8D5A3]' },
  'camp-bluetokai': { short: 'BT', style: 'bg-[#1C2224] border-[#D6C28A]/25 text-[#D6C28A]' },
  'camp-uber': { short: 'UB', style: 'bg-[#1A1A1D] border-[#D6C28A]/25 text-[#F5F3EF]' },
  'camp-cc': { short: 'CC', style: 'bg-[#211E19] border-[#D6C28A]/25 text-[#D6C28A]' },
  'camp-elec': { short: 'EL', style: 'bg-[#1E211C] border-[#D6C28A]/25 text-[#D6C28A]' },
  'camp-loans': { short: 'LN', style: 'bg-[#201D24] border-[#D6C28A]/25 text-[#D6C28A]' },
};

interface ActiveRecipient {
  name: string;
  vpa: string;
  maskedHandle: string;
  merchantId?: string;
  bankLabel?: string;
  sourceLabel: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'RP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function csvSafeCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${trimmed.replace(/"/g, '""')}"`;
}

function maskHandleClient(vpa: string): string {
  const clean = vpa.trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (/^\d{10}$/.test(local)) return `••••••${local.slice(-4)}@${domain}`;
  if (local.length <= 4) return clean;
  return `${local.slice(0, 2)}••${local.slice(-2)}@${domain}`;
}

export const PayScreen: React.FC = () => {
  const {
    state,
    payViewMode,
    setPayViewMode,
    setActiveTab,
    openRoute,
    replaceServerState,
    checkPendingTransactionStatus,
    setPrimaryBank,
    toggleUpiLite,
    updateBankVpa,
    linkBankAccount,
    showToast,
  } = useApp();

  const {
    paymentResult,
    setPaymentResult,
    clearPaymentResult,
    isProcessing,
    submittingRef,
    runPayment,
  } = usePaymentProcessor();

  const primaryBank = state.bankAccounts.find((b) => b.isPrimary) || state.bankAccounts[0];
  const recentPayees = state.recentPayees || [];

  // Send Money search & recipient resolution state
  const [lookupInput, setLookupInput] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [resolvedPreview, setResolvedPreview] = useState<ResolveRecipientResponse | null>(null);
  const [removingPayeeId, setRemovingPayeeId] = useState<string | null>(null);

  // Payment confirmation sheet state
  const [recipient, setRecipient] = useState<ActiveRecipient | null>(null);
  const [confirmSheetOpen, setConfirmSheetOpen] = useState(false);
  const [confirmStep, setConfirmStep] = useState<'amount' | 'review'>('amount');
  const [amount, setAmount] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [sourceBankId, setSourceBankId] = useState(primaryBank?.id || '');
  const [authOpen, setAuthOpen] = useState(false);
  const [checkingTxnId, setCheckingTxnId] = useState<string | null>(null);

  // UPI Settings sheet state
  const [upiManageOpen, setUpiManageOpen] = useState(false);
  const [customVpaEdit, setCustomVpaEdit] = useState(primaryBank?.vpa || '');
  const [newBankName, setNewBankName] = useState(INDIAN_BANKS[3]);
  const [newBankLast4, setNewBankLast4] = useState('');

  // History filters state
  const [historyQuery, setHistoryQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'All' | TransactionKind>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | TransactionStatus>('All');
  const [showCategoryFilters, setShowCategoryFilters] = useState(false);
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);

  const inputType = useMemo<'upi' | 'mobile' | null>(() => {
    const trimmed = lookupInput.trim();
    if (!trimmed) return null;
    if (trimmed.includes('@')) return 'upi';
    if (/^(\+91)?[\d\s\-()]+$/.test(trimmed)) return 'mobile';
    return 'upi';
  }, [lookupInput]);

  // Suggestions strictly from the authenticated user's own recent payees & public partner merchants
  const typingSuggestions = useMemo(() => {
    const q = lookupInput.trim().toLowerCase();
    if (!q || !searchFocused) return [];
    const seen = new Set<string>();
    const out: Array<{ key: string; name: string; handle: string; vpa: string; merchantId?: string; kind: 'Recent' | 'Partner' }> = [];

    for (const p of recentPayees) {
      if (p.name.toLowerCase().includes(q) || p.vpa.toLowerCase().includes(q) || p.maskedHandle.toLowerCase().includes(q)) {
        seen.add(p.vpa.toLowerCase());
        out.push({
          key: `rec-${p.id}`,
          name: p.name,
          handle: p.maskedHandle,
          vpa: p.vpa,
          merchantId: p.merchantId,
          kind: 'Recent',
        });
      }
    }

    for (const m of state.cashbackMerchants) {
      if (!m.exactVpa) continue;
      const vpa = m.exactVpa.toLowerCase();
      if (seen.has(vpa)) continue;
      if (m.merchantName.toLowerCase().includes(q) || vpa.includes(q)) {
        out.push({
          key: `mch-${m.id}`,
          name: m.merchantName,
          handle: vpa,
          vpa,
          merchantId: m.id,
          kind: 'Partner',
        });
      }
    }

    return out.slice(0, 4);
  }, [lookupInput, searchFocused, recentPayees, state.cashbackMerchants]);

  const partnerCards = useMemo(() => {
    const upiFirst = [...state.cashbackMerchants].sort((a, b) => Number(Boolean(b.exactVpa)) - Number(Boolean(a.exactVpa)));
    return upiFirst.slice(0, 5);
  }, [state.cashbackMerchants]);

  const filteredTxns = useMemo(() => {
    return state.transactions.filter((txn) => {
      const matchesKind = kindFilter === 'All' || txn.kind === kindFilter;
      const matchesStatus = statusFilter === 'All' || txn.status === statusFilter;
      const q = historyQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        txn.title.toLowerCase().includes(q) ||
        txn.subtitle.toLowerCase().includes(q) ||
        txn.referenceId.toLowerCase().includes(q);
      return matchesKind && matchesStatus && matchesQuery;
    });
  }, [state.transactions, kindFilter, statusFilter, historyQuery]);

  const spendingSummary = useMemo(() => {
    const settled = filteredTxns.filter((txn) => txn.status === 'Success');
    let totalSpent = 0;
    let totalCredits = 0;
    const byKind = new Map<string, number>();

    for (const txn of settled) {
      if (txn.direction === 'credit') {
        if (txn.kind !== 'Reward') totalCredits += txn.amount;
        continue;
      }
      totalSpent += txn.amount;
      const key = txn.kind || 'Other';
      byKind.set(key, (byKind.get(key) || 0) + txn.amount);
    }

    const breakdown = Array.from(byKind.entries())
      .map(([kind, amount]) => ({
        kind,
        amount,
        sharePct: totalSpent > 0 ? Math.round((amount / totalSpent) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 4);

    return {
      totalSpent,
      totalCredits,
      settledCount: settled.length,
      breakdown,
    };
  }, [filteredTxns]);

  const handleExportCsv = () => {
    if (filteredTxns.length === 0) {
      showToast('No transactions to export.', 'amber');
      return;
    }
    const headers = [
      'Reference ID',
      'Date',
      'Title',
      'Subtitle',
      'Category',
      'Direction',
      'Amount (INR)',
      'Status',
      'Source',
      'Cashback (INR)',
    ];
    const rows = filteredTxns.map((txn) =>
      [
        txn.referenceId,
        txn.timestamp,
        txn.title,
        txn.subtitle,
        txn.kind,
        txn.direction,
        txn.amount,
        txn.status,
        txn.paymentSource,
        txn.cashbackEarned ?? 0,
      ]
        .map(csvSafeCell)
        .join(',')
    );
    const csvContent = [headers.map(csvSafeCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rupyo-statement-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredTxns.length} transactions to CSV.`, 'emerald');
  };

  const amountValidation = useMemo(
    () => (amount.trim() ? validateUpiAmountInput(amount) : { valid: false as const, error: undefined }),
    [amount]
  );

  const upiCashback = recipient
    ? evaluateUpiCashback(
        recipient.name,
        recipient.vpa,
        amountValidation.valid && amountValidation.normalizedAmount ? amountValidation.normalizedAmount : 0,
        state.cashbackMerchants,
        state.cashbackOptimiser.remainingCap
      )
    : null;

  const selectedSourceBank =
    state.bankAccounts.find((b) => b.id === sourceBankId) || primaryBank;

  const openConfirmationFor = (next: ActiveRecipient, defaultAmt = '') => {
    setRecipient(next);
    setAmount(defaultAmt);
    setPaymentNote('');
    setConfirmStep('amount');
    clearPaymentResult();
    setConfirmSheetOpen(true);
  };

  const handleResolveSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? lookupInput).trim();
    if (!q) {
      setLookupError('Enter a UPI ID or 10-digit mobile number.');
      setResolvedPreview(null);
      return;
    }

    setResolving(true);
    setLookupError('');
    setResolvedPreview(null);
    setSearchFocused(false);

    try {
      const res = await paymentService.resolveRecipient(q);
      if (res.resolved && res.recipientName && res.recipientVpa) {
        setResolvedPreview(res);
      } else {
        setLookupError(res.message || 'Recipient could not be verified.');
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Unable to reach recipient lookup service. Please try again.');
    } finally {
      setResolving(false);
    }
  };

  const handleSelectRecentPayee = async (payee: RecentPayee) => {
    setLookupError('');
    setResolving(true);
    try {
      const res = await paymentService.resolveRecipient(payee.vpa);
      if (res.resolved && res.recipientName && res.recipientVpa) {
        openConfirmationFor({
          name: res.recipientName,
          vpa: res.recipientVpa,
          maskedHandle: res.maskedHandle || payee.maskedHandle,
          merchantId: res.merchantId || payee.merchantId,
          bankLabel: res.bankLabel || payee.bankLabel,
          sourceLabel:
            res.source === 'partner_merchant'
              ? 'Verified Partner Merchant'
              : res.source === 'provider'
              ? 'Verified UPI Recipient'
              : 'Saved Recent Payee',
        });
      } else {
        openConfirmationFor({
          name: payee.name,
          vpa: payee.vpa,
          maskedHandle: payee.maskedHandle,
          merchantId: payee.merchantId,
          bankLabel: payee.bankLabel,
          sourceLabel: 'Saved Recent Payee',
        });
      }
    } catch {
      openConfirmationFor({
        name: payee.name,
        vpa: payee.vpa,
        maskedHandle: payee.maskedHandle,
        merchantId: payee.merchantId,
        bankLabel: payee.bankLabel,
        sourceLabel: 'Saved Recent Payee',
      });
    } finally {
      setResolving(false);
    }
  };

  const handleRemoveRecentPayee = async (e: React.MouseEvent, payeeId: string) => {
    e.stopPropagation();
    if (removingPayeeId) return;
    setRemovingPayeeId(payeeId);
    try {
      const res = await paymentService.removeRecentPayee(payeeId);
      replaceServerState(res.state);
      if (resolvedPreview?.recipientVpa && recentPayees.find((p) => p.id === payeeId)?.vpa === resolvedPreview.recipientVpa) {
        setResolvedPreview(null);
      }
      showToast('Removed from Recent Payees', 'amber');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to remove payee.', 'crimson');
    } finally {
      setRemovingPayeeId(null);
    }
  };

  const handleExecuteUpi = async (grant?: AuthorizedGrantPayload) => {
    if (!recipient || submittingRef.current || isProcessing) return;
    if (!grant?.authGrantId) {
      showToast('Payment authorization is required before submitting.', 'crimson');
      return;
    }
    const checked = validateUpiAmountInput(amount);
    if (!checked.valid || checked.normalizedAmount === undefined) {
      showToast(checked.error || 'Please enter a valid payment amount.', 'amber');
      return;
    }
    const amt = checked.normalizedAmount;
    const rawValidatedAmount = amount.trim();
    const sourceLabel = selectedSourceBank
      ? `${selectedSourceBank.bankName} (${selectedSourceBank.maskedAccount})`
      : 'Linked UPI Account';

    setAuthOpen(false);
    setConfirmSheetOpen(false);
    const idempotencyKey = `upi-${crypto.randomUUID()}`;

    await runPayment({
      title: recipient.name,
      subtitle: recipient.maskedHandle,
      amount: amt,
      paymentMethod: 'UPI',
      paymentSource: sourceLabel,
      fallbackErrorMessage: 'Unable to reach payment service. Please try again.',
      execute: () =>
        paymentService.executeUpiPayment({
          recipientName: recipient.name,
          recipientVpa: recipient.vpa,
          merchantId: recipient.merchantId,
          sourceBankId: selectedSourceBank?.id || '',
          amount: rawValidatedAmount,
          note: paymentNote.trim() || undefined,
          idempotencyKey,
          authGrantId: grant.authGrantId,
          authMethod: grant.authMethod,
        }),
      onStateUpdate: replaceServerState,
    });
  };

  return (
    <div className="px-5 pt-5 pb-28 space-y-5">
      {/* 1. RUPYO Pay Header + 2. Compact Autopay & UPI Settings Shortcuts */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-editorial text-[28px] text-[var(--rupyo-text)] leading-[1.08]">RUPYO Pay</h1>
          <p className="text-xs font-mono-tabular text-[var(--rupyo-muted)] mt-1 truncate">
            {primaryBank?.vpa || 'No UPI handle linked'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
          <button
            type="button"
            onClick={() => openRoute({ view: 'autopay' })}
            className="min-h-[38px] px-2.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] hover:border-[var(--rupyo-accent)]/45 text-[11.5px] font-medium text-[var(--rupyo-text)] flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" strokeWidth={1.7} />
            <span>Autopay</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCustomVpaEdit(primaryBank?.vpa || '');
              setUpiManageOpen(true);
            }}
            className="min-h-[38px] px-2.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] hover:border-[var(--rupyo-accent)]/45 text-[11.5px] font-medium text-[var(--rupyo-text)] flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" strokeWidth={1.7} />
            <span>UPI Settings</span>
          </button>
        </div>
      </header>

      {/* Quiet Mode Toggle: Pay / History */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
        <button
          type="button"
          onClick={() => setPayViewMode('scan')}
          className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            payViewMode === 'scan'
              ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] shadow-sm'
              : 'text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
          }`}
        >
          Scan &amp; Pay
        </button>
        <button
          type="button"
          onClick={() => setPayViewMode('history')}
          className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
            payViewMode === 'history'
              ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] shadow-sm'
              : 'text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
          }`}
        >
          History ({state.transactions.length})
        </button>
      </div>

      <AcademicDemoNotice compact />

      {payViewMode === 'scan' ? (
        <div className="space-y-5">
          {/* 3. Refined Compact QR Code Scanner */}
          <QrScannerViewport
            cameraPermissionGranted={state.consentPreferences.cameraAccess}
            onDecoded={(parsed) => {
              openConfirmationFor(
                {
                  name: parsed.name,
                  vpa: parsed.vpa,
                  maskedHandle: maskHandleClient(parsed.vpa),
                  sourceLabel: 'Decoded from UPI QR',
                },
                parsed.amount || ''
              );
              showToast(`UPI QR detected: ${maskHandleClient(parsed.vpa)}`, 'emerald');
            }}
            onErrorToast={(msg) => showToast(msg, 'amber')}
          />

          {/* 4. SEND MONEY — Prominent UPI ID / Mobile Number Search */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <h2 className="rupyo-label">Send Money</h2>
              {inputType && (
                <span className="text-[11px] text-[var(--rupyo-accent)]">
                  {inputType === 'mobile' ? 'Mobile Number' : 'UPI ID'}
                </span>
              )}
            </div>

            <div className="relative">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleResolveSearch();
                }}
                className={`flex items-center gap-2 p-1.5 pl-3.5 rounded-2xl bg-[var(--rupyo-surface)] border transition-colors duration-200 ${
                  searchFocused
                    ? 'border-[var(--rupyo-accent)]'
                    : 'border-[var(--rupyo-border)]'
                }`}
              >
                <Search className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" strokeWidth={1.75} />
                <input
                  id="send-money-search"
                  type="text"
                  value={lookupInput}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                  onChange={(e) => {
                    setLookupInput(e.target.value);
                    setLookupError('');
                    setResolvedPreview(null);
                  }}
                  placeholder="Search UPI ID or mobile number"
                  autoComplete="off"
                  className="flex-1 min-w-0 min-h-[42px] bg-transparent text-sm text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none"
                />
                {lookupInput && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setLookupInput('');
                      setLookupError('');
                      setResolvedPreview(null);
                    }}
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="submit"
                  disabled={resolving}
                  className="min-h-[42px] px-4 rounded-xl btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap disabled:opacity-55"
                >
                  {resolving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <span>Verify</span>
                  )}
                </button>
              </form>

              {/* Inline Suggestions Dropdown */}
              <AnimatePresence>
                {typingSuggestions.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="mt-2 rounded-2xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] divide-y divide-[var(--rupyo-border)] overflow-hidden"
                  >
                    {typingSuggestions.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setLookupInput(s.vpa);
                          void handleResolveSearch(s.vpa);
                        }}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--rupyo-surface-hover)] transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-[var(--rupyo-text)] truncate">{s.name}</p>
                          <p className="text-[11px] font-mono-tabular text-[var(--rupyo-muted)] truncate">{s.handle}</p>
                        </div>
                        <span className="text-[11px] text-[var(--rupyo-accent)] shrink-0">{s.kind}</span>
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Verified Recipient Smooth Reveal */}
            <AnimatePresence>
              {resolvedPreview?.resolved && resolvedPreview.recipientName && resolvedPreview.recipientVpa && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="p-3.5 rounded-2xl neo-card border border-[var(--rupyo-accent)]/40 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[var(--rupyo-accent-bg)] border border-[var(--rupyo-accent)]/35 flex items-center justify-center text-xs font-semibold text-[var(--rupyo-accent)] shrink-0">
                      {getInitials(resolvedPreview.recipientName)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-[13.5px] font-semibold text-[var(--rupyo-text)] truncate">
                          {resolvedPreview.recipientName}
                        </p>
                        <ShieldCheck className="w-3.5 h-3.5 text-[var(--rupyo-accent)] shrink-0" />
                      </div>
                      <p className="text-[11px] font-mono-tabular text-[var(--rupyo-muted)] truncate">
                        {resolvedPreview.maskedHandle || maskHandleClient(resolvedPreview.recipientVpa)}
                        {resolvedPreview.bankLabel ? ` · ${resolvedPreview.bankLabel}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openConfirmationFor({
                        name: resolvedPreview.recipientName!,
                        vpa: resolvedPreview.recipientVpa!,
                        maskedHandle: resolvedPreview.maskedHandle || maskHandleClient(resolvedPreview.recipientVpa!),
                        merchantId: resolvedPreview.merchantId || undefined,
                        bankLabel: resolvedPreview.bankLabel || undefined,
                        sourceLabel:
                          resolvedPreview.source === 'partner_merchant'
                            ? 'Verified Partner Merchant'
                            : resolvedPreview.source === 'provider'
                            ? 'Verified UPI Recipient'
                            : 'Saved Recent Payee',
                      })
                    }
                    className="min-h-[38px] px-3.5 rounded-xl btn-primary text-xs font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <span>Pay</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Honest Unverified / Error Message */}
            {lookupError && (
              <p className="text-xs text-[var(--rupyo-amber)] px-1 leading-relaxed">{lookupError}</p>
            )}
          </section>

          {/* 5. Partner Merchants */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="rupyo-label">Partner Merchants</h2>
              <button
                type="button"
                onClick={() => openRoute({ view: 'merchants' })}
                className="text-xs font-medium text-[var(--rupyo-accent)] hover:opacity-80 min-h-[28px] px-1 whitespace-nowrap"
              >
                View All
              </button>
            </div>

            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 -mx-5 px-5">
              {partnerCards.map((m) => {
                const mono = MERCHANT_MONOGRAM[m.id] || {
                  short: m.merchantName.slice(0, 2).toUpperCase(),
                  style: 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-accent)]',
                };
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (m.exactVpa) {
                        openConfirmationFor(
                          {
                            name: m.merchantName,
                            vpa: m.exactVpa,
                            maskedHandle: m.exactVpa,
                            merchantId: m.id,
                            sourceLabel: 'Verified Partner Merchant',
                          },
                          String(m.minSpend || 500)
                        );
                      } else if (m.exactCategory) {
                        openRoute({
                          view: 'bill-pay',
                          preselectedCategory: m.exactCategory as BillCategory,
                        });
                      }
                    }}
                    className="w-[168px] shrink-0 p-3.5 rounded-2xl neo-card hover:border-[var(--rupyo-accent)]/45 transition-colors text-left space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className={`w-9 h-9 rounded-xl border flex items-center justify-center text-[11px] font-semibold tracking-wider shrink-0 ${mono.style}`}
                      >
                        {mono.short}
                      </div>
                      <BadgePercent className="w-4 h-4 text-[var(--rupyo-accent)]/80 shrink-0" strokeWidth={1.6} />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-[13px] font-semibold text-[var(--rupyo-text)] truncate">{m.merchantName}</p>
                      <p className="text-[11px] text-[var(--rupyo-muted)] leading-snug line-clamp-2">
                        {m.campaignTitle}
                      </p>
                    </div>
                    <p className="text-[11px] text-[var(--rupyo-accent)] tabular-nums truncate">
                      Min {formatINR(m.minSpend)} · Up to {formatINR(m.maxCashback)}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 6. Recent Payees (Authenticated User Specific) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="rupyo-label">Recent Payees</h2>
              {recentPayees.length > 0 && (
                <span className="text-[11px] text-[var(--rupyo-muted)] tabular-nums">
                  {recentPayees.length} saved
                </span>
              )}
            </div>

            {recentPayees.length === 0 ? (
              <div className="p-4 rounded-2xl neo-card text-center">
                <p className="text-xs text-[var(--rupyo-muted)]">
                  Recipients you pay via UPI appear here for faster repeat transfers.
                </p>
              </div>
            ) : (
              <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-5 px-5">
                {recentPayees.slice(0, 8).map((payee) => (
                  <div
                    key={payee.id}
                    className="relative w-[112px] shrink-0 p-3 rounded-2xl neo-card hover:border-[var(--rupyo-accent)]/45 transition-colors flex flex-col items-center text-center gap-2 group"
                  >
                    <button
                      type="button"
                      aria-label={`Remove ${payee.name} from recent payees`}
                      disabled={removingPayeeId === payee.id}
                      onClick={(e) => void handleRemoveRecentPayee(e, payee.id)}
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] hover:bg-[var(--rupyo-inset)] transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSelectRecentPayee(payee)}
                      className="w-full flex flex-col items-center gap-1.5 pt-1"
                    >
                      <div className="w-11 h-11 rounded-full bg-[var(--rupyo-inset)] border border-[var(--rupyo-accent)]/30 flex items-center justify-center text-xs font-semibold text-[var(--rupyo-accent)]">
                        {getInitials(payee.name)}
                      </div>
                      <p className="text-xs font-medium text-[var(--rupyo-text)] truncate w-full">{payee.name}</p>
                      <p className="text-[11px] font-mono-tabular text-[var(--rupyo-muted)] truncate w-full">
                        {payee.maskedHandle}
                      </p>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Transaction History View */
        <div className="space-y-3.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--rupyo-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search payee, VPA, or reference"
                className="rupyo-input min-h-[44px] pl-10 pr-4"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowCategoryFilters((v) => !v)}
              aria-expanded={showCategoryFilters}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors ${
                showCategoryFilters || kindFilter !== 'All'
                  ? 'bg-[var(--rupyo-accent-bg)] border-[var(--rupyo-accent)]/40 text-[var(--rupyo-accent)]'
                  : 'bg-[var(--rupyo-surface)] border-[var(--rupyo-border)] text-[var(--rupyo-text)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters{kindFilter !== 'All' ? ' (1)' : ''}</span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
            {(
              [
                { id: 'All', label: 'All' },
                { id: 'Success', label: 'Success' },
                { id: 'Pending', label: 'Pending' },
                { id: 'Failed', label: 'Failed' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`min-h-[38px] rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  statusFilter === st.id
                    ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] shadow-sm'
                    : 'text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {showCategoryFilters && (
            <div className="p-3 rounded-xl neo-inset space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--rupyo-muted)]">Category</span>
                {kindFilter !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setKindFilter('All')}
                    className="text-[11px] font-medium text-[var(--rupyo-accent)]"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['All', 'UPI', 'Card Bill', 'Utility Bill', 'Loan EMI', 'Cashback', 'Reward'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindFilter(k)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border ${
                      kindFilter === k
                        ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-accent)]'
                        : 'bg-[var(--rupyo-surface)]/60 border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredTxns.length > 0 && (
            <NeoCard className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.08em] text-[var(--rupyo-muted)]">
                    Spending Summary
                  </p>
                  <p className="text-lg font-semibold font-mono-tabular text-[var(--rupyo-text)] mt-0.5">
                    {formatINR(spendingSummary.totalSpent)}
                  </p>
                </div>
                <div className="text-right space-y-0.5">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] hover:border-[var(--rupyo-accent)]/50 text-[11px] font-medium text-[var(--rupyo-accent)] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                  {spendingSummary.totalCredits > 0 && (
                    <p className="text-[11px] font-mono-tabular text-[var(--rupyo-success)]">
                      +{formatINR(spendingSummary.totalCredits)} credited
                    </p>
                  )}
                </div>
              </div>

              {spendingSummary.breakdown.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[var(--rupyo-border)]">
                  {spendingSummary.breakdown.map((item) => (
                    <div key={item.kind} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--rupyo-text-secondary)]">{item.kind}</span>
                        <span className="font-mono-tabular text-[var(--rupyo-text)]">
                          {formatINR(item.amount)} · {item.sharePct}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[var(--rupyo-inset)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--rupyo-accent)] transition-all duration-300"
                          style={{ width: `${Math.max(4, Math.min(100, item.sharePct))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </NeoCard>
          )}

          {filteredTxns.length === 0 ? (
            <NeoCard className="p-6 text-center space-y-3">
              <p className="text-sm font-semibold text-[var(--rupyo-text)]">No matching transactions</p>
              <p className="text-xs text-[var(--rupyo-muted)]">Try clearing your search or status filter.</p>
              <button
                type="button"
                onClick={() => {
                  setHistoryQuery('');
                  setKindFilter('All');
                  setStatusFilter('All');
                }}
                className="min-h-[42px] px-4 btn-primary text-xs font-semibold"
              >
                Reset Filters
              </button>
            </NeoCard>
          ) : (
            <div className="divide-y divide-[var(--rupyo-border)] border-y border-[var(--rupyo-border)]">
              {filteredTxns.map((txn) => (
                <button
                  key={txn.id}
                  type="button"
                  onClick={() => setSelectedTxn(txn)}
                  className="w-full py-3.5 flex items-center justify-between gap-3 text-left hover:opacity-85 transition-opacity"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
                      <TxnCategoryIcon kind={txn.kind} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium text-[var(--rupyo-text)] truncate">{txn.title}</p>
                      <p className="text-[11px] text-[var(--rupyo-muted)] truncate mt-0.5">
                        {txn.kind} · {txn.timestamp}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`text-[13.5px] font-semibold font-mono-tabular ${getTxnAmountColorClass(txn)}`}>
                      {formatTxnAmountDisplay(txn, 'Coins')}
                    </p>
                    {shouldShowTxnRowStatus(txn) && (
                      <p className={`text-[11px] ${getTxnStatusTextClass(txn)}`}>{txn.status}</p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Dedicated Payment Confirmation Bottom Sheet */}
      <BottomSheet
        open={confirmSheetOpen && Boolean(recipient)}
        onClose={() => {
          setConfirmSheetOpen(false);
          setConfirmStep('amount');
        }}
        title={recipient ? `Pay ${recipient.name}` : 'Pay Recipient'}
        subtitle={
          recipient
            ? `${recipient.maskedHandle}${recipient.bankLabel ? ` · ${recipient.bankLabel}` : ''}`
            : undefined
        }
      >
        {recipient && confirmStep === 'amount' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 text-[var(--rupyo-accent)] font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{recipient.sourceLabel}</span>
              </span>
              <span className="text-[var(--rupyo-muted)] tabular-nums">₹1 – ₹1,00,000</span>
            </div>

            <div className="space-y-2">
              <label htmlFor="upi-confirm-amount" className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Enter Amount
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-medium text-[var(--rupyo-muted)]">
                  ₹
                </span>
                <input
                  id="upi-confirm-amount"
                  type="text"
                  inputMode="decimal"
                  maxLength={10}
                  value={amount}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw.startsWith('-')) {
                      setAmount('');
                      return;
                    }
                    setAmount(sanitizeUpiAmountInput(raw));
                  }}
                  placeholder="0"
                  className={`rupyo-input min-h-[56px] pl-10 text-3xl font-semibold tabular-nums ${
                    amount.trim() && !amountValidation.valid ? 'border-[var(--rupyo-crimson)]' : ''
                  }`}
                />
              </div>
              {amount.trim() && !amountValidation.valid && amountValidation.error && (
                <p className="text-xs text-[var(--rupyo-crimson)]">{amountValidation.error}</p>
              )}
              <div className="flex gap-2">
                {['200', '500', '1000', '2500'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(preset)}
                    className="flex-1 min-h-[38px] rounded-lg bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] hover:border-[var(--rupyo-accent)]/50 text-xs font-mono-tabular text-[var(--rupyo-text)] transition-colors"
                  >
                    ₹{Number(preset).toLocaleString('en-IN')}
                  </button>
                ))}
              </div>
            </div>

            {upiCashback && upiCashback.eligible && (
              <div className="p-3 rounded-xl bg-[var(--rupyo-accent-bg)] border border-[var(--rupyo-accent)]/25 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0 text-[var(--rupyo-text)]">
                  <BadgePercent className="w-4 h-4 text-[var(--rupyo-accent)] shrink-0" />
                  <span className="truncate">{upiCashback.ruleLabel}</span>
                </div>
                <span className="font-semibold font-mono-tabular text-[var(--rupyo-accent)] shrink-0">
                  +{formatINR(upiCashback.amount)}
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="upi-note" className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Note (optional)
              </label>
              <input
                id="upi-note"
                type="text"
                maxLength={80}
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder="Dinner, rent, groceries..."
                className="rupyo-input text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="upi-source-select" className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Pay From
              </label>
              <select
                id="upi-source-select"
                value={selectedSourceBank?.id || ''}
                onChange={(e) => setSourceBankId(e.target.value)}
                className="rupyo-input text-sm"
              >
                {state.bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bankName} ({b.maskedAccount}) · {formatINR(b.balance)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={!amountValidation.valid}
              onClick={() => setConfirmStep('review')}
              className="w-full btn-primary font-semibold disabled:opacity-45"
            >
              Continue to Pay
            </button>
            <p className="text-[11px] text-center text-[var(--rupyo-muted)]">
              Simulated payment flow — no real money is debited.
            </p>
          </div>
        )}

        {recipient && confirmStep === 'review' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--rupyo-muted)]">Recipient</span>
                <span className="font-semibold text-[var(--rupyo-text)] truncate">{recipient.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--rupyo-muted)]">UPI Handle</span>
                <span className="font-mono-tabular text-[var(--rupyo-text)] truncate">{recipient.maskedHandle}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--rupyo-muted)]">Amount</span>
                <span className="text-base font-semibold font-mono-tabular text-[var(--rupyo-accent)]">
                  {amountValidation.formatted || formatINR(Number(amount) || 0)}
                </span>
              </div>
              {paymentNote.trim() && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--rupyo-muted)]">Note</span>
                  <span className="text-[var(--rupyo-text)] truncate">{paymentNote.trim()}</span>
                </div>
              )}
              <div className="flex justify-between gap-2 pt-2 border-t border-[var(--rupyo-border)]">
                <span className="text-[var(--rupyo-muted)]">Pay From</span>
                <span className="text-[var(--rupyo-text)] truncate">
                  {selectedSourceBank ? `${selectedSourceBank.bankName} ${selectedSourceBank.maskedAccount}` : 'Linked Account'}
                </span>
              </div>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmStep('amount')}
                className="flex-1 btn-secondary"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="flex-1 btn-primary font-semibold"
              >
                Authorize &amp; Pay
              </button>
            </div>
            <p className="text-[11px] text-center text-[var(--rupyo-muted)]">
              Uses RUPYO MPIN or Biometrics (up to ₹5,000). Bank UPI PIN is never requested.
            </p>
          </div>
        )}
      </BottomSheet>

      <AuthorizationSheet
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        amount={amountValidation.valid && amountValidation.normalizedAmount ? amountValidation.normalizedAmount : 0}
        title={`Pay ${recipient?.name || ''}`}
        subtitle={recipient?.maskedHandle || ''}
        paymentKind="upi"
        paymentMethod="UPI"
        bankLabel={
          selectedSourceBank
            ? `${selectedSourceBank.bankName} ${selectedSourceBank.maskedAccount}`
            : undefined
        }
        beneficiaryName={recipient?.name}
        onAuthorized={handleExecuteUpi}
      />

      {paymentResult && (
        <PaymentResultView
          result={paymentResult}
          language={state.language}
          onDone={() => {
            setPaymentResult(null);
            setRecipient(null);
            setLookupInput('');
            setResolvedPreview(null);
            setAmount('');
            setPaymentNote('');
          }}
          onReturnHome={() => {
            setPaymentResult(null);
            setRecipient(null);
            setActiveTab('home');
          }}
          onRetry={() => {
            setPaymentResult(null);
            setAuthOpen(true);
          }}
          onCheckStatus={
            paymentResult.transactionId && paymentResult.status === 'Pending'
              ? async () => {
                  const checked = await checkPendingTransactionStatus(paymentResult.transactionId!);
                  setPaymentResult((prev) =>
                    prev
                      ? {
                          ...prev,
                          status: checked.status,
                          statusReason: checked.reason,
                          cashbackEarned: checked.cashbackEarned ?? prev.cashbackEarned,
                          settleAfter:
                            checked.status === 'Pending' && checked.retryAfterSeconds
                              ? Date.now() + checked.retryAfterSeconds * 1000
                              : null,
                          message: checked.reason,
                        }
                      : null
                  );
                }
              : undefined
          }
          onShareFeedback={(msg) => showToast(msg, 'emerald')}
        />
      )}

      {/* Transaction Receipt BottomSheet */}
      <BottomSheet
        open={!!selectedTxn}
        onClose={() => setSelectedTxn(null)}
        title={selectedTxn?.title || 'Transaction Receipt'}
        subtitle={selectedTxn?.subtitle}
      >
        {selectedTxn && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset text-center space-y-1">
              <p className={`text-xs font-semibold ${getTxnReceiptHeaderClass(selectedTxn)}`}>
                {selectedTxn.kind} · {selectedTxn.status === 'Success' ? 'Successful' : selectedTxn.status}
              </p>
              <p className={`text-2xl font-bold font-mono-tabular ${getTxnAmountColorClass(selectedTxn)}`}>
                {formatTxnAmountDisplay(selectedTxn, 'Coins')}
              </p>
              <p className="text-[11px] text-[var(--rupyo-muted)]">
                {selectedTxn.statusReason ||
                  selectedTxn.failureReason ||
                  (selectedTxn.status === 'Failed'
                    ? t(state.language, 'failureNotice')
                    : selectedTxn.status === 'Pending'
                    ? t(state.language, 'txnExplanationPending')
                    : selectedTxn.direction === 'credit'
                    ? t(state.language, 'txnExplanationCredit')
                    : t(state.language, 'txnExplanationDebit'))}
              </p>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1.5 border-b border-[var(--rupyo-border)]">
                <span className="text-[var(--rupyo-muted)]">Reference ID</span>
                <span className="font-mono-tabular text-[var(--rupyo-text)]">{selectedTxn.referenceId}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[var(--rupyo-border)]">
                <span className="text-[var(--rupyo-muted)]">Payment Source</span>
                <span className="text-[var(--rupyo-text)]">{selectedTxn.paymentSource}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[var(--rupyo-border)]">
                <span className="text-[var(--rupyo-muted)]">Timestamp</span>
                <span className="text-[var(--rupyo-text)]">{selectedTxn.timestamp}</span>
              </div>
              {selectedTxn.cashbackEarned ? (
                <div className="flex justify-between py-1.5">
                  <span className="text-[var(--rupyo-accent)]">Cashback Credited</span>
                  <span className="font-mono-tabular font-semibold text-[var(--rupyo-accent)]">
                    +{formatINR(selectedTxn.cashbackEarned)}
                  </span>
                </div>
              ) : null}
            </div>

            {selectedTxn.status === 'Pending' && (
              <div className="p-3 rounded-xl bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/35 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--rupyo-amber)]">Settlement in progress</p>
                  <p className="text-[11px] text-[var(--rupyo-muted)]">Check for updated status</p>
                </div>
                <button
                  type="button"
                  disabled={checkingTxnId === selectedTxn.id}
                  onClick={async () => {
                    setCheckingTxnId(selectedTxn.id);
                    try {
                      const checked = await checkPendingTransactionStatus(selectedTxn.id);
                      if (checked.status !== 'Pending') {
                        setSelectedTxn((prev) =>
                          prev
                            ? {
                                ...prev,
                                status: checked.status,
                                statusReason: checked.reason,
                                failureReason: checked.reason,
                              }
                            : null
                        );
                      } else {
                        showToast(
                          checked.retryAfterSeconds
                            ? `Still pending — check again in ${checked.retryAfterSeconds}s`
                            : 'Still awaiting confirmation',
                          'amber'
                        );
                      }
                    } finally {
                      setCheckingTxnId(null);
                    }
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-amber)]/45 text-xs font-semibold text-[var(--rupyo-amber)] disabled:opacity-50 shrink-0"
                >
                  {checkingTxnId === selectedTxn.id ? 'Checking...' : 'Check Status'}
                </button>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* UPI Settings Sheet */}
      <BottomSheet
        open={upiManageOpen}
        onClose={() => setUpiManageOpen(false)}
        title="UPI Settings"
        subtitle="Manage your UPI ID, primary bank account & UPI Lite"
      >
        <div className="space-y-4">
          {state.bankAccounts.map((bank) => (
            <div key={bank.id} className="p-4 rounded-2xl neo-card space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Building className="w-4 h-4 text-[var(--rupyo-accent)] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--rupyo-text)] truncate">
                      {bank.bankName} {bank.maskedAccount}
                    </p>
                    <p className="text-xs text-[var(--rupyo-muted)] font-mono-tabular truncate">
                      {bank.vpa} · {bank.accountType}
                    </p>
                    <p className="text-[11px] text-[var(--rupyo-muted)] mt-0.5">
                      {bank.verificationStatus === 'verified' ? 'Verified Account' : 'Simulated · Unverified'}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs font-mono-tabular font-semibold text-[var(--rupyo-text)]">
                    {formatINR(bank.balance)}
                  </span>
                  <p className="text-[11px] text-[var(--rupyo-muted)]">Demo</p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPrimaryBank(bank.id)}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-medium border transition-colors ${
                    bank.isPrimary
                      ? 'bg-[var(--rupyo-accent-bg)] border-[var(--rupyo-accent)] text-[var(--rupyo-accent)]'
                      : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                  }`}
                >
                  {bank.isPrimary ? 'Primary Account' : 'Set Primary'}
                </button>

                {bank.accountType === 'Savings' && (
                  <button
                    type="button"
                    onClick={() => toggleUpiLite(bank.id)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-medium border transition-colors ${
                      bank.upiLiteEnabled
                        ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                        : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                    }`}
                  >
                    {bank.upiLiteEnabled ? `UPI Lite (${formatINR(bank.upiLiteBalance)})` : 'Enable UPI Lite'}
                  </button>
                )}
              </div>
            </div>
          ))}

          <div className="p-4 rounded-2xl neo-inset space-y-2.5">
            <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="vpa-edit">
              Customize Primary @rupyo Handle
            </label>
            <div className="flex gap-2">
              <input
                id="vpa-edit"
                type="text"
                value={customVpaEdit}
                onChange={(e) => setCustomVpaEdit(e.target.value)}
                className="rupyo-input min-h-[44px] text-xs font-mono-tabular"
              />
              <button
                type="button"
                onClick={() => {
                  if (primaryBank && customVpaEdit.trim()) {
                    void updateBankVpa(primaryBank.id, customVpaEdit.trim());
                  }
                }}
                className="min-h-[44px] px-3.5 btn-primary text-xs font-semibold shrink-0"
              >
                Save VPA
              </button>
            </div>
          </div>

          <div className="p-4 rounded-2xl neo-inset space-y-2.5">
            <p className="text-xs font-medium text-[var(--rupyo-muted)]">Add Bank Account (Simulated)</p>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Select Bank"
                value={newBankName}
                onChange={(e) => setNewBankName(e.target.value)}
                className="rupyo-input min-h-[44px] text-xs"
              >
                {INDIAN_BANKS.map((bank) => (
                  <option key={bank} value={bank}>
                    {bank}
                  </option>
                ))}
              </select>
              <input
                type="text"
                maxLength={4}
                placeholder="Last 4 digits"
                value={newBankLast4}
                onChange={(e) => setNewBankLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="rupyo-input min-h-[44px] text-xs font-mono-tabular"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!newBankName.trim() || newBankLast4.length !== 4) {
                  showToast('Select bank and enter 4-digit account suffix', 'amber');
                  return;
                }
                const firstName = state.userProfile.fullName.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '') || 'member';
                const shortBank = newBankName.split(' ')[0].toLowerCase();
                await linkBankAccount(newBankName, newBankLast4, `${firstName}.${shortBank}@rupyo`);
                setNewBankLast4('');
              }}
              className="w-full min-h-[44px] rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)]"
            >
              Add Simulated Account
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
