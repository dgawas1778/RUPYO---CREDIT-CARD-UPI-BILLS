import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Car,
  CheckCircle2,
  ChevronRight,
  CreditCard as CardIcon,
  Droplets,
  Eye,
  EyeOff,
  Flame,
  Globe,
  Landmark,
  Lock,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
  Tv,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  CORE_BILL_CATEGORIES,
  DirectoryGroup,
  EMI_CATEGORY_CONFIGS,
  EmiLoanCategory,
  EXPANDED_DIRECTORY,
  LOAN_OFFER_TEMPLATES,
  ExpandedLoanOfferTemplate,
  calculateAmortization,
} from '../../../shared/financeCatalog';
import {
  sanitizeUpiAmountInput,
  validateConsumerIdentifier,
} from '../../../shared/paymentValidation';
import { AddCardSheet } from '../../components/cards/AddCardSheet';
import { LoanApplicationSheet } from '../../components/cards/LoanApplicationSheet';
import { RemoveCardSheet } from '../../components/cards/RemoveCardSheet';
import { AcademicDemoNotice } from '../../components/common/AcademicDemoNotice';
import { AuthorizationSheet, AuthorizedGrantPayload } from '../../components/common/AuthorizationSheet';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { OrdinaryPaymentMethod, PaymentMethodPicker } from '../../components/common/PaymentMethodPicker';
import { PaymentResultView } from '../../components/common/PaymentResultView';
import { SkeletonCardList } from '../../components/common/SkeletonLoader';
import { useApp } from '../../context/AppContext';
import { usePaymentProcessor } from '../../hooks/usePaymentProcessor';
import { apiFetch } from '../../services/apiClient';
import { authService } from '../../services/authService';
import { FetchedBill, paymentService } from '../../services/paymentService';
import { BillCategory, CreditCard } from '../../types';
import { t } from '../../utils/i18n';
import {
  BILL_CATEGORY_FIELDS,
  formatBillDueDate,
  getCreditCardPaymentStatus,
  validateBillPaymentAmount,
} from '../../utils/billPayHelpers';
import { evaluateBillCashback } from '../../utils/cashback';
import { getCardMetalFinish } from '../../utils/cardTheme';
import { formatINR } from '../../utils/formatters';

