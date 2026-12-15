import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Home,
  Loader2,
  ReceiptText,
  RefreshCw,
  Share2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { LanguageMode, TransactionStatus } from '../../types';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';
import { NeoCard } from './NeoCard';

export interface PaymentResultData {
  transactionId?: string;
  phase: 'PROCESSING' | 'DONE';
  status: TransactionStatus;
  title: string;
  subtitle: string;
  amount: number;
  referenceId: string;
  timestamp: string;
  paymentSource: string;
  cashbackEarned: number;
  coinsEarned?: number;
  message: string;
}

interface PaymentResultViewProps {
  result: PaymentResultData;
  language: LanguageMode;
  onDone: () => void;
  onReturnHome: () => void;
  onRetry?: () => void;
  onReconcile?: (outcome: 'Success' | 'Failed') => Promise<void>;
  onShareFeedback: (msg: string) => void;
}

export const PaymentResultView: React.FC<PaymentResultViewProps> = ({
  result,
  language,
  onDone,
  onReturnHome,
  onRetry,
  onReconcile,
  onShareFeedback,
}) => {
  const [showDetails, setShowDetails] = useState(true);
  const [reconciling, setReconciling] = useState(false);

  if (result.phase === 'PROCESSING') {
    return (
      <div className="min-h-[68vh] flex flex-col items-center justify-center px-6 py-10 text-center space-y-5">
        <div className="w-20 h-20 rounded-3xl neo-card flex items-center justify-center border border-[var(--rupyo-accent)]/40">
          <Loader2 className="w-9 h-9 text-[var(--rupyo-accent)] animate-spin" />
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[var(--rupyo-accent)] tracking-wide uppercase">
            INITIATED → PROCESSING
          </p>
          <h2 className="text-2xl font-bold font-mono-tabular text-[var(--rupyo-text)]">
            {formatINR(result.amount)}
          </h2>
          <p className="text-sm text-[var(--rupyo-muted)]">
            Securing settlement for {result.title}...
          </p>
        </div>
      </div>
    );
  }

  const isSuccess = result.status === 'Success';
  const isPending = result.status === 'Pending';

  const statusHeading = isSuccess
    ? t(language, 'paymentSuccess')
    : isPending
    ? t(language, 'paymentPending')
    : t(language, 'paymentFailed');

  const handleShare = async () => {
    const receiptText = [
      `RUPYO Payment Receipt`,
      `Status: ${result.status}`,
      `Amount: ${formatINR(result.amount)}`,
      `Payee: ${result.title} (${result.subtitle})`,
      `Reference ID: ${result.referenceId}`,
      `Source: ${result.paymentSource}`,
      `Time: ${result.timestamp}`,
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

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="py-2 space-y-4"
    >
      <NeoCard
        className={`p-6 text-center space-y-5 ${
          isSuccess
            ? 'border-[#00E54F]/50'
            : isPending
            ? 'border-[#FFB800]/50'
            : 'border-[#FF3B30]/50'
        }`}
      >
        <motion.div
          initial={{ scale: 0.72, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 18 }}
          className={`w-20 h-20 rounded-3xl mx-auto flex items-center justify-center border ${
            isSuccess
              ? 'bg-[#00E54F]/15 border-[#00E54F]/45 text-[#00E54F]'
              : isPending
              ? 'bg-[#FFB800]/15 border-[#FFB800]/45 text-[#FFB800]'
              : 'bg-[#FF3B30]/15 border-[#FF3B30]/45 text-[#FF3B30]'
          }`}
        >
          {isSuccess ? (
            <CheckCircle2 className="w-10 h-10" />
          ) : isPending ? (
            <Clock className="w-10 h-10" />
          ) : (
            <AlertTriangle className="w-10 h-10" />
          )}
        </motion.div>

        <div>
          <p
            className={`text-xs font-semibold uppercase tracking-wide ${
              isSuccess
                ? 'text-[#00E54F]'
                : isPending
                ? 'text-[#FFB800]'
                : 'text-[#FF3B30]'
            }`}
          >
            {statusHeading}
          </p>
          <h2
            className={`text-3xl font-bold font-mono-tabular mt-1 ${
              isSuccess
                ? 'text-[#FF3B30]'
                : isPending
                ? 'text-[#FFB800]'
                : 'text-[#FF3B30]'
            }`}
          >
            {isSuccess ? `-${formatINR(result.amount)}` : formatINR(result.amount)}
          </h2>
          <p className="text-sm font-semibold text-[var(--rupyo-text)] mt-1.5">{result.title}</p>
          <p className="text-xs text-[var(--rupyo-muted)]">{result.subtitle}</p>
        </div>

        <p className="text-xs text-[var(--rupyo-text-secondary)] px-2 leading-relaxed">
          {!isSuccess && !isPending
            ? `${result.message} ${t(language, 'failureNotice')}`
            : isPending
            ? `${result.message} ${t(language, 'pendingNotice')}`
            : result.message}
        </p>

        {showDetails && (
          <div className="p-4 rounded-2xl neo-inset text-left space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Reference ID</span>
              <span className="font-mono-tabular text-[var(--rupyo-text)]">{result.referenceId}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Payment Source</span>
              <span className="text-[var(--rupyo-text)]">{result.paymentSource}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--rupyo-muted)]">Timestamp</span>
              <span className="text-[var(--rupyo-text)]">{result.timestamp}</span>
            </div>
            {result.cashbackEarned > 0 && (
              <div className="flex justify-between pt-2 border-t border-[var(--rupyo-border)]">
                <span className="text-[#00E54F] font-semibold">Cashback Credited</span>
                <span className="font-mono-tabular font-bold text-[#00E54F]">
                  +{formatINR(result.cashbackEarned)}
                </span>
              </div>
            )}
            {result.coinsEarned && result.coinsEarned > 0 ? (
              <div className="flex justify-between pt-1">
                <span className="text-[var(--rupyo-muted)]">Coins Credited</span>
                <span className="font-mono-tabular font-semibold text-[#00E54F]">
                  +{result.coinsEarned.toLocaleString('en-IN')}
                </span>
              </div>
            ) : null}
          </div>
        )}

        {/* Pending reconciliation actions */}
        {isPending && onReconcile && (
          <div className="p-3 rounded-2xl bg-[#FFB800]/10 border border-[#FFB800]/35 space-y-2 text-left">
            <p className="text-xs font-semibold text-[#FFB800]">Pending Reconciliation</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={reconciling}
                onClick={async () => {
                  setReconciling(true);
                  await onReconcile('Success');
                  setReconciling(false);
                }}
                className="min-h-[42px] px-2 rounded-xl bg-[#00E54F] text-[#061A0C] text-xs font-semibold disabled:opacity-50"
              >
                {t(language, 'reconcileSuccess')}
              </button>
              <button
                type="button"
                disabled={reconciling}
                onClick={async () => {
                  setReconciling(true);
                  await onReconcile('Failed');
                  setReconciling(false);
                }}
                className="min-h-[42px] px-2 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] disabled:opacity-50"
              >
                {t(language, 'reconcileRelease')}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="min-h-[44px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
          >
            <ReceiptText className="w-3.5 h-3.5" />
            <span>{t(language, 'viewDetails')}</span>
          </button>
          <button
            type="button"
            onClick={handleShare}
            className="min-h-[44px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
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
              className="flex-1 min-h-[48px] rounded-xl neo-button-volt font-semibold text-sm flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{t(language, 'retryPayment')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDone}
            className="flex-1 min-h-[48px] rounded-xl neo-button-volt font-semibold text-sm"
          >
            {t(language, 'done')}
          </button>
        </div>

        <button
          type="button"
          onClick={onReturnHome}
          className="w-full min-h-[42px] text-xs font-medium text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
        >
          <Home className="w-3.5 h-3.5" />
          <span>{t(language, 'returnHome')}</span>
        </button>
      </NeoCard>
    </motion.div>
  );
};
