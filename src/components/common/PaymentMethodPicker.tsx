import React, { useState } from 'react';
import { Building2, Check, ChevronDown, CreditCard, Smartphone } from 'lucide-react';
import { BottomSheet } from './BottomSheet';

export type OrdinaryPaymentMethod = 'UPI' | 'Debit Card' | 'NetBanking';

interface PaymentMethodMeta {
  id: OrdinaryPaymentMethod;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}

const METHODS: PaymentMethodMeta[] = [
  {
    id: 'UPI',
    label: 'UPI',
    desc: 'Authorize with 4-digit RUPYO MPIN or biometrics (up to ₹5,000)',
    icon: Smartphone,
  },
  {
    id: 'Debit Card',
    label: 'Debit Card',
    desc: 'Card details and simulated 6-digit verification code',
    icon: CreditCard,
  },
  {
    id: 'NetBanking',
    label: 'Net Banking',
    desc: 'Select bank and confirm simulated transfer (no password)',
    icon: Building2,
  },
];

interface PaymentMethodPickerProps {
  value: OrdinaryPaymentMethod;
  onChange: (next: OrdinaryPaymentMethod) => void;
  disabled?: boolean;
}

export const PaymentMethodPicker: React.FC<PaymentMethodPickerProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const active = METHODS.find((m) => m.id === value) || METHODS[0];
  const ActiveIcon = active.icon;

  return (
    <>
      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-[var(--rupyo-muted)]">Payment Method</span>
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
              <ActiveIcon className="w-4 h-4 text-[var(--rupyo-accent)]" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--rupyo-text)] truncate">{active.label}</p>
              <p className="text-[11px] text-[var(--rupyo-muted)] truncate">{active.desc}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setOpen(true)}
            className="shrink-0 min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold text-[var(--rupyo-accent)] hover:bg-[var(--rupyo-surface)] flex items-center gap-1 transition-colors disabled:opacity-45"
          >
            <span>Change Payment Method</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Choose Payment Method"
        subtitle="Select how you would like to authorize this one-time payment"
      >
        <div className="space-y-2.5">
          {METHODS.map((method) => {
            const Icon = method.icon;
            const selected = method.id === value;
            return (
              <button
                key={method.id}
                type="button"
                onClick={() => {
                  onChange(method.id);
                  setOpen(false);
                }}
                className={`w-full p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                  selected
                    ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)]'
                    : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] hover:border-[var(--rupyo-border-strong)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-[var(--rupyo-accent)]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--rupyo-text)]">{method.label}</p>
                    <p className="text-xs text-[var(--rupyo-muted)] mt-0.5 leading-snug">{method.desc}</p>
                  </div>
                </div>
                {selected && <Check className="w-4 h-4 text-[var(--rupyo-accent)] shrink-0" />}
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </>
  );
};
