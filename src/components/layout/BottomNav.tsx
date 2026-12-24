import React from 'react';
import { Award, CreditCard, Home, QrCode, User } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { MainTab } from '../../types';

const NAV_ITEMS: Array<{ id: MainTab; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'cards', label: 'Cards', icon: CreditCard },
  { id: 'pay', label: 'Pay', icon: QrCode },
  { id: 'rewards', label: 'Rewards', icon: Award },
  { id: 'profile', label: 'Profile', icon: User },
];

export const BottomNav: React.FC = () => {
  const { activeTab, setActiveTab } = useApp();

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
              className="relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)]"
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
                className={`text-[10.5px] tracking-[0.01em] whitespace-nowrap transition-colors ${
                  isActive ? 'font-semibold text-[var(--rupyo-accent)]' : 'font-medium text-[var(--rupyo-muted)]'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