const BILL_CATEGORIES: Array<{ id: BillCategory; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }> = [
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
  const [addCardOpen, setAddCardOpen] = useState(false);
  const [removeCardTarget, setRemoveCardTarget] = useState<CreditCard | null>(null);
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
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [directoryGroup, setDirectoryGroup] = useState<'All' | DirectoryGroup>('All');

  // Bill Payment State
  const [billCategory, setBillCategory] = useState<BillCategory>('Credit Card');
  const [loansSubTab, setLoansSubTab] = useState<'emi' | 'offers'>('emi');
  const [emiCategory, setEmiCategory] = useState<EmiLoanCategory>('Personal Loan');
  const [loanCalcAmount, setLoanCalcAmount] = useState<number>(EMI_CATEGORY_CONFIGS['Personal Loan'].defaultAmount);
  const [loanCalcRate, setLoanCalcRate] = useState<number>(EMI_CATEGORY_CONFIGS['Personal Loan'].defaultRate);
  const [loanCalcTenure, setLoanCalcTenure] = useState<number>(EMI_CATEGORY_CONFIGS['Personal Loan'].defaultTenureMonths);
  const [selectedLoanOffer, setSelectedLoanOffer] = useState<ExpandedLoanOfferTemplate | null>(null);

  const [billerName, setBillerName] = useState<string>('HDFC Bank');
  const [consumerNumber, setConsumerNumber] = useState<string>('KA-BLR-88291');
  const [targetCardId, setTargetCardId] = useState<string>(state.linkedCards[0]?.id || '');
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [fetchedBill, setFetchedBill] = useState<FetchedBill | null>(null);
  const [fetchingBill, setFetchingBill] = useState(false);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<OrdinaryPaymentMethod>('UPI');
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
      if (subRoute.view === 'root' && subRoute.initialTab && routeChanged) {
        setVaultTab(subRoute.initialTab);
      }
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
    const idCheck = validateConsumerIdentifier(billCategory, consumerNumber, targetCardId);
    if (!idCheck.valid) {
      showToast(idCheck.error || 'Enter a valid consumer or account identifier.', 'amber');
      return;
    }
    setFetchingBill(true);
    setFetchedBill(null);
    try {
      const res = await paymentService.fetchBill(billCategory, billerName, consumerNumber.trim());
      setFetchedBill(res);
      setSelectedBillId(res.billId);
      setCustomAmount(String(res.dueAmount));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not fetch bill from BBPS', 'crimson');
    } finally {
      setFetchingBill(false);
    }
  };

  const activePayCard =
    billCategory === 'Credit Card'
      ? state.linkedCards.find((c) => c.id === targetCardId) || state.linkedCards[0]
      : undefined;

  const activeCardStatus = activePayCard ? getCreditCardPaymentStatus(activePayCard) : null;

  const outstandingDue =
    billCategory === 'Credit Card' && activePayCard
      ? activePayCard.currentDue
      : fetchedBill?.dueAmount ?? 0;

  const isLoanEmi = billCategory === 'Loans';

  const billAmountValidation = fetchedBill
    ? validateBillPaymentAmount(
        isLoanEmi ? String(outstandingDue) : customAmount,
        outstandingDue,
        { fullPaymentOnly: isLoanEmi }
      )
    : { valid: false, normalizedAmount: 0 };

  const payAmount = billAmountValidation.valid && billAmountValidation.normalizedAmount
    ? billAmountValidation.normalizedAmount
    : 0;

  const cashbackEval = evaluateBillCashback(
    billCategory,
    payAmount,
    state.cashbackMerchants,
    state.cashbackOptimiser.remainingCap
  );

  const isSelectedBillPaid =
    billCategory === 'Credit Card'
      ? activeCardStatus ? !activeCardStatus.canPay : false
      : fetchedBill?.status === 'PAID';

  const canProceedToPay =
    Boolean(fetchedBill) &&
    !fetchingBill &&
    !isSelectedBillPaid &&
    billAmountValidation.valid &&
    payAmount > 0 &&
    !isProcessing;

  const selectedSourceBank =
    state.bankAccounts.find((b) => b.id === sourceBankId) ||
    state.bankAccounts.find((b) => b.accountType === 'Savings') ||
    state.bankAccounts[0];

  const handleSelectCreditCard = (cardId: string) => {
    const c = state.linkedCards.find((card) => card.id === cardId);
    if (!c) return;
    setTargetCardId(c.id);
    setSelectedBillId(null);
    setBillerName(`${c.bankName} ${c.cardName}`);
    setConsumerNumber(`•••• ${c.lastFour}`);
    setCustomAmount(c.currentDue > 0 ? String(c.currentDue) : '');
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
  };

  const handleAuthorizeBillPayment = async (grant?: AuthorizedGrantPayload) => {
    if (submittingRef.current || isProcessing) return;
    if (!grant?.authGrantId) {
      showToast('Payment authorization is required before submitting.', 'crimson');
      return;
    }
    if (billCategory === 'Credit Card' && activeCardStatus && !activeCardStatus.canPay) {
      showToast(activeCardStatus.blockedReason || 'Payment unavailable for this card.', 'amber');
      return;
    }
    const idCheck = validateConsumerIdentifier(billCategory, consumerNumber, targetCardId);
    if (!idCheck.valid) {
      showToast(idCheck.error || 'Enter a valid consumer or account identifier.', 'crimson');
      return;
    }
    const checked = validateBillPaymentAmount(
      isLoanEmi ? String(outstandingDue) : customAmount,
      outstandingDue,
      { fullPaymentOnly: isLoanEmi }
    );
    if (!checked.valid || checked.normalizedAmount === undefined) {
      showToast(checked.error || 'Enter a valid payment amount.', 'crimson');
      return;
    }
    const amountNum = checked.normalizedAmount;
    const rawAmountStr = isLoanEmi ? String(outstandingDue) : customAmount.trim();

    const activeMethod = paymentMethod;
    const sourceLabel = selectedSourceBank
      ? `${activeMethod} · ${selectedSourceBank.bankName} ${selectedSourceBank.maskedAccount}`
      : activeMethod;
    const titleLabel = billCategory === 'Credit Card' ? billerName : `${billerName} (${billCategory})`;

    setAuthOpen(false);
    const idempotencyKey = `bill-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    await runPayment({
      title: titleLabel,
      subtitle: `${billCategory} · ${consumerNumber.trim()}`,
      amount: amountNum,
      paymentMethod: activeMethod,
      paymentSource: sourceLabel,
      fallbackErrorMessage: 'Unable to reach BBPS gateway. Please try again.',
      execute: () =>
        paymentService.executeBillPayment({
          category: billCategory,
          billerName,
          consumerNumber: consumerNumber.trim(),
          cardId: billCategory === 'Credit Card' ? targetCardId : undefined,
          billId: selectedBillId,
          sourceBankId: selectedSourceBank?.id || '',
          paymentMethod: activeMethod,
          amount: rawAmountStr,
          idempotencyKey,
          authGrantId: grant.authGrantId,
          authMethod: grant.authMethod,
        }),
      onStateUpdate: replaceServerState,
    });
  };

  // Real-time amortisation for 4-category EMI Calculator
  const activeEmiCfg = EMI_CATEGORY_CONFIGS[emiCategory];
  const emiResult = calculateAmortization(loanCalcAmount, loanCalcRate, loanCalcTenure);
  const handleSelectEmiCategory = (cat: EmiLoanCategory) => {
    const cfg = EMI_CATEGORY_CONFIGS[cat];
    setEmiCategory(cat);
    setLoanCalcAmount(cfg.defaultAmount);
    setLoanCalcRate(cfg.defaultRate);
    setLoanCalcTenure(cfg.defaultTenureMonths);
  };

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

    const fieldCfg = BILL_CATEGORY_FIELDS[billCategory];
    const formattedDueDate = fetchedBill ? formatBillDueDate(fetchedBill.dueDate) : '';
    const dueLabelText = fetchedBill
      ? state.language === 'hi'
        ? fetchedBill.dueLabelHi
        : fetchedBill.dueLabel
      : '';
    const showPaidOrFrozenBlock =
      billCategory === 'Credit Card' && activeCardStatus && !activeCardStatus.canPay;
    const showMinDueLink =
      billCategory === 'Credit Card' &&
      payCard &&
      payCard.currentDue > 0 &&
      payCard.minDue > 0 &&
      !showPaidOrFrozenBlock;
    const isUsingFullDue =
      billCategory === 'Credit Card' && payCard
        ? Number(customAmount) === payCard.currentDue
        : true;
    const rawAmountNum = Number(customAmount);
    const showCashbackRow =
      Boolean(fetchedBill) &&
      !showPaidOrFrozenBlock &&
      Number.isFinite(rawAmountNum) &&
      rawAmountNum > 0;

    return (
      <div className="px-5 pt-4 pb-28 space-y-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back to cards"
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={1.75} />
          </button>
          <div className="min-w-0">
            <h1 className="font-editorial text-[24px] text-[var(--rupyo-text)] leading-tight">
              Pay Bills &amp; EMIs
            </h1>
            <p className="text-xs text-[var(--rupyo-muted)] truncate mt-0.5">
              Choose a category and complete payment in one step
            </p>
          </div>
        </div>

        <AcademicDemoNotice compact />

        {/* Compact Scrollable Category Strip (all 11 BBPS categories) */}
        <div
          role="tablist"
          aria-label="Bill categories"
          className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          {BILL_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = billCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setBillCategory(cat.id);
                  setSelectedBillId(null);
                  if (cat.id === 'Credit Card' && state.linkedCards[0]) {
                    handleSelectCreditCard(state.linkedCards[0].id);
                  } else {
                    const pendingMatch = state.utilityBills.find(
                      (b) => b.category === cat.id && b.status !== 'PAID'
                    );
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
                      setConsumerNumber('');
                      setFetchedBill(null);
                      setCustomAmount('');
                    }
                  }
                }}
                className={`shrink-0 min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                    : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--rupyo-accent)]' : ''}`} />
                <span>{cat.id}</span>
              </button>
            );
          })}
        </div>

        {/* Quiet Secondary Navigation inside Loans */}
        {billCategory === 'Loans' && (
          <div className="flex items-center gap-5 border-b border-[var(--rupyo-border)]">
            <button
              type="button"
              onClick={() => setLoansSubTab('emi')}
              className={`min-h-[40px] pb-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                loansSubTab === 'emi'
                  ? 'border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                  : 'border-transparent text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
              }`}
            >
              Pay EMI
            </button>
            <button
              type="button"
              onClick={() => setLoansSubTab('offers')}
              className={`min-h-[40px] pb-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                loansSubTab === 'offers'
                  ? 'border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                  : 'border-transparent text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
              }`}
            >
              Loan Offers
            </button>
          </div>
        )}

        {billCategory === 'Loans' && loansSubTab === 'offers' ? (
          <div className="space-y-4">
            <NeoCard className="p-4 space-y-3">
              <p className="text-xs font-medium text-[var(--rupyo-accent)]">
                Indicative Score: {state.userProfile.cibilScore}
              </p>
              <p className="text-xs text-[var(--rupyo-muted)]">
                All loan offers below are indicative estimates based on simulated data — not formal lender sanctions.
              </p>
            </NeoCard>

            {LOAN_OFFER_TEMPLATES.map((offer) => (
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
                    onClick={() => setSelectedLoanOffer(offer)}
                    className="min-h-[40px] px-4 btn-primary text-xs font-semibold shrink-0"
                  >
                    Apply (Indicative)
                  </button>
                </div>
              </NeoCard>
            ))}
          </div>
        ) : (
          <>
            <NeoCard className="p-4 space-y-4">
              {billCategory === 'Credit Card' ? (
                <div className="space-y-1.5">
                  <label
                    className="block text-xs font-medium text-[var(--rupyo-muted)]"
                    htmlFor="credit-card-select"
                  >
                    {fieldCfg.billerLabel}
                  </label>
                  <select
                    id="credit-card-select"
                    value={activePayCard?.id || ''}
                    onChange={(e) => handleSelectCreditCard(e.target.value)}
                    className="rupyo-input min-h-[46px] text-sm font-medium tabular-nums"
                  >
                    {state.linkedCards.map((c) => {
                      const st = getCreditCardPaymentStatus(c);
                      const statusSuffix =
                        st.label === 'Overdue'
                          ? `Overdue · ${formatINR(c.currentDue)}`
                          : st.label;
                      return (
                        <option key={c.id} value={c.id}>
                          {c.bankName} {c.cardName} ···· {c.lastFour} — {statusSuffix}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label
                      className="block text-xs font-medium text-[var(--rupyo-muted)]"
                      htmlFor="biller-select"
                    >
                      {fieldCfg.billerLabel}
                    </label>
                    <select
                      id="biller-select"
                      value={billerName}
                      onChange={(e) => setBillerName(e.target.value)}
                      className="rupyo-input min-h-[46px] text-sm"
                    >
                      {BILLERS_BY_CATEGORY[billCategory].map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      className="block text-xs font-medium text-[var(--rupyo-muted)]"
                      htmlFor="consumer-input"
                    >
                      {fieldCfg.identifierLabel}
                    </label>
                    <input
                      id="consumer-input"
                      type="text"
                      inputMode={fieldCfg.inputMode || 'text'}
                      value={consumerNumber}
                      onChange={(e) => setConsumerNumber(e.target.value)}
                      placeholder={fieldCfg.identifierPlaceholder}
                      className="rupyo-input min-h-[46px] font-mono-tabular text-sm"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={fetchingBill}
                    onClick={handleFetchBill}
                    className="w-full btn-secondary min-h-[44px] text-sm"
                  >
                    {fetchingBill ? fieldCfg.fetchingLabel : fieldCfg.fetchButtonLabel}
                  </button>
                </div>
              )}

              {fetchingBill && <SkeletonCardList count={1} />}

              {fetchedBill && !fetchingBill && (
                <div className="pt-3.5 border-t border-[var(--rupyo-border)] space-y-4">
                  {/* Compact Outstanding Due & Due Date */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-[var(--rupyo-muted)]">
                        {billCategory === 'Credit Card'
                          ? 'Outstanding Due'
                          : billCategory === 'Loans'
                          ? 'EMI Due'
                          : 'Bill Due'}
                      </p>
                      <p className="text-2xl font-bold font-mono-tabular text-[var(--rupyo-text)] leading-tight mt-0.5">
                        {formatINR(outstandingDue)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs text-[var(--rupyo-muted)]">Due Date</p>
                      <p
                        className={`text-xs font-medium tabular-nums mt-1 ${
                          activePayCard?.dueStatus === 'OVERDUE' && !showPaidOrFrozenBlock
                            ? 'text-[var(--rupyo-crimson)]'
                            : 'text-[var(--rupyo-text)]'
                        }`}
                      >
                        {formattedDueDate}
                      </p>
                      {dueLabelText && (
                        <p className="text-[11px] text-[var(--rupyo-muted)] mt-0.5">
                          {activeCardStatus?.label === 'Frozen'
                            ? 'Card frozen'
                            : dueLabelText}
                        </p>
                      )}
                    </div>
                  </div>

                  {showPaidOrFrozenBlock ? (
                    <div
                      role="status"
                      className="flex items-start gap-2 pt-2 border-t border-[var(--rupyo-border)] text-xs text-[var(--rupyo-muted)] leading-snug"
                    >
                      <AlertCircle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          activeCardStatus?.label === 'Frozen'
                            ? 'text-[var(--rupyo-amber)]'
                            : 'text-[var(--rupyo-success)]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{activeCardStatus?.blockedReason}</span>
                    </div>
                  ) : fetchedBill.status === 'PAID' && billCategory !== 'Credit Card' ? (
                    <div
                      role="status"
                      className="flex items-start gap-2 pt-2 border-t border-[var(--rupyo-border)] text-xs text-[var(--rupyo-success)] leading-snug"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>This bill is already paid.</span>
                    </div>
                  ) : (
                    <>
                      {/* Editable Payment Amount */}
                      <div className="space-y-1.5">
                        <label
                          className="block text-xs font-medium text-[var(--rupyo-muted)]"
                          htmlFor="bill-amount-input"
                        >
                          {fieldCfg.amountLabel}
                        </label>
                        <div className="relative">
                          <span
                            aria-hidden="true"
                            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-lg font-semibold text-[var(--rupyo-muted)] pointer-events-none"
                          >
                            ₹
                          </span>
                          <input
                            id="bill-amount-input"
                            type="text"
                            inputMode="decimal"
                            readOnly={isLoanEmi}
                            value={isLoanEmi && fetchedBill ? String(outstandingDue) : customAmount}
                            onChange={(e) => {
                              if (isLoanEmi) return;
                              setCustomAmount(sanitizeUpiAmountInput(e.target.value));
                            }}
                            placeholder="0.00"
                            aria-readonly={isLoanEmi}
                            aria-invalid={customAmount.trim().length > 0 && !billAmountValidation.valid}
                            className={`rupyo-input min-h-[48px] pl-8 text-lg font-bold font-mono-tabular ${
                              isLoanEmi ? 'opacity-85 cursor-not-allowed' : ''
                            }`}
                          />
                        </div>

                        {isLoanEmi && (
                          <p className="text-[11px] text-[var(--rupyo-muted)] leading-snug pt-0.5">
                            Monthly EMI must be paid in full as a single payment. Partial payments are not allowed.
                          </p>
                        )}

                        {customAmount.trim().length > 0 && !billAmountValidation.valid && billAmountValidation.error && (
                          <p
                            role="alert"
                            className="flex items-start gap-1.5 text-xs text-[var(--rupyo-crimson)] leading-snug pt-0.5"
                          >
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-[1px]" aria-hidden="true" />
                            <span>{billAmountValidation.error}</span>
                          </p>
                        )}

                        {showMinDueLink && payCard && (
                          <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
                            <button
                              type="button"
                              onClick={() => setCustomAmount(String(payCard.minDue))}
                              className="text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] tabular-nums underline-offset-2 hover:underline"
                            >
                              Minimum Due: {formatINR(payCard.minDue)}
                            </button>
                            {!isUsingFullDue && (
                              <button
                                type="button"
                                onClick={() => setCustomAmount(String(payCard.currentDue))}
                                className="font-medium text-[var(--rupyo-accent)] hover:underline whitespace-nowrap"
                              >
                                Use Full Due
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Compact Cashback Line */}
                      {showCashbackRow && (
                        <div className="flex items-start gap-2 text-xs leading-snug">
                          {cashbackEval.eligible && cashbackEval.amount > 0 ? (
                            <>
                              <CheckCircle2
                                className="w-4 h-4 shrink-0 text-[var(--rupyo-success)] mt-[1px]"
                                aria-hidden="true"
                              />
                              <span className="text-[var(--rupyo-success)] font-medium tabular-nums">
                                {state.language === 'hi' && cashbackEval.ruleLabelHi
                                  ? `${cashbackEval.ruleLabelHi} (+${formatINR(cashbackEval.amount)})`
                                  : `Earn ${formatINR(cashbackEval.amount)} cashback on this payment.`}
                              </span>
                            </>
                          ) : (
                            <span className="text-[var(--rupyo-muted)]">
                              {state.language === 'hi' && cashbackEval.ruleLabelHi
                                ? cashbackEval.ruleLabelHi
                                : cashbackEval.ruleLabel}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Compact Bank Account Dropdown */}
                      <div className="space-y-1.5 pt-2 border-t border-[var(--rupyo-border)]">
                        <label
                          className="block text-xs font-medium text-[var(--rupyo-muted)]"
                          htmlFor="bill-bank-source"
                        >
                          Pay From
                        </label>
                        <select
                          id="bill-bank-source"
                          value={selectedSourceBank?.id || ''}
                          onChange={(e) => setSourceBankId(e.target.value)}
                          className="rupyo-input min-h-[46px] text-xs font-medium tabular-nums"
                        >
                          {state.bankAccounts.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.bankName} {b.maskedAccount.replace(/•/g, '·')} · {formatINR(b.balance)}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Compact Active Payment Method Selector (no Autopay inside one-time payment) */}
                      <PaymentMethodPicker
                        value={paymentMethod}
                        onChange={setPaymentMethod}
                        disabled={isProcessing}
                      />
                    </>
                  )}
                </div>
              )}
            </NeoCard>

            {fetchedBill && !fetchingBill && (
              <button
                type="button"
                disabled={!canProceedToPay}
                onClick={() => {
                  if (canProceedToPay) setAuthOpen(true);
                }}
                className="w-full btn-primary font-semibold text-sm tabular-nums disabled:opacity-45 transition-opacity"
              >
                {isProcessing
                  ? 'Processing Payment...'
                  : showPaidOrFrozenBlock
                  ? activeCardStatus?.label === 'Frozen'
                    ? 'Card Frozen — Payment Unavailable'
                    : 'No Outstanding Due'
                  : payAmount > 0
                  ? `Proceed to Pay ${formatINR(payAmount)}`
                  : 'Proceed to Pay'}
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
          paymentKind="bill"
          paymentMethod={paymentMethod}
          bankLabel={
            selectedSourceBank
              ? `${selectedSourceBank.bankName} ${selectedSourceBank.maskedAccount} · ${selectedSourceBank.vpa}`
              : undefined
          }
          beneficiaryName={billerName}
          onAuthorized={handleAuthorizeBillPayment}
        />

        <LoanApplicationSheet
          open={Boolean(selectedLoanOffer)}
          offer={selectedLoanOffer}
          onClose={() => setSelectedLoanOffer(null)}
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

        {/* Matte Metallic Card Visual with Freeze/Unfreeze Transition & Eye Toggle */}
        <motion.div
          animate={{
            scale: activeCard.cardFrozen ? 0.985 : 1,
            opacity: activeCard.cardFrozen ? 0.86 : 1,
          }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          className={`relative rounded-3xl p-5 bg-gradient-to-br card-metal-sheen border shadow-[0_14px_34px_rgba(0,0,0,0.28)] space-y-5 text-[#F5F3EF] transition-[filter] duration-300 ${
            activeCard.cardFrozen ? 'brightness-75 saturate-50 border-[#D6C28A]/30' : ''
          } ${getCardMetalFinish(activeCard)}`}
        >
          {activeCard.cardFrozen && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#D6C28A] pb-1">
              <Lock className="w-3.5 h-3.5" strokeWidth={1.8} />
              <span>{t(state.language, 'cardFrozenLabel')} · {t(state.language, 'cardFrozenHint')}</span>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium tracking-[0.02em]">{activeCard.bankName}</span>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono-tabular text-[#A5A097]">{activeCard.network}</span>
              {activeCard.hasStoredCredentials !== false && (
                <button
                  type="button"
                  disabled={revealingCard}
                  onClick={() => handleToggleRevealCard(activeCard.id)}
                  aria-label={isRevealed ? 'Hide card credentials' : 'Show card number and CVV'}
                  className="min-w-[38px] min-h-[38px] rounded-xl bg-white/[0.08] border border-white/[0.14] flex items-center justify-center text-[#F5F3EF]"
                >
                  {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[10.5px] uppercase tracking-[0.08em] text-[#9E9A92]">Card Number</p>
            <p className="text-lg font-mono-tabular tracking-[0.14em]">
              {isRevealed ? revealedCard.formattedNumber : `•••• •••• •••• ${activeCard.lastFour}`}
            </p>
            <div className="flex items-center gap-6 pt-1 text-xs">
              <div>
                <span className="text-[#9E9A92]">Valid Thru </span>
                <span className="font-mono-tabular font-semibold">
                  {activeCard.expiryMonth}/{activeCard.expiryYear}
                </span>
              </div>
              {activeCard.hasStoredCredentials !== false && (
                <div>
                  <span className="text-[#9E9A92]">CVV </span>
                  <span className="font-mono-tabular font-semibold">{isRevealed ? revealedCard.cvv : '•••'}</span>
                </div>
              )}
            </div>
            {isRevealed && (
              <p className="text-[11px] text-[#D6C28A]/90 leading-snug pt-1">{revealedCard.syntheticNotice}</p>
            )}
          </div>

          <div className="flex items-end justify-between pt-1">
            <div>
              <p className="text-[10.5px] uppercase tracking-[0.06em] text-[#9E9A92]">Statement Due</p>
              <p className="text-2xl font-semibold font-mono-tabular mt-0.5">{formatINR(activeCard.currentDue)}</p>
            </div>
            <div className="text-right">
              <p className="text-[10.5px] uppercase tracking-[0.06em] text-[#9E9A92]">Utilization</p>
              <p className="text-sm font-mono-tabular font-medium text-[#D6C28A] mt-0.5">
                {activeCard.utilizationPct}% of {formatINR(activeCard.creditLimit)}
              </p>
            </div>
          </div>
        </motion.div>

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
            className="w-full btn-primary font-semibold text-sm"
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
                    ctrl.checked ? 'bg-[var(--rupyo-success)] justify-end' : 'bg-[var(--rupyo-border-strong)] justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => openRoute({ view: 'autopay' })}
            className="w-full min-h-[42px] rounded-xl border border-[var(--rupyo-border)] bg-[var(--rupyo-inset)] text-xs font-semibold text-[var(--rupyo-accent)] flex items-center justify-center gap-1.5 hover:border-[var(--rupyo-accent)] transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Manage Recurring Autopay Mandates</span>
          </button>
        </NeoCard>

        {/* Recent Statement Transactions */}
        <NeoCard className="p-4 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Recent Card Transactions</h2>
          {activeCard.recentSpends.length === 0 ? (
            <p className="text-xs text-[var(--rupyo-muted)] py-1">No recent statement spends recorded.</p>
          ) : (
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
          )}
        </NeoCard>

        <button
          type="button"
          onClick={() => setRemoveCardTarget(activeCard)}
          className="w-full min-h-[46px] rounded-[12px] bg-[var(--rupyo-crimson-bg)] border border-[var(--rupyo-crimson)]/35 text-xs font-semibold text-[var(--rupyo-crimson)] flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
        >
          <Trash2 className="w-4 h-4" />
          <span>Remove Card</span>
        </button>

        <RemoveCardSheet
          open={Boolean(removeCardTarget)}
          card={removeCardTarget}
          onClose={() => setRemoveCardTarget(null)}
          onRemoved={() => {
            setRemoveCardTarget(null);
            goBack();
          }}
        />

        {/* OTP Verification Modal for Card Security Controls */}
        <BottomSheet
          open={Boolean(otpControlSheet)}
          onClose={() => {
            if (!otpBusy) setOtpControlSheet(null);
          }}
          title="OTP Verification"
          subtitle="A 6-digit OTP has been generated."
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
              className="w-full btn-primary font-semibold text-sm disabled:opacity-45"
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
    if (status === 'PAID') return { label: 'Paid', color: 'text-[var(--rupyo-success)]' };
    if (dueStatus === 'OVERDUE') return { label: 'Overdue', color: 'text-[var(--rupyo-crimson)]' };
    if (dueStatus === 'DUE_TODAY') return { label: 'Due Today', color: 'text-[var(--rupyo-crimson)]' };
    if (dueStatus === 'DUE_SOON') return { label: 'Due Soon', color: 'text-[var(--rupyo-amber)]' };
    return { label: 'Upcoming', color: 'text-[var(--rupyo-muted)]' };
  };

  // ROOT VIEW: Three Clean Segmented Tabs — Cards | Bills | Loans
  return (
    <div className="px-5 pt-6 pb-28 space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-[26px] text-[var(--rupyo-text)] leading-tight">Cards &amp; Bills</h1>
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
                  className={`rounded-[20px] p-5 bg-gradient-to-br card-metal-sheen border shadow-[0_10px_28px_rgba(0,0,0,0.22)] space-y-4 text-[#F5F3EF] ${getCardMetalFinish(
                    card
                  )}`}
                >
                  <button
                    type="button"
                    onClick={() => openRoute({ view: 'card-detail', cardId: card.id })}
                    className="w-full text-left space-y-3.5 focus-visible:outline-2 focus-visible:outline-[#D6C28A] rounded-lg"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10.5px] uppercase tracking-[0.08em] text-[#9E9A92]">
                          {card.bankName} · {card.network}
                        </p>
                        <h2 className="text-base font-medium mt-0.5 truncate">{card.cardName}</h2>
                      </div>
                      <div className="flex items-center gap-1 text-xs font-mono-tabular text-[#C9C5BD] shrink-0">
                        <span>···· {card.lastFour}</span>
                        <ChevronRight className="w-4 h-4 text-[#9E9A92]" />
                      </div>
                    </div>

                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <p className="text-[10.5px] uppercase tracking-[0.06em] text-[#9E9A92]">Total Due</p>
                        <p className="text-2xl font-semibold font-mono-tabular leading-tight mt-0.5">
                          {formatINR(card.currentDue)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p
                          className={`text-xs font-medium ${
                            isPaid ? 'text-[#39C982]' : isOverdue ? 'text-[#E66B6B]' : 'text-[#E5B85C]'
                          }`}
                        >
                          {statusLabel} · {state.language === 'hi' ? card.dueLabelHi || card.dueLabel : card.dueLabel}
                        </p>
                        <p className="text-[11px] text-[#9E9A92] font-mono-tabular mt-0.5">
                          {card.utilizationPct}% used
                        </p>
                      </div>
                    </div>
                  </button>

                  <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3">
                    <span className="text-xs text-[#9E9A92]">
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
                        className="min-h-[38px] px-4 btn-primary text-xs font-semibold"
                      >
                        Pay Now
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openRoute({ view: 'card-detail', cardId: card.id })}
                        className="min-h-[38px] px-3.5 rounded-xl bg-white/[0.08] border border-white/[0.14] text-xs font-medium text-[#D6C28A]"
                      >
                        Card Details
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}

          <button
            type="button"
            onClick={() => setAddCardOpen(true)}
            className="w-full min-h-[48px] rounded-[14px] border border-dashed border-[var(--rupyo-border-strong)] bg-[var(--rupyo-surface)] text-xs font-semibold text-[var(--rupyo-text)] flex items-center justify-center gap-2 hover:border-[var(--rupyo-accent)] hover:text-[var(--rupyo-accent)] transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Card</span>
          </button>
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
                          <span className="text-[11px] font-medium text-[var(--rupyo-success)]">Settled</span>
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
                            className="min-h-[34px] px-3 btn-primary text-[11px] font-semibold"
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

          {/* 6 Core Categories + View All Searchable Directory */}
          <NeoCard className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Pay by Category</h2>
              <button
                type="button"
                onClick={() => setDirectoryOpen(true)}
                className="text-xs font-semibold text-[var(--rupyo-accent)] hover:underline"
              >
                View All
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {CORE_BILL_CATEGORIES.map((catId) => {
                const cat = BILL_CATEGORIES.find((c) => c.id === catId);
                if (!cat) return null;
                const Icon = cat.icon;
                const hasCashback = cat.id === 'Credit Card' || cat.id === 'Electricity' || cat.id === 'Loans';
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => openRoute({ view: 'bill-pay', preselectedCategory: cat.id })}
                    className="min-h-[72px] p-2 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] hover:border-[var(--rupyo-accent)] flex flex-col items-center justify-center gap-1 text-xs text-[var(--rupyo-text)] transition-colors"
                  >
                    <Icon className="w-4 h-4 text-[var(--rupyo-text)]" strokeWidth={1.65} />
                    <span className="truncate max-w-full font-medium text-[11px]">
                      {cat.id === 'Mobile Recharge' ? 'Mobile' : cat.id}
                    </span>
                    {hasCashback && (
                      <span className="text-[10px] text-[var(--rupyo-success)] leading-none">Cashback</span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="pt-2 border-t border-[var(--rupyo-border)] flex items-center justify-between gap-2">
              <span className="text-xs text-[var(--rupyo-muted)]">Recurring bills &amp; EMIs</span>
              <button
                type="button"
                onClick={() => openRoute({ view: 'autopay' })}
                className="text-xs font-semibold text-[var(--rupyo-accent)] flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Autopay Hub</span>
              </button>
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
                          <span className="text-[11px] font-medium text-[var(--rupyo-success)]">Paid</span>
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
                            className="min-h-[34px] px-3 btn-primary text-[11px] font-semibold"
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

          {/* Section 2: Explore Indicative Loan Offers */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Explore Loan Offers</h2>
              <span className="text-[11px] text-[var(--rupyo-muted)] font-mono-tabular">
                Score {state.userProfile.cibilScore}
              </span>
            </div>
            {LOAN_OFFER_TEMPLATES.map((offer) => (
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
                    onClick={() => setSelectedLoanOffer(offer)}
                    className="min-h-[38px] px-3.5 btn-primary text-xs font-semibold shrink-0"
                  >
                    Apply
                  </button>
                </div>
              </NeoCard>
            ))}
          </div>

          {/* Submitted Applications */}
          {(state.loanApplications?.length || 0) > 0 && (
            <NeoCard className="p-4 space-y-3">
              <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Your Indicative Applications</h2>
              <div className="divide-y divide-[var(--rupyo-border)]">
                {state.loanApplications!.map((app) => (
                  <div key={app.id} className="py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--rupyo-text)] truncate">{app.category}</span>
                      <span
                        className={`text-[11px] font-medium shrink-0 ${
                          app.status === 'Approved – Indicative'
                            ? 'text-[var(--rupyo-success)]'
                            : app.status === 'Rejected – Indicative'
                            ? 'text-[var(--rupyo-crimson)]'
                            : 'text-[var(--rupyo-accent)]'
                        }`}
                      >
                        {app.status}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono-tabular text-[var(--rupyo-muted)]">
                      {formatINR(app.requestedAmount)} · {app.tenureMonths} mo · EMI {formatINR(app.monthlyEmi)}/mo ({app.indicativeRate}% p.a.)
                    </p>
                  </div>
                ))}
              </div>
            </NeoCard>
          )}

          {/* 4-Category EMI Calculator */}
          <NeoCard className="p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">EMI Calculator</h2>
                <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">{activeEmiCfg.rateRangeLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectEmiCategory(emiCategory)}
                className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline"
              >
                Reset
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  'Personal Loan',
                  'Home Loan',
                  'Vehicle Loan',
                  'Loan Against Mutual Funds',
                  'Education Loan',
                ] as EmiLoanCategory[]
              ).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleSelectEmiCategory(cat)}
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium transition-colors ${
                    cat === 'Education Loan' ? 'col-span-2' : ''
                  } ${
                    emiCategory === cat
                      ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                      : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                  }`}
                >
                  {cat === 'Loan Against Mutual Funds' ? 'Against Mutual Funds' : cat.replace(' Loan', '')}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs gap-2">
                <label className="text-[var(--rupyo-muted)]" htmlFor="emi-amt-input">Loan Amount (₹)</label>
                <input
                  id="emi-amt-input"
                  type="number"
                  min={activeEmiCfg.minAmount}
                  max={activeEmiCfg.maxAmount}
                  step={activeEmiCfg.stepAmount}
                  value={loanCalcAmount}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setLoanCalcAmount(Math.min(activeEmiCfg.maxAmount, Math.max(0, n)));
                  }}
                  className="w-32 px-2 py-1 rounded-lg bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-right text-xs font-mono-tabular font-semibold text-[var(--rupyo-text)]"
                />
              </div>
              <input
                type="range"
                min={activeEmiCfg.minAmount}
                max={activeEmiCfg.maxAmount}
                step={activeEmiCfg.stepAmount}
                value={Math.min(activeEmiCfg.maxAmount, Math.max(activeEmiCfg.minAmount, loanCalcAmount))}
                onChange={(e) => setLoanCalcAmount(Number(e.target.value))}
                aria-label="Loan amount slider"
                className="w-full accent-[var(--rupyo-accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs gap-2">
                <label className="text-[var(--rupyo-muted)]" htmlFor="emi-rate-input">Interest Rate (% p.a.)</label>
                <input
                  id="emi-rate-input"
                  type="number"
                  min={activeEmiCfg.minRate}
                  max={activeEmiCfg.maxRate}
                  step={0.1}
                  value={loanCalcRate}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setLoanCalcRate(Math.min(activeEmiCfg.maxRate, Math.max(activeEmiCfg.minRate, n)));
                  }}
                  className="w-20 px-2 py-1 rounded-lg bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-right text-xs font-mono-tabular font-semibold text-[var(--rupyo-text)]"
                />
              </div>
              <input
                type="range"
                min={activeEmiCfg.minRate}
                max={activeEmiCfg.maxRate}
                step={0.1}
                value={loanCalcRate}
                onChange={(e) => setLoanCalcRate(Number(e.target.value))}
                aria-label="Interest rate slider"
                className="w-full accent-[var(--rupyo-accent)]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {activeEmiCfg.tenuresMonths.map((months) => (
                <button
                  key={months}
                  type="button"
                  onClick={() => setLoanCalcTenure(months)}
                  className={`flex-1 min-w-[48px] min-h-[38px] rounded-xl text-xs font-medium border tabular-nums ${
                    loanCalcTenure === months
                      ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-accent)]'
                      : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                  }`}
                >
                  {months >= 60 ? `${months / 12}y` : `${months}m`}
                </button>
              ))}
            </div>

            <div className="p-3.5 rounded-xl neo-inset grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-[10px] text-[var(--rupyo-muted)]">Monthly EMI</p>
                <p className="text-sm font-bold font-mono-tabular text-[var(--rupyo-accent)] mt-0.5">
                  {formatINR(emiResult.monthlyEmi)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[var(--rupyo-muted)]">Total Interest</p>
                <p className="text-xs font-semibold font-mono-tabular text-[var(--rupyo-text)] mt-1">
                  {formatINR(emiResult.totalInterest)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[var(--rupyo-muted)]">Total Payable</p>
                <p className="text-xs font-semibold font-mono-tabular text-[var(--rupyo-text)] mt-1">
                  {formatINR(emiResult.totalRepayment)}
                </p>
              </div>
            </div>
            <div className="text-[11px] text-[var(--rupyo-muted)] space-y-1">
              {activeEmiCfg.processingFeeLabel && (
                <p>
                  {t(state.language, 'processingFee')}:{' '}
                  <span className="text-[var(--rupyo-text-secondary)] font-medium">
                    {activeEmiCfg.processingFeeLabel}
                  </span>
                </p>
              )}
              <p>{t(state.language, 'indicativeDisclosure')}</p>
            </div>
          </NeoCard>
        </div>
      )}

      {/* Searchable Expanded Bill & Financial Directory */}
      <BottomSheet
        open={directoryOpen}
        onClose={() => setDirectoryOpen(false)}
        title="All Categories & Services"
        subtitle="Utilities, Insurance, and Loans directory"
      >
        <div className="space-y-3.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--rupyo-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={directoryQuery}
              onChange={(e) => setDirectoryQuery(e.target.value)}
              placeholder="Search electricity, health insurance, home loan..."
              className="rupyo-input w-full pl-9 text-xs"
            />
          </div>
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
            {(['All', 'Utilities', 'Insurance', 'Loans'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setDirectoryGroup(g)}
                className={`min-h-[34px] rounded-lg text-[11px] font-semibold transition-colors ${
                  directoryGroup === g
                    ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] shadow-sm'
                    : 'text-[var(--rupyo-muted)]'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
          <div className="divide-y divide-[var(--rupyo-border)] max-h-[55vh] overflow-y-auto">
            {EXPANDED_DIRECTORY.filter((item) => {
              const matchesGroup = directoryGroup === 'All' || item.group === directoryGroup;
              const q = directoryQuery.trim().toLowerCase();
              const matchesQuery =
                !q ||
                item.name.toLowerCase().includes(q) ||
                item.group.toLowerCase().includes(q) ||
                item.sampleProviders.some((p) => p.toLowerCase().includes(q));
              return matchesGroup && matchesQuery;
            }).map((item) => {
              const clickable = item.availability === 'supported' && Boolean(item.category);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!clickable}
                  onClick={() => {
                    if (item.category && item.availability === 'supported') {
                      setDirectoryOpen(false);
                      openRoute({ view: 'bill-pay', preselectedCategory: item.category });
                    }
                  }}
                  className="w-full py-3 flex items-start justify-between gap-3 text-left disabled:opacity-75 hover:opacity-90 transition-opacity"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--rupyo-text)]">{item.name}</p>
                    <p className="text-[11px] text-[var(--rupyo-muted)] mt-0.5 leading-snug">{item.note}</p>
                  </div>
                  <span
                    className={`shrink-0 text-[10.5px] font-semibold pt-0.5 ${
                      item.availability === 'supported'
                        ? 'text-[var(--rupyo-success)]'
                        : item.availability === 'demo_only'
                        ? 'text-[var(--rupyo-amber)]'
                        : 'text-[var(--rupyo-muted)]'
                    }`}
                  >
                    {item.availability === 'supported'
                      ? 'Supported'
                      : item.availability === 'demo_only'
                      ? 'Demo Only'
                      : 'Unavailable'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>

      <LoanApplicationSheet
        open={Boolean(selectedLoanOffer)}
        offer={selectedLoanOffer}
        onClose={() => setSelectedLoanOffer(null)}
      />

      <AddCardSheet open={addCardOpen} onClose={() => setAddCardOpen(false)} />
    </div>
  );
};
