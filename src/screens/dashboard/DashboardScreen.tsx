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
      ? { label: t(lang, 'coveredTag'), color: 'text-[var(--rupyo-accent)]', icon: CheckCircle2 }
      : readiness.status === 'TIGHT'
      ? { label: t(lang, 'tightTag'), color: 'text-[var(--rupyo-amber)]', icon: Clock }
      : { label: t(lang, 'shortfallTag'), color: 'text-[var(--rupyo-crimson)]', icon: AlertTriangle };

  const ReadinessIcon = readinessMeta.icon;

  const quickActions = [
    { label: 'Scan & Pay', icon: QrCode, onClick: () => setActiveTab('pay') },
    { label: 'Cards & Bills', icon: CreditCard, onClick: () => setActiveTab('cards') },
    { label: 'Credit Score', icon: Gauge, onClick: () => openRoute({ view: 'score' }) },
    { label: 'Rewards', icon: Award, onClick: () => setActiveTab('rewards') },
  ];

  return (
    <div className="px-4 pt-5 pb-24 space-y-6">
      {/* Section 1: Compact Header */}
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
              className="w-10 h-10 rounded-full object-cover border border-[var(--rupyo-border)]"
            />
          ) : (
            <img
              src={RUPYO_APP_ICON_URL}
              alt="RUPYO"
              className="w-10 h-10 rounded-[12px] object-cover border border-[var(--rupyo-border)] bg-[#0A0A0A]"
            />
          )}
          <div>
            <p className="text-xs text-[var(--rupyo-muted)]">{t(lang, 'welcomeBack')}</p>
            <h1 className="text-base font-semibold text-[var(--rupyo-text)] leading-tight">{firstName}</h1>
          </div>
        </button>

        <button
          type="button"
          aria-label="Open notifications"
          onClick={() => openRoute({ view: 'notifications' })}
          className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)] transition-colors"
        >
          <Bell className="w-5 h-5" />
          {unreadNotifs > 0 && (
            <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[var(--rupyo-crimson)] text-[10px] font-semibold text-white flex items-center justify-center tabular-nums">
              {unreadNotifs}
            </span>
          )}
        </button>
      </header>

      {/* Section 2: Single Primary Financial Overview Card */}
      <NeoCard className="p-5 space-y-4">
        <div className="space-y-1">
          <p className="text-xs text-[var(--rupyo-muted)]">Total Outstanding</p>
          <p className="text-[30px] font-bold tabular-nums text-[var(--rupyo-text)] leading-tight tracking-tight">
            {formatINR(totalDues)}
          </p>
          <p className="text-xs text-[var(--rupyo-muted)] pt-0.5">
            {urgentCard ? (
              <>
                Next due: <span className="font-medium text-[var(--rupyo-text)]">{urgentCard.bankName}</span>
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
              <span className="text-[var(--rupyo-accent)] font-medium">All cards paid for this cycle</span>
            )}
          </p>
        </div>

        {/* Quiet Secondary Metrics Row */}
        <div className="flex items-center justify-between pt-3 border-t border-[var(--rupyo-border)] text-xs">
          <button
            type="button"
            onClick={() => openRoute({ view: 'score' })}
            className="text-left hover:opacity-80 transition-opacity"
          >
            <span className="text-[var(--rupyo-muted)]">{state.selectedBureau} Demo Score </span>
            <span className="font-semibold tabular-nums text-[var(--rupyo-text)]">{cibilScore}</span>
          </button>

          <button
            type="button"
            onClick={() => setCashbackSheetOpen(true)}
            className="text-right hover:opacity-80 transition-opacity"
          >
            <span className="text-[var(--rupyo-muted)]">Cashback </span>
            <span className="font-semibold tabular-nums text-[var(--rupyo-accent)]">
              {formatINR(state.cashbackBalance)}
            </span>
          </button>
        </div>

        {/* Compact Dues Readiness Link */}
        <button
          type="button"
          onClick={() => setReadinessOpen(true)}
          className="w-full flex items-center justify-between text-xs py-1 text-left"
        >
          <span className={`flex items-center gap-1.5 font-medium ${readinessMeta.color}`}>
            <ReadinessIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{readinessMeta.label}</span>
          </span>
          <span className="text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]">
            {t(lang, 'viewBreakdown')}
          </span>
        </button>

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
            Pay {urgentCard.bankName} ({formatINR(urgentCard.currentDue)})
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
      </NeoCard>

      {/* Section 3: 4 Quick Actions */}
      <section aria-label="Quick Actions" className="grid grid-cols-4 gap-2.5">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.label}
              type="button"
              onClick={action.onClick}
              className="min-h-[76px] rounded-[14px] neo-card flex flex-col items-center justify-center gap-2 px-1 hover:border-[var(--rupyo-border-strong)] active:scale-[0.98] transition-all"
            >
              <Icon className="w-5 h-5 text-[var(--rupyo-text)]" />
              <span className="text-[11px] font-medium text-[var(--rupyo-text-secondary)] leading-tight text-center">
                {action.label}
              </span>
            </button>
          );
        })}
      </section>

      {/* Section 4: Important Alerts (Max 2 items) */}
      <section className="space-y-2.5" aria-label="Important Alerts">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[var(--rupyo-text)]">Alerts</h2>
          <button
            type="button"
            onClick={() => openRoute({ view: 'notifications' })}
            className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[32px]"
          >
            {t(lang, 'viewAll')}
          </button>
        </div>

        {topAlerts.length === 0 ? (
          <NeoCard
            onClick={() => openRoute({ view: 'protect' })}
            className="p-3.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-[var(--rupyo-accent)] shrink-0" />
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
                  className="p-3.5 flex items-center justify-between gap-3"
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

      {/* Section 5: Recent Activity (Latest 3 Transactions Only) */}
      <section className="space-y-2.5" aria-label="Recent Activity">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[var(--rupyo-text)]">{t(lang, 'recentActivity')}</h2>
          <button
            type="button"
            onClick={openPayHistory}
            className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[32px]"
          >
            {t(lang, 'viewAll')}
          </button>
        </div>

        {recentActivity.length === 0 ? (
          <NeoCard className="p-5 text-center">
            <p className="text-xs text-[var(--rupyo-muted)]">No recent transactions yet.</p>
          </NeoCard>
        ) : (
          <NeoCard className="divide-y divide-[var(--rupyo-border)] overflow-hidden">
            {recentActivity.map((txn) => (
              <button
                key={txn.id}
                type="button"
                onClick={() => setSelectedTxn(txn)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--rupyo-surface-hover)] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-[10px] neo-inset flex items-center justify-center shrink-0">
                    <TxnCategoryIcon kind={txn.kind} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[var(--rupyo-text)] truncate">{txn.title}</p>
                    <p className="text-[11px] text-[var(--rupyo-muted)] truncate">
                      {txn.kind} · {txn.timestamp}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className={`text-[13px] font-semibold tabular-nums ${getTxnAmountColorClass(txn)}`}>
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
          </NeoCard>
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
              <span className="tabular-nums text-[var(--rupyo-accent)]">{formatINR(readiness.totalAvailableFunds)}</span>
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
              <p className="text-2xl font-bold tabular-nums text-[var(--rupyo-accent)] mt-0.5">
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
                  <span className="text-[var(--rupyo-accent)]">Cashback</span>
                  <span className="tabular-nums font-semibold text-[var(--rupyo-accent)]">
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
