import React from 'react';
import { Award, CreditCard, Home, QrCode, User } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { MainTab } from '../../types';

const NAV_ITEMS: Array<{ id: MainTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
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
      className="sticky bottom-0 z-40 w-full backdrop-blur-md border-t border-[var(--rupyo-border)]"
    >
      <div className="grid grid-cols-5 items-center h-[68px] px-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className="min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)]"
            >
              <Icon
                className={`w-[20px] h-[20px] transition-colors ${
                  isActive ? 'text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-muted)]'
                }`}
              />
              <span
                className={`text-[11px] font-medium whitespace-nowrap transition-colors ${
                  isActive ? 'text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-muted)]'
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
