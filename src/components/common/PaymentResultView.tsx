import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Clock,
  Home,
  ReceiptText,
  RefreshCw,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import { LanguageMode, TransactionStatus } from '../../types';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';

export interface PaymentResultData {
  transactionId?: string;
  phase: 'INITIATED' | 'PROCESSING' | 'DONE';
  status: TransactionStatus;
  title: string;
  subtitle: string;
  amount: number;
  paymentMethod?: string;
  referenceId: string;
  timestamp: string;
  paymentSource: string;
  cashbackEarned: number;
  coinsEarned?: number;
  statusReason?: string;
  settleAfter?: number | null;
  message: string;
}

interface PaymentResultViewProps {
  result: PaymentResultData;
  language: LanguageMode;
  onDone: () => void;
  onReturnHome: () => void;
  onRetry?: () => void;
  onCheckStatus?: () => Promise<void>;
  onShareFeedback: (msg: string) => void;
}

export const PaymentResultView: React.FC<PaymentResultViewProps> = ({
  result,
  language,
  onDone,
  onReturnHome,
  onRetry,
  onCheckStatus,
  onShareFeedback,
}) => {
  const [showDetails, setShowDetails] = useState(true);
  const [checking, setChecking] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  const isSuccess = result.status === 'Success';
  const isPending = result.status === 'Pending';

  // Lock background scroll while full-viewport payment overlay is visible
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Countdown + automatic backend status check once settleAfter elapses for Pending transactions
  useEffect(() => {
    if (result.phase !== 'DONE' || !isPending || !onCheckStatus) {
      setSecondsLeft(0);
      return;
    }

    const target = result.settleAfter || Date.now() + 8000;
    let triggered = false;

    const tick = () => {
      const remainingMs = Math.max(0, target - Date.now());
      setSecondsLeft(Math.ceil(remainingMs / 1000));
      if (remainingMs <= 0 && !triggered) {
        triggered = true;
        setChecking(true);
        void onCheckStatus().finally(() => setChecking(false));
      }
    };

    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [result.phase, result.settleAfter, isPending, onCheckStatus]);

  const statusHeading = isSuccess
    ? t(language, 'paymentSuccess')
    : isPending
    ? t(language, 'paymentPending')
    : t(language, 'paymentFailed');

  const reasonText = result.statusReason || result.message;

  const handleManualCheck = async () => {
    if (!onCheckStatus || checking) return;
    setChecking(true);
    try {
      await onCheckStatus();
    } finally {
      setChecking(false);
    }
  };

  const handleShare = async () => {
    const receiptText = [
      'RUPYO Payment Receipt (Simulated MVP)',
      `Status: ${result.status}`,
      `Amount: ${formatINR(result.amount)}`,
      `Payee: ${result.title} (${result.subtitle})`,
      `Reference ID: ${result.referenceId}`,
      result.transactionId ? `Transaction ID: ${result.transactionId}` : '',
      `Source: ${result.paymentSource}`,
      `Time: ${result.timestamp}`,
      `Note: ${reasonText}`,
      result.cashbackEarned > 0 ? `Cashback Earned: +${formatINR(result.cashbackEarned)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      if (navigator.share) {
        await navigator.share({ title: 'RUPYO Payment Receipt', text: receiptText });
        onShareFeedback('Receipt shared');
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(receiptText);
        onShareFeedback('Receipt copied to clipboard');
      }
    } catch {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(receiptText);
        onShareFeedback('Receipt copied to clipboard');
      }
    }
  };

  const overlayContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-live="polite"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4 overflow-y-auto"
    >
      <div className="w-full max-w-[400px] my-auto">
        {result.phase === 'INITIATED' && (
          <motion.div
            key="stage-initiated"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.25 }}
            className="rounded-3xl neo-card p-8 text-center space-y-5 border border-[var(--rupyo-accent)]/35"
          >
            <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
              <motion.div
                initial={{ scale: 0.8, opacity: 0.5 }}
                animate={{ scale: 1.25, opacity: 0 }}
                transition={{ duration: 1.1, repeat: Infinity, ease: 'easeOut' }}
                className="absolute inset-0 rounded-full border-2 border-[var(--rupyo-accent)]"
              />
              <div className="w-20 h-20 rounded-full bg-[var(--rupyo-accent)]/12 border border-[var(--rupyo-accent)]/40 flex items-center justify-center">
                <ShieldCheck className="w-9 h-9 text-[var(--rupyo-accent)]" />
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--rupyo-accent)]">
                Step 1 of 3 · Initiated
              </p>
              <h2 className="text-xl font-bold text-[var(--rupyo-text)]">Payment Request Initiated</h2>
              <p className="text-2xl font-bold font-mono-tabular text-[var(--rupyo-text)] pt-1">
                {formatINR(result.amount)}
              </p>
              <p className="text-xs text-[var(--rupyo-muted)] truncate">
                {result.paymentMethod ? `${result.paymentMethod} · ` : ''}
                {result.title}
              </p>
            </div>
          </motion.div>
        )}

        {result.phase === 'PROCESSING' && (
          <motion.div
            key="stage-processing"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.25 }}
            className="rounded-3xl neo-card p-8 text-center space-y-5 border border-[var(--rupyo-accent)]/40"
          >
            <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
              <svg
                viewBox="0 0 96 96"
                className="w-24 h-24 -rotate-90 animate-spin"
                style={{ animationDuration: '1.1s' }}
                aria-hidden="true"
              >
                <circle
                  cx="48"
                  cy="48"
                  r="40"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="5"
                  className="text-[var(--rupyo-border)]"
                />
                <circle
                  cx="48"
                  cy="48"
                  r="40"
                  fill="none"
                  stroke="var(--rupyo-accent)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray="72 190"
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-xs font-bold font-mono-tabular text-[var(--rupyo-accent)]">₹</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--rupyo-accent)]">
                Step 2 of 3 · Processing
              </p>
              <h2 className="text-xl font-bold text-[var(--rupyo-text)]">Processing your payment...</h2>
              <p className="text-2xl font-bold font-mono-tabular text-[var(--rupyo-text)] pt-1">
                {formatINR(result.amount)}
              </p>
              <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
                {result.paymentMethod
                  ? `Verifying your ${result.paymentMethod} transaction with ${result.title}.`
                  : `Please wait while we verify your transaction with ${result.title}.`}
              </p>
            </div>
          </motion.div>
        )}

        {result.phase === 'DONE' && (
          <motion.div
            key={`stage-done-${result.status}`}
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
            className={`rounded-3xl neo-card p-6 text-center space-y-4 border ${
              isSuccess
                ? 'border-[var(--rupyo-accent)]/40'
                : isPending
                ? 'border-[var(--rupyo-amber)]/35'
                : 'border-[var(--rupyo-crimson)]/35'
            }`}
          >
            {/* Status Icon Stage */}
            <div className="flex justify-center">
              {isSuccess ? (
                <div className="relative w-20 h-20 rounded-full bg-[var(--rupyo-accent-bg)] border border-[var(--rupyo-accent)]/45 flex items-center justify-center">
                  <motion.div
                    initial={{ scale: 0.85, opacity: 0.6 }}
                    animate={{ scale: 1.25, opacity: 0 }}
                    transition={{ duration: 0.7, ease: 'easeOut' }}
                    className="absolute inset-0 rounded-full border border-[var(--rupyo-accent)]/50"
                  />
                  <svg viewBox="0 0 64 64" className="w-12 h-12" aria-hidden="true">
                    <motion.path
                      d="M18 33 L28 43 L47 22"
                      fill="none"
                      stroke="var(--rupyo-accent)"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </svg>
                </div>
              ) : isPending ? (
                <motion.div
                  animate={{ scale: [1, 1.04, 1] }}
                  transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                  className="w-20 h-20 rounded-full bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/35 text-[var(--rupyo-amber)] flex items-center justify-center"
                >
                  <Clock className="w-9 h-9" />
                </motion.div>
              ) : (
                <motion.div
                  initial={{ rotate: -6, scale: 0.88 }}
                  animate={{ rotate: 0, scale: 1 }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                  className="w-20 h-20 rounded-full bg-[var(--rupyo-crimson-bg)] border border-[var(--rupyo-crimson)]/35 text-[var(--rupyo-crimson)] flex items-center justify-center"
                >
                  <AlertTriangle className="w-9 h-9" />
                </motion.div>
              )}
            </div>

            <div>
              <p
                className={`text-xs font-semibold uppercase tracking-[0.08em] ${
                  isSuccess
                    ? 'text-[var(--rupyo-success)]'
                    : isPending
                    ? 'text-[var(--rupyo-amber)]'
                    : 'text-[var(--rupyo-crimson)]'
                }`}
              >
                {statusHeading}
              </p>
              <h2
                className={`text-3xl font-semibold font-mono-tabular mt-1 ${
                  isSuccess
                    ? 'text-[var(--rupyo-text)]'
                    : isPending
                    ? 'text-[var(--rupyo-amber)]'
                    : 'text-[var(--rupyo-crimson)]'
                }`}
              >
                {isSuccess ? `-${formatINR(result.amount)}` : formatINR(result.amount)}
              </h2>
              <p className="text-sm font-semibold text-[var(--rupyo-text)] mt-1">{result.title}</p>
              <p className="text-xs text-[var(--rupyo-muted)] truncate">{result.subtitle}</p>
            </div>

            <p className="text-xs text-[var(--rupyo-text-secondary)] px-1 leading-relaxed">
              {reasonText}
              {!isSuccess && !isPending ? ` ${t(language, 'failureNotice')}` : ''}
              {isPending ? ` ${t(language, 'pendingNotice')}` : ''}
            </p>

            {/* Pending Automatic Status Check Banner */}
            {isPending && onCheckStatus && (
              <div className="p-3 rounded-2xl bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/35 flex items-center justify-between gap-2 text-left">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--rupyo-amber)]">
                    {checking
                      ? 'Checking settlement...'
                      : secondsLeft > 0
                      ? `Auto-checking in ${secondsLeft}s`
                      : 'Ready for status update'}
                  </p>
                  <p className="text-[11px] text-[var(--rupyo-muted)]">No duplicate debit will occur</p>
                </div>
                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void handleManualCheck()}
                  className="min-h-[38px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-amber)]/45 text-xs font-semibold text-[var(--rupyo-amber)] disabled:opacity-50 shrink-0"
                >
                  {checking ? 'Checking...' : 'Check Status'}
                </button>
              </div>
            )}

            {showDetails && (
              <div className="p-3.5 rounded-2xl neo-inset text-left space-y-2 text-xs">
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--rupyo-muted)] shrink-0">Reference ID</span>
                  <span className="font-mono-tabular text-[var(--rupyo-text)] truncate">{result.referenceId}</span>
                </div>
                {result.transactionId && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--rupyo-muted)] shrink-0">Transaction ID</span>
                    <span className="font-mono-tabular text-[var(--rupyo-text)] truncate">{result.transactionId}</span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--rupyo-muted)] shrink-0">Source</span>
                  <span className="text-[var(--rupyo-text)] truncate">{result.paymentSource}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--rupyo-muted)] shrink-0">Time</span>
                  <span className="text-[var(--rupyo-text)] truncate">{result.timestamp}</span>
                </div>
                {result.cashbackEarned > 0 && (
                  <div className="flex justify-between pt-2 border-t border-[var(--rupyo-border)]">
                    <span className="text-[var(--rupyo-success)] font-medium">Cashback Credited</span>
                    <span className="font-mono-tabular font-semibold text-[var(--rupyo-success)]">
                      +{formatINR(result.cashbackEarned)}
                    </span>
                  </div>
                )}
                {result.coinsEarned && result.coinsEarned > 0 ? (
                  <div className="flex justify-between pt-1">
                    <span className="text-[var(--rupyo-muted)]">Coins Credited</span>
                    <span className="font-mono-tabular font-semibold text-[var(--rupyo-accent)]">
                      +{result.coinsEarned.toLocaleString('en-IN')}
                    </span>
                  </div>
                ) : null}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                className="min-h-[42px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
              >
                <ReceiptText className="w-3.5 h-3.5" />
                <span>{showDetails ? 'Hide Details' : t(language, 'viewDetails')}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShare()}
                className="min-h-[42px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{t(language, 'shareReceipt')}</span>
              </button>
            </div>

            <div className="flex gap-2.5 pt-1">
              {!isSuccess && !isPending && onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="flex-1 btn-primary flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{t(language, 'retryPayment')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onDone}
                className={`flex-1 min-h-[48px] rounded-xl font-semibold text-sm ${
                  !isSuccess && !isPending && onRetry
                    ? 'btn-secondary'
                    : 'btn-primary'
                }`}
              >
                {t(language, 'done')}
              </button>
            </div>

            <button
              type="button"
              onClick={onReturnHome}
              className="w-full min-h-[38px] text-xs font-medium text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
            >
              <Home className="w-3.5 h-3.5" />
              <span>{t(language, 'returnHome')}</span>
            </button>

            <p className="text-[10px] text-[var(--rupyo-muted)]/90 leading-snug pt-0.5">
              Simulated educational MVP outcome — not a real bank or UPI confirmation.
            </p>
          </motion.div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(overlayContent, document.body) : overlayContent;
};
