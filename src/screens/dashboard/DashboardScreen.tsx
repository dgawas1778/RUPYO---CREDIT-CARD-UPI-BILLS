import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Gauge,
  QrCode,
  ReceiptText,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { TxnCategoryIcon } from '../../components/common/TxnCategoryIcon';
import { useApp } from '../../context/AppContext';
import { RUPYO_APP_ICON_URL } from '../../data/mockData';
import { Transaction } from '../../types';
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
  const firstName = (state.userProfile.fullName || 'Member').split(' ')[0];
  const unreadNotifs = state.notifications.filter((n) => !n.read).length;

  const readiness = state.duesReadiness;
  const optimiser = state.cashbackOptimiser;

  const totalDues = state.linkedCards.reduce((sum, c) => sum + c.currentDue, 0);
  const urgentCard =
    [...state.linkedCards]
      .filter((c) => c.currentDue > 0)
      .sort((a, b) => a.urgentDaysLeft - b.urgentDaysLeft)[0] || null;

  const activeProtectAlerts = state.protectAlerts.filter((a) => !a.resolved);
  const cibilScore = state.bureauReports[state.selectedBureau].score;

  // Strictly show the 3 most recent transactions on the Home Dashboard
  const recentActivity = state.transactions.slice(0, 3);

  // Surface at most 2 highest-priority alerts
  const topAlerts: Array<{
    id: string;
    title: string;
    subtitle: string;
    tone: 'danger' | 'warn';
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
  }> = [];

  if (urgentCard && (urgentCard.dueStatus === 'OVERDUE' || urgentCard.dueStatus === 'DUE_TODAY')) {
    topAlerts.push({
      id: `due-${urgentCard.id}`,
      title: `${urgentCard.bankName} bill ${urgentCard.dueStatus === 'OVERDUE' ? 'overdue' : 'due today'}`,
      subtitle: `${formatINR(urgentCard.currentDue)} outstanding`,
      tone: 'danger',
      icon: AlertTriangle,
      onClick: () =>
        openRoute({ view: 'bill-pay', preselectedCategory: 'Credit Card', preselectedCardId: urgentCard.id }, 'cards'),
    });
  }
  if (activeProtectAlerts.length > 0 && topAlerts.length < 2) {
    const first = activeProtectAlerts[0];
    topAlerts.push({
      id: `shield-${first.id}`,
      title: first.title,
      subtitle: `${formatINR(first.amount)} · ${first.cardLabel}`,
      tone: first.severity === 'crimson' ? 'danger' : 'warn',
      icon: ShieldAlert,
      onClick: () => openRoute({ view: 'protect' }),
    });
  }
  if (state.subscriptionWatchdog.priceHikeCount > 0 && topAlerts.length < 2) {
    const hikeSub = state.subscriptionWatchdog.subscriptions.find((s) => s.status === 'PRICE_HIKE');
    if (hikeSub) {
      topAlerts.push({
        id: `hike-${hikeSub.id}`,
        title: `${hikeSub.merchant} price increased`,
        subtitle: `${formatINR(hikeSub.previousAmount)} → ${formatINR(hikeSub.currentAmount)}`,
        tone: 'warn',
        icon: TrendingUp,
        onClick: () => openRoute({ view: 'notifications' }),
      });
    }
  }

  const readinessMeta =
    readiness.status === 'COVERED'
      ? { label: t(lang, 'coveredTag'), color: 'text-[var(--rupyo-success)]', icon: CheckCircle2 }
      : readiness.status === 'TIGHT'
      ? { label: t(lang, 'tightTag'), color: 'text-[var(--rupyo-amber)]', icon: Clock }
      : { label: t(lang, 'shortfallTag'), color: 'text-[var(--rupyo-crimson)]', icon: AlertTriangle };

  const ReadinessIcon = readinessMeta.icon;

  const quickActions = [
    { label: 'Scan & Pay', icon: QrCode, onClick: () => setActiveTab('pay') },
    { label: 'Cards', icon: CreditCard, onClick: () => setActiveTab('cards') },
    {
      label: 'Bills',
      icon: ReceiptText,
      onClick: () => openRoute({ view: 'bill-pay', preselectedCategory: 'Credit Card' }, 'cards'),
    },
    { label: 'Score', icon: Gauge, onClick: () => openRoute({ view: 'score' }) },
    { label: 'Rewards', icon: Award, onClick: () => setActiveTab('rewards') },
  ];

  return (
    <div className="px-5 pt-6 pb-24 space-y-7">
      {/* Section 1: Minimal Editorial Header */}
      <header className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className="flex items-center gap-3 min-h-[44px] text-left rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)]"
        >
          {state.userProfile.avatarUrl ? (
            <img
              src={state.userProfile.avatarUrl}
              alt={firstName}
              className="w-10 h-10 rounded-full object-cover border border-[var(--rupyo-border-strong)]"
            />
          ) : (
            <img
              src={RUPYO_APP_ICON_URL}
              alt="RUPYO"
              className="w-10 h-10 rounded-[12px] object-cover border border-[var(--rupyo-border)] bg-[#0A0A0A]"
            />
          )}
          <div>
            <p className="rupyo-label">{t(lang, 'welcomeBack')}</p>
            <h1 className="font-editorial text-[26px] text-[var(--rupyo-text)] leading-[1.08] mt-0.5">
              {firstName}
            </h1>
          </div>
        </button>

        <button
          type="button"
          aria-label="Open notifications"
          onClick={() => openRoute({ view: 'notifications' })}
          className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full border border-[var(--rupyo-border)] bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] hover:border-[var(--rupyo-border-strong)] transition-colors"
        >
          <Bell className="w-[18px] h-[18px]" strokeWidth={1.65} />
          {unreadNotifs > 0 && (
            <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[var(--rupyo-accent)] ring-2 ring-[var(--rupyo-surface)]" />
          )}
        </button>
      </header>

      {/* Section 2: Hero Financial Summary (Total Outstanding Credit Card Dues) */}
      <section className="space-y-4">
        <div className="space-y-1.5">
          <p className="rupyo-label">Total Outstanding Dues</p>
          <p className="text-[40px] font-semibold tabular-nums text-[var(--rupyo-text)] leading-[1.05] tracking-[-0.03em]">
            {formatINR(totalDues)}
          </p>
          <p className="text-xs text-[var(--rupyo-muted)] pt-1">
            {urgentCard ? (
              <>
                Next due <span className="font-medium text-[var(--rupyo-text)]">{urgentCard.bankName}</span>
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
            ) : (
              <span className="text-[var(--rupyo-success)] font-medium">All cards settled for this cycle</span>
            )}
          </p>
        </div>

        {/* Quiet Secondary Metrics Strip */}
        <div className="flex items-center justify-between py-3 border-y border-[var(--rupyo-border)] text-xs gap-3">
          <button
            type="button"
            onClick={() => openRoute({ view: 'score' })}
            className="text-left hover:opacity-80 transition-opacity min-w-0"
          >
            <span className="text-[var(--rupyo-muted)] block text-[11px]">{state.selectedBureau} Score</span>
            <span className="font-semibold tabular-nums text-[var(--rupyo-text)] text-sm mt-0.5 block">
              {cibilScore}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setReadinessOpen(true)}
            className="text-center hover:opacity-80 transition-opacity min-w-0"
          >
            <span className="text-[var(--rupyo-muted)] block text-[11px]">Readiness</span>
            <span className={`inline-flex items-center gap-1 font-medium text-xs mt-1 ${readinessMeta.color}`}>
              <ReadinessIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{readinessMeta.label}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setCashbackSheetOpen(true)}
            className="text-right hover:opacity-80 transition-opacity min-w-0"
          >
            <span className="text-[var(--rupyo-muted)] block text-[11px]">Cashback</span>
            <span className="font-semibold tabular-nums text-[var(--rupyo-success)] text-sm mt-0.5 block">
              {formatINR(state.cashbackBalance)}
            </span>
          </button>
        </div>

        {/* Single Dominant CTA */}
        {urgentCard ? (
          <button
            type="button"
            onClick={() =>
              openRoute(
                { view: 'bill-pay', preselectedCategory: 'Credit Card', preselectedCardId: urgentCard.id },
                'cards'
              )
            }
            className="w-full btn-primary flex items-center justify-center"
          >
            Pay {urgentCard.bankName} · {formatINR(urgentCard.currentDue)}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setActiveTab('pay')}
            className="w-full btn-primary flex items-center justify-center gap-2"
          >
            <QrCode className="w-4 h-4" />
            <span>Scan &amp; Pay</span>
          </button>
        )}
      </section>

      {/* Section 3: Horizontal Credit Card Carousel */}
      {state.linkedCards.length > 0 && (
        <section aria-label="Your Credit Cards" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="rupyo-label">Your Cards</h2>
            <button
              type="button"
              onClick={() => setActiveTab('cards')}
              className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[28px]"
            >
              {t(lang, 'viewAll')}
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory -mx-5 px-5 pb-1">
            {state.linkedCards.map((card) => {
              const isPaid = card.currentDue === 0;
              const isOverdue = card.dueStatus === 'OVERDUE' || card.dueStatus === 'DUE_TODAY';
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => openRoute({ view: 'card-detail', cardId: card.id }, 'cards')}
                  className={`snap-start shrink-0 w-[238px] rounded-[18px] p-4 bg-gradient-to-br card-metal-sheen border text-left text-[#F5F3EF] space-y-5 shadow-[0_8px_24px_rgba(0,0,0,0.22)] active:scale-[0.985] transition-transform ${getCardMetalFinish(
                    card
                  )}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10.5px] uppercase tracking-[0.08em] text-[#9E9A92]">{card.bankName}</p>
                      <p className="text-sm font-medium mt-0.5 truncate">{card.cardName}</p>
                    </div>
                    <span className="text-[11px] font-mono-tabular text-[#B8B4AC] shrink-0">
                      ···· {card.lastFour}
                    </span>
                  </div>

                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.06em] text-[#929292]">Due</p>
                      <p className="text-lg font-semibold font-mono-tabular leading-tight mt-0.5">
                        {formatINR(card.currentDue)}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-medium ${
                        isPaid ? 'text-[#39C982]' : isOverdue ? 'text-[#E66B6B]' : 'text-[#D6C28A]'
                      }`}
                    >
                      {isPaid ? 'Paid' : card.cardFrozen ? 'Frozen' : card.dueStatus === 'OVERDUE' ? 'Overdue' : card.dueLabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 4: 5 Minimal Quick Actions */}
      <section aria-label="Quick Actions" className="grid grid-cols-5 gap-1.5">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.label}
              type="button"
              onClick={action.onClick}
              className="min-h-[68px] rounded-[14px] flex flex-col items-center justify-center gap-2 px-0.5 hover:bg-[var(--rupyo-surface)] active:scale-[0.96] transition-all"
            >
              <span className="w-10 h-10 rounded-full border border-[var(--rupyo-border)] bg-[var(--rupyo-surface)] flex items-center justify-center">
                <Icon className="w-[17px] h-[17px] text-[var(--rupyo-text)]" strokeWidth={1.65} />
              </span>
              <span className="text-[10.5px] font-medium text-[var(--rupyo-text-secondary)] leading-none whitespace-nowrap">
                {action.label}
              </span>
            </button>
          );
        })}
      </section>

      {/* Section 5: Understated Recent Activity Ledger (Latest 3 Transactions Only) */}
      <section className="space-y-3" aria-label="Recent Activity">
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
                className="w-full py-3.5 flex items-center justify-between gap-3 text-left hover:opacity-85 transition-opacity"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
                    <TxnCategoryIcon kind={txn.kind} className="w-4 h-4 text-[var(--rupyo-muted)]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-medium text-[var(--rupyo-text)] truncate">{txn.title}</p>
                    <p className="text-[11px] text-[var(--rupyo-muted)] truncate mt-0.5">
                      {txn.kind} · {txn.timestamp}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className={`text-[13.5px] font-semibold tabular-nums ${getTxnAmountColorClass(txn)}`}>
                    {formatTxnAmountDisplay(txn, 'C')}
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
      </section>

      {/* Section 6: Quiet Financial Insights & Alerts (Max 2 items) */}
      <section className="space-y-2.5" aria-label="Important Alerts">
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

        {topAlerts.length === 0 ? (
          <NeoCard
            onClick={() => openRoute({ view: 'protect' })}
            className="px-4 py-3.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-[var(--rupyo-success)] shrink-0" />
              <p className="text-xs font-medium text-[var(--rupyo-text)] truncate">
                All statements and payments look clear
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" />
          </NeoCard>
        ) : (
          <div className="space-y-2">
            {topAlerts.map((alert) => {
              const Icon = alert.icon;
              return (
                <NeoCard
                  key={alert.id}
                  onClick={alert.onClick}
                  className="px-4 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        alert.tone === 'danger' ? 'text-[var(--rupyo-crimson)]' : 'text-[var(--rupyo-amber)]'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[var(--rupyo-text)] truncate">{alert.title}</p>
                      <p className="text-xs text-[var(--rupyo-muted)] truncate">{alert.subtitle}</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" />
                </NeoCard>
              );
            })}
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

      {/* Transaction Receipt Sheet */}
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
