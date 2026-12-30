import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BadgePercent, Search, ShieldCheck, X } from 'lucide-react';
import { AcademicDemoNotice } from '../../components/common/AcademicDemoNotice';
import { AuthorizationSheet, AuthorizedGrantPayload } from '../../components/common/AuthorizationSheet';
import { BottomSheet } from '../../components/common/BottomSheet';
import { PaymentResultView } from '../../components/common/PaymentResultView';
import { useApp } from '../../context/AppContext';
import { usePaymentProcessor } from '../../hooks/usePaymentProcessor';
import { paymentService } from '../../services/paymentService';
import type { BillCategory, CashbackMerchantCampaign } from '../../types';
import { evaluateUpiCashback } from '../../utils/cashback';
import { formatINR } from '../../utils/formatters';
import { sanitizeUpiAmountInput, validateUpiAmountInput } from '../../../shared/paymentValidation';

const MONOGRAM_STYLES: Record<string, { bg: string; text: string; short: string }> = {
  'camp-swiggy': { bg: 'bg-[#2A2016] border-[#D6C28A]/25', text: 'text-[#E8D5A3]', short: 'SW' },
  'camp-bluetokai': { bg: 'bg-[#1C2224] border-[#D6C28A]/25', text: 'text-[#D6C28A]', short: 'BT' },
  'camp-uber': { bg: 'bg-[#1A1A1D] border-[#D6C28A]/25', text: 'text-[#F5F3EF]', short: 'UB' },
  'camp-cc': { bg: 'bg-[#211E19] border-[#D6C28A]/25', text: 'text-[#D6C28A]', short: 'CC' },
  'camp-elec': { bg: 'bg-[#1E211C] border-[#D6C28A]/25', text: 'text-[#D6C28A]', short: 'EL' },
  'camp-loans': { bg: 'bg-[#201D24] border-[#D6C28A]/25', text: 'text-[#D6C28A]', short: 'LN' },
};

