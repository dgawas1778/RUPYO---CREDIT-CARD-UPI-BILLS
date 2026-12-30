import React from 'react';
import { Award, CreditCard, Home, QrCode, User } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { MainTab } from '../../types';
import { t } from '../../utils/i18n';

const NAV_ITEMS: Array<{
  id: MainTab;
  labelKey: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'home', labelKey: 'navHome', icon: Home },
  { id: 'cards', labelKey: 'navCards', icon: CreditCard },
  { id: 'pay', labelKey: 'navPay', icon: QrCode },
  { id: 'rewards', labelKey: 'navRewards', icon: Award },
  { id: 'profile', labelKey: 'navProfile', icon: User },
];

export const BottomNav: React.FC = () => {
  const { state, activeTab, setActiveTab } = useApp();
  const lang = state.language;

  return (
    <nav
      aria-label="Primary navigation"
      style={{ backgroundColor: 'var(--rupyo-nav-bg)' }}
      className="sticky bottom-0 z-40 w-full backdrop-blur-lg border-t border-[var(--rupyo-border)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 items-center h-[68px] px-1.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className="relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)] px-0.5"
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-5 h-[1.5px] rounded-full bg-[var(--rupyo-accent)]"
                />
              )}
              <Icon
                strokeWidth={isActive ? 2 : 1.65}
                className={`w-[19px] h-[19px] transition-colors ${
                  isActive ? 'text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-muted)]'
                }`}
              />
              <span
                className={`text-[10.5px] tracking-[0.01em] whitespace-nowrap truncate max-w-full transition-colors ${
                  isActive ? 'font-semibold text-[var(--rupyo-accent)]' : 'font-medium text-[var(--rupyo-muted)]'
                }`}
              >
                {t(lang, item.labelKey)}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
