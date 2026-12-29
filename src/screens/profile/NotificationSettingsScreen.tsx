import React from 'react';
import { ArrowLeft, Award, Bell, Gauge, ReceiptText, ShieldAlert } from 'lucide-react';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';
import type { NotificationPreferences } from '../../types';

const CATEGORY_ROWS: Array<{
  key: keyof NotificationPreferences;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  {
    key: 'billReminders',
    title: 'Bill & Due Date Reminders',
    desc: 'Alerts before credit card bills, EMIs, and utility due dates.',
    icon: ReceiptText,
  },
  {
    key: 'paymentAlerts',
    title: 'Payment Status & Receipts',
    desc: 'Updates for completed, pending, or failed payment attempts.',
    icon: Bell,
  },
  {
    key: 'securityAlerts',
    title: 'Security & Unusual Activity',
    desc: 'Alerts for MPIN changes, new sessions, and flagged charges.',
    icon: ShieldAlert,
  },
  {
    key: 'rewardsOffers',
    title: 'Rewards & Cashback',
    desc: 'Updates on earned cashback, daily rewards, and voucher offers.',
    icon: Award,
  },
  {
    key: 'scoreUpdates',
    title: 'Credit Score Updates',
    desc: 'Reminders when illustrative credit insights or habits update.',
    icon: Gauge,
  },
];

export const NotificationSettingsScreen: React.FC = () => {
  const { state, goBack, toggleConsent, toggleNotificationPref, showToast } = useApp();

  const masterEnabled = state.consentPreferences.pushNotifications;
  const prefs: NotificationPreferences = state.notificationPreferences || {
    billReminders: true,
    paymentAlerts: true,
    securityAlerts: true,
    rewardsOffers: true,
    scoreUpdates: true,
  };

  return (
    <div className="px-5 pt-4 pb-28 space-y-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to profile"
          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="font-editorial text-[26px] leading-tight text-[var(--rupyo-text)]">
            Notification Preferences
          </h1>
          <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">
            Choose which alerts RUPYO sends you
          </p>
        </div>
      </div>

      {/* Master toggle */}
      <NeoCard className="p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--rupyo-text)]">Bill &amp; Payment Notifications</p>
            <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">
              Master control for reminders and account alerts.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={masterEnabled}
            aria-label="Toggle all notifications"
            onClick={() => {
              void toggleConsent('pushNotifications');
              showToast(
                `Notifications ${masterEnabled ? 'paused' : 'enabled'}`,
                masterEnabled ? 'amber' : 'emerald'
              );
            }}
            className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center shrink-0 ${
              masterEnabled ? 'bg-[var(--rupyo-success)] justify-end' : 'bg-[var(--rupyo-border-strong)] justify-start'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-white shadow" />
          </button>
        </div>
      </NeoCard>

      {/* Per-category toggles */}
      <section className="space-y-2.5">
        <h2 className="rupyo-label px-0.5">Categories</h2>
        <NeoCard className={`p-4 divide-y divide-[var(--rupyo-border)] transition-opacity ${masterEnabled ? 'opacity-100' : 'opacity-60'}`}>
          {CATEGORY_ROWS.map((row) => {
            const Icon = row.icon;
            const enabled = masterEnabled && prefs[row.key];
            return (
              <div key={row.key} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <Icon className="w-4 h-4 text-[var(--rupyo-muted)] mt-0.5 shrink-0" strokeWidth={1.65} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--rupyo-text)]">{row.title}</p>
                    <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">{row.desc}</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={row.title}
                  disabled={!masterEnabled}
                  onClick={() => {
                    const next = !prefs[row.key];
                    void toggleNotificationPref(row.key, next);
                    showToast(`${row.title} ${next ? 'enabled' : 'paused'}`, next ? 'emerald' : 'amber');
                  }}
                  className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center shrink-0 disabled:opacity-50 ${
                    enabled ? 'bg-[var(--rupyo-success)] justify-end' : 'bg-[var(--rupyo-border-strong)] justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow" />
                </button>
              </div>
            );
          })}
        </NeoCard>
      </section>

      <p className="text-[11px] text-[var(--rupyo-muted)] leading-relaxed px-1">
        Preferences are saved to your account and persist across sessions. Critical security notices may still appear inside the app.
      </p>
    </div>
  );
};
