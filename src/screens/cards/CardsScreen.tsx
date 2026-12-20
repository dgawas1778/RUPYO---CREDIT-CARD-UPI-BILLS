import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgePercent,
  Building2,
  Car,
  ChevronRight,
  CreditCard as CardIcon,
  Droplets,
  Eye,
  EyeOff,
  Flame,
  Globe,
  Landmark,
  Lock,
  ReceiptText,
  RefreshCw,
  Shield,
  ShieldCheck,
  Smartphone,
  Tv,
  Wifi,
  Zap,
} from 'lucide-react';
import { AuthorizationSheet } from '../../components/common/AuthorizationSheet';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { PaymentResultView } from '../../components/common/PaymentResultView';
import { SkeletonCardList } from '../../components/common/SkeletonLoader';
import { useApp } from '../../context/AppContext';
import { usePaymentProcessor } from '../../hooks/usePaymentProcessor';
import { apiFetch } from '../../services/apiClient';
import { authService } from '../../services/authService';
import { FetchedBill, paymentService } from '../../services/paymentService';
import { BillCategory, CreditCard } from '../../types';
import { evaluateBillCashback } from '../../utils/cashback';
import { formatINR } from '../../utils/formatters';

const BILL_CATEGORIES: Array<{ id: BillCategory; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'Credit Card', icon: CardIcon },
  { id: 'Electricity', icon: Zap },
  { id: 'Water', icon: Droplets },
  { id: 'Gas', icon: Flame },
  { id: 'Broadband', icon: Wifi },
  { id: 'Mobile Recharge', icon: Smartphone },
  { id: 'DTH', icon: Tv },
  { id: 'Loans', icon: Landmark },
  { id: 'Insurance', icon: Shield },
  { id: 'FASTag', icon: Car },
  { id: 'Rent', icon: Building2 },
];

const BILLERS_BY_CATEGORY: Record<BillCategory, string[]> = {
  'Credit Card': ['HDFC Bank', 'SBI Card', 'ICICI Bank', 'Axis Bank'],
  Electricity: ['BESCOM Bengaluru', 'Tata Power Mumbai', 'BSES Rajdhani Delhi', 'MSEDCL Maharashtra'],
  Water: ['BWSSB Bengaluru Water', 'Delhi Jal Board', 'BMC Mumbai Water'],
  Gas: ['Mahanagar Gas (MGL)', 'Indraprastha Gas (IGL)', 'Adani Total Gas'],
  Broadband: ['Airtel Xstream Fiber', 'ACT Fibernet', 'JioFiber Broadband'],
  'Mobile Recharge': ['Jio Postpaid & Prepaid', 'Airtel Postpaid', 'Vi Max Postpaid'],
  DTH: ['Tata Play DTH', 'Airtel Digital TV', 'DishTV'],
  Loans: ['HDFC Home Loan EMI', 'Bajaj Finserv Personal Loan', 'ICICI Auto Loan', 'SBI Education Loan'],
  Insurance: ['Tata AIA Life', 'HDFC ERGO Health', 'LIC India'],
  FASTag: ['NHAI IHMCL FASTag', 'HDFC Bank FASTag', 'ICICI Bank FASTag'],
  Rent: ['Prestige Shantiniketan', 'DLF CyberHomes', 'Landlord UPI / Bank'],
};

interface RevealedCardData {
  cardId: string;
  formattedNumber: string;
  cvv: string;
  expiry: string;
  syntheticNotice: string;
}

