import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  Building2,
  Car,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard as CardIcon,
  Droplets,
  Flame,
  Gauge,
  Landmark,
  Percent,
  Plus,
  QrCode,
  ReceiptText,
  Repeat,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Tv,
  Wifi,
  Zap,
} from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { TxnCategoryIcon } from '../../components/common/TxnCategoryIcon';
import { useApp } from '../../context/AppContext';
import { BillCategory, Transaction } from '../../types';
import { formatBillDueDate } from '../../utils/billPayHelpers';
import { getCardMetalFinish } from '../../utils/cardTheme';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';
import {
  formatTxnAmountDisplay,
  getTxnAmountColorClass,
  getTxnReceiptHeaderClass,
  getTxnStatusTextClass,
  shouldShowTxnRowStatus,
} from '../../utils/transactionDisplay';

type UpcomingItem = {
  id: string;
  kind: 'card' | 'utility';
  category: BillCategory;
  title: string;
  subtitle: string;
  amount: number;
  dueDate: string;
  statusLabel: string;
  statusTone: 'danger' | 'warn' | 'muted';
  priorityRank: number;
  sortDateMs: number;
  onClick: () => void;
};

type HomeInsightItem = {
  id: string;
  title: string;
  detail: string;
  actionLabel: string;
  tone: 'danger' | 'warn' | 'accent';
  priority: number;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  onClick: () => void;
};

