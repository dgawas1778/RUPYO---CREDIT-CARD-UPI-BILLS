import React, { useMemo, useState } from 'react';
import {
  BadgePercent,
  Building,
  RefreshCw,
  Search,
  Send,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import { AuthorizationSheet, AuthorizedGrantPayload } from '../../components/common/AuthorizationSheet';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { PaymentResultView } from '../../components/common/PaymentResultView';
import { QrScannerViewport } from '../../components/common/QrScannerViewport';
import { TxnCategoryIcon } from '../../components/common/TxnCategoryIcon';
import { useApp } from '../../context/AppContext';
import { usePaymentProcessor } from '../../hooks/usePaymentProcessor';
import { paymentService } from '../../services/paymentService';
import { Transaction, TransactionKind, TransactionStatus } from '../../types';
import { evaluateUpiCashback } from '../../utils/cashback';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';
import {
  sanitizeUpiAmountInput,
  validateUpiAmountInput,
} from '../../../shared/paymentValidation';
import {
  formatTxnAmountDisplay,
  getTxnAmountColorClass,
  getTxnReceiptHeaderClass,
  getTxnStatusTextClass,
  shouldShowTxnRowStatus,
} from '../../utils/transactionDisplay';

const QUICK_PAYEES = [
  { name: 'Swiggy Checkout', vpa: 'swiggy@icici', merchantId: 'm-swiggy', defaultAmt: '690', partner: true },
  { name: 'Blue Tokai Roasters', vpa: 'bluetokai.blr@okhdfcbank', merchantId: 'm-bluetokai', defaultAmt: '420', partner: true },
  { name: 'Uber India', vpa: 'uber@axisbank', merchantId: 'm-uber', defaultAmt: '340', partner: true },
  { name: 'Kuber Stores', vpa: 'kuber.stores@okaxis', defaultAmt: '580', partner: false },
  { name: 'Rohan Deshmukh', vpa: 'rohan.d@okicici', defaultAmt: '1250', partner: false },
];

const INDIAN_BANKS = [
  'HDFC Bank',
  'ICICI Bank',
  'State Bank of India',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'IDFC FIRST Bank',
  'Federal Bank',
];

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
  const [vpaInput, setVpaInput] = useState('');
  const [recipient, setRecipient] = useState<{ name: string; vpa: string; merchantId?: string } | null>(null);
  const [amount, setAmount] = useState('');
  const [sourceBankId, setSourceBankId] = useState(
    state.bankAccounts.find((b) => b.isPrimary)?.id || state.bankAccounts[0]?.id || ''
  );
  const [authOpen, setAuthOpen] = useState(false);
  const [checkingTxnId, setCheckingTxnId] = useState<string | null>(null);

  const [upiManageOpen, setUpiManageOpen] = useState(false);
  const [customVpaEdit, setCustomVpaEdit] = useState(state.bankAccounts[0]?.vpa || 'aarav.k@rupyo');
  const [newBankName, setNewBankName] = useState(INDIAN_BANKS[3]);
  const [newBankLast4, setNewBankLast4] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'All' | TransactionKind>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | TransactionStatus>('All');
  const [showCategoryFilters, setShowCategoryFilters] = useState(false);
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);

  const filteredTxns = useMemo(() => {
    return state.transactions.filter((txn) => {
      const matchesKind = kindFilter === 'All' || txn.kind === kindFilter;
      const matchesStatus = statusFilter === 'All' || txn.status === statusFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        txn.title.toLowerCase().includes(q) ||
        txn.subtitle.toLowerCase().includes(q) ||
        txn.referenceId.toLowerCase().includes(q);
      return matchesKind && matchesStatus && matchesQuery;
    });
  }, [state.transactions, kindFilter, statusFilter, searchQuery]);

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
    state.bankAccounts.find((b) => b.id === sourceBankId) ||
    state.bankAccounts.find((b) => b.isPrimary) ||
    state.bankAccounts[0];

  const handleVerifyVpa = () => {
    const cleaned = vpaInput.trim();
    if (!cleaned) {
      showToast('Enter a UPI ID or 10-digit mobile number', 'amber');
      return;
    }
    const isPhone = /^\d{10}$/.test(cleaned);
    const resolvedVpa = isPhone ? `${cleaned}@rupyo` : cleaned.includes('@') ? cleaned.toLowerCase() : `${cleaned.toLowerCase()}@okaxis`;
    const matchedQuick = QUICK_PAYEES.find((q) => q.vpa.toLowerCase() === resolvedVpa);
    const displayName = matchedQuick
      ? matchedQuick.name
      : isPhone
      ? `Mobile Contact (${cleaned.slice(0, 2)}XXX ${cleaned.slice(-3)})`
      : resolvedVpa.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());

    setRecipient({ name: displayName, vpa: resolvedVpa, merchantId: matchedQuick?.merchantId });
    setAmount(matchedQuick?.defaultAmt || '500');
    clearPaymentResult();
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
    const idempotencyKey = `upi-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    await runPayment({
      title: recipient.name,
      subtitle: recipient.vpa,
      amount: amt,
      paymentMethod: 'UPI',
      paymentSource: sourceLabel,
      fallbackErrorMessage: 'Unable to reach payment gateway. Please try again.',
      execute: () =>
        paymentService.executeUpiPayment({
          recipientName: recipient.name,
          recipientVpa: recipient.vpa,
          merchantId: recipient.merchantId,
          sourceBankId: selectedSourceBank?.id || '',
          amount: rawValidatedAmount,
          idempotencyKey,
          authGrantId: grant.authGrantId,
          authMethod: grant.authMethod,
        }),
      onStateUpdate: replaceServerState,
    });
  };

  return (
    <div className="px-5 pt-6 pb-28 space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="font-editorial text-[26px] text-[var(--rupyo-text)] leading-tight">RUPYO Pay</h1>
          <p className="text-xs font-mono-tabular text-[var(--rupyo-muted)] mt-0.5">
            {state.bankAccounts.find((b) => b.isPrimary)?.vpa || 'aarav.k@rupyo'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openRoute({ view: 'autopay' })}
            className="min-h-[40px] px-2.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center gap-1.5 hover:border-[var(--rupyo-border-strong)] transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
            <span>Autopay</span>
          </button>
          <button
            type="button"
            onClick={() => setUpiManageOpen(true)}
            className="min-h-[40px] px-2.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center gap-1.5 hover:border-[var(--rupyo-border-strong)] transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5 text-[var(--rupyo-muted)]" />
            <span>Manage</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
        <button
          type="button"
          onClick={() => setPayViewMode('scan')}
          className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
            payViewMode === 'scan' ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] shadow-sm' : 'text-[var(--rupyo-muted)]'
          }`}
        >
          Scan &amp; Pay
        </button>
        <button
          type="button"
          onClick={() => setPayViewMode('history')}
          className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
            payViewMode === 'history' ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] shadow-sm' : 'text-[var(--rupyo-muted)]'
          }`}
        >
          Transaction History ({state.transactions.length})
        </button>
      </div>

      {payViewMode === 'scan' ? (
        paymentResult ? (
          <PaymentResultView
            result={paymentResult}
            language={state.language}
            onDone={() => {
              setPaymentResult(null);
              setRecipient(null);
              setVpaInput('');
              setAmount('');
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
        ) : recipient ? (
          <NeoCard className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--rupyo-border)]">
              <div>
                <p className="text-xs text-[var(--rupyo-success)] font-medium">✓ Verified UPI Recipient</p>
                <h2 className="text-lg font-semibold text-[var(--rupyo-text)] mt-0.5">{recipient.name}</h2>
                <p className="text-xs text-[var(--rupyo-muted)] font-mono-tabular">{recipient.vpa}</p>
              </div>
              <button
                type="button"
                onClick={() => setRecipient(null)}
                className="min-h-[44px] px-3 text-xs text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]"
              >
                Change
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="upi-amount">
                  Amount (₹)
                </label>
                <span className="text-[11px] text-[var(--rupyo-muted)] tabular-nums">
                  ₹1 – ₹1,00,000 (simulated demo cap)
                </span>
              </div>
              <input
                id="upi-amount"
                type="text"
                inputMode="decimal"
                maxLength={10}
                value={amount}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw.startsWith('-')) {
                    setAmount('');
                    showToast('Negative amounts are not allowed.', 'amber');
                    return;
                  }
                  setAmount(sanitizeUpiAmountInput(raw));
                }}
                placeholder="0"
                aria-invalid={Boolean(amount.trim() && !amountValidation.valid)}
                className={`w-full min-h-[56px] px-4 rounded-xl bg-[var(--rupyo-inset)] border text-3xl font-bold font-mono-tabular text-[var(--rupyo-text)] focus:outline-none ${
                  amount.trim() && !amountValidation.valid
                    ? 'border-[var(--rupyo-crimson)] focus:border-[var(--rupyo-crimson)]'
                    : 'border-[var(--rupyo-border)] focus:border-[var(--rupyo-accent)]'
                }`}
              />
              {amount.trim() && !amountValidation.valid && amountValidation.error && (
                <p className="text-xs text-[var(--rupyo-crimson)]">{amountValidation.error}</p>
              )}
              <div className="flex gap-2">
                {['200', '500', '1000', '2500'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(preset)}
                    className="flex-1 min-h-[40px] rounded-lg bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-mono-tabular text-[var(--rupyo-text)] hover:border-[var(--rupyo-accent)]"
                  >
                    +₹{Number(preset).toLocaleString('en-IN')}
                  </button>
                ))}
              </div>
            </div>

            {/* Exact Partner Cashback Check */}
            {upiCashback && (
              <div
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                  upiCashback.eligible
                    ? 'bg-[var(--rupyo-success-bg)] border-[var(--rupyo-success)]/30 text-[var(--rupyo-success)]'
                    : 'neo-inset text-[var(--rupyo-muted)]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <BadgePercent className="w-4 h-4 shrink-0" />
                  <span className="leading-snug">
                    {state.language === 'hi' && upiCashback.ruleLabelHi ? upiCashback.ruleLabelHi : upiCashback.ruleLabel}
                  </span>
                </div>
                {upiCashback.eligible && (
                  <span className="font-mono-tabular font-bold shrink-0">+{formatINR(upiCashback.amount)}</span>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="upi-source">
                Pay From
              </label>
              <select
                id="upi-source"
                value={selectedSourceBank?.id || ''}
                onChange={(e) => setSourceBankId(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)]"
              >
                {state.bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bankName} ({b.maskedAccount}) · Available {formatINR(b.balance)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={!amountValidation.valid}
              onClick={() => {
                if (amountValidation.valid) {
                  setAuthOpen(true);
                }
              }}
              className="w-full btn-primary font-semibold text-sm disabled:opacity-45"
            >
              {amountValidation.valid && amountValidation.formatted
                ? `Confirm & Pay ${amountValidation.formatted}`
                : 'Confirm & Pay'}
            </button>
            <p className="text-[11px] text-center text-[var(--rupyo-muted)]">
              Simulated educational MVP payment — no real money is debited.
            </p>
          </NeoCard>
        ) : (
          <>
            <QrScannerViewport
              cameraPermissionGranted={state.consentPreferences.cameraAccess}
              onDecoded={(parsed) => {
                setRecipient({ name: parsed.name, vpa: parsed.vpa });
                if (parsed.amount) setAmount(parsed.amount);
                else setAmount('350');
                showToast(`Decoded UPI QR: ${parsed.vpa}`, 'emerald');
              }}
              onErrorToast={(msg) => showToast(msg, 'amber')}
            />

            <NeoCard className="p-4 space-y-3">
              <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="manual-vpa">
                Send to UPI ID or Mobile Number
              </label>
              <div className="flex gap-2">
                <input
                  id="manual-vpa"
                  type="text"
                  value={vpaInput}
                  onChange={(e) => setVpaInput(e.target.value)}
                  placeholder="name@okhdfcbank or 98XXXXXXXX"
                  className="flex-1 min-h-[48px] px-3.5 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none focus:border-[var(--rupyo-accent)]"
                />
                <button
                  type="button"
                  onClick={handleVerifyVpa}
                  className="min-h-[48px] px-4 btn-primary text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Pay</span>
                </button>
              </div>

              <div className="pt-1 space-y-2">
                <p className="text-xs text-[var(--rupyo-muted)]">Verified Payees &amp; Partner Merchants</p>
                <div className="flex gap-2 overflow-x-auto no-scrollbar">
                  {QUICK_PAYEES.map((m) => (
                    <button
                      key={m.vpa}
                      type="button"
                      onClick={() => {
                        setRecipient({ name: m.name, vpa: m.vpa, merchantId: m.merchantId });
                        setAmount(m.defaultAmt);
                      }}
                      className="shrink-0 min-h-[48px] px-3.5 py-2 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] hover:border-[var(--rupyo-accent)] text-left"
                    >
                      <p className="text-xs font-medium text-[var(--rupyo-text)]">{m.name}</p>
                      <p className="text-[11px] font-mono-tabular text-[var(--rupyo-muted)]">
                        {m.partner ? 'Partner Cashback · ' : 'Standard · '}
                        {m.vpa}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </NeoCard>
          </>
        )
      ) : (
        /* Transaction History View with Status Tabs & Collapsible Category Filters */
        <div className="space-y-3.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--rupyo-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search payee, VPA, or reference"
                className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none focus:border-[var(--rupyo-accent)]"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowCategoryFilters((v) => !v)}
              aria-expanded={showCategoryFilters}
              className={`min-h-[46px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors ${
                showCategoryFilters || kindFilter !== 'All'
                  ? 'bg-[var(--rupyo-accent-bg)] border-[var(--rupyo-accent)]/40 text-[var(--rupyo-accent)]'
                  : 'bg-[var(--rupyo-surface)] border-[var(--rupyo-border)] text-[var(--rupyo-text)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters{kindFilter !== 'All' ? ' (1)' : ''}</span>
            </button>
          </div>

          {/* Primary Status Tabs */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
            {(
              [
                { id: 'All', label: 'All' },
                { id: 'Success', label: 'Successful' },
                { id: 'Pending', label: 'Pending' },
                { id: 'Failed', label: 'Failed' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`min-h-[38px] rounded-lg text-[11px] font-semibold transition-colors ${
                  statusFilter === st.id
                    ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] shadow-sm'
                    : 'text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {/* Collapsible Secondary Category Filters */}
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

          {filteredTxns.length === 0 ? (
            <NeoCard className="p-6 text-center space-y-3">
              <p className="text-sm font-semibold text-[var(--rupyo-text)]">No matching transactions</p>
              <p className="text-xs text-[var(--rupyo-muted)]">Try clearing your search or status filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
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
                        <p className={`text-[11px] ${getTxnStatusTextClass(txn)}`}>
                          {txn.status}
                        </p>
                      )}
                    </div>
                  </button>
              ))}
            </div>
          )}
        </div>
      )}

      <AuthorizationSheet
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        amount={amountValidation.valid && amountValidation.normalizedAmount ? amountValidation.normalizedAmount : 0}
        title={`Pay ${recipient?.name || ''}`}
        subtitle={recipient?.vpa || ''}
        paymentMethod="UPI"
        bankLabel={
          selectedSourceBank
            ? `${selectedSourceBank.bankName} ${selectedSourceBank.maskedAccount} · ${selectedSourceBank.vpa}`
            : undefined
        }
        beneficiaryName={recipient?.name}
        onAuthorized={handleExecuteUpi}
      />

      {/* Transaction Receipt & Pending Reconciliation BottomSheet */}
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
                  <span className="text-[var(--rupyo-success)]">Cashback Credited</span>
                  <span className="font-mono-tabular font-semibold text-[var(--rupyo-success)]">
                    +{formatINR(selectedTxn.cashbackEarned)}
                  </span>
                </div>
              ) : null}
              {selectedTxn.coinsEarned ? (
                <div className="flex justify-between py-1.5">
                  <span className="text-[var(--rupyo-accent)]">Coins Earned</span>
                  <span className="font-mono-tabular text-[var(--rupyo-accent)]">
                    +{selectedTxn.coinsEarned.toLocaleString('en-IN')}
                  </span>
                </div>
              ) : null}
            </div>

            {selectedTxn.status === 'Pending' && (
              <div className="p-3 rounded-xl bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/35 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--rupyo-amber)]">Settlement in progress</p>
                  <p className="text-[11px] text-[var(--rupyo-muted)]">Check for updated bank status</p>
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

      {/* UPI & Bank Accounts Sheet */}
      <BottomSheet
        open={upiManageOpen}
        onClose={() => setUpiManageOpen(false)}
        title="UPI & Bank Accounts"
        subtitle="Manage linked Indian banks, holds, UPI Lite & custom @rupyo VPA"
      >
        <div className="space-y-4">
          {state.bankAccounts.map((bank) => (
            <div key={bank.id} className="p-4 rounded-2xl neo-card space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <Building className="w-4 h-4 text-[var(--rupyo-accent)] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-[var(--rupyo-text)]">
                      {bank.bankName} {bank.maskedAccount}
                    </p>
                    <p className="text-xs text-[var(--rupyo-muted)] font-mono-tabular">
                      {bank.vpa} · {bank.ifsc} · {bank.accountType}
                    </p>
                    {(bank.pendingDebits > 0 || bank.applicableHolds > 0) && (
                      <p className="text-[11px] text-[var(--rupyo-amber)] font-mono-tabular mt-0.5">
                        Ledger {formatINR(bank.ledgerBalance)} · Holds/Pending{' '}
                        {formatINR(bank.pendingDebits + bank.applicableHolds)}
                      </p>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-xs font-mono-tabular font-bold text-[var(--rupyo-text)]">
                    {formatINR(bank.balance)}
                  </span>
                  <p className="text-[10px] text-[var(--rupyo-muted)]">Available</p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPrimaryBank(bank.id)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-medium border ${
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
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-medium border ${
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
                className="flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-mono-tabular text-[var(--rupyo-text)]"
              />
              <button
                type="button"
                onClick={() => {
                  const primary = state.bankAccounts.find((b) => b.isPrimary) || state.bankAccounts[0];
                  if (primary && customVpaEdit.trim()) {
                    void updateBankVpa(primary.id, customVpaEdit.trim());
                  }
                }}
                className="min-h-[44px] px-3.5 btn-primary text-xs font-semibold"
              >
                Save VPA
              </button>
            </div>
          </div>

          <div className="p-4 rounded-2xl neo-inset space-y-2.5">
            <p className="text-xs font-medium text-[var(--rupyo-muted)]">Link Another Indian Bank Account</p>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Select Indian Bank"
                value={newBankName}
                onChange={(e) => setNewBankName(e.target.value)}
                className="min-h-[44px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs text-[var(--rupyo-text)]"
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
                className="min-h-[44px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-mono-tabular text-[var(--rupyo-text)]"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!newBankName.trim() || newBankLast4.length !== 4) {
                  showToast('Select bank and enter 4-digit account suffix', 'amber');
                  return;
                }
                const firstName = state.userProfile.fullName.split(' ')[0].toLowerCase() || 'member';
                const shortBank = newBankName.split(' ')[0].toLowerCase();
                await linkBankAccount(newBankName, newBankLast4, `${firstName}.${shortBank}@rupyo`);
                setNewBankLast4('');
              }}
              className="w-full min-h-[44px] rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-semibold text-[var(--rupyo-text)]"
            >
              Link Bank Account
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