export const CardsScreen: React.FC = () => {
  const {
    state,
    subRoute,
    openRoute,
    goBack,
    setActiveTab,
    replaceServerState,
    checkPendingTransactionStatus,
    toggleCardSettingWithOtp,
    showToast,
  } = useApp();

  const {
    paymentResult,
    setPaymentResult,
    isProcessing,
    submittingRef,
    runPayment,
  } = usePaymentProcessor();
  const initializedRouteRef = useRef<string | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string>(state.linkedCards[0]?.id || '');

  // Card Reveal & OTP-gated Card Control state
  const [revealedCard, setRevealedCard] = useState<RevealedCardData | null>(null);
  const [revealingCard, setRevealingCard] = useState(false);
  const [otpControlSheet, setOtpControlSheet] = useState<{
    cardId: string;
    setting: 'autopayEnabled' | 'cardFrozen' | 'internationalEnabled';
    label: string;
  } | null>(null);
  const [otpSessionId, setOtpSessionId] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpHint, setOtpHint] = useState('');
  const [otpAuthMode, setOtpAuthMode] = useState<'development' | 'external_adapter'>('development');
  const [otpResendTimer, setOtpResendTimer] = useState(0);
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpError, setOtpError] = useState('');

  // Root Segmented Tab State
  const [vaultTab, setVaultTab] = useState<'cards' | 'bills' | 'loans'>('cards');
  const [showAllBills, setShowAllBills] = useState(false);

  // Bill Payment State
  const [billCategory, setBillCategory] = useState<BillCategory>('Credit Card');
  const [loansSubTab, setLoansSubTab] = useState<'emi' | 'offers'>('emi');
  const [loanCalcAmount, setLoanCalcAmount] = useState<number>(200000);
  const [loanCalcTenure, setLoanCalcTenure] = useState<number>(12);
  const [appliedLoanId, setAppliedLoanId] = useState<string | null>(null);

  const [billerName, setBillerName] = useState<string>('HDFC Bank');
  const [consumerNumber, setConsumerNumber] = useState<string>('KA-BLR-88291');
  const [targetCardId, setTargetCardId] = useState<string>(state.linkedCards[0]?.id || '');
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [fetchedBill, setFetchedBill] = useState<FetchedBill | null>(null);
  const [fetchingBill, setFetchingBill] = useState(false);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'NetBanking' | 'Debit Card' | 'Autopay'>('UPI');
  const [sourceBankId, setSourceBankId] = useState<string>(
    state.bankAccounts.find((b) => b.isPrimary && b.accountType === 'Savings')?.id ||
      state.bankAccounts[0]?.id ||
      ''
  );
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => {
    setRevealedCard(null);
    const routeKey = JSON.stringify(subRoute);
    const routeChanged = initializedRouteRef.current !== routeKey;
    if (subRoute.view === 'bill-pay') {
      if (!routeChanged) {
        return;
      }
      initializedRouteRef.current = routeKey;
      setPaymentResult(null);
      const cat = subRoute.preselectedCategory ?? 'Credit Card';
      setBillCategory(cat);
      if (subRoute.preselectedCardId) {
        setTargetCardId(subRoute.preselectedCardId);
        setSelectedBillId(null);
        const card = state.linkedCards.find((c) => c.id === subRoute.preselectedCardId);
        if (card) {
          setBillerName(`${card.bankName} ${card.cardName}`);
          setConsumerNumber(`•••• ${card.lastFour}`);
          setCustomAmount(String(card.currentDue));
          setFetchedBill({
            billId: null,
            billerName: `${card.bankName} ${card.cardName}`,
            customerName: card.holderName,
            consumerNumber: `•••• ${card.lastFour}`,
            dueAmount: card.currentDue,
            dueDate: card.dueDate,
            dueLabel: card.dueLabel,
            dueLabelHi: card.dueLabelHi || card.dueLabel,
            billPeriod: 'Current Statement',
            status: card.currentDue === 0 ? 'PAID' : 'UNPAID',
          });
        }
      } else if (subRoute.preselectedBillId) {
        const matched = state.utilityBills.find((b) => b.id === subRoute.preselectedBillId);
        if (matched) {
          setBillCategory(matched.category);
          setBillerName(matched.billerName);
          setConsumerNumber(matched.consumerNumber);
          setSelectedBillId(matched.id);
          setCustomAmount(String(matched.billAmount));
          setFetchedBill({
            billId: matched.id,
            billerName: matched.billerName,
            customerName: matched.customerName,
            consumerNumber: matched.consumerNumber,
            dueAmount: matched.billAmount,
            dueDate: matched.dueDate,
            dueLabel: matched.dueLabel,
            dueLabelHi: matched.dueLabelHi,
            billPeriod: matched.billPeriod,
            status: matched.status,
          });
        }
      } else {
        setSelectedBillId(null);
        const matchingUtility = state.utilityBills.find((b) => b.category === cat && b.status !== 'PAID');
        if (matchingUtility) {
          setBillerName(matchingUtility.billerName);
          setConsumerNumber(matchingUtility.consumerNumber);
          setSelectedBillId(matchingUtility.id);
          setCustomAmount(String(matchingUtility.billAmount));
          setFetchedBill({
            billId: matchingUtility.id,
            billerName: matchingUtility.billerName,
            customerName: matchingUtility.customerName,
            consumerNumber: matchingUtility.consumerNumber,
            dueAmount: matchingUtility.billAmount,
            dueDate: matchingUtility.dueDate,
            dueLabel: matchingUtility.dueLabel,
            dueLabelHi: matchingUtility.dueLabelHi,
            billPeriod: matchingUtility.billPeriod,
            status: matchingUtility.status,
          });
        } else {
          setBillerName(BILLERS_BY_CATEGORY[cat][0]);
          setFetchedBill(null);
          setCustomAmount('');
        }
      }
    } else if (subRoute.view === 'card-detail') {
      initializedRouteRef.current = routeKey;
      setSelectedCardId(subRoute.cardId);
    } else {
      initializedRouteRef.current = routeKey;
    }
  }, [subRoute, state.linkedCards, state.utilityBills]);

  const activeCard: CreditCard | undefined = state.linkedCards.find((c) => c.id === selectedCardId) || state.linkedCards[0];

  const handleToggleRevealCard = async (cardId: string) => {
    if (revealedCard && revealedCard.cardId === cardId) {
      setRevealedCard(null);
      return;
    }
    setRevealingCard(true);
    try {
      const res = await apiFetch<RevealedCardData>(`/api/cards/${cardId}/reveal`, { method: 'POST' });
      setRevealedCard(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to retrieve card credentials', 'crimson');
    } finally {
      setRevealingCard(false);
    }
  };

  useEffect(() => {
    if (!otpControlSheet || otpResendTimer <= 0) return;
    const timer = setInterval(() => setOtpResendTimer((t) => Math.max(0, t - 1)), 1000);
    return () => clearInterval(timer);
  }, [otpControlSheet, otpResendTimer]);

  const requestCardControlOtp = async () => {
    setOtpInput('');
    setOtpError('');
    setOtpHint('');
    setOtpBusy(true);
    const res = await authService.sendOtp(state.userProfile.mobile, 'card_control');
    setOtpBusy(false);
    setOtpAuthMode(res.authMode);
    if (!res.success || !res.otpSessionId) {
      if (res.resendAfterSeconds > 0) {
        setOtpResendTimer(res.resendAfterSeconds);
      }
      setOtpError(res.message);
      return;
    }
    setOtpSessionId(res.otpSessionId);
    setOtpResendTimer(res.resendAfterSeconds || 60);
    if (res.authMode === 'development' && res.devOtp) {
      setOtpHint(res.devOtp);
    }
  };

  const handleStartOtpCardControl = async (
    cardId: string,
    setting: 'autopayEnabled' | 'cardFrozen' | 'internationalEnabled',
    label: string
  ) => {
    setOtpControlSheet({ cardId, setting, label });
    await requestCardControlOtp();
  };

  const handleConfirmOtpCardControl = async () => {
    if (!otpControlSheet || otpInput.length !== 6) {
      setOtpError('Enter the 6-digit verification OTP.');
      return;
    }
    setOtpBusy(true);
    setOtpError('');
    try {
      await toggleCardSettingWithOtp({
        cardId: otpControlSheet.cardId,
        setting: otpControlSheet.setting,
        otpSessionId,
        otp: otpInput,
      });
      setOtpControlSheet(null);
      setOtpInput('');
      setOtpHint('');
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Invalid or expired OTP');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleFetchBill = async () => {
    setFetchingBill(true);
    setFetchedBill(null);
    try {
      const res = await paymentService.fetchBill(billCategory, billerName, consumerNumber);
      setFetchedBill(res);
      setSelectedBillId(res.billId);
      setCustomAmount(String(res.dueAmount));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not fetch bill from BBPS', 'crimson');
    } finally {
      setFetchingBill(false);
    }
  };

  const payAmount = Number(customAmount) || 0;
  const cashbackEval = evaluateBillCashback(
    billCategory,
    payAmount,
    state.cashbackMerchants,
    state.cashbackOptimiser.remainingCap
  );

  const selectedSourceBank =
    state.bankAccounts.find((b) => b.id === sourceBankId) ||
    state.bankAccounts.find((b) => b.accountType === 'Savings') ||
    state.bankAccounts[0];

  const handleAuthorizeBillPayment = async () => {
    if (submittingRef.current || isProcessing) return;
    const amountNum = Number(customAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      showToast('Enter a valid payment amount', 'crimson');
      return;
    }

    const activeMethod = paymentMethod;
    const sourceLabel = selectedSourceBank
      ? `${activeMethod} · ${selectedSourceBank.bankName} ${selectedSourceBank.maskedAccount}`
      : activeMethod;
    const titleLabel = billCategory === 'Credit Card' ? billerName : `${billerName} (${billCategory})`;

    setAuthOpen(false);
    const idempotencyKey = `bill-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    await runPayment({
      title: titleLabel,
      subtitle: `${billCategory} · ${consumerNumber}`,
      amount: amountNum,
      paymentMethod: activeMethod,
      paymentSource: sourceLabel,
      fallbackErrorMessage: 'Unable to reach BBPS gateway. Please try again.',
      execute: () =>
        paymentService.executeBillPayment({
          category: billCategory,
          billerName,
          consumerNumber,
          cardId: billCategory === 'Credit Card' ? targetCardId : undefined,
          billId: selectedBillId,
          sourceBankId: selectedSourceBank?.id || '',
          paymentMethod: activeMethod,
          amount: amountNum,
          idempotencyKey,
        }),
      onStateUpdate: replaceServerState,
    });
  };

  // Monthly EMI helper for RUPYO Loan Offers
  const monthlyRate = 0.1199 / 12;
  const estimatedEmi = Math.round(
    (loanCalcAmount * monthlyRate * Math.pow(1 + monthlyRate, loanCalcTenure)) /
      (Math.pow(1 + monthlyRate, loanCalcTenure) - 1)
  );

  // SUB-VIEW: Bill Payment & Loans Flow (SCR-07B)
  if (subRoute.view === 'bill-pay') {
    const payCard = state.linkedCards.find((c) => c.id === targetCardId);

    if (paymentResult) {
      return (
        <div className="px-4 pt-4 pb-28">
          <PaymentResultView
            result={paymentResult}
            language={state.language}
            onDone={() => {
              setPaymentResult(null);
              goBack();
            }}
            onReturnHome={() => {
              setPaymentResult(null);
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
                            coinsEarned: checked.coinsEarned ?? prev.coinsEarned,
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
        </div>
      );
    }

    return (
      <div className="px-4 pt-4 pb-28 space-y-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back to cards"
            className="min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-lg font-semibold text-[var(--rupyo-text)]">Pay Bills &amp; EMIs</h1>
            <p className="text-xs text-[var(--rupyo-muted)]">Select bills earn instant cashback &amp; Coins</p>
          </div>
        </div>

        {/* Category Selector across all 11 BBPS categories */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          {BILL_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = billCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setBillCategory(cat.id);
                  setSelectedBillId(null);
                  if (cat.id === 'Credit Card' && state.linkedCards[0]) {
                    const c = state.linkedCards[0];
                    setTargetCardId(c.id);
                    setBillerName(`${c.bankName} ${c.cardName}`);
                    setConsumerNumber(`•••• ${c.lastFour}`);
                    setCustomAmount(String(c.currentDue));
                    setFetchedBill({
                      billId: null,
                      billerName: `${c.bankName} ${c.cardName}`,
                      customerName: c.holderName,
                      consumerNumber: `•••• ${c.lastFour}`,
                      dueAmount: c.currentDue,
                      dueDate: c.dueDate,
                      dueLabel: c.dueLabel,
                      dueLabelHi: c.dueLabelHi || c.dueLabel,
                      billPeriod: 'Current Statement',
                      status: c.currentDue === 0 ? 'PAID' : 'UNPAID',
                    });
                  } else {
                    const pendingMatch = state.utilityBills.find((b) => b.category === cat.id && b.status !== 'PAID');
                    if (pendingMatch) {
                      setBillerName(pendingMatch.billerName);
                      setConsumerNumber(pendingMatch.consumerNumber);
                      setSelectedBillId(pendingMatch.id);
                      setCustomAmount(String(pendingMatch.billAmount));
                      setFetchedBill({
                        billId: pendingMatch.id,
                        billerName: pendingMatch.billerName,
                        customerName: pendingMatch.customerName,
                        consumerNumber: pendingMatch.consumerNumber,
                        dueAmount: pendingMatch.billAmount,
                        dueDate: pendingMatch.dueDate,
                        dueLabel: pendingMatch.dueLabel,
                        dueLabelHi: pendingMatch.dueLabelHi,
                        billPeriod: pendingMatch.billPeriod,
                        status: pendingMatch.status,
                      });
                    } else {
                      setBillerName(BILLERS_BY_CATEGORY[cat.id][0]);
                      setFetchedBill(null);
                      setCustomAmount('');
                    }
                  }
                }}
                className={`shrink-0 min-w-[78px] min-h-[58px] px-2.5 py-2 rounded-xl border text-[11px] font-medium flex flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                    : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-[var(--rupyo-accent)]' : ''}`} />
                <span className="truncate max-w-full">{cat.id}</span>
              </button>
            );
          })}
        </div>

        {/* Loans Dual Switch: Pay Loan EMI vs RUPYO Loan Offers */}
        {billCategory === 'Loans' && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
            <button
              type="button"
              onClick={() => setLoansSubTab('emi')}
              className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors ${
                loansSubTab === 'emi' ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-muted)]'
              }`}
            >
              Pay Loan EMI (BBPS)
            </button>
            <button
              type="button"
              onClick={() => setLoansSubTab('offers')}
              className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors ${
                loansSubTab === 'offers' ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-muted)]'
              }`}
            >
              RUPYO Loan Offers
            </button>
          </div>
        )}

        {billCategory === 'Loans' && loansSubTab === 'offers' ? (
          <div className="space-y-4">
            <NeoCard className="p-4 space-y-4">
              <div>
                <p className="text-xs font-medium text-[var(--rupyo-accent)]">
                  750+ Pre-Approved Estimator · Demo Score {state.bureauReports[state.selectedBureau].score}
                </p>
                <h2 className="text-base font-bold text-[var(--rupyo-text)] mt-0.5">Credit Line Calculator</h2>
                <p className="text-[11px] text-[var(--rupyo-muted)] mt-0.5">
                  Based on simulated educational demo data (not bureau-verified).
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--rupyo-muted)]">Loan Amount</span>
                  <span className="font-mono-tabular font-semibold text-[var(--rupyo-text)]">
                    {formatINR(loanCalcAmount)}
                  </span>
                </div>
                <input
                  type="range"
                  min={50000}
                  max={500000}
                  step={25000}
                  value={loanCalcAmount}
                  onChange={(e) => setLoanCalcAmount(Number(e.target.value))}
                  aria-label="Loan amount slider"
                  className="w-full accent-[var(--rupyo-accent)]"
                />
              </div>

              <div className="flex gap-2">
                {[6, 12, 24, 36].map((months) => (
                  <button
                    key={months}
                    type="button"
                    onClick={() => setLoanCalcTenure(months)}
                    className={`flex-1 min-h-[40px] rounded-xl text-xs font-medium border ${
                      loanCalcTenure === months
                        ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-accent)]'
                        : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                    }`}
                  >
                    {months}m
                  </button>
                ))}
              </div>

              <div className="p-3.5 rounded-[14px] neo-inset flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-[var(--rupyo-muted)]">Estimated Monthly EMI (11.99% p.a.)</p>
                  <p className="text-xl font-bold font-mono-tabular text-[var(--rupyo-text)] mt-0.5">
                    {formatINR(estimatedEmi)} / mo
                  </p>
                </div>
                <span className="text-xs text-[var(--rupyo-accent)] font-medium shrink-0">Zero Foreclosure</span>
              </div>
            </NeoCard>

            {state.loanOffers.map((offer) => (
              <NeoCard key={offer.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-[var(--rupyo-accent)] font-medium">{offer.type}</p>
                    <h3 className="text-base font-bold text-[var(--rupyo-text)]">{offer.title}</h3>
                    <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">{offer.highlight}</p>
                  </div>
                  <span className="text-sm font-bold font-mono-tabular text-[var(--rupyo-text)] shrink-0">
                    Up to {formatINR(offer.maxAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-[var(--rupyo-muted)] pt-2 border-t border-[var(--rupyo-border)]">
                  <span>
                    {offer.aprRange} · {offer.processingFee}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedLoanId(offer.id);
                      showToast(`Eligibility check reserved for ${offer.title}`, 'emerald');
                    }}
                    className="min-h-[40px] px-4 rounded-xl neo-button-volt text-xs font-semibold"
                  >
                    {appliedLoanId === offer.id ? 'Offer Reserved' : 'Check Offer'}
                  </button>
                </div>
              </NeoCard>
            ))}
          </div>
        ) : (
          <>
            <NeoCard className="p-4 space-y-4">
              {billCategory === 'Credit Card' ? (
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-[var(--rupyo-muted)]">Select Credit Card</label>
                  <div className="space-y-2">
                    {state.linkedCards.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setTargetCardId(c.id);
                          setSelectedBillId(null);
                          setBillerName(`${c.bankName} ${c.cardName}`);
                          setConsumerNumber(`•••• ${c.lastFour}`);
                          setCustomAmount(String(c.currentDue));
                          setFetchedBill({
                            billId: null,
                            billerName: `${c.bankName} ${c.cardName}`,
                            customerName: c.holderName,
                            consumerNumber: `•••• ${c.lastFour}`,
                            dueAmount: c.currentDue,
                            dueDate: c.dueDate,
                            dueLabel: c.dueLabel,
                            dueLabelHi: c.dueLabelHi || c.dueLabel,
                            billPeriod: 'Current Statement',
                            status: c.currentDue === 0 ? 'PAID' : 'UNPAID',
                          });
                        }}
                        className={`w-full min-h-[54px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between text-left ${
                          targetCardId === c.id
                            ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)]'
                            : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)]'
                        }`}
                      >
                        <div>
                          <p className="text-sm font-medium text-[var(--rupyo-text)]">
                            {c.bankName} {c.cardName}
                          </p>
                          <p className="text-xs text-[var(--rupyo-muted)] font-mono-tabular">
                            •••• {c.lastFour} · {state.language === 'hi' ? c.dueLabelHi || c.dueLabel : c.dueLabel}
                          </p>
                        </div>
                        <span className="text-sm font-bold font-mono-tabular text-[var(--rupyo-text)]">
                          {formatINR(c.currentDue)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="biller-select">
                      Select {billCategory === 'Loans' ? 'Loan Lender' : 'Biller'}
                    </label>
                    <select
                      id="biller-select"
                      value={billerName}
                      onChange={(e) => setBillerName(e.target.value)}
                      className="rupyo-input"
                    >
                      {BILLERS_BY_CATEGORY[billCategory].map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="consumer-input">
                      {billCategory === 'Loans' ? 'Loan Account Number' : 'Consumer / Account / Mobile Number'}
                    </label>
                    <input
                      id="consumer-input"
                      type="text"
                      value={consumerNumber}
                      onChange={(e) => setConsumerNumber(e.target.value)}
                      className="rupyo-input font-mono-tabular"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={fetchingBill}
                    onClick={handleFetchBill}
                    className="w-full btn-secondary text-sm"
                  >
                    {fetchingBill
                      ? 'Fetching Bill...'
                      : `Fetch Latest ${billCategory === 'Loans' ? 'EMI' : 'Bill'}`}
                  </button>
                </div>
              )}

              {fetchingBill && <SkeletonCardList count={1} />}

              {fetchedBill && !fetchingBill && (
                <div className="pt-2 border-t border-[var(--rupyo-border)] space-y-3">
                  <div className="flex items-center justify-between text-xs text-[var(--rupyo-muted)]">
                    <span>{fetchedBill.billPeriod}</span>
                    <span>
                      {state.language === 'hi' ? fetchedBill.dueLabelHi : fetchedBill.dueLabel} · {fetchedBill.dueDate}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="bill-amount-input">
                      Payment Amount (₹)
                    </label>
                    <input
                      id="bill-amount-input"
                      type="number"
                      min={1}
                      value={customAmount}
                      onChange={(e) => setCustomAmount(e.target.value)}
                      className="rupyo-input min-h-[52px] text-xl font-bold font-mono-tabular"
                    />
                  </div>

                  {/* Exact Cashback Eligibility Indicator */}
                  <div
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                      cashbackEval.eligible
                        ? 'bg-[var(--rupyo-accent-bg)] border-[var(--rupyo-accent)]/35 text-[var(--rupyo-accent)]'
                        : 'neo-inset text-[var(--rupyo-muted)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <BadgePercent className="w-4 h-4 shrink-0" />
                      <span className="leading-snug">
                        {state.language === 'hi' && cashbackEval.ruleLabelHi
                          ? cashbackEval.ruleLabelHi
                          : cashbackEval.ruleLabel}
                      </span>
                    </div>
                    {cashbackEval.eligible && (
                      <span className="font-mono-tabular font-bold shrink-0">+{formatINR(cashbackEval.amount)}</span>
                    )}
                  </div>

                  {billCategory === 'Credit Card' && payCard && payCard.currentDue > 0 && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setCustomAmount(String(payCard.currentDue))}
                        className="flex-1 min-h-[44px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)]"
                      >
                        Total Due ({formatINR(payCard.currentDue)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomAmount(String(payCard.minDue))}
                        className="flex-1 min-h-[44px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-amber)]"
                      >
                        Min Due ({formatINR(payCard.minDue)})
                      </button>
                    </div>
                  )}

                  {/* Funding Bank Account Selector */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="bill-bank-source">
                      Debit From Linked Bank Account
                    </label>
                    <select
                      id="bill-bank-source"
                      value={selectedSourceBank?.id || ''}
                      onChange={(e) => setSourceBankId(e.target.value)}
                      className="rupyo-input text-xs"
                    >
                      {state.bankAccounts.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bankName} ({b.maskedAccount}) · Available {formatINR(b.balance)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-medium text-[var(--rupyo-muted)]">Payment Rail</span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['UPI', 'NetBanking', 'Debit Card', 'Autopay'] as const).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setPaymentMethod(method)}
                          className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                            paymentMethod === method
                              ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                              : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                          }`}
                        >
                          {method}
                        </button>
                      ))}
                    </div>
                  </div>

                </div>
              )}
            </NeoCard>

            {fetchedBill && payAmount > 0 && (
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => {
                  if (!isProcessing) setAuthOpen(true);
                }}
                className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-45"
              >
                {isProcessing ? 'Processing Payment...' : `Proceed to Pay ${formatINR(payAmount)}`}
              </button>
            )}
          </>
        )}

        <AuthorizationSheet
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          amount={payAmount}
          title={`Authorize ${billCategory} Payment`}
          subtitle={`${billerName} via ${paymentMethod}`}
          onAuthorized={handleAuthorizeBillPayment}
        />
      </div>
    );
  }

  // SUB-VIEW: Individual Card Details
  if (subRoute.view === 'card-detail' && activeCard) {
    const isRevealed = revealedCard && revealedCard.cardId === activeCard.id;

    return (
      <div className="px-4 pt-4 pb-28 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={goBack}
              aria-label="Back to card stack"
              className="min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-lg font-bold text-[var(--rupyo-text)]">
                {activeCard.bankName} {activeCard.cardName}
              </h1>
              <p className="text-xs text-[var(--rupyo-muted)] font-mono-tabular">
                {activeCard.network} · •••• {activeCard.lastFour}
              </p>
            </div>
          </div>
        </div>

        {/* Metallic Card Visual with Eye Toggle for Synthetic Number & CVV */}
        <div
          className={`rounded-3xl p-5 bg-gradient-to-br ${activeCard.gradientClass} border border-[#32323A] shadow-2xl space-y-5 text-[#F5F5F7]`}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">{activeCard.bankName}</span>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono-tabular text-[#A1A1AA]">{activeCard.network}</span>
              <button
                type="button"
                disabled={revealingCard}
                onClick={() => handleToggleRevealCard(activeCard.id)}
                aria-label={isRevealed ? 'Hide card credentials' : 'Show card number and CVV'}
                className="min-w-[38px] min-h-[38px] rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-[#F5F5F7]"
              >
                {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs text-[#A1A1AA]">Card Number</p>
            <p className="text-lg font-mono-tabular tracking-widest">
              {isRevealed ? revealedCard.formattedNumber : `•••• •••• •••• ${activeCard.lastFour}`}
            </p>
            <div className="flex items-center gap-6 pt-1 text-xs">
              <div>
                <span className="text-[#A1A1AA]">Valid Thru </span>
                <span className="font-mono-tabular font-semibold">
                  {activeCard.expiryMonth}/{activeCard.expiryYear}
                </span>
              </div>
              <div>
                <span className="text-[#A1A1AA]">CVV </span>
                <span className="font-mono-tabular font-semibold">{isRevealed ? revealedCard.cvv : '•••'}</span>
              </div>
            </div>
            {isRevealed && (
              <p className="text-[11px] text-[#7BFF00]/90 leading-snug pt-1">{revealedCard.syntheticNotice}</p>
            )}
          </div>

          <div className="flex items-end justify-between pt-1">
            <div>
              <p className="text-xs text-[#A1A1AA]">Statement Due</p>
              <p className="text-2xl font-bold font-mono-tabular">{formatINR(activeCard.currentDue)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#A1A1AA]">Utilization</p>
              <p className="text-sm font-mono-tabular font-semibold text-[#7BFF00]">
                {activeCard.utilizationPct}% of {formatINR(activeCard.creditLimit)}
              </p>
            </div>
          </div>
        </div>

        {activeCard.currentDue > 0 && (
          <button
            type="button"
            onClick={() =>
              openRoute({
                view: 'bill-pay',
                preselectedCategory: 'Credit Card',
                preselectedCardId: activeCard.id,
              })
            }
            className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm"
          >
            Pay Statement Now ({formatINR(activeCard.currentDue)})
          </button>
        )}

        {/* Card Controls (OTP-Verified) */}
        <NeoCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Card Controls &amp; Autopay</h2>
            <span className="text-[11px] text-[var(--rupyo-accent)] flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>OTP Protected</span>
            </span>
          </div>

          {[
            {
              setting: 'autopayEnabled' as const,
              icon: RefreshCw,
              title: 'RUPYO Smart Autopay',
              desc: 'Automatically settle total due 24h before deadline',
              checked: activeCard.autopayEnabled,
            },
            {
              setting: 'cardFrozen' as const,
              icon: Lock,
              title: 'Temporary Card Freeze',
              desc: 'Pause new domestic & online transactions',
              checked: activeCard.cardFrozen,
            },
            {
              setting: 'internationalEnabled' as const,
              icon: Globe,
              title: 'International Usage',
              desc: 'Allow overseas POS and forex merchant billing',
              checked: activeCard.internationalEnabled,
            },
          ].map((ctrl) => {
            const Icon = ctrl.icon;
            return (
              <div
                key={ctrl.title}
                className="flex items-center justify-between gap-3 py-2 border-b border-[var(--rupyo-border)] last:border-0"
              >
                <div className="flex items-start gap-3">
                  <Icon className="w-4 h-4 text-[var(--rupyo-muted)] mt-1 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-[var(--rupyo-text)]">{ctrl.title}</p>
                    <p className="text-xs text-[var(--rupyo-muted)]">{ctrl.desc}</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={ctrl.checked}
                  aria-label={ctrl.title}
                  onClick={() => handleStartOtpCardControl(activeCard.id, ctrl.setting, ctrl.title)}
                  className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center shrink-0 ${
                    ctrl.checked ? 'bg-[#1ED760] justify-end' : 'bg-[var(--rupyo-border-strong)] justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow" />
                </button>
              </div>
            );
          })}
        </NeoCard>

        {/* Recent Statement Transactions */}
        <NeoCard className="p-4 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Recent Card Transactions</h2>
          <div className="space-y-2.5">
            {activeCard.recentSpends.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between py-2 border-b border-[var(--rupyo-border)] last:border-0"
              >
                <div>
                  <p className="text-sm font-medium text-[var(--rupyo-text)]">{item.merchant}</p>
                  <p className="text-xs text-[var(--rupyo-muted)]">
                    {item.category} · {item.date}
                    {item.flagged && <span className="text-[var(--rupyo-crimson)]"> · Shield Flagged</span>}
                  </p>
                </div>
                <span className="text-sm font-mono-tabular font-semibold text-[var(--rupyo-text)]">
                  {formatINR(item.amount)}
                </span>
              </div>
            ))}
          </div>
        </NeoCard>

        {/* OTP Verification Modal for Card Security Controls */}
        <BottomSheet
          open={Boolean(otpControlSheet)}
          onClose={() => {
            if (!otpBusy) setOtpControlSheet(null);
          }}
          title={`Verify OTP · ${otpControlSheet?.label || 'Card Control'}`}
          subtitle={`Active 6-digit verification code for +91 ${state.userProfile.mobile} (5-min expiry)`}
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="card-ctrl-otp">
                Enter 6-Digit Verification OTP
              </label>
              <input
                id="card-ctrl-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit OTP"
                className="w-full min-h-[48px] px-4 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-lg font-mono-tabular tracking-[0.25em] text-[var(--rupyo-text)]"
              />
            </div>

            {otpAuthMode === 'development' && otpHint && (
              <div className="p-3 rounded-xl bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/35 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--rupyo-amber)]">
                    Development-only code
                  </span>
                  <button
                    type="button"
                    onClick={() => setOtpInput(otpHint)}
                    className="font-semibold text-[var(--rupyo-accent)] hover:underline"
                  >
                    Auto-fill
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--rupyo-muted)]">OTP</span>
                  <strong className="font-mono-tabular text-sm tracking-[0.2em] text-[var(--rupyo-text)]">
                    {otpHint}
                  </strong>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--rupyo-muted)]">
                {otpResendTimer > 0 ? `Resend available in ${otpResendTimer}s` : 'Max 5 attempts per OTP'}
              </span>
              <button
                type="button"
                disabled={otpBusy || otpResendTimer > 0}
                onClick={() => void requestCardControlOtp()}
                className="min-h-[36px] px-2 font-semibold text-[var(--rupyo-accent)] disabled:opacity-40"
              >
                Resend OTP
              </button>
            </div>

            {otpError && <p className="text-xs text-[var(--rupyo-crimson)]">{otpError}</p>}

            <button
              type="button"
              disabled={otpBusy || otpInput.length !== 6}
              onClick={handleConfirmOtpCardControl}
              className="w-full min-h-[48px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-45"
            >
              {otpBusy ? 'Verifying OTP...' : 'Verify OTP & Update Setting'}
            </button>
          </div>
        </BottomSheet>
      </div>
    );
  }

  const pendingUtilityBills = state.utilityBills.filter((b) => b.status !== 'PAID');
  const urgencyRank: Record<string, number> = {
    OVERDUE: 0,
    DUE_TODAY: 1,
    DUE_SOON: 2,
    UPCOMING: 3,
    PAID: 4,
  };
  const sortedBills = [...state.utilityBills].sort((a, b) => {
    const ra = urgencyRank[a.dueStatus] ?? 3;
    const rb = urgencyRank[b.dueStatus] ?? 3;
    return ra - rb;
  });
  const visibleBills = showAllBills ? sortedBills : sortedBills.slice(0, 4);
  const loanBills = state.utilityBills.filter((b) => b.category === 'Loans');
  const totalCardDue = state.linkedCards.reduce((sum, c) => sum + c.currentDue, 0);

  const getBillStatusMeta = (status: string, dueStatus: string) => {
    if (status === 'PAID') return { label: 'Paid', color: 'text-[var(--rupyo-accent)]' };
    if (dueStatus === 'OVERDUE') return { label: 'Overdue', color: 'text-[var(--rupyo-crimson)]' };
    if (dueStatus === 'DUE_TODAY') return { label: 'Due Today', color: 'text-[var(--rupyo-crimson)]' };
    if (dueStatus === 'DUE_SOON') return { label: 'Due Soon', color: 'text-[var(--rupyo-amber)]' };
    return { label: 'Upcoming', color: 'text-[var(--rupyo-muted)]' };
  };

  // ROOT VIEW: Three Clean Segmented Tabs — Cards | Bills | Loans
  return (
    <div className="px-4 pt-5 pb-28 space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--rupyo-text)]">Cards &amp; Bills</h1>
          <p className="text-xs text-[var(--rupyo-muted)] mt-0.5 tabular-nums">
            {state.linkedCards.length} cards · {pendingUtilityBills.length} bills due
          </p>
        </div>
        {totalCardDue > 0 && vaultTab === 'cards' && (
          <div className="text-right">
            <p className="text-[11px] text-[var(--rupyo-muted)]">Total Due</p>
            <p className="text-sm font-semibold tabular-nums text-[var(--rupyo-text)]">{formatINR(totalCardDue)}</p>
          </div>
        )}
      </div>

      {/* Segmented Control */}
      <div
        role="tablist"
        aria-label="Vault sections"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]"
      >
        {(
          [
            { id: 'cards', label: 'Cards', count: state.linkedCards.length },
            { id: 'bills', label: 'Bills', count: pendingUtilityBills.length },
            { id: 'loans', label: 'Loans', count: loanBills.filter((l) => l.status !== 'PAID').length },
          ] as const
        ).map((tab) => {
          const active = vaultTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setVaultTab(tab.id)}
              className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                active
                  ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] shadow-sm'
                  : 'text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span
                  className={`text-[10px] tabular-nums font-medium ${
                    active ? 'text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-muted)]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {vaultTab === 'cards' && (
        <div className="space-y-3">
          {state.linkedCards.length === 0 ? (
            <NeoCard className="p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--rupyo-text)]">No credit cards linked yet</p>
              <p className="text-xs text-[var(--rupyo-muted)]">Add a card to track dues, utilization, and rewards.</p>
            </NeoCard>
          ) : (
            state.linkedCards.map((card) => {
              const isPaid = card.currentDue === 0;
              const isOverdue = card.dueStatus === 'OVERDUE' || card.dueStatus === 'DUE_TODAY';
              const statusLabel = isPaid
                ? 'Paid'
                : isOverdue
                ? card.dueStatus === 'OVERDUE'
                  ? 'Overdue'
                  : 'Due Today'
                : card.urgentDaysLeft <= 3
                ? 'Due Soon'
                : 'Upcoming';

              return (
                <div
                  key={card.id}
                  className={`rounded-[16px] p-4 bg-gradient-to-br ${card.gradientClass} border border-[#2F2F37] shadow-md space-y-3.5 text-[#F5F5F7]`}
                >
                  <button
                    type="button"
                    onClick={() => openRoute({ view: 'card-detail', cardId: card.id })}
                    className="w-full text-left space-y-3 focus-visible:outline-2 focus-visible:outline-[#7BFF00] rounded-lg"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] text-[#A1A1AA]">
                          {card.bankName} · {card.network}
                        </p>
                        <h2 className="text-base font-semibold mt-0.5 truncate">{card.cardName}</h2>
                      </div>
                      <div className="flex items-center gap-1 text-xs font-mono-tabular text-[#D4D4D8] shrink-0">
                        <span>•••• {card.lastFour}</span>
                        <ChevronRight className="w-4 h-4 text-[#A1A1AA]" />
                      </div>
                    </div>

                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <p className="text-[11px] text-[#A1A1AA]">Total Due</p>
                        <p className="text-2xl font-bold font-mono-tabular leading-tight mt-0.5">
                          {formatINR(card.currentDue)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p
                          className={`text-xs font-medium ${
                            isPaid ? 'text-[#7BFF00]' : isOverdue ? 'text-[#FF4D45]' : 'text-[#FFB800]'
                          }`}
                        >
                          {statusLabel} · {state.language === 'hi' ? card.dueLabelHi || card.dueLabel : card.dueLabel}
                        </p>
                        <p className="text-[11px] text-[#A1A1AA] font-mono-tabular mt-0.5">
                          {card.utilizationPct}% used
                        </p>
                      </div>
                    </div>
                  </button>

                  <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-3">
                    <span className="text-xs text-[#A1A1AA]">
                      {card.autopayEnabled ? 'Autopay On' : 'Manual Pay'}
                      {card.cardFrozen ? ' · Frozen' : ''}
                    </span>
                    {card.currentDue > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          openRoute({
                            view: 'bill-pay',
                            preselectedCategory: 'Credit Card',
                            preselectedCardId: card.id,
                          })
                        }
                        className="min-h-[40px] px-4 rounded-xl neo-button-volt text-xs font-semibold"
                      >
                        Pay Now
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openRoute({ view: 'card-detail', cardId: card.id })}
                        className="min-h-[40px] px-3.5 rounded-xl bg-white/10 border border-white/15 text-xs font-medium text-[#7BFF00]"
                      >
                        Card Details
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {vaultTab === 'bills' && (
        <div className="space-y-4">
          {/* Upcoming Bills — Amount, Due Date, Status & Pay immediately visible */}
          <NeoCard className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Upcoming Bills</h2>
              <span className="text-xs text-[var(--rupyo-muted)] tabular-nums">
                {pendingUtilityBills.length} unpaid
              </span>
            </div>

            {sortedBills.length === 0 ? (
              <p className="text-xs text-[var(--rupyo-muted)] py-3 text-center">All bills are settled.</p>
            ) : (
              <div className="space-y-2">
                {visibleBills.map((bill) => {
                  const stMeta = getBillStatusMeta(bill.status, bill.dueStatus);
                  const isPaid = bill.status === 'PAID';
                  return (
                    <div
                      key={bill.id}
                      className="p-3 rounded-xl neo-inset flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[var(--rupyo-text)] truncate">{bill.billerName}</p>
                        <p className="text-xs text-[var(--rupyo-muted)] truncate">{bill.category}</p>
                        <p className={`text-[11px] font-medium mt-0.5 ${stMeta.color}`}>
                          {stMeta.label} · {state.language === 'hi' ? bill.dueLabelHi : bill.dueLabel} ({bill.dueDate})
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className="text-sm font-bold font-mono-tabular text-[var(--rupyo-text)]">
                          {formatINR(bill.billAmount)}
                        </span>
                        {isPaid ? (
                          <span className="text-[11px] font-medium text-[var(--rupyo-accent)]">Settled</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openRoute({
                                view: 'bill-pay',
                                preselectedCategory: bill.category,
                                preselectedBillId: bill.id,
                              })
                            }
                            className="min-h-[34px] px-3 rounded-lg neo-button-volt text-[11px] font-semibold"
                          >
                            Pay
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {sortedBills.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllBills((v) => !v)}
                className="w-full min-h-[38px] text-xs font-medium text-[var(--rupyo-accent)] hover:underline"
              >
                {showAllBills ? 'Show Less' : `View All ${sortedBills.length} Bills`}
              </button>
            )}
          </NeoCard>

          {/* 3-Column Bill Category Grid (All 11 BBPS Categories) */}
          <NeoCard className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Pay by Category</h2>
              <span className="text-xs text-[var(--rupyo-muted)]">11 categories</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {BILL_CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                const hasCashback = cat.id === 'Credit Card' || cat.id === 'Electricity' || cat.id === 'Loans';
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => openRoute({ view: 'bill-pay', preselectedCategory: cat.id })}
                    className="min-h-[68px] p-2 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] hover:border-[var(--rupyo-accent)] flex flex-col items-center justify-center gap-1 text-xs text-[var(--rupyo-text)] transition-colors"
                  >
                    <Icon className="w-4 h-4 text-[var(--rupyo-accent)]" />
                    <span className="truncate max-w-full font-medium text-[11px]">{cat.id}</span>
                    {hasCashback && (
                      <span className="text-[10px] text-[var(--rupyo-accent)] leading-none">Cashback</span>
                    )}
                  </button>
                );
              })}
            </div>
          </NeoCard>
        </div>
      )}

      {vaultTab === 'loans' && (
        <div className="space-y-4">
          {/* Section 1: My Loans & EMIs */}
          <NeoCard className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">My Loans &amp; EMIs</h2>
              <button
                type="button"
                onClick={() => openRoute({ view: 'bill-pay', preselectedCategory: 'Loans' })}
                className="text-xs font-medium text-[var(--rupyo-accent)] flex items-center gap-1"
              >
                <ReceiptText className="w-3.5 h-3.5" />
                <span>Add Loan</span>
              </button>
            </div>

            {loanBills.length === 0 ? (
              <p className="text-xs text-[var(--rupyo-muted)] py-2">
                No active loan EMIs linked yet. Tap Add Loan to fetch via lender account number.
              </p>
            ) : (
              <div className="space-y-2">
                {loanBills.map((loan) => {
                  const stMeta = getBillStatusMeta(loan.status, loan.dueStatus);
                  const isPaid = loan.status === 'PAID';
                  return (
                    <div
                      key={loan.id}
                      className="p-3 rounded-xl neo-inset flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--rupyo-text)] truncate">{loan.billerName}</p>
                        <p className="text-xs text-[var(--rupyo-muted)] font-mono-tabular">{loan.consumerNumber}</p>
                        <p className={`text-[11px] font-medium mt-0.5 ${stMeta.color}`}>
                          {stMeta.label} · {state.language === 'hi' ? loan.dueLabelHi : loan.dueLabel} ({loan.dueDate})
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className="text-sm font-bold font-mono-tabular text-[var(--rupyo-text)]">
                          {formatINR(loan.billAmount)}
                        </span>
                        {isPaid ? (
                          <span className="text-[11px] font-medium text-[var(--rupyo-accent)]">Paid</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openRoute({
                                view: 'bill-pay',
                                preselectedCategory: 'Loans',
                                preselectedBillId: loan.id,
                              })
                            }
                            className="min-h-[34px] px-3 rounded-lg neo-button-volt text-[11px] font-semibold"
                          >
                            Pay EMI
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </NeoCard>

          {/* Section 2: Explore Loan Offers */}
          <div className="space-y-2.5">
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)] px-0.5">Explore Loan Offers</h2>
            {state.loanOffers.map((offer) => (
              <NeoCard key={offer.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] text-[var(--rupyo-accent)] font-medium">{offer.type}</p>
                    <h3 className="text-sm font-semibold text-[var(--rupyo-text)] mt-0.5">{offer.title}</h3>
                    <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">{offer.highlight}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[11px] text-[var(--rupyo-muted)]">Up to</p>
                    <p className="text-sm font-bold font-mono-tabular text-[var(--rupyo-text)]">
                      {formatINR(offer.maxAmount)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--rupyo-border)]">
                  <span className="text-xs text-[var(--rupyo-muted)]">
                    {offer.aprRange} · {offer.processingFee}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedLoanId(offer.id);
                      showToast(`Eligibility check reserved for ${offer.title}`, 'emerald');
                    }}
                    className="min-h-[38px] px-3.5 rounded-xl neo-button-volt text-xs font-semibold shrink-0"
                  >
                    {appliedLoanId === offer.id ? 'Reserved' : 'Check Offer'}
                  </button>
                </div>
              </NeoCard>
            ))}
          </div>

          {/* Credit Line EMI Calculator */}
          <NeoCard className="p-4 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">EMI Calculator</h2>
              <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">Estimate monthly payments at 11.99% p.a.</p>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--rupyo-muted)]">Loan Amount</span>
                <span className="font-mono-tabular font-semibold text-[var(--rupyo-text)]">
                  {formatINR(loanCalcAmount)}
                </span>
              </div>
              <input
                type="range"
                min={50000}
                max={500000}
                step={25000}
                value={loanCalcAmount}
                onChange={(e) => setLoanCalcAmount(Number(e.target.value))}
                aria-label="Loan amount slider"
                className="w-full accent-[var(--rupyo-accent)]"
              />
            </div>

            <div className="flex gap-2">
              {[6, 12, 24, 36].map((months) => (
                <button
                  key={months}
                  type="button"
                  onClick={() => setLoanCalcTenure(months)}
                  className={`flex-1 min-h-[40px] rounded-xl text-xs font-medium border ${
                    loanCalcTenure === months
                      ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-accent)]'
                      : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                  }`}
                >
                  {months}m
                </button>
              ))}
            </div>

            <div className="p-3.5 rounded-xl neo-inset flex items-center justify-between gap-2">
              <div>
                <p className="text-xs text-[var(--rupyo-muted)]">Estimated Monthly EMI</p>
                <p className="text-xl font-bold font-mono-tabular text-[var(--rupyo-text)] mt-0.5">
                  {formatINR(estimatedEmi)} / mo
                </p>
              </div>
              <span className="text-xs text-[var(--rupyo-accent)] font-medium shrink-0">Zero Foreclosure</span>
            </div>
          </NeoCard>
        </div>
      )}
    </div>
  );
};
