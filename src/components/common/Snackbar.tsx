import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../../context/AppContext';

export const Snackbar: React.FC = () => {
  const { toast, clearToast } = useApp();

  const toneStyles = {
    emerald: {
      border: 'border-[var(--rupyo-success)]/35',
      icon: <CheckCircle2 className="w-4 h-4 text-[var(--rupyo-success)] shrink-0" />,
    },
    amber: {
      border: 'border-[var(--rupyo-amber)]/35',
      icon: <Info className="w-4 h-4 text-[var(--rupyo-amber)] shrink-0" />,
    },
    crimson: {
      border: 'border-[var(--rupyo-crimson)]/35',
      icon: <AlertCircle className="w-4 h-4 text-[var(--rupyo-crimson)] shrink-0" />,
    },
  };

  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 14 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-32px)] max-w-[398px] md:max-w-[448px] lg:max-w-[398px]"
          role="status"
          aria-live="polite"
        >
          <div
            className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--rupyo-surface)]/95 backdrop-blur-md border ${toneStyles[toast.tone].border} shadow-lg`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {toneStyles[toast.tone].icon}
              <p className="text-xs font-medium text-[var(--rupyo-text)] leading-snug">{toast.text}</p>
            </div>
            <button
              type="button"
              onClick={clearToast}
              aria-label="Dismiss notification"
              className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