export const MerchantDirectoryScreen: React.FC = () => {
  const { state, goBack, openRoute, replaceServerState, checkPendingTransactionStatus, showToast } = useApp();
  const { paymentResult, setPaymentResult, isProcessing, submittingRef, runPayment } = usePaymentProcessor();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'upi' | 'bills'>('all');
  const [selectedMerchant, setSelectedMerchant] = useState<CashbackMerchantCampaign | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [confirmStep, setConfirmStep] = useState<'amount' | 'review'>('amount');
  const [authOpen, setAuthOpen] = useState(false);

  const primaryBank = state.bankAccounts.find((b) => b.isPrimary) || state.bankAccounts[0];

  const merchants = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.cashbackMerchants.filter((m) => {
      const isUpi = Boolean(m.exactVpa);
      const matchesTab = filter === 'all' || (filter === 'upi' ? isUpi : !isUpi);
      const matchesQuery =
        !q ||
        m.merchantName.toLowerCase().includes(q) ||
        m.campaignTitle.toLowerCase().includes(q) ||
        (m.exactVpa || '').toLowerCase().includes(q) ||
        (m.exactCategory || '').toLowerCase().includes(q);
      return matchesTab && matchesQuery;
    });
  }, [state.cashbackMerchants, filter, query]);

  const amountValidation = useMemo(
    () => (amount.trim() ? validateUpiAmountInput(amount) : { valid: false as const, error: undefined }),
    [amount]
  );

  const cashbackPreview =
    selectedMerchant?.exactVpa && amountValidation.valid && amountValidation.normalizedAmount
      ? evaluateUpiCashback(
          selectedMerchant.merchantName,
          selectedMerchant.exactVpa,
          amountValidation.normalizedAmount,
          state.cashbackMerchants,
          state.cashbackOptimiser.remainingCap
        )
      : null;

  const openMerchant = (m: CashbackMerchantCampaign) => {
    if (m.exactVpa) {
      setSelectedMerchant(m);
      setAmount(String(Math.max(m.minSpend || 500, 100)));
      setNote('');
      setConfirmStep('amount');
      return;
    }
    if (m.exactCategory) {
      openRoute({
        view: 'bill-pay',
        preselectedCategory: m.exactCategory as BillCategory,
      });
    }
  };

  const handleExecute = async (grant?: AuthorizedGrantPayload) => {
    if (!selectedMerchant?.exactVpa || submittingRef.current || isProcessing) return;
    if (!grant?.authGrantId) {
      showToast('Payment authorization is required.', 'crimson');
      return;
    }
    const checked = validateUpiAmountInput(amount);
    if (!checked.valid || checked.normalizedAmount === undefined) {
      showToast(checked.error || 'Enter a valid amount.', 'amber');
      return;
    }
    setAuthOpen(false);
    const idempotencyKey = `mch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await runPayment({
      title: selectedMerchant.merchantName,
      subtitle: selectedMerchant.exactVpa,
      amount: checked.normalizedAmount,
      paymentMethod: 'UPI',
      paymentSource: primaryBank ? `${primaryBank.bankName} (${primaryBank.maskedAccount})` : 'Linked UPI Account',
      fallbackErrorMessage: 'Unable to reach payment service. Please try again.',
      execute: () =>
        paymentService.executeUpiPayment({
          recipientName: selectedMerchant.merchantName,
          recipientVpa: selectedMerchant.exactVpa!,
          merchantId: selectedMerchant.id,
          sourceBankId: primaryBank?.id || '',
          amount: amount.trim(),
          note: note.trim() || undefined,
          idempotencyKey,
          authGrantId: grant.authGrantId,
          authMethod: grant.authMethod,
        }),
      onStateUpdate: replaceServerState,
    });
  };

  return (
    <div className="px-5 pt-4 pb-28 space-y-5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to Pay"
          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)] shrink-0"
        >
          <ArrowLeft className="w-5 h-5" strokeWidth={1.75} />
        </button>
        <div>
          <h1 className="font-editorial text-[26px] leading-tight text-[var(--rupyo-text)]">Partner Merchants</h1>
          <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">
            {state.cashbackMerchants.length} active cashback offers
          </p>
        </div>
      </div>

      <AcademicDemoNotice compact />

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-[var(--rupyo-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search merchants or categories"
          className="rupyo-input pl-10 pr-10"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setQuery('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
        {(
          [
            { id: 'all', label: 'All Offers' },
            { id: 'upi', label: 'UPI Pay' },
            { id: 'bills', label: 'Bill Pay' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              filter === tab.id
                ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] shadow-sm'
                : 'text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Merchant List */}
      {merchants.length === 0 ? (
        <div className="p-6 rounded-2xl neo-card text-center space-y-2">
          <p className="text-sm font-medium text-[var(--rupyo-text)]">No matching merchants</p>
          <p className="text-xs text-[var(--rupyo-muted)]">Try clearing your search or switching tabs.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {merchants.map((m) => {
            const mono = MONOGRAM_STYLES[m.id] || {
              bg: 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)]',
              text: 'text-[var(--rupyo-accent)]',
              short: m.merchantName
                .split(' ')
                .slice(0, 2)
                .map((w) => w[0])
                .join('')
                .toUpperCase(),
            };
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => openMerchant(m)}
                className="w-full p-4 rounded-2xl neo-card hover:border-[var(--rupyo-accent)]/45 transition-colors text-left flex items-start gap-3.5"
              >
                <div
                  className={`w-11 h-11 rounded-xl border flex items-center justify-center text-xs font-semibold tracking-wider shrink-0 ${mono.bg} ${mono.text}`}
                >
                  {mono.short}
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[14px] font-semibold text-[var(--rupyo-text)] truncate">{m.merchantName}</p>
                    <ArrowRight className="w-4 h-4 text-[var(--rupyo-accent)] shrink-0" />
                  </div>
                  <p className="text-xs text-[var(--rupyo-text-secondary)] leading-snug">{m.campaignTitle}</p>
                  <p className="text-[11px] text-[var(--rupyo-muted)] tabular-nums truncate">
                    Min {formatINR(m.minSpend)} · Up to {formatINR(m.maxCashback)} · Monthly cap {formatINR(m.monthlyCap)}
                  </p>
                  <p className="text-[11px] text-[var(--rupyo-muted)] truncate">
                    {m.exactVpa ? `Verified UPI · ${m.exactVpa}` : `Category · ${m.exactCategory}`} · Valid till{' '}
                    {m.validUntil}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Payment Confirmation Sheet for Direct UPI Partner Merchants */}
      <BottomSheet
        open={Boolean(selectedMerchant && !paymentResult)}
        onClose={() => {
          setSelectedMerchant(null);
          setConfirmStep('amount');
        }}
        title={selectedMerchant ? `Pay ${selectedMerchant.merchantName}` : 'Pay Merchant'}
        subtitle={selectedMerchant?.exactVpa || undefined}
      >
        {selectedMerchant && confirmStep === 'amount' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-[var(--rupyo-accent)]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Verified partner merchant</span>
            </div>
            <div className="space-y-2">
              <label htmlFor="mch-amt" className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Enter Amount
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl font-medium text-[var(--rupyo-muted)]">
                  ₹
                </span>
                <input
                  id="mch-amt"
                  type="text"
                  inputMode="decimal"
                  maxLength={10}
                  value={amount}
                  onChange={(e) => setAmount(sanitizeUpiAmountInput(e.target.value))}
                  placeholder="0"
                  className="rupyo-input min-h-[54px] pl-9 text-2xl font-semibold tabular-nums"
                />
              </div>
              {amount.trim() && !amountValidation.valid && amountValidation.error && (
                <p className="text-xs text-[var(--rupyo-crimson)]">{amountValidation.error}</p>
              )}
            </div>

            {cashbackPreview && (
              <div className="p-3 rounded-xl bg-[var(--rupyo-accent-bg)] border border-[var(--rupyo-accent)]/25 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0 text-[var(--rupyo-text)]">
                  <BadgePercent className="w-4 h-4 text-[var(--rupyo-accent)] shrink-0" />
                  <span className="truncate">{cashbackPreview.ruleLabel}</span>
                </div>
                {cashbackPreview.eligible && (
                  <span className="font-semibold text-[var(--rupyo-accent)] tabular-nums shrink-0">
                    +{formatINR(cashbackPreview.amount)}
                  </span>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="mch-note" className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Note (optional)
              </label>
              <input
                id="mch-note"
                type="text"
                maxLength={80}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add a payment note"
                className="rupyo-input text-sm"
              />
            </div>

            <button
              type="button"
              disabled={!amountValidation.valid}
              onClick={() => setConfirmStep('review')}
              className="w-full btn-primary disabled:opacity-45"
            >
              Continue to Pay
            </button>
          </div>
        )}

        {selectedMerchant && confirmStep === 'review' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--rupyo-muted)]">Recipient</span>
                <span className="font-semibold text-[var(--rupyo-text)]">{selectedMerchant.merchantName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--rupyo-muted)]">UPI ID</span>
                <span className="font-mono-tabular text-[var(--rupyo-text)]">{selectedMerchant.exactVpa}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--rupyo-muted)]">Amount</span>
                <span className="font-semibold font-mono-tabular text-[var(--rupyo-accent)]">
                  {amountValidation.formatted || formatINR(Number(amount) || 0)}
                </span>
              </div>
              {note.trim() && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--rupyo-muted)]">Note</span>
                  <span className="text-[var(--rupyo-text)] truncate">{note.trim()}</span>
                </div>
              )}
              <div className="flex justify-between gap-2 pt-2 border-t border-[var(--rupyo-border)]">
                <span className="text-[var(--rupyo-muted)]">Pay From</span>
                <span className="text-[var(--rupyo-text)] truncate">
                  {primaryBank ? `${primaryBank.bankName} ${primaryBank.maskedAccount}` : 'Linked Account'}
                </span>
              </div>
            </div>
            <div className="flex gap-2.5">
              <button type="button" onClick={() => setConfirmStep('amount')} className="flex-1 btn-secondary">
                Edit
              </button>
              <button type="button" onClick={() => setAuthOpen(true)} className="flex-1 btn-primary">
                Confirm &amp; Pay
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      <AuthorizationSheet
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        amount={amountValidation.valid && amountValidation.normalizedAmount ? amountValidation.normalizedAmount : 0}
        title={`Pay ${selectedMerchant?.merchantName || ''}`}
        subtitle={selectedMerchant?.exactVpa || ''}
        paymentKind="upi"
        paymentMethod="UPI"
        bankLabel={primaryBank ? `${primaryBank.bankName} ${primaryBank.maskedAccount}` : undefined}
        beneficiaryName={selectedMerchant?.merchantName}
        onAuthorized={handleExecute}
      />

      {paymentResult && (
        <PaymentResultView
          result={paymentResult}
          language={state.language}
          onDone={() => {
            setPaymentResult(null);
            setSelectedMerchant(null);
            setAmount('');
            setNote('');
            setConfirmStep('amount');
          }}
          onReturnHome={() => {
            setPaymentResult(null);
            setSelectedMerchant(null);
            goBack();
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
    </div>
  );
};
