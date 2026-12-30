import React, { useState } from 'react';
import { ArrowLeft, Bell, Camera, CheckCircle2, FileText, History, ShieldCheck, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ConsentPreferences } from '../../types';
import { t } from '../../utils/i18n';

const PERM_LABEL_KEYS: Record<
  keyof ConsentPreferences,
  { titleKey: string; descKey: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }
> = {
  smsParsing: { titleKey: 'smsParsingTitle', descKey: 'smsParsingDesc', icon: FileText },
  cameraAccess: { titleKey: 'cameraAccessTitle', descKey: 'cameraAccessDesc', icon: Camera },
  bureauSoftInquiry: { titleKey: 'bureauRefreshTitle', descKey: 'bureauRefreshDesc', icon: ShieldCheck },
  pushNotifications: { titleKey: 'pushPermTitle', descKey: 'pushPermDesc', icon: Bell },
};

export const PrivacyConsentScreen: React.FC = () => {
  const { state, toggleConsent, goBack, showToast } = useApp();
  const lang = state.language;
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const handleTogglePermission = async (key: keyof ConsentPreferences) => {
    setBusyKey(key);
    try {
      const nextValue = !state.consentPreferences[key];
      await toggleConsent(key, nextValue);
      showToast(
        lang === 'hi' ? 'गोपनीयता सहमति अपडेट की गई।' : 'Privacy preference updated.',
        nextValue ? 'emerald' : 'amber'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleWithdrawOptional = async () => {
    setBusyKey('withdraw-all');
    try {
      for (const key of Object.keys(PERM_LABEL_KEYS) as Array<keyof ConsentPreferences>) {
        if (state.consentPreferences[key]) {
          await toggleConsent(key, false);
        }
      }
      showToast(
        lang === 'hi' ? 'सभी वैकल्पिक सहमतियाँ वापस ले ली गईं।' : 'All optional consents withdrawn.',
        'amber'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const hasAnyGranted = Object.values(state.consentPreferences).some(Boolean);
  const history = state.consentHistory || [];

  const getHistoryLabel = (key: string) => {
    if (key in PERM_LABEL_KEYS) {
      return t(lang, PERM_LABEL_KEYS[key as keyof ConsentPreferences].titleKey);
    }
    return key;
  };

  return (
    <div className="min-h-full px-5 pt-5 pb-28 space-y-6 bg-[var(--rupyo-shell)]">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={goBack}
          aria-label={t(lang, 'back')}
          className="w-10 h-10 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center justify-center text-[var(--rupyo-text)] active:scale-[0.96] transition-transform shrink-0"
        >
          <ArrowLeft className="w-[18px] h-[18px]" strokeWidth={1.8} />
        </button>
        <div className="min-w-0">
          <h1 className="font-editorial text-[24px] leading-tight text-[var(--rupyo-text)]">
            {t(lang, 'privacyConsentTitle')}
          </h1>
          <p className="text-xs text-[var(--rupyo-muted)] mt-0.5 truncate">
            {t(lang, 'privacyConsentSubtitle')}
          </p>
        </div>
      </header>

      <section className="rounded-2xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] divide-y divide-[var(--rupyo-border)]">
        {(Object.keys(PERM_LABEL_KEYS) as Array<keyof ConsentPreferences>).map((key) => {
          const item = PERM_LABEL_KEYS[key];
          const Icon = item.icon;
          const enabled = Boolean(state.consentPreferences[key]);
          return (
            <div key={key} className="p-4 flex items-center justify-between gap-3.5">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0 mt-0.5">
                  <Icon className="w-4 h-4 text-[var(--rupyo-accent)]" strokeWidth={1.7} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--rupyo-text)] leading-snug">
                    {t(lang, item.titleKey)}
                  </p>
                  <p className="text-xs text-[var(--rupyo-muted)] mt-0.5 leading-relaxed">
                    {t(lang, item.descKey)}
                  </p>
                  {key === 'bureauSoftInquiry' && state.creditScoreSource !== 'live' && (
                    <p className="text-[11px] text-[var(--rupyo-muted)] mt-1">
                      {lang === 'hi'
                        ? 'दिखाए गए स्कोर सांकेतिक डेमो मान हैं; आपकी सहमति सहेजी जाती है।'
                        : 'Scores shown are illustrative demo figures; your consent is saved.'}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                disabled={busyKey !== null}
                onClick={() => void handleTogglePermission(key)}
                className={`relative w-12 h-7 rounded-full shrink-0 transition-colors ${
                  enabled ? 'bg-[var(--rupyo-accent)]' : 'bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]'
                } disabled:opacity-60`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          );
        })}
      </section>

      {hasAnyGranted && (
        <button
          type="button"
          disabled={busyKey !== null}
          onClick={() => void handleWithdrawOptional()}
          className="w-full min-h-[44px] rounded-xl border border-amber-500/30 bg-amber-500/5 text-xs font-medium text-amber-400 hover:bg-amber-500/10 transition-colors disabled:opacity-50"
        >
          {t(lang, 'withdrawOptionalConsents')}
        </button>
      )}

      <section className="space-y-3">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.08em] text-[var(--rupyo-muted)]">
          <History className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" strokeWidth={1.75} />
          <span>{t(lang, 'consentHistoryTitle')}</span>
        </div>

        <div className="rounded-2xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] divide-y divide-[var(--rupyo-border)]">
          {history.length === 0 ? (
            <p className="p-4 text-xs text-[var(--rupyo-muted)]">{t(lang, 'noConsentHistory')}</p>
          ) : (
            history.slice(0, 12).map((entry) => (
              <div key={entry.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {entry.granted ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.8} />
                  ) : (
                    <XCircle className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" strokeWidth={1.8} />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--rupyo-text)] truncate">
                      {getHistoryLabel(entry.permissionKey)}
                    </p>
                    <p className="text-[11px] text-[var(--rupyo-muted)] tabular-nums">
                      {new Date(entry.changedAt).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[11px] font-medium shrink-0 ${
                    entry.granted ? 'text-emerald-400' : 'text-[var(--rupyo-muted)]'
                  }`}
                >
                  {entry.granted ? t(lang, 'granted') : t(lang, 'withdrawn')}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
