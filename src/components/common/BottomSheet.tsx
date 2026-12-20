import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-end" role="dialog" aria-modal="true">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="relative z-10 w-full md:max-w-[468px] lg:max-w-[430px] max-h-[88vh] flex flex-col rounded-t-[24px] bg-[var(--rupyo-surface)] border-t border-x border-[var(--rupyo-border)] shadow-2xl"
          >
            <div className="pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-[var(--rupyo-border)]" />
            </div>

            <div className="px-5 pt-2 pb-4 border-b border-[var(--rupyo-border)] flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-[var(--rupyo-text)] leading-snug">{title}</h3>
                {subtitle && <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close sheet"
                className="min-w-[48px] min-h-[48px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-4 overflow-y-auto flex-1">{children}</div>

            {footer && (
              <div className="px-5 py-4 border-t border-[var(--rupyo-border)] bg-[var(--rupyo-inset)] shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