function getGreeting(lang: 'en' | 'hi'): string {
  const hour = new Date().getHours();
  if (lang === 'hi') {
    if (hour < 12) return 'सुप्रभात';
    if (hour < 17) return 'नमस्कार';
    return 'शुभ संध्या';
  }
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'R';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getBillIcon(category: BillCategory) {
  switch (category) {
    case 'Credit Card':
      return CardIcon;
    case 'Electricity':
      return Zap;
    case 'Water':
      return Droplets;
    case 'Gas':
      return Flame;
    case 'Broadband':
      return Wifi;
    case 'Mobile Recharge':
      return Smartphone;
    case 'DTH':
      return Tv;
    case 'Loans':
      return Landmark;
    case 'Insurance':
      return Shield;
    case 'FASTag':
      return Car;
    case 'Rent':
      return Building2;
    default:
      return ReceiptText;
  }
}

function getDuePriority(status?: string): number {
  if (status === 'OVERDUE') return 0;
  if (status === 'DUE_TODAY') return 1;
  if (status === 'DUE_TOMORROW') return 2;
  return 3;
}

function parseDueTime(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed;
}

export const DashboardScreen: React.FC = () => {
  const {
    state,
    setActiveTab,
    openRoute,
    openPayHistory,
    redeemCashbackWallet,
    checkPendingTransactionStatus,
    showToast,
  } = useApp();

  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);
  const [readinessOpen, setReadinessOpen] = useState(false);
  const [cashbackSheetOpen, setCashbackSheetOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const lang = state.language;
  const fullName = state.userProfile.fullName || 'Member';
  const displayName = fullName.split(/\s+/)[0] || 'Member';
  const initials = getInitials(fullName);
  const unreadNotifs = state.notifications.filter((n) => !n.read).length;

  const readiness = state.duesReadiness;
  const optimiser = state.cashbackOptimiser;
  const watchdog = state.subscriptionWatchdog;
  const activeProtectAlerts = state.protectAlerts.filter((a) => !a.resolved);

  const totalCardDues = useMemo(
    () => state.linkedCards.reduce((sum, c) => sum + c.currentDue, 0),
    [state.linkedCards]
  );

  const totalCreditLimit = useMemo(
    () => state.linkedCards.reduce((sum, c) => sum + c.creditLimit, 0),
    [state.linkedCards]
  );

  const aggregateUtilizationPct =
    totalCreditLimit > 0 ? Math.round((totalCardDues / totalCreditLimit) * 100) : 0;

  const urgentCard = useMemo(
    () =>
      [...state.linkedCards]
        .filter((c) => c.currentDue > 0)
        .sort((a, b) => a.urgentDaysLeft - b.urgentDaysLeft)[0] || null,
    [state.linkedCards]
  );

  // Unified live list of unpaid obligations across cards, loans, utilities, and insurance
  const allUpcomingPayments = useMemo<UpcomingItem[]>(() => {
    const items: UpcomingItem[] = [];

    for (const card of state.linkedCards) {
      if (card.currentDue <= 0) continue;
      const dueStatus = card.dueStatus || 'UPCOMING';
      const statusTone: UpcomingItem['statusTone'] =
        dueStatus === 'OVERDUE'
          ? 'danger'
          : dueStatus === 'DUE_TODAY' || dueStatus === 'DUE_TOMORROW'
          ? 'warn'
          : 'muted';
      const statusLabel =
        dueStatus === 'OVERDUE'
          ? 'Overdue'
          : dueStatus === 'DUE_TODAY'
          ? 'Due today'
          : lang === 'hi'
          ? card.dueLabelHi || card.dueLabel
          : card.dueLabel;

      items.push({
        id: `card-${card.id}`,
        kind: 'card',
        category: 'Credit Card',
        title: `${card.bankName} ${card.cardName}`,
        subtitle: `Credit Card · ···· ${card.lastFour}`,
        amount: card.currentDue,
        dueDate: card.dueDate,
        statusLabel,
        statusTone,
        priorityRank: getDuePriority(dueStatus),
        sortDateMs: parseDueTime(card.dueDate),
        onClick: () =>
          openRoute(
            { view: 'bill-pay', preselectedCategory: 'Credit Card', preselectedCardId: card.id },
            'cards'
          ),
      });
    }

    for (const bill of state.utilityBills) {
      if (bill.status === 'PAID') continue;
      const dueStatus = bill.dueStatus || 'UPCOMING';
      const isPending = bill.status === 'PENDING';
      const statusTone: UpcomingItem['statusTone'] =
        dueStatus === 'OVERDUE'
          ? 'danger'
          : isPending || dueStatus === 'DUE_TODAY' || dueStatus === 'DUE_TOMORROW'
          ? 'warn'
          : 'muted';
      const statusLabel = isPending
        ? 'Pending'
        : dueStatus === 'OVERDUE'
        ? 'Overdue'
        : dueStatus === 'DUE_TODAY'
        ? 'Due today'
        : lang === 'hi'
        ? bill.dueLabelHi || bill.dueLabel
        : bill.dueLabel;

      items.push({
        id: `bill-${bill.id}`,
        kind: 'utility',
        category: bill.category,
        title: bill.billerName,
        subtitle: bill.category,
        amount: bill.billAmount,
        dueDate: bill.dueDate,
        statusLabel,
        statusTone,
        priorityRank: getDuePriority(dueStatus),
        sortDateMs: parseDueTime(bill.dueDate),
        onClick: () =>
          openRoute(
            { view: 'bill-pay', preselectedCategory: bill.category, preselectedBillId: bill.id },
            'cards'
          ),
      });
    }

    return items.sort((a, b) => {
      if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
      return a.sortDateMs - b.sortDateMs;
    });
  }, [state.linkedCards, state.utilityBills, lang, openRoute]);

  const upcomingPaymentsPreview = allUpcomingPayments.slice(0, 3);
  const upcomingTotalAmount = useMemo(
    () => allUpcomingPayments.reduce((sum, item) => sum + item.amount, 0),
    [allUpcomingPayments]
  );

  // Strictly show the 3 most recent transactions on Home
  const recentActivity = state.transactions.slice(0, 3);

  // Prioritised data-backed Insights & Alerts across all 6 categories (zero fabricated alerts)
  const insightsAndAlerts = useMemo<HomeInsightItem[]>(() => {
    const list: HomeInsightItem[] = [];

    // 1. Payment reminders (overdue / due today across cards & bills)
    const urgentBill = allUpcomingPayments.find(
      (item) => item.priorityRank === 0 || item.priorityRank === 1
    );
    if (urgentBill) {
      list.push({
        id: `reminder-${urgentBill.id}`,
        title: `${urgentBill.title} ${urgentBill.priorityRank === 0 ? 'overdue' : 'due today'}`,
        detail: `${formatINR(urgentBill.amount)} · ${formatBillDueDate(urgentBill.dueDate)}`,
        actionLabel: 'View Bill',
        tone: 'danger',
        priority: 1,
        icon: AlertTriangle,
        onClick: urgentBill.onClick,
      });
    }

    // 2. Unusual transaction / Shield alerts
    if (activeProtectAlerts.length > 0) {
      const first = activeProtectAlerts[0];
      list.push({
        id: `shield-${first.id}`,
        title: first.title,
        detail: `${formatINR(first.amount)} · ${first.cardLabel}`,
        actionLabel: 'Review Charge',
        tone: first.severity === 'crimson' ? 'danger' : 'warn',
        priority: first.severity === 'crimson' ? 2 : 3,
        icon: ShieldAlert,
        onClick: () => openRoute({ view: 'protect' }),
      });
    }

    // 3. Loan EMI reminder (if an unpaid loan exists and wasn't already surfaced as urgent reminder)
    const loanDue = allUpcomingPayments.find(
      (item) => item.category === 'Loans' && item.id !== urgentBill?.id
    );
    if (loanDue) {
      list.push({
        id: `loan-${loanDue.id}`,
        title: `${loanDue.title} upcoming`,
        detail: `${formatINR(loanDue.amount)} · ${loanDue.statusLabel}`,
        actionLabel: 'View Bill',
        tone: loanDue.priorityRank <= 1 ? 'danger' : 'warn',
        priority: 4,
        icon: Landmark,
        onClick: loanDue.onClick,
      });
    }

    // 4. Subscription price hike or upcoming renewal
    const hikeSub = watchdog.subscriptions.find((s) => s.status === 'PRICE_HIKE');
    if (hikeSub) {
      list.push({
        id: `sub-hike-${hikeSub.id}`,
        title: `${hikeSub.merchant} renewal increased`,
        detail: `${formatINR(hikeSub.previousAmount)} → ${formatINR(hikeSub.currentAmount)}`,
        actionLabel: 'View Details',
        tone: 'warn',
        priority: 5,
        icon: TrendingUp,
        onClick: () => openRoute({ view: 'notifications' }),
      });
    } else if (watchdog.subscriptions.length > 0) {
      const nextSub = watchdog.subscriptions[0];
      list.push({
        id: `sub-renew-${nextSub.id}`,
        title: `${nextSub.merchant} renewal`,
        detail: `${formatINR(nextSub.currentAmount)} · ${nextSub.nextRenewalDate}`,
        actionLabel: 'View Details',
        tone: 'accent',
        priority: 7,
        icon: Repeat,
        onClick: () => openRoute({ view: 'notifications' }),
      });
    }

    // 5. High credit utilisation insight (>30%)
    if (totalCreditLimit > 0 && aggregateUtilizationPct > 30) {
      list.push({
        id: 'util-high',
        title: `Credit utilisation at ${aggregateUtilizationPct}%`,
        detail: `${formatINR(totalCardDues)} of ${formatINR(totalCreditLimit)} used`,
        actionLabel: 'View Score',
        tone: aggregateUtilizationPct >= 60 ? 'danger' : 'warn',
        priority: 6,
        icon: Percent,
        onClick: () => openRoute({ view: 'score' }),
      });
    }

    // 6. Actionable cashback opportunity
    const topCashback = optimiser.opportunities.find((o) => o.actionable);
    if (!optimiser.liquidityGuardActive && topCashback && optimiser.remainingCap > 0) {
      list.push({
        id: `cb-${topCashback.campaignId}`,
        title: `${topCashback.merchantName} cashback open`,
        detail: `Up to ${formatINR(topCashback.estimatedReward)} · ${formatINR(optimiser.remainingCap)} cap left`,
        actionLabel: 'Explore Offers',
        tone: 'accent',
        priority: 8,
        icon: Sparkles,
        onClick: () => setActiveTab('rewards'),
      });
    }

    return list.sort((a, b) => a.priority - b.priority).slice(0, 3);
  }, [
    allUpcomingPayments,
    activeProtectAlerts,
    watchdog.subscriptions,
    totalCreditLimit,
    aggregateUtilizationPct,
    totalCardDues,
    optimiser,
    openRoute,
    setActiveTab,
  ]);

  const readinessMeta =
    readiness.status === 'COVERED'
      ? { label: t(lang, 'coveredTag'), color: 'text-[var(--rupyo-success)]', icon: CheckCircle2 }
      : readiness.status === 'TIGHT'
      ? { label: t(lang, 'tightTag'), color: 'text-[var(--rupyo-amber)]', icon: Clock }
      : { label: t(lang, 'shortfallTag'), color: 'text-[var(--rupyo-crimson)]', icon: AlertTriangle };

  const ReadinessIcon = readinessMeta.icon;

  const quickActions = [
    { label: 'Scan & Pay', icon: QrCode, onClick: () => setActiveTab('pay') },
    { label: 'Cards', icon: CardIcon, onClick: () => openRoute({ view: 'root', initialTab: 'cards' }, 'cards') },
    { label: 'Bills', icon: ReceiptText, onClick: () => openRoute({ view: 'root', initialTab: 'bills' }, 'cards') },
    { label: 'Score', icon: Gauge, onClick: () => openRoute({ view: 'score' }) },
    { label: 'Rewards', icon: Award, onClick: () => setActiveTab('rewards') },
  ];

  return (
    <div className="px-5 pt-5 pb-28 space-y-6">
      {/* 1. Refined Header & User Identity */}
      <header className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          aria-label="Open profile"
          className="flex items-center gap-3 min-h-[44px] min-w-0 text-left rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)] active:opacity-85 transition-opacity"
        >
          {state.userProfile.avatarUrl ? (
            <img
              src={state.userProfile.avatarUrl}
              alt={displayName}
              className="w-10 h-10 rounded-full object-cover border border-[var(--rupyo-accent)]/40 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-[var(--rupyo-surface)] border border-[var(--rupyo-accent)]/45 flex items-center justify-center shrink-0">
              <span className="text-[13px] font-semibold tracking-[0.04em] text-[var(--rupyo-accent)]">
                {initials}
              </span>
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[11px] font-medium tracking-[0.02em] text-[var(--rupyo-muted)] leading-none">
              {getGreeting(lang)}
            </p>
            <h1 className="text-[18px] font-semibold text-[var(--rupyo-text)] leading-tight mt-1 truncate">
              {displayName}
            </h1>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-label="Open notifications"
            onClick={() => openRoute({ view: 'notifications' })}
            className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full border border-[var(--rupyo-border)] bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] hover:border-[var(--rupyo-border-strong)] active:scale-95 transition-all"
          >
            <Bell className="w-[18px] h-[18px]" strokeWidth={1.65} />
            {unreadNotifs > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[var(--rupyo-accent)] ring-2 ring-[var(--rupyo-surface)]"
              />
            )}
          </button>

          <button
            type="button"
            aria-label="Open profile and settings"
            onClick={() => setActiveTab('profile')}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full border border-[var(--rupyo-border)] bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] hover:border-[var(--rupyo-border-strong)] active:scale-95 transition-all"
          >
            <Settings className="w-[18px] h-[18px]" strokeWidth={1.65} />
          </button>
        </div>
      </header>

      {/* 2. Primary Financial Overview Card */}
      <section
        aria-label="Financial Overview"
        className="relative overflow-hidden rounded-[22px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] shadow-[var(--rupyo-card-shadow)] p-5 space-y-4"
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-[var(--rupyo-accent)]/60 to-transparent"
        />

        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--rupyo-muted)]">
              Total Credit Card Dues
            </p>
            <p className="font-editorial text-[40px] leading-[1.05] text-[var(--rupyo-text)] tabular-nums tracking-[-0.01em]">
              {formatINR(totalCardDues)}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setReadinessOpen(true)}
            aria-label="View payment readiness"
            className={`shrink-0 min-h-[32px] px-2.5 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium border border-[var(--rupyo-border)] bg-[var(--rupyo-inset)] hover:border-[var(--rupyo-border-strong)] transition-colors ${readinessMeta.color}`}
          >
            <ReadinessIcon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
            <span>{readinessMeta.label}</span>
          </button>
        </div>

        <p className="text-xs text-[var(--rupyo-muted)] leading-snug">
          {urgentCard ? (
            <>
              Next card due <span className="font-medium text-[var(--rupyo-text)]">{urgentCard.bankName}</span>
              {' · '}
              <span
                className={
                  urgentCard.dueStatus === 'OVERDUE'
                    ? 'text-[var(--rupyo-crimson)] font-medium'
                    : urgentCard.dueStatus === 'DUE_TODAY'
                    ? 'text-[var(--rupyo-amber)] font-medium'
                    : 'text-[var(--rupyo-text-secondary)]'
                }
              >
                {lang === 'hi' ? urgentCard.dueLabelHi || urgentCard.dueLabel : urgentCard.dueLabel}
              </span>
            </>
          ) : state.linkedCards.length > 0 ? (
            <span className="text-[var(--rupyo-success)] font-medium">All linked cards settled</span>
          ) : (
            <span>Link a credit card to track dues</span>
          )}
        </p>

        {/* Secondary Financial Metrics Strip */}
        <div className="grid grid-cols-3 pt-4 border-t border-[var(--rupyo-border)] divide-x divide-[var(--rupyo-border)]">
          <button
            type="button"
            onClick={() => openRoute({ view: 'root', initialTab: 'bills' }, 'cards')}
            className="pr-2.5 text-left hover:opacity-80 transition-opacity min-w-0"
          >
            <span className="block text-[10.5px] text-[var(--rupyo-muted)] truncate">Upcoming</span>
            <span className="block text-[13.5px] font-semibold tabular-nums text-[var(--rupyo-text)] mt-0.5 truncate">
              {formatINR(upcomingTotalAmount)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setCashbackSheetOpen(true)}
            className="px-2.5 text-left hover:opacity-80 transition-opacity min-w-0"
          >
            <span className="block text-[10.5px] text-[var(--rupyo-muted)] truncate">Cashback</span>
            <span className="block text-[13.5px] font-semibold tabular-nums text-[var(--rupyo-text)] mt-0.5 truncate">
              {formatINR(state.cashbackBalance)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('rewards')}
            className="pl-2.5 text-left hover:opacity-80 transition-opacity min-w-0"
          >
            <span className="block text-[10.5px] text-[var(--rupyo-muted)] truncate">RUPYO Coins</span>
            <span className="block text-[13.5px] font-semibold tabular-nums text-[var(--rupyo-accent)] mt-0.5 truncate">
              {state.rewardsBalance.toLocaleString('en-IN')}
            </span>
          </button>
        </div>

        {/* Single Restrained Action */}
        {urgentCard ? (
          <button
            type="button"
            onClick={() =>
              openRoute(
                { view: 'bill-pay', preselectedCategory: 'Credit Card', preselectedCardId: urgentCard.id },
                'cards'
              )
            }
            className="w-full btn-primary flex items-center justify-center gap-1.5"
          >
            <span>Pay {urgentCard.bankName}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatINR(urgentCard.currentDue)}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setActiveTab('pay')}
            className="w-full btn-primary flex items-center justify-center gap-2"
          >
            <QrCode className="w-4 h-4" strokeWidth={1.85} />
            <span>Scan &amp; Pay</span>
          </button>
        )}
      </section>

      {/* 3. Compact Your Cards Carousel (Kept Below Overview) */}
      <section aria-label="Your Credit Cards" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="rupyo-label">Your Cards</h2>
          <button
            type="button"
            onClick={() => openRoute({ view: 'root', initialTab: 'cards' }, 'cards')}
            className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[28px]"
          >
            {t(lang, 'viewAll')}
          </button>
        </div>

        {state.linkedCards.length === 0 ? (
          <button
            type="button"
            onClick={() => openRoute({ view: 'root', initialTab: 'cards' }, 'cards')}
            className="w-full rounded-[16px] border border-dashed border-[var(--rupyo-border-strong)] bg-[var(--rupyo-surface)] px-4 py-4 flex items-center justify-between text-left hover:border-[var(--rupyo-accent)] transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-full bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
                <Plus className="w-4 h-4 text-[var(--rupyo-accent)]" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--rupyo-text)]">Add a credit card</p>
                <p className="text-[11px] text-[var(--rupyo-muted)] truncate">
                  Track statements, limits, and due dates
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" />
          </button>
        ) : (
          <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory scroll-px-5 -mx-5 px-5 pb-1.5">
            {state.linkedCards.map((card) => {
              const isPaid = card.currentDue === 0;
              const isOverdue = card.dueStatus === 'OVERDUE' || card.dueStatus === 'DUE_TODAY';
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => openRoute({ view: 'card-detail', cardId: card.id }, 'cards')}
                  className={`snap-start shrink-0 w-[216px] rounded-[16px] p-3.5 bg-gradient-to-br card-metal-sheen border text-left text-[#F5F3EF] space-y-4 shadow-[0_8px_22px_rgba(0,0,0,0.22)] active:scale-[0.985] transition-all duration-300 ${
                    card.cardFrozen ? 'brightness-75 saturate-50' : ''
                  } ${getCardMetalFinish(card)}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-[0.09em] text-[#A29E95] truncate">
                        {card.bankName}
                      </p>
                      <p className="text-[13px] font-medium mt-0.5 truncate">{card.cardName}</p>
                    </div>
                    <span className="text-[10.5px] font-mono-tabular text-[#BCB7AE] shrink-0">
                      ···· {card.lastFour}
                    </span>
                  </div>

                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <p className="text-[9.5px] uppercase tracking-[0.08em] text-[#929292]">Due</p>
                      <p className="text-[16px] font-semibold tabular-nums leading-tight mt-0.5">
                        {formatINR(card.currentDue)}
                      </p>
                    </div>
                    <span
                      className={`text-[10.5px] font-medium whitespace-nowrap ${
                        isPaid ? 'text-[#39C982]' : isOverdue ? 'text-[#E66B6B]' : 'text-[#D6C28A]'
                      }`}
                    >
                      {isPaid
                        ? 'Settled'
                        : card.cardFrozen
                        ? 'Frozen'
                        : card.dueStatus === 'OVERDUE'
                        ? 'Overdue'
                        : card.dueStatus === 'DUE_TODAY'
                        ? 'Due today'
                        : card.dueLabel}
                    </span>
                  </div>
                </button>
              );
            })}
            <div aria-hidden="true" className="shrink-0 w-2" />
          </div>
        )}
      </section>

      {/* 4. Five Quick Actions */}
      <section aria-label="Quick Actions" className="grid grid-cols-5 gap-1">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.label}
              type="button"
              onClick={action.onClick}
              className="min-h-[68px] rounded-[14px] flex flex-col items-center justify-center gap-2 px-0.5 hover:bg-[var(--rupyo-surface)] active:scale-[0.95] transition-all focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)]"
            >
              <span className="w-11 h-11 rounded-full border border-[var(--rupyo-border)] bg-[var(--rupyo-surface)] flex items-center justify-center">
                <Icon className="w-[18px] h-[18px] text-[var(--rupyo-text)]" strokeWidth={1.6} />
              </span>
              <span className="text-[10.5px] font-medium text-[var(--rupyo-text-secondary)] leading-none whitespace-nowrap">
                {action.label}
              </span>
            </button>
          );
        })}
      </section>

      {/* 5. Upcoming Payments (Top 3 Prioritised Obligations) */}
      <section aria-label="Upcoming Payments" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="rupyo-label">Upcoming Payments</h2>
          <button
            type="button"
            onClick={() => openRoute({ view: 'root', initialTab: 'bills' }, 'cards')}
            className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[28px]"
          >
            {t(lang, 'viewAll')}
          </button>
        </div>

        {upcomingPaymentsPreview.length === 0 ? (
          <div className="py-5 px-4 rounded-[16px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center gap-3">
            <CheckCircle2 className="w-4 h-4 text-[var(--rupyo-success)] shrink-0" strokeWidth={1.75} />
            <p className="text-xs text-[var(--rupyo-text-secondary)]">
              No upcoming payments due. All current obligations are settled.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--rupyo-border)] border-y border-[var(--rupyo-border)]">
            {upcomingPaymentsPreview.map((item) => {
              const Icon = getBillIcon(item.category);
              const statusClass =
                item.statusTone === 'danger'
                  ? 'text-[var(--rupyo-crimson)] font-medium'
                  : item.statusTone === 'warn'
                  ? 'text-[var(--rupyo-amber)] font-medium'
                  : 'text-[var(--rupyo-muted)]';

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className="w-full min-h-[60px] py-3.5 flex items-center justify-between gap-3 text-left hover:opacity-85 active:opacity-75 transition-opacity"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[var(--rupyo-muted)]" strokeWidth={1.65} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium text-[var(--rupyo-text)] truncate">{item.title}</p>
                      <p className="text-[11px] text-[var(--rupyo-muted)] truncate mt-0.5">
                        {formatBillDueDate(item.dueDate)} ·{' '}
                        <span className={statusClass}>{item.statusLabel}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <p className="text-[13.5px] font-semibold tabular-nums text-[var(--rupyo-text)]">
                      {formatINR(item.amount)}
                    </p>
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--rupyo-muted)]" strokeWidth={1.6} />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 6. Insights & Alerts (Data-Backed Only) */}
      <section aria-label="Insights and Alerts" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="rupyo-label">Insights &amp; Alerts</h2>
          <button
            type="button"
            onClick={() => openRoute({ view: 'notifications' })}
            className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[28px]"
          >
            {t(lang, 'viewAll')}
          </button>
        </div>

        {insightsAndAlerts.length === 0 ? (
          <button
            type="button"
            onClick={() => openRoute({ view: 'protect' })}
            className="w-full rounded-[16px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:border-[var(--rupyo-border-strong)] transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-[var(--rupyo-success)] shrink-0" strokeWidth={1.75} />
              <p className="text-xs font-medium text-[var(--rupyo-text)] truncate">
                All statements and payments look clear
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" />
          </button>
        ) : (
          <div className="space-y-2">
            {insightsAndAlerts.map((alert) => {
              const Icon = alert.icon;
              const iconTone =
                alert.tone === 'danger'
                  ? 'text-[var(--rupyo-crimson)]'
                  : alert.tone === 'warn'
                  ? 'text-[var(--rupyo-amber)]'
                  : 'text-[var(--rupyo-accent)]';

              return (
                <button
                  key={alert.id}
                  type="button"
                  onClick={alert.onClick}
                  className="w-full rounded-[16px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:border-[var(--rupyo-border-strong)] active:scale-[0.99] transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
                      <Icon className={`w-4 h-4 ${iconTone}`} strokeWidth={1.65} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[var(--rupyo-text)] truncate">{alert.title}</p>
                      <p className="text-[11px] text-[var(--rupyo-muted)] truncate mt-0.5">{alert.detail}</p>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] font-medium text-[var(--rupyo-accent)] whitespace-nowrap">
                    {alert.actionLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 7. Refined Recent Activity Ledger (Top 3 Only; No "Successful"; No Inline Cashback) */}
      <section className="space-y-2.5" aria-label="Recent Activity">
        <div className="flex items-center justify-between">
          <h2 className="rupyo-label">{t(lang, 'recentActivity')}</h2>
          <button
            type="button"
            onClick={openPayHistory}
            className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[28px]"
          >
            {t(lang, 'viewAll')}
          </button>
        </div>

        {recentActivity.length === 0 ? (
          <div className="py-6 border-y border-[var(--rupyo-border)] text-center">
            <p className="text-xs text-[var(--rupyo-muted)]">No recent transactions yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--rupyo-border)] border-y border-[var(--rupyo-border)]">
            {recentActivity.map((txn) => (
              <button
                key={txn.id}
                type="button"
                onClick={() => setSelectedTxn(txn)}
                className="w-full min-h-[60px] py-3.5 flex items-center justify-between gap-3 text-left hover:opacity-85 active:opacity-75 transition-opacity"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
                    <TxnCategoryIcon kind={txn.kind} className="w-4 h-4 text-[var(--rupyo-muted)]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-medium text-[var(--rupyo-text)] truncate">{txn.title}</p>
                    <p className="text-[11px] text-[var(--rupyo-muted)] truncate mt-0.5">
                      {txn.category || txn.kind} · {txn.timestamp}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className={`text-[13.5px] font-semibold tabular-nums ${getTxnAmountColorClass(txn)}`}>
                    {formatTxnAmountDisplay(txn, 'C')}
                  </p>
                  {shouldShowTxnRowStatus(txn) && (
                    <p className={`text-[11px] ${getTxnStatusTextClass(txn)}`}>{txn.status}</p>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Dues Readiness Breakdown Sheet */}
      <BottomSheet
        open={readinessOpen}
        onClose={() => setReadinessOpen(false)}
        title={t(lang, 'canCoverDues')}
        subtitle={`${readiness.obligations.length} unpaid obligations`}
      >
        <div className="space-y-4">
          <div className="p-4 rounded-[12px] neo-inset space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Savings Balances</span>
              <span className="tabular-nums text-[var(--rupyo-text)]">{formatINR(readiness.totalLedgerBalance)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Pending Debits</span>
              <span className="tabular-nums text-[var(--rupyo-amber)]">-{formatINR(readiness.totalPendingDebits)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Bank Holds</span>
              <span className="tabular-nums text-[var(--rupyo-amber)]">-{formatINR(readiness.totalApplicableHolds)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[var(--rupyo-border)] font-semibold">
              <span className="text-[var(--rupyo-text)]">{t(lang, 'availableFunds')}</span>
              <span className="tabular-nums text-[var(--rupyo-success)]">{formatINR(readiness.totalAvailableFunds)}</span>
            </div>
          </div>

          <div className="p-4 rounded-[12px] neo-inset space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Credit Card Dues</span>
              <span className="tabular-nums text-[var(--rupyo-text)]">{formatINR(readiness.cardsDueTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Loan EMIs</span>
              <span className="tabular-nums text-[var(--rupyo-text)]">{formatINR(readiness.loansDueTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Utility Bills</span>
              <span className="tabular-nums text-[var(--rupyo-text)]">{formatINR(readiness.utilitiesDueTotal)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[var(--rupyo-border)] font-semibold">
              <span className="text-[var(--rupyo-text)]">{t(lang, 'totalUnpaidDues')}</span>
              <span className="tabular-nums text-[var(--rupyo-crimson)]">{formatINR(readiness.totalDueObligations)}</span>
            </div>
          </div>

          <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
            {lang === 'hi' ? readiness.explanationHi : readiness.explanation}
          </p>
        </div>
      </BottomSheet>

      {/* Cashback Wallet Sheet */}
      <BottomSheet
        open={cashbackSheetOpen}
        onClose={() => setCashbackSheetOpen(false)}
        title={t(lang, 'cashbackWallet')}
        subtitle={`₹${optimiser.usedThisMonth} / ₹${optimiser.monthlyCap} earned this month`}
      >
        <div className="space-y-4">
          <div className="p-4 rounded-[12px] neo-inset flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--rupyo-muted)]">Available Balance</p>
              <p className="text-2xl font-bold tabular-nums text-[var(--rupyo-success)] mt-0.5">
                {formatINR(state.cashbackBalance)}
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction || state.cashbackBalance <= 0}
              onClick={async () => {
                setBusyAction(true);
                try {
                  await redeemCashbackWallet();
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Unable to transfer cashback', 'crimson');
                } finally {
                  setBusyAction(false);
                }
              }}
              className="btn-primary px-4 disabled:opacity-45"
            >
              {t(lang, 'withdrawToBank')}
            </button>
          </div>
          <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
            {lang === 'hi' ? optimiser.guardMessageHi : optimiser.guardMessage}
          </p>
        </div>
      </BottomSheet>

      {/* Transaction Receipt Sheet (Cashback & Full Status Live Here) */}
      <BottomSheet
        open={!!selectedTxn}
        onClose={() => setSelectedTxn(null)}
        title={selectedTxn?.title || 'Transaction Receipt'}
        subtitle={selectedTxn?.subtitle}
      >
        {selectedTxn && (
          <div className="space-y-4">
            <div className="p-4 rounded-[12px] neo-inset text-center space-y-1">
              <p className={`text-xs font-medium ${getTxnReceiptHeaderClass(selectedTxn)}`}>
                {selectedTxn.kind} · {selectedTxn.status === 'Success' ? 'Successful' : selectedTxn.status}
              </p>
              <p className={`text-2xl font-bold tabular-nums ${getTxnAmountColorClass(selectedTxn)}`}>
                {formatTxnAmountDisplay(selectedTxn, 'Coins')}
              </p>
              <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed pt-0.5">
                {selectedTxn.statusReason ||
                  selectedTxn.failureReason ||
                  (selectedTxn.status === 'Pending'
                    ? t(lang, 'txnExplanationPending')
                    : selectedTxn.direction === 'credit'
                    ? t(lang, 'txnExplanationCredit')
                    : t(lang, 'txnExplanationDebit'))}
              </p>
            </div>

            <div className="divide-y divide-[var(--rupyo-border)] text-xs">
              <div className="flex justify-between py-2.5">
                <span className="text-[var(--rupyo-muted)]">Reference ID</span>
                <span className="tabular-nums text-[var(--rupyo-text)]">{selectedTxn.referenceId}</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-[var(--rupyo-muted)]">Source</span>
                <span className="text-[var(--rupyo-text)]">{selectedTxn.paymentSource}</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-[var(--rupyo-muted)]">Time</span>
                <span className="text-[var(--rupyo-text)]">{selectedTxn.timestamp}</span>
              </div>
              {selectedTxn.cashbackEarned ? (
                <div className="flex justify-between py-2.5">
                  <span className="text-[var(--rupyo-success)]">Cashback</span>
                  <span className="tabular-nums font-semibold text-[var(--rupyo-success)]">
                    +{formatINR(selectedTxn.cashbackEarned)}
                  </span>
                </div>
              ) : null}
            </div>

            {selectedTxn.status === 'Pending' && (
              <div className="p-3 rounded-[12px] bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/30 flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-[var(--rupyo-amber)]">Settlement in progress</p>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={async () => {
                    setBusyAction(true);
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
                      setBusyAction(false);
                    }
                  }}
                  className="min-h-[36px] px-3 rounded-lg bg-[var(--rupyo-surface)] border border-[var(--rupyo-amber)]/40 text-xs font-semibold text-[var(--rupyo-amber)] disabled:opacity-50"
                >
                  {busyAction ? 'Checking...' : 'Check Status'}
                </button>
              </div>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
