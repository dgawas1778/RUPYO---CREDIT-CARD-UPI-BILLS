import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgePercent,
  Building,
  Search,
  Send,
  Settings2,
} from 'lucide-react';
import { AuthorizationSheet } from '../../components/common/AuthorizationSheet';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { PaymentResultData, PaymentResultView } from '../../components/common/PaymentResultView';
import { QrScannerViewport } from '../../components/common/QrScannerViewport';
import { useApp } from '../../context/AppContext';
import { paymentService } from '../../services/paymentService';
import { Transaction, TransactionKind, TransactionStatus } from '../../types';
import { evaluateUpiCashback } from '../../utils/cashback';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';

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
    replaceServerState,
    reconcilePendingTransaction,
    setPrimaryBank,
    toggleUpiLite,
    updateBankVpa,
    linkBankAccount,
    showToast,
  } = useApp();

  const [vpaInput, setVpaInput] = useState('');
  const [recipient, setRecipient] = useState<{ name: string; vpa: string; merchantId?: string } | null>(null);
  const [amount, setAmount] = useState('');
  const [sourceBankId, setSourceBankId] = useState(
    state.bankAccounts.find((b) => b.isPrimary)?.id || state.bankAccounts[0]?.id || ''
  );
  const [simulateOutcome, setSimulateOutcome] = useState<TransactionStatus>('Success');
  const [authOpen, setAuthOpen] = useState(false);
  const [paymentResult, setPaymentResult] = useState<PaymentResultData | null>(null);

  const [upiManageOpen, setUpiManageOpen] = useState(false);
  const [customVpaEdit, setCustomVpaEdit] = useState(state.bankAccounts[0]?.vpa || 'aarav.k@rupyo');
  const [newBankName, setNewBankName] = useState(INDIAN_BANKS[3]);
  const [newBankLast4, setNewBankLast4] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'All' | TransactionKind>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | TransactionStatus>('All');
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

  const upiCashback = recipient
    ? evaluateUpiCashback(
        recipient.name,
        recipient.vpa,
        Number(amount) || 0,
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
    setPaymentResult(null);
  };

  const handleExecuteUpi = async () => {
    if (!recipient) return;
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) return;

    const sourceLabel = selectedSourceBank
      ? `${selectedSourceBank.bankName} (${selectedSourceBank.maskedAccount})`
      : 'Linked UPI Account';

    setAuthOpen(false);
    setPaymentResult({
      phase: 'PROCESSING',
      status: 'Pending',
      title: recipient.name,
      subtitle: recipient.vpa,
      amount: amt,
      referenceId: 'Processing...',
      timestamp: 'Now',
      paymentSource: sourceLabel,
      cashbackEarned: 0,
      message: 'Transmitting NPCI UPI collect/pay request...',
    });

    const idempotencyKey = `upi-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const res = await paymentService.executeUpiPayment({
      recipientName: recipient.name,
      recipientVpa: recipient.vpa,
      merchantId: recipient.merchantId,
      sourceBankId: selectedSourceBank?.id || '',
      amount: amt,
      simulateOutcome,
      idempotencyKey,
    });

    if (res.state) {
      replaceServerState(res.state);
    }

    setPaymentResult({
      transactionId: res.transactionId,
      phase: 'DONE',
      status: res.status,
      title: recipient.name,
      subtitle: recipient.vpa,
      amount: res.amount || amt,
      referenceId: res.referenceId,
      timestamp: res.timestamp,
      paymentSource: sourceLabel,
      cashbackEarned: res.cashbackEarned || 0,
      message: res.message,
    });
  };

  const getTxnAmountColor = (txn: Transaction): string => {
    if (txn.status === 'Pending') return 'text-[#FFB800]';
    if (txn.status === 'Failed') return 'text-[#FF3B30]';
    if (txn.direction === 'credit') return 'text-[#00E54F]';
    return 'text-[#FF3B30]';
  };

  return (
    <div className="px-4 pt-4 pb-28 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-[var(--rupyo-text)]">RUPYO Pay</h1>
          <p className="text-xs text-[var(--rupyo-muted)]">
            {state.bankAccounts.find((b) => b.isPrimary)?.vpa || 'aarav.k@rupyo'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setUpiManageOpen(true)}
          className="min-h-[44px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center gap-1.5"
        >
          <Settings2 className="w-4 h-4 text-[var(--rupyo-accent)]" />
          <span>Manage UPI</span>
        </button>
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
              setSimulateOutcome('Success');
              setAuthOpen(true);
            }}
            onReconcile={
              paymentResult.transactionId && paymentResult.status === 'Pending'
                ? async (outcome) => {
                    await reconcilePendingTransaction(paymentResult.transactionId!, outcome);
                    setPaymentResult((prev) =>
                      prev
                        ? {
                            ...prev,
                            status: outcome,
                            message:
                              outcome === 'Success'
                                ? 'NPCI confirmed settlement cleanly with no duplicate debit.'
                                : 'Hold released back to your available bank balance.',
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
                <p className="text-xs text-[var(--rupyo-accent)] font-medium">✓ Verified UPI Recipient</p>
                <h2 className="text-lg font-bold text-[var(--rupyo-text)] mt-0.5">{recipient.name}</h2>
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
              <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="upi-amount">
                Amount (₹)
              </label>
              <input
                id="upi-amount"
                type="number"
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full min-h-[56px] px-4 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-3xl font-bold font-mono-tabular text-[var(--rupyo-text)] focus:outline-none focus:border-[var(--rupyo-accent)]"
              />
              <div className="flex gap-2">
                {['200', '500', '1000', '2500'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(preset)}
                    className="flex-1 min-h-[40px] rounded-lg bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-mono-tabular text-[var(--rupyo-text)] hover:border-[var(--rupyo-accent)]"
                  >
                    +₹{preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Exact Partner Cashback Check */}
            {upiCashback && (
              <div
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                  upiCashback.eligible
                    ? 'bg-[#00E54F]/10 border-[#00E54F]/40 text-[var(--rupyo-accent)]'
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
                Pay From (Bank or RuPay Credit UPI)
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

            <div className="p-3 rounded-xl neo-inset flex items-center justify-between gap-2">
              <span className="text-xs text-[var(--rupyo-muted)]">Settlement Outcome:</span>
              <div className="flex gap-1.5">
                {(['Success', 'Pending', 'Failed'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setSimulateOutcome(status)}
                    className={`px-2.5 min-h-[34px] rounded-lg text-[11px] font-medium ${
                      simulateOutcome === status
                        ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] border border-[var(--rupyo-accent)]'
                        : 'text-[var(--rupyo-muted)]'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={!amount || Number(amount) <= 0}
              onClick={() => setAuthOpen(true)}
              className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-45"
            >
              Pay {amount && Number(amount) > 0 ? formatINR(Number(amount)) : 'Now'}
            </button>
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
                  className="min-h-[48px] px-4 rounded-xl neo-button-volt font-semibold text-xs flex items-center gap-1.5 shrink-0"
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
        /* Transaction History View with Strict RED / GREEN / YELLOW Coding */
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--rupyo-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search merchant, VPA, or reference ID"
              className="w-full min-h-[48px] pl-10 pr-4 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none focus:border-[var(--rupyo-accent)]"
            />
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {(['All', 'UPI', 'Card Bill', 'Utility Bill', 'Loan EMI', 'Cashback', 'Reward'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`shrink-0 min-h-[40px] px-3.5 rounded-xl text-xs font-medium border ${
                  kindFilter === k
                    ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                    : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                }`}
              >
                {k}
              </button>
            ))}
          </div>

          <div className="flex gap-1.5">
            {(['All', 'Success', 'Pending', 'Failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`flex-1 min-h-[38px] rounded-lg text-xs font-medium border ${
                  statusFilter === st
                    ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-text)]/40 text-[var(--rupyo-text)]'
                    : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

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
                className="min-h-[44px] px-4 rounded-xl neo-button-volt text-xs font-semibold"
              >
                Reset Filters
              </button>
            </NeoCard>
          ) : (
            <div className="space-y-2">
              {filteredTxns.map((txn) => {
                const isCredit = txn.direction === 'credit';
                const isPending = txn.status === 'Pending';
                const isFailed = txn.status === 'Failed';

                return (
                  <button
                    key={txn.id}
                    type="button"
                    onClick={() => setSelectedTxn(txn)}
                    className="w-full p-3.5 rounded-2xl neo-card flex items-center justify-between gap-3 text-left hover:border-[var(--rupyo-accent)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center shrink-0">
                        {isCredit ? (
                          <ArrowDownLeft className="w-4 h-4 text-[#00E54F]" />
                        ) : (
                          <ArrowUpRight
                            className={`w-4 h-4 ${isPending ? 'text-[#FFB800]' : 'text-[#FF3B30]'}`}
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--rupyo-text)] truncate">{txn.title}</p>
                        <p className="text-xs text-[var(--rupyo-muted)] truncate">
                          {txn.kind} · {txn.timestamp}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-sm font-bold font-mono-tabular ${getTxnAmountColor(txn)}`}>
                        {isCredit ? '+' : isPending || isFailed ? '' : '-'}
                        {txn.kind === 'Reward' && txn.direction === 'debit'
                          ? `${txn.amount.toLocaleString('en-IN')} Coins`
                          : formatINR(txn.amount)}
                      </p>
                      <p
                        className={`text-[11px] font-medium ${
                          txn.cashbackEarned
                            ? 'text-[#00E54F]'
                            : txn.status === 'Success'
                            ? isCredit
                              ? 'text-[#00E54F]'
                              : 'text-[var(--rupyo-muted)]'
                            : txn.status === 'Pending'
                            ? 'text-[#FFB800]'
                            : 'text-[#FF3B30]'
                        }`}
                      >
                        {txn.cashbackEarned ? `+${formatINR(txn.cashbackEarned)} Cashback` : txn.status}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <AuthorizationSheet
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        amount={Number(amount) || 0}
        title={`Pay ${recipient?.name || ''}`}
        subtitle={recipient?.vpa || ''}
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
              <p
                className={`text-xs font-semibold ${
                  selectedTxn.status === 'Pending'
                    ? 'text-[#FFB800]'
                    : selectedTxn.status === 'Failed'
                    ? 'text-[#FF3B30]'
                    : 'text-[#00E54F]'
                }`}
              >
                {selectedTxn.kind} · {selectedTxn.status}
              </p>
              <p className={`text-2xl font-bold font-mono-tabular ${getTxnAmountColor(selectedTxn)}`}>
                {selectedTxn.direction === 'credit' ? '+' : selectedTxn.status === 'Success' ? '-' : ''}
                {selectedTxn.kind === 'Reward' && selectedTxn.direction === 'debit'
                  ? `${selectedTxn.amount.toLocaleString('en-IN')} Coins`
                  : formatINR(selectedTxn.amount)}
              </p>
              <p className="text-[11px] text-[var(--rupyo-muted)]">
                {selectedTxn.status === 'Failed'
                  ? selectedTxn.failureReason || t(state.language, 'failureNotice')
                  : selectedTxn.status === 'Pending'
                  ? t(state.language, 'txnExplanationPending')
                  : selectedTxn.direction === 'credit'
                  ? t(state.language, 'txnExplanationCredit')
                  : t(state.language, 'txnExplanationDebit')}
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
                  <span className="text-[#00E54F]">Cashback Credited</span>
                  <span className="font-mono-tabular font-semibold text-[#00E54F]">
                    +{formatINR(selectedTxn.cashbackEarned)}
                  </span>
                </div>
              ) : null}
              {selectedTxn.coinsEarned ? (
                <div className="flex justify-between py-1.5">
                  <span className="text-[#00E54F]">Coins Earned</span>
                  <span className="font-mono-tabular text-[#00E54F]">
                    +{selectedTxn.coinsEarned.toLocaleString('en-IN')}
                  </span>
                </div>
              ) : null}
            </div>

            {selectedTxn.status === 'Pending' && (
              <div className="p-3 rounded-2xl bg-[#FFB800]/10 border border-[#FFB800]/35 space-y-2">
                <p className="text-xs font-semibold text-[#FFB800]">Reconcile Pending Settlement</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await reconcilePendingTransaction(selectedTxn.id, 'Success');
                      setSelectedTxn(null);
                    }}
                    className="min-h-[42px] px-2 rounded-xl bg-[#00E54F] text-[#061A0C] text-xs font-semibold"
                  >
                    {t(state.language, 'reconcileSuccess')}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await reconcilePendingTransaction(selectedTxn.id, 'Failed');
                      setSelectedTxn(null);
                    }}
                    className="min-h-[42px] px-2 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)]"
                  >
                    {t(state.language, 'reconcileRelease')}
                  </button>
                </div>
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
                      <p className="text-[11px] text-[#FFB800] font-mono-tabular mt-0.5">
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
                      ? 'bg-[#00E54F]/15 border-[#00E54F] text-[var(--rupyo-accent)]'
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
                className="min-h-[44px] px-3.5 rounded-xl neo-button-volt text-xs font-semibold"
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
