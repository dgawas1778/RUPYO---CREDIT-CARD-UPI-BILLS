import React from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  CalendarClock,
  CheckCheck,
  Repeat,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';

export const NotificationsScreen: React.FC = () => {
  const { state, goBack, openRoute, markNotificationRead, markAllNotificationsRead } = useApp();

  const tierMeta = {
    1: {
      label: 'Tier 1 · Urgent',
      color: 'text-[var(--rupyo-crimson)]',
      border: 'border-[#FF3B30]/40',
      icon: AlertCircle,
    },
    2: {
      label: 'Tier 2 · Important',
      color: 'text-[var(--rupyo-amber)]',
      border: 'border-[#FFB800]/35',
      icon: BellRing,
    },
    3: {
      label: 'Tier 3 · Info',
      color: 'text-[var(--rupyo-accent)]',
      border: 'border-[#00E54F]/30',
      icon: Sparkles,
    },
  };

  const watchdog = state.subscriptionWatchdog;

  return (
    <div className="px-4 pt-4 pb-28 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back"
            className="min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-lg font-bold text-[var(--rupyo-text)]">Alerts &amp; Watchdog</h1>
            <p className="text-xs text-[var(--rupyo-muted)]">Prioritized by urgency, renewal risk &amp; price hikes</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void markAllNotificationsRead()}
          className="min-h-[44px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-accent)] flex items-center gap-1.5"
        >
          <CheckCheck className="w-3.5 h-3.5" />
          <span>Mark Read</span>
        </button>
      </div>

      {/* Subscription Watchdog Section */}
      <NeoCard className="p-4 space-y-3 border-[#FFB800]/30">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Repeat className="w-4 h-4 text-[var(--rupyo-accent)]" />
            <h2 className="text-sm font-bold text-[var(--rupyo-text)]">
              {t(state.language, 'subscriptionWatchdog')}
            </h2>
          </div>
          <span className="text-xs font-mono-tabular font-semibold text-[var(--rupyo-text)]">
            {formatINR(watchdog.monthlyRunRate)} / mo
          </span>
        </div>

        <p className="text-xs text-[var(--rupyo-muted)]">
          Automatically inspects recurring debits to surface upcoming renewals and sudden price hikes.
          {watchdog.priceHikeCount > 0 && (
            <span className="text-[#FF3B30] font-semibold">
              {' '}
              · {watchdog.priceHikeCount} price hike detected
            </span>
          )}
        </p>

        {watchdog.subscriptions.length === 0 ? (
          <p className="text-xs text-[var(--rupyo-muted)] py-2">No recurring subscriptions detected yet.</p>
        ) : (
          <div className="space-y-2.5">
            {watchdog.subscriptions.map((sub) => {
              const isHike = sub.status === 'PRICE_HIKE';
              return (
                <div
                  key={sub.id}
                  className={`p-3 rounded-xl neo-inset space-y-1.5 ${
                    isHike ? 'border border-[#FF3B30]/45' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--rupyo-text)] truncate">{sub.merchant}</p>
                      <p className="text-[11px] text-[var(--rupyo-muted)] flex items-center gap-1.5">
                        <CalendarClock className="w-3 h-3 shrink-0" />
                        <span>
                          {sub.cadence} · Next renewal {sub.nextRenewalDate}
                        </span>
                      </p>
                    </div>
                    <span className="text-sm font-bold font-mono-tabular text-[var(--rupyo-text)] shrink-0">
                      {formatINR(sub.currentAmount)}
                    </span>
                  </div>

                  {isHike && (
                    <div className="flex items-center justify-between pt-1 border-t border-[var(--rupyo-border)] text-[11px] text-[#FF3B30]">
                      <span className="flex items-center gap-1 font-semibold">
                        <TrendingUp className="w-3 h-3" />
                        <span>
                          Price increased from {formatINR(sub.previousAmount)} → {formatINR(sub.currentAmount)} (+
                          {sub.priceIncreasePct}%)
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => openRoute({ view: 'protect' })}
                        className="font-semibold underline shrink-0"
                      >
                        Inspect
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </NeoCard>

      {/* Tiered Alerts Feed */}
      <div className="space-y-3">
        {state.notifications.map((notif) => {
          const meta = tierMeta[notif.tier];
          const Icon = meta.icon;
          return (
            <NeoCard
              key={notif.id}
              onClick={() => {
                void markNotificationRead(notif.id);
                if (notif.targetRoute) {
                  openRoute(notif.targetRoute, notif.targetTab);
                }
              }}
              className={`p-4 space-y-2 ${!notif.read ? meta.border : 'opacity-75'}`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className={`font-medium flex items-center gap-1.5 ${meta.color}`}>
                  <Icon className="w-3.5 h-3.5" />
                  <span>{meta.label}</span>
                </span>
                <span className="text-[var(--rupyo-muted)]">{notif.timestamp}</span>
              </div>
              <p className="text-sm font-semibold text-[var(--rupyo-text)]">{notif.title}</p>
              <p className="text-xs text-[var(--rupyo-text-secondary)] leading-relaxed">{notif.message}</p>
              {!notif.read && <p className="text-[11px] font-medium text-[var(--rupyo-accent)]">Tap to resolve →</p>}
            </NeoCard>
          );
        })}
      </div>
    </div>
  );
};
