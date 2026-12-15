import React, { useRef } from 'react';

interface PinInputProps {
  length: 4 | 6;
  value: string;
  onChange: (next: string) => void;
  masked?: boolean;
  label?: string;
}

export const PinInput: React.FC<PinInputProps> = ({
  length,
  value,
  onChange,
  masked = false,
  label = 'Enter numeric code',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = e.target.value.replace(/\D/g, '').slice(0, length);
    onChange(cleaned);
  };

  return (
    <div
      onClick={() => inputRef.current?.focus()}
      className="relative cursor-text select-none"
      role="group"
      aria-label={label}
    >
      <input
        ref={inputRef}
        type="tel"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={value}
        onChange={handleChange}
        maxLength={length}
        aria-label={label}
        className="sr-only"
      />
      <div className={`grid gap-2.5 ${length === 4 ? 'grid-cols-4 max-w-[260px]' : 'grid-cols-6'}`}>
        {Array.from({ length }).map((_, idx) => {
          const char = value[idx] || '';
          const isActive = value.length === idx || (value.length === length && idx === length - 1);
          return (
            <div
              key={idx}
              className={`min-h-[52px] rounded-xl flex items-center justify-center font-mono-tabular text-lg font-semibold transition-colors ${
                char
                  ? 'bg-[var(--rupyo-surface)] border border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                  : isActive
                  ? 'bg-[var(--rupyo-surface)] border border-[var(--rupyo-text)]/50 text-[var(--rupyo-text)]'
                  : 'bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
              }`}
            >
              {char ? (masked ? '●' : char) : ''}
            </div>
          );
        })}
      </div>
    </div>
  );
};
