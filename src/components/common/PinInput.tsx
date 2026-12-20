import React, { useRef } from 'react';

interface PinInputProps {
  length: 4 | 6;
  value: string;
  onChange: (next: string) => void;
  masked?: boolean;
  disabled?: boolean;
  label?: string;
}

export const PinInput: React.FC<PinInputProps> = ({
  length,
  value,
  onChange,
  masked = false,
  disabled = false,
  label = 'Enter numeric code',
}) => {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, idx) => value[idx] || '');

  const updateAt = (idx: number, raw: string) => {
    if (disabled) return;
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[idx] = '';
      onChange(next.join(''));
      return;
    }

    // Handle multi-digit paste or autofill into any cell
    if (cleaned.length > 1) {
      const distributed = Array.from({ length }, (_, i) => {
        if (i < idx) return digits[i];
        return cleaned[i - idx] || '';
      }).join('');
      onChange(distributed.slice(0, length));
      const focusIdx = Math.min(length - 1, idx + cleaned.length);
      refs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[idx] = cleaned[0];
    const joined = next.join('');
    onChange(joined);
    if (idx < length - 1) {
      refs.current[idx + 1]?.focus();
    }
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === 'Backspace') {
      if (digits[idx]) {
        const next = [...digits];
        next[idx] = '';
        onChange(next.join(''));
        e.preventDefault();
      } else if (idx > 0) {
        const next = [...digits];
        next[idx - 1] = '';
        onChange(next.join(''));
        refs.current[idx - 1]?.focus();
        e.preventDefault();
      }
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < length - 1) {
      e.preventDefault();
      refs.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (idx: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    if (disabled) {
      e.preventDefault();
      return;
    }
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
    if (pasted) {
      e.preventDefault();
      const base = idx === 0 || pasted.length === length ? '' : digits.slice(0, idx).join('');
      const merged = (base + pasted).slice(0, length);
      onChange(merged);
      const focusIdx = Math.min(length - 1, Math.max(0, merged.length - 1));
      refs.current[focusIdx]?.focus();
    }
  };

  return (
    <div
      className={`grid gap-2.5 ${length === 4 ? 'grid-cols-4 max-w-[260px]' : 'grid-cols-6'} ${
        disabled ? 'opacity-45 cursor-not-allowed' : ''
      }`}
      role="group"
      aria-label={label}
      aria-disabled={disabled}
    >
      {digits.map((char, idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type={masked ? 'password' : 'text'}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
          disabled={disabled}
          value={char}
          onChange={(e) => updateAt(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={(e) => handlePaste(idx, e)}
          aria-label={`${label} digit ${idx + 1}`}
          className={`w-full min-w-0 min-h-[52px] rounded-[12px] text-center tabular-nums text-lg font-semibold transition-colors focus:outline-none focus:border-2 focus:border-[var(--rupyo-accent)] ${
            disabled
              ? 'bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-[var(--rupyo-muted)] cursor-not-allowed'
              : char
              ? 'bg-[var(--rupyo-surface)] border border-[var(--rupyo-border-strong)] text-[var(--rupyo-text)]'
              : 'bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-[var(--rupyo-text)]'
          }`}
        />
      ))}
    </div>
  );
};
