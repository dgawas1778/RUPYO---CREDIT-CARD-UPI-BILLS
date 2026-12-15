import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  BadgePercent,
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Gauge,
  Languages,
  QrCode,
  Send,
  Settings,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';
import { RUPYO_APP_ICON_URL } from '../../data/mockData';
import { Transaction } from '../../types';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';

export const DashboardScreen: React.FC = () => {
  const {
    state,
    setActiveTab,
    openRoute,
    openPayHistory,
    setLanguage,
    redeemCashbackWallet,
    reconcilePendingTransaction,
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
  const totalLimit = state.linkedCards.reduce((sum, c) => sum + c.creditLimit, 0);
  const overallUtil = totalLimit > 0 ? Math.round((totalDues / totalLimit) * 100) : 0;

  const urgentCard =
    [...state.linkedCards]
      .filter((c) => c.currentDue > 0)
      .sort((a, b) => a.urgentDaysLeft - b.urgentDaysLeft)[0] || null;

  const activeProtectAlerts = state.protectAlerts.filter((a) => !a.resolved);
  const flaggedAmount = activeProtectAlerts.reduce(
    (sum, a) => (a.category === 'Hidden Fee' || a.category === 'Duplicate Charge' ? sum + a.amount : sum),
    0
  );

  const cibilScore = state.bureauReports[state.selectedBureau].score;
  const recentActivity = state.transactions.slice(0, 4);

  const readinessTone =
    readiness.status === 'COVERED'
      ? {
          border: 'border-[#00E54F]/45',
          badgeText: 'text-[#00E54F]',
          barClass: 'bg-gradient-to-r from-[#A3FF00] to-[#00E54F]',
          label: t(lang, 'coveredTag'),
          icon: CheckCircle2,
        }
      : readiness.status === 'TIGHT'
      ? {
          border: 'border-[#FFB800]/50',
          badgeText: 'text-[#FFB800]',
          barClass: 'bg-[#FFB800]',
          label: t(lang, 'tightTag'),
          icon: Clock,
        }
      : {
          border: 'border-[#FF3B30]/55',
          badgeText: 'text-[#FF3B30]',
          barClass: 'bg-[#FF3B30]',
          label: t(lang, 'shortfallTag'),
          icon: AlertTriangle,
        };

  const ReadinessIcon = readinessTone.icon;

  const quickActions = [
    { label: 'Scan QR', icon: QrCode, onClick: () => setActiveTab('pay') },
    { label: 'Send', icon: Send, onClick: () => setActiveTab('pay') },
    { label: 'Cards', icon: CreditCard, onClick: () => setActiveTab('cards') },
    { label: 'Score', icon: Gauge, onClick: () => openRoute({ view: 'score' }) },
    { label: 'Rewards', icon: Award, onClick: () => setActiveTab('rewards') },
  ];

  const getTxnAmountColor = (txn: Transaction) => {
    if (txn.status === 'Pending') return 'text-[#FFB800]';
    if (txn.direction === 'credit') return 'text-[#00E54F]';
    return 'text-[#FF3B30]';
  };

  return (
    <div className="px-4 pt-4 pb-32 space-y-5">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className="flex items-center gap-3 min-h-[48px] text-left rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)]"
        >
          <img
            src={RUPYO_APP_ICON_URL}
            alt="RUPYO"
            className="w-11 h-11 rounded-xl object-cover border border-[var(--rupyo-border)] bg-[#0A0A0A]"
          />
          <div>
            <p className="text-xs text-[var(--rupyo-muted)]">{t(lang, 'welcomeBack')}</p>
            <h1 className="text-base font-bold text-[var(--rupyo-text)] leading-tight">{firstName}</h1>
          </div>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Toggle English or Hindi"
            onClick={() => void setLanguage(lang === 'en' ? 'hi' : 'en')}
            className="min-h-[40px] px-2.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-semibold text-[var(--rupyo-accent)] flex items-center gap-1"
          >
            <Languages className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'EN' : 'हिं'}</span>
          </button>

          <button
            type="button"
            aria-label="Open notifications"
            onClick={() => openRoute({ view: 'notifications' })}
            className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)] transition-colors"
          >
            <Bell className="w-5 h-5" />
            {unreadNotifs > 0 && (
              <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#FF3B30] text-[10px] font-bold text-white flex items-center justify-center font-mono-tabular">
                {unreadNotifs}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-label="Open profile and settings"
            onClick={() => setActiveTab('profile')}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)] transition-colors"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* FEATURE 1: "Can I Cover My Dues?" Financial Readiness Card */}
      <NeoCard
        onClick={() => setReadinessOpen(true)}
        className={`p-4 space-y-3 ${readinessTone.border}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl neo-inset flex items-center justify-center shrink-0">
              <ReadinessIcon className={`w-5 h-5 ${readinessTone.badgeText}`} />
            </div>
            <div>
              <p className="text-xs font-semibold text-[var(--rupyo-text)]">{t(lang, 'canCoverDues')}</p>
              <p className={`text-xs font-semibold mt-0.5 ${readinessTone.badgeText}`}>
                {readinessTone.label} ·{' '}
                {readiness.surplusOrShortfall >= 0
                  ? `+${formatINR(readiness.surplusOrShortfall)} ${t(lang, 'bufferLabel')}`
                  : `-${formatINR(Math.abs(readiness.surplusOrShortfall))} ${t(lang, 'shortfallLabel')}`}
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-[var(--rupyo-accent)] shrink-0">
            {t(lang, 'viewBreakdown')} →
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-3 rounded-xl neo-inset">
            <p className="text-[11px] text-[var(--rupyo-muted)]">{t(lang, 'availableFunds')}</p>
            <p className="text-base font-bold font-mono-tabular text-[#00E54F] mt-0.5">
              {formatINR(readiness.totalAvailableFunds)}
            </p>
          </div>
          <div className="p-3 rounded-xl neo-inset">
            <p className="text-[11px] text-[var(--rupyo-muted)]">{t(lang, 'totalUnpaidDues')}</p>
            <p className="text-base font-bold font-mono-tabular text-[#FF3B30] mt-0.5">
              {formatINR(readiness.totalDueObligations)}
            </p>
          </div>
        </div>

        <p className="text-xs text-[var(--rupyo-text-secondary)] leading-relaxed">
          {lang === 'hi' ? readiness.explanationHi : readiness.explanation}
        </p>

        {(lang === 'hi' ? readiness.warningsHi : readiness.warnings).length > 0 && (
          <div className="pt-1 border-t border-[var(--rupyo-border)] space-y-1">
            {(lang === 'hi' ? readiness.warningsHi : readiness.warnings).slice(0, 2).map((w) => (
              <p key={w} className="text-[11px] text-[#FFB800] leading-snug">
                • {w}
              </p>
            ))}
          </div>
        )}
      </NeoCard>

      {/* Primary Credit Card & Cashback Overview */}
      <NeoCard className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--rupyo-muted)]">{t(lang, 'cardDues')}</p>
            <p className="text-3xl font-bold font-mono-tabular text-[var(--rupyo-text)] mt-1 tracking-tight">
              {formatINR(totalDues)}
            </p>
            <p className="text-xs text-[var(--rupyo-muted)] mt-1">
              {urgentCard ? (
                <>
                  Earliest due ·{' '}
                  <span
                    className={`font-medium ${
                      urgentCard.dueStatus === 'OVERDUE'
                        ? 'text-[#FF3B30]'
                        : urgentCard.urgentDaysLeft <= 1
                        ? 'text-[#FFB800]'
                        : 'text-[var(--rupyo-text)]'
                    }`}
                  >
                    {urgentCard.bankName} ({lang === 'hi' ? urgentCard.dueLabelHi || urgentCard.dueLabel : urgentCard.dueLabel})
                  </span>
                </>
              ) : (
                <span className="text-[var(--rupyo-accent)]">All linked cards settled for this cycle</span>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={() => openRoute({ view: 'score' })}
            className="px-3 py-2 rounded-xl neo-inset text-right min-h-[48px] hover:border-[var(--rupyo-accent)] transition-colors"
          >
            <p className="text-[11px] text-[var(--rupyo-muted)]">{state.selectedBureau}</p>
            <p className="text-base font-bold font-mono-tabular text-[var(--rupyo-accent)]">{cibilScore}</p>
            <p className="text-[11px] text-[var(--rupyo-text)] inline-flex items-center gap-0.5">
              <span>{cibilScore < 750 ? 'Builder' : 'Report'}</span>
              <ArrowUpRight className="w-3 h-3" />
            </p>
          </button>
        </div>

        {/* Utilization Progress */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--rupyo-muted)]">Credit Limit Utilization</span>
            <span className="font-mono-tabular text-[var(--rupyo-text)] font-medium">
              {overallUtil}% of {formatINR(totalLimit)}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-[var(--rupyo-inset)] overflow-hidden border border-[var(--rupyo-border)]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                overallUtil > 30 ? 'bg-[#FFB800]' : 'bg-gradient-to-r from-[#A3FF00] to-[#00E54F]'
              }`}
              style={{ width: `${Math.max(4, overallUtil)}%` }}
            />
          </div>
        </div>

        {/* Cashback Wallet & Optimiser trigger */}
        <button
          type="button"
          onClick={() => setCashbackSheetOpen(true)}
          className="w-full pt-2 flex items-center justify-between text-xs border-t border-[var(--rupyo-border)] min-h-[38px]"
        >
          <span className="text-[var(--rupyo-muted)] flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-[#00E54F]" />
            <span>{t(lang, 'cashbackWallet')} &amp; Optimiser</span>
          </span>
          <span className="font-mono-tabular font-semibold text-[#00E54F]">
            +{formatINR(state.cashbackBalance)} · {state.rewardsBalance.toLocaleString('en-IN')} Coins →
          </span>
        </button>

        {urgentCard && (
          <button
            type="button"
            onClick={() =>
              openRoute(
                { view: 'bill-pay', preselectedCategory: 'Credit Card', preselectedCardId: urgentCard.id },
                'cards'
              )
            }
            className="w-full min-h-[48px] rounded-xl neo-button-volt font-semibold text-sm flex items-center justify-center gap-2"
          >
            <span>Pay {urgentCard.bankName} ({formatINR(urgentCard.currentDue)})</span>
          </button>
        )}
      </NeoCard>

      {/* Quick Actions Grid */}
      <section aria-label="Quick Actions">
        <div className="grid grid-cols-5 gap-2">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                type="button"
                onClick={action.onClick}
                className="min-h-[72px] rounded-2xl neo-card flex flex-col items-center justify-center gap-1.5 px-1 hover:border-[var(--rupyo-accent)] active:scale-[0.97] transition-all"
              >
                <Icon className="w-5 h-5 text-[var(--rupyo-text)]" />
                <span className="text-[11px] font-medium text-[var(--rupyo-text-secondary)] whitespace-nowrap">
                  {action.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Ryo AI Shield Banner */}
      <NeoCard
        onClick={() => openRoute({ view: 'protect' })}
        className="p-4 flex items-center justify-between gap-3 border-[#FF3B30]/35"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#FF3B30]/15 border border-[#FF3B30]/35 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-[var(--rupyo-crimson)]" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--rupyo-crimson)]">{t(lang, 'shieldTitle')}</p>
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)] mt-0.5 truncate">
              {activeProtectAlerts.length > 0
                ? `${activeProtectAlerts.length} anomalies flagged (${formatINR(flaggedAmount)} disputable)`
                : 'All card statements audited clean'}
            </h2>
            <p className="text-xs text-[var(--rupyo-muted)] mt-0.5 truncate">{t(lang, 'shieldSubtitle')}</p>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-[var(--rupyo-muted)] shrink-0" />
      </NeoCard>

      {/* Cashback Optimiser Preview Card */}
      <NeoCard onClick={() => setCashbackSheetOpen(true)} className="p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BadgePercent className="w-4 h-4 text-[var(--rupyo-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">{t(lang, 'cashbackOptimiser')}</h2>
          </div>
          <span className="text-xs font-mono-tabular text-[#00E54F]">
            ₹{optimiser.remainingCap} / ₹{optimiser.monthlyCap} cap left
          </span>
        </div>
        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          {lang === 'hi' ? optimiser.guardMessageHi : optimiser.guardMessage}
        </p>
      </NeoCard>

      {/* Recent Transaction Activity with STRICT Red / Green / Yellow colour coding */}
      <section className="space-y-3" aria-label="Recent Activity">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[var(--rupyo-text)]">{t(lang, 'recentActivity')}</h2>
            <p className="text-xs text-[var(--rupyo-muted)]">Red: outgoing · Green: credited · Yellow: pending</p>
          </div>
          <button
            type="button"
            onClick={openPayHistory}
            className="min-h-[44px] px-2 text-xs font-semibold text-[var(--rupyo-accent)] hover:underline"
          >
            {t(lang, 'viewAll')}
          </button>
        </div>

        <div className="space-y-2">
          {recentActivity.map((txn) => (
            <button
              key={txn.id}
              type="button"
              onClick={() => setSelectedTxn(txn)}
              className="w-full p-3.5 rounded-2xl neo-card flex items-center justify-between gap-3 text-left hover:border-[var(--rupyo-accent)] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center shrink-0">
                  {txn.status === 'Pending' ? (
                    <Clock className="w-4 h-4 text-[#FFB800]" />
                  ) : txn.direction === 'credit' ? (
                    <ArrowDownLeft className="w-4 h-4 text-[#00E54F]" />
                  ) : (
                    <ArrowUpRight className="w-4 h-4 text-[#FF3B30]" />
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
                  {txn.direction === 'credit' ? '+' : '-'}
                  {txn.kind === 'Reward' && txn.direction === 'debit'
                    ? `${txn.amount.toLocaleString('en-IN')} C`
                    : formatINR(txn.amount)}
                </p>
                {txn.cashbackEarned ? (
                  <p className="text-[11px] font-medium font-mono-tabular text-[#00E54F]">
                    +{formatINR(txn.cashbackEarned)} Cashback
                  </p>
                ) : (
                  <p
                    className={`text-[11px] font-medium ${
                      txn.status === 'Success'
                        ? 'text-[var(--rupyo-muted)]'
                        : txn.status === 'Pending'
                        ? 'text-[#FFB800]'
                        : 'text-[#FF3B30]'
                    }`}
                  >
                    {txn.status}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Member Privileges */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[var(--rupyo-text)]">Member Privileges</h2>
            <p className="text-xs text-[var(--rupyo-muted)] font-mono-tabular">
              {state.rewardsBalance.toLocaleString('en-IN')} Coins available
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('rewards')}
            className="min-h-[44px] px-2 text-xs font-semibold text-[var(--rupyo-accent)] hover:underline"
          >
            Explore All
          </button>
        </div>

        <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
          {state.vouchers.slice(0, 4).map((voucher) => (
            <button
              key={voucher.id}
              type="button"
              onClick={() => setActiveTab('rewards')}
              className="w-[210px] shrink-0 rounded-2xl neo-card p-4 text-left space-y-2.5 hover:border-[var(--rupyo-accent)] transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-[var(--rupyo-muted)]">
                <span>{voucher.category}</span>
                <span className="font-mono-tabular text-[var(--rupyo-accent)]">
                  {voucher.coinCost.toLocaleString('en-IN')} Coins
                </span>
              </div>
              <div>
                <p className="text-sm font-bold text-[var(--rupyo-text)] truncate">{voucher.brand}</p>
                <p className="text-xs text-[var(--rupyo-text-secondary)] mt-0.5 truncate">{voucher.title}</p>
              </div>
              <p className="text-xs font-semibold text-[var(--rupyo-amber)] pt-1">{voucher.valueLabel}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Breakdown Sheet: Can I Cover My Dues? */}
      <BottomSheet
        open={readinessOpen}
        onClose={() => setReadinessOpen(false)}
        title={t(lang, 'canCoverDues')}
        subtitle={`${readiness.obligations.length} active unpaid obligations`}
      >
        <div className="space-y-4">
          <div className="p-4 rounded-2xl neo-inset space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Savings Ledger Balances</span>
              <span className="font-mono-tabular text-[var(--rupyo-text)]">
                {formatINR(readiness.totalLedgerBalance)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Pending Payment Debits</span>
              <span className="font-mono-tabular text-[#FFB800]">
                -{formatINR(readiness.totalPendingDebits)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Applicable Bank Holds</span>
              <span className="font-mono-tabular text-[#FFB800]">
                -{formatINR(readiness.totalApplicableHolds)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[var(--rupyo-border)] font-semibold">
              <span className="text-[var(--rupyo-text)]">{t(lang, 'availableFunds')}</span>
              <span className="font-mono-tabular text-[#00E54F]">
                {formatINR(readiness.totalAvailableFunds)}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-2xl neo-inset space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Credit Card Dues</span>
              <span className="font-mono-tabular text-[#FF3B30]">{formatINR(readiness.cardsDueTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Loan EMIs Unpaid</span>
              <span className="font-mono-tabular text-[#FF3B30]">{formatINR(readiness.loansDueTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Utility &amp; BBPS Unpaid</span>
              <span className="font-mono-tabular text-[#FF3B30]">{formatINR(readiness.utilitiesDueTotal)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[var(--rupyo-border)] font-semibold">
              <span className="text-[var(--rupyo-text)]">{t(lang, 'totalUnpaidDues')}</span>
              <span className="font-mono-tabular text-[#FF3B30]">
                {formatINR(readiness.totalDueObligations)}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--rupyo-text)]">Upcoming Unpaid Items</p>
            {readiness.obligations.length === 0 ? (
              <p className="text-xs text-[var(--rupyo-accent)]">All tracked dues are fully paid.</p>
            ) : (
              readiness.obligations.map((ob) => (
                <div
                  key={ob.id}
                  className="p-3 rounded-xl neo-card flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--rupyo-text)] truncate">{ob.title}</p>
                    <p className="text-[var(--rupyo-muted)] truncate">
                      {ob.kind} ·{' '}
                      <span
                        className={
                          ob.dueStatus.isOverdue
                            ? 'text-[#FF3B30] font-semibold'
                            : ob.dueStatus.urgentDaysLeft <= 1
                            ? 'text-[#FFB800] font-semibold'
                            : ''
                        }
                      >
                        {lang === 'hi' ? ob.dueStatus.labelHi : ob.dueStatus.label}
                      </span>
                    </p>
                  </div>
                  <span className="font-mono-tabular font-bold text-[#FF3B30] shrink-0">
                    {formatINR(ob.amount)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </BottomSheet>

      {/* Cashback Wallet & Optimiser Sheet */}
      <BottomSheet
        open={cashbackSheetOpen}
        onClose={() => setCashbackSheetOpen(false)}
        title={t(lang, 'cashbackWallet')}
        subtitle={`₹${optimiser.usedThisMonth} / ₹${optimiser.monthlyCap} earned this month`}
      >
        <div className="space-y-4">
          <div className="p-4 rounded-2xl neo-inset flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--rupyo-muted)]">Available Cashback Balance</p>
              <p className="text-2xl font-bold font-mono-tabular text-[#00E54F] mt-0.5">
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
              className="min-h-[44px] px-4 rounded-xl neo-button-volt text-xs font-semibold disabled:opacity-45"
            >
              {t(lang, 'withdrawToBank')}
            </button>
          </div>

          <div className="p-3.5 rounded-2xl neo-card space-y-1.5 text-xs">
            <p className="font-semibold text-[var(--rupyo-text)]">{t(lang, 'cashbackOptimiser')}</p>
            <p className="text-[var(--rupyo-muted)] leading-relaxed">
              {lang === 'hi' ? optimiser.guardMessageHi : optimiser.guardMessage}
            </p>
          </div>

          <div className="space-y-2">
            {optimiser.opportunities.map((opp) => (
              <div key={opp.campaignId} className="p-3.5 rounded-xl neo-inset space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--rupyo-text)]">{opp.merchantName}</span>
                  <span className="font-mono-tabular font-bold text-[#00E54F]">
                    Up to ₹{opp.estimatedReward}
                  </span>
                </div>
                <p className="text-[var(--rupyo-muted)] leading-relaxed">
                  {lang === 'hi' ? opp.suggestionHi : opp.suggestion}
                </p>
              </div>
            ))}
          </div>

          {state.cashbackLedger.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--rupyo-border)]">
              <p className="text-xs font-semibold text-[var(--rupyo-text)]">Recent Cashback Credits</p>
              {state.cashbackLedger.slice(0, 4).map((entry) => (
                <div key={entry.id} className="flex items-center justify-between text-xs">
                  <span className="text-[var(--rupyo-muted)]">
                    Expires {entry.expiresAt} · {entry.monthKey}
                  </span>
                  <span className="font-mono-tabular font-semibold text-[#00E54F]">+{formatINR(entry.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Transaction Receipt Sheet (Bilingual explanation + Pending Reconciliation) */}
      <BottomSheet
        open={!!selectedTxn}
        onClose={() => setSelectedTxn(null)}
        title={selectedTxn?.title || 'Transaction Receipt'}
        subtitle={selectedTxn?.subtitle}
      >
        {selectedTxn && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset text-center">
              <p className="text-xs text-[var(--rupyo-muted)]">
                {selectedTxn.kind} · {selectedTxn.status}
              </p>
              <p className={`text-2xl font-bold font-mono-tabular mt-1 ${getTxnAmountColor(selectedTxn)}`}>
                {selectedTxn.direction === 'credit' ? '+' : '-'}
                {selectedTxn.kind === 'Reward' && selectedTxn.direction === 'debit'
                  ? `${selectedTxn.amount.toLocaleString('en-IN')} Coins`
                  : formatINR(selectedTxn.amount)}
              </p>
              <p className="text-xs text-[var(--rupyo-muted)] mt-1.5">
                {selectedTxn.status === 'Pending'
                  ? t(lang, 'txnExplanationPending')
                  : selectedTxn.direction === 'credit'
                  ? t(lang, 'txnExplanationCredit')
                  : t(lang, 'txnExplanationDebit')}
              </p>
            </div>

            {selectedTxn.failureReason && (
              <div className="p-3 rounded-xl bg-[#FF3B30]/10 border border-[#FF3B30]/35 text-xs text-[#FF3B30]">
                {selectedTxn.failureReason}
              </div>
            )}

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
                  <span className="text-[#00E54F]">Instant Cashback</span>
                  <span className="font-mono-tabular font-semibold text-[#00E54F]">
                    +{formatINR(selectedTxn.cashbackEarned)}
                  </span>
                </div>
              ) : null}
            </div>

            {selectedTxn.status === 'Pending' && (
              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={async () => {
                    setBusyAction(true);
                    await reconcilePendingTransaction(selectedTxn.id, 'Success');
                    setBusyAction(false);
                    setSelectedTxn(null);
                  }}
                  className="min-h-[44px] rounded-xl bg-[#00E54F] text-[#061A0C] text-xs font-semibold"
                >
                  {t(lang, 'reconcileSuccess')}
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={async () => {
                    setBusyAction(true);
                    await reconcilePendingTransaction(selectedTxn.id, 'Failed');
                    setBusyAction(false);
                    setSelectedTxn(null);
                  }}
                  className="min-h-[44px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)]"
                >
                  {t(lang, 'reconcileRelease')}
                </button>
              </div>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
