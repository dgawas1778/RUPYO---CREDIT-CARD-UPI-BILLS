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
      border: 'border-[var(--rupyo-crimson)]/40',
      icon: AlertCircle,
    },
    2: {
      label: 'Tier 2 · Important',
      color: 'text-[var(--rupyo-amber)]',
      border: 'border-[var(--rupyo-amber)]/35',
      icon: BellRing,
    },
    3: {
      label: 'Tier 3 · Info',
      color: 'text-[var(--rupyo-accent)]',
      border: 'border-[var(--rupyo-accent)]/35',
      icon: Sparkles,
    },
  };

  const watchdog = state.subscriptionWatchdog;
  const urgentNotifs = state.notifications.filter((n) => n.tier === 1);
  const upcomingNotifs = state.notifications.filter((n) => n.tier === 2);
  const infoNotifs = state.notifications.filter((n) => n.tier === 3);
  const unreadCount = state.notifications.filter((n) => !n.read).length;

  const renderNotifCard = (notif: (typeof state.notifications)[number]) => {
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
        className={`p-3.5 space-y-1.5 ${!notif.read ? meta.border : 'opacity-75'}`}
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className={`font-medium flex items-center gap-1.5 ${meta.color}`}>
            <Icon className="w-3.5 h-3.5" />
            <span>{notif.tier === 1 ? 'Urgent' : notif.tier === 2 ? 'Upcoming' : 'Info'}</span>
          </span>
          <span className="text-[var(--rupyo-muted)]">{notif.timestamp}</span>
        </div>
        <p className="text-sm font-semibold text-[var(--rupyo-text)]">{notif.title}</p>
        <p className="text-xs text-[var(--rupyo-text-secondary)] leading-relaxed">{notif.message}</p>
        {!notif.read && <p className="text-[11px] font-medium text-[var(--rupyo-accent)] pt-0.5">Tap to review →</p>}
      </NeoCard>
    );
  };

  return (
    <div className="px-4 pt-4 pb-28 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back"
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-lg font-semibold text-[var(--rupyo-text)]">Alerts</h1>
            <p className="text-xs text-[var(--rupyo-muted)]">
              {unreadCount > 0 ? `${unreadCount} unread updates` : 'All caught up'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void markAllNotificationsRead()}
          className="min-h-[40px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-accent)] flex items-center gap-1.5"
        >
          <CheckCheck className="w-3.5 h-3.5" />
          <span>Mark All Read</span>
        </button>
      </div>

      {/* Group 1: Urgent */}
      {urgentNotifs.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-crimson)] px-0.5">
            Urgent ({urgentNotifs.length})
          </h2>
          <div className="space-y-2.5">{urgentNotifs.map(renderNotifCard)}</div>
        </section>
      )}

      {/* Group 2: Upcoming (Notifications + Recurring Renewals) */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-amber)] px-0.5">
          Upcoming ({upcomingNotifs.length + watchdog.subscriptions.length})
        </h2>

        {upcomingNotifs.length > 0 && (
          <div className="space-y-2.5">{upcomingNotifs.map(renderNotifCard)}</div>
        )}

        <NeoCard className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Repeat className="w-4 h-4 text-[var(--rupyo-accent)]" />
              <h3 className="text-sm font-semibold text-[var(--rupyo-text)]">
                {t(state.language, 'subscriptionWatchdog')}
              </h3>
            </div>
            <span className="text-xs font-mono-tabular font-semibold text-[var(--rupyo-text)]">
              {formatINR(watchdog.monthlyRunRate)} / mo
            </span>
          </div>

          {watchdog.subscriptions.length === 0 ? (
            <p className="text-xs text-[var(--rupyo-muted)] py-1">No recurring subscriptions detected yet.</p>
          ) : (
            <div className="space-y-2">
              {watchdog.subscriptions.map((sub) => {
                const isHike = sub.status === 'PRICE_HIKE';
                return (
                  <div
                    key={sub.id}
                    className={`p-3 rounded-xl neo-inset space-y-1.5 ${
                      isHike ? 'border border-[var(--rupyo-crimson)]/40' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--rupyo-text)] truncate">{sub.merchant}</p>
                        <p className="text-[11px] text-[var(--rupyo-muted)] flex items-center gap-1.5">
                          <CalendarClock className="w-3 h-3 shrink-0" />
                          <span>
                            {sub.cadence} · Renews {sub.nextRenewalDate}
                          </span>
                        </p>
                      </div>
                      <span className="text-sm font-bold font-mono-tabular text-[var(--rupyo-text)] shrink-0">
                        {formatINR(sub.currentAmount)}
                      </span>
                    </div>

                    {isHike && (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--rupyo-border)] text-[11px] text-[var(--rupyo-crimson)]">
                        <span className="flex items-center gap-1 font-medium">
                          <TrendingUp className="w-3 h-3 shrink-0" />
                          <span>
                            Increased {formatINR(sub.previousAmount)} → {formatINR(sub.currentAmount)} (+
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
      </section>

      {/* Group 3: Informational */}
      {(infoNotifs.length > 0 || watchdog.priceHikeCount > 0) && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-muted)] px-0.5">
            Informational
          </h2>
          {watchdog.priceHikeCount > 0 && (
            <NeoCard className="p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--rupyo-text)]">Subscription Price Check</p>
                <p className="text-xs text-[var(--rupyo-muted)]">
                  {watchdog.priceHikeCount} recurring plan{watchdog.priceHikeCount === 1 ? '' : 's'} increased in price.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openRoute({ view: 'protect' })}
                className="text-xs font-semibold text-[var(--rupyo-accent)] shrink-0"
              >
                Inspect
              </button>
            </NeoCard>
          )}
          <div className="space-y-2.5">{infoNotifs.map(renderNotifCard)}</div>
        </section>
      )}
    </div>
  );
};
