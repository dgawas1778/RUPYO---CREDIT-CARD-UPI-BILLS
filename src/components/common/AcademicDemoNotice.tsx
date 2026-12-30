import React from 'react';
import { ShieldAlert } from 'lucide-react';

interface AcademicDemoNoticeProps {
  className?: string;
  compact?: boolean;
}

export const AcademicDemoNotice: React.FC<AcademicDemoNoticeProps> = ({
  className = '',
  compact = false,
}) => (
  <div
    role="note"
    className={`flex items-start gap-2 rounded-xl border border-[var(--rupyo-amber)]/30 bg-[var(--rupyo-amber-bg)] ${
      compact ? 'px-3 py-2 text-[11px]' : 'px-3.5 py-2.5 text-xs'
    } leading-snug text-[var(--rupyo-text-secondary)] ${className}`}
  >
    <ShieldAlert
      className="w-3.5 h-3.5 shrink-0 text-[var(--rupyo-amber)] mt-[1px]"
      aria-hidden="true"
    />
    <span>Academic demo: do not enter real card, PAN or banking details.</span>
  </div>
);
