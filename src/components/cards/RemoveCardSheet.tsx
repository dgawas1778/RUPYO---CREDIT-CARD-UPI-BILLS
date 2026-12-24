import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { authService } from '../../services/authService';
import { cardBankService } from '../../services/cardBankService';
import type { CardRemovalCheck, CreditCard } from '../../types';
import { formatINR } from '../../utils/formatters';
import { BottomSheet } from '../common/BottomSheet';
import { PinInput } from '../common/PinInput';

interface RemoveCardSheetProps {
  open: boolean;
  card: CreditCard | null;
  onClose: () => void;
  onRemoved: () => void;
}

export const RemoveCardSheet: React.FC<RemoveCardSheetProps> = ({ open, card, onClose, onRemoved }) => {
  const { state, replaceServerState, showToast } = useApp();
  const [check, setCheck] = useState<CardRemovalCheck | null>(null);
  const [loadingCheck, setLoadingCheck] = useState(false);
  const [step, setStep] = useState<'review' | 'otp' | 'done'>('review');
  const [otp, setOtp] = useState('');
  const [otpSessionId, setOtpSessionId] = useState('');
  const [otpAuthMode, setOtpAuthMode] = useState<'development' | 'external_adapter'>('development');
  const [devOtpHint, setDevOtpHint] = useState('');
  const [resendTimer, setResendTimer] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !card) return;
    setStep('review');
    setOtp('');
    setOtpSessionId('');
    setDevOtpHint('');
    setResendTimer(0);
    setError('');
    setLoadingCheck(true);
    cardBankService
      .checkCardRemoval(card.id)
      .then((res) => setCheck(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to check card status.'))
      .finally(() => setLoadingCheck(false));
  }, [open, card]);

  useEffect(() => {
    if (!open || resendTimer <= 0) return;
    const t = setInterval(() => setResendTimer((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(t);
  }, [open, resendTimer]);

  const sendRemoveOtp = async () => {
    if (busy || !state.userProfile.mobile) return;
    setBusy(true);
    setError('');
    try {
      const res = await authService.sendOtp(state.userProfile.mobile, 'card_remove');
      if (!res.success || !res.otpSessionId) {
        setError(res.message || 'Unable to generate OTP.');
        if (res.resendAfterSeconds > 0) setResendTimer(res.resendAfterSeconds);
        return;
      }
      setOtpSessionId(res.otpSessionId);
      setOtpAuthMode(res.authMode);
      setDevOtpHint(res.devOtp || '');
      setResendTimer(res.resendAfterSeconds || 60);
      setOtp('');
      setStep('otp');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!card || busy || otp.length !== 6 || !otpSessionId) return;
    setBusy(true);
    setError('');
    try {
      const res = await cardBankService.removeCard(card.id, { otpSessionId, otp });
      replaceServerState(res.state);
      setStep('done');
      showToast(res.message, 'emerald');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove card.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!busy) {
          if (step === 'done') onRemoved();
          onClose();
        }
      }}
      title="Remove Card"
      subtitle={card ? `${card.bankName} ${card.cardName} •••• ${card.lastFour}` : undefined}
    >
      <div className="space-y-4">
        {loadingCheck ? (
          <p className="text-xs text-[var(--rupyo-muted)] py-4 text-center">Checking dues and pending transactions...</p>
        ) : step === 'done' ? (
          <div className="py-4 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-[var(--rupyo-success-bg)] border border-[var(--rupyo-success)]/30 flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7 text-[var(--rupyo-success)]" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-semibold text-[var(--rupyo-text)]">Card removed</p>
              <p className="text-xs text-[var(--rupyo-muted)]">
                Historical transactions remain safely preserved in your history.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onRemoved();
                onClose();
              }}
              className="w-full btn-primary"
            >
              Done
            </button>
          </div>
        ) : step === 'review' ? (
          <>
            {check && !check.canRemove ? (
              <div className="p-3.5 rounded-[12px] bg-[var(--rupyo-crimson-bg)] border border-[var(--rupyo-crimson)]/35 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[var(--rupyo-crimson)] shrink-0 mt-0.5" />
                  <p className="text-xs text-[var(--rupyo-text)] leading-relaxed">{check.warning}</p>
                </div>
                {check.pendingTxns.map((t) => (
                  <p key={t.id} className="text-[11px] text-[var(--rupyo-muted)] tabular-nums pl-6">
                    {t.title} · {formatINR(t.amount)} · {t.reference_id}
                  </p>
                ))}
              </div>
            ) : (
              <div className="p-3.5 rounded-[12px] bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/35 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[var(--rupyo-amber)] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    {check && check.duesAmount > 0 && (
                      <p className="text-xs font-semibold text-[var(--rupyo-text)]">
                        Outstanding due: {formatINR(check.duesAmount)}
                      </p>
                    )}
                    <p className="text-xs text-[var(--rupyo-text)] leading-relaxed">
                      {check?.warning || 'Historical transactions will remain preserved.'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}

            <button
              type="button"
              disabled={busy || !check?.canRemove}
              onClick={sendRemoveOtp}
              className="w-full min-h-[48px] rounded-[12px] bg-[var(--rupyo-crimson)] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
            >
              <Trash2 className="w-4 h-4" />
              <span>{busy ? 'Sending OTP...' : 'Continue to OTP Verification'}</span>
            </button>
          </>
        ) : (
          <>
            <div className="space-y-1">
              <p className="text-sm font-medium text-[var(--rupyo-text)]">OTP Verification</p>
              <p className="text-xs text-[var(--rupyo-muted)]">
                A 6-digit OTP has been generated to confirm card removal.
              </p>
            </div>
            <PinInput
              length={6}
              value={otp}
              onChange={(next) => {
                setOtp(next);
                if (error) setError('');
              }}
              label="6-digit OTP"
            />
            <div className="flex items-center justify-between text-xs text-[var(--rupyo-muted)]">
              <span>{resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Expires in 5 minutes'}</span>
              <button
                type="button"
                disabled={resendTimer > 0 || busy}
                onClick={sendRemoveOtp}
                className="min-h-[36px] px-2 font-semibold text-[var(--rupyo-accent)] disabled:opacity-40"
              >
                Resend OTP
              </button>
            </div>
            {otpAuthMode === 'development' && devOtpHint && (
              <div className="px-3.5 py-2.5 rounded-[12px] bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/30 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[var(--rupyo-amber)]">Development-only OTP</p>
                  <p className="text-sm font-semibold tabular-nums tracking-[0.16em] text-[var(--rupyo-text)]">
                    {devOtpHint}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOtp(devOtpHint)}
                  className="min-h-[34px] px-3 rounded-lg bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-semibold text-[var(--rupyo-text)] shrink-0"
                >
                  Fill
                </button>
              </div>
            )}
            {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
            <button
              type="button"
              disabled={busy || otp.length !== 6 || !otpSessionId}
              onClick={handleConfirmRemove}
              className="w-full min-h-[48px] rounded-[12px] bg-[var(--rupyo-crimson)] text-white text-sm font-semibold disabled:opacity-40"
            >
              {busy ? 'Removing Card...' : 'Verify OTP & Remove Card'}
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  );
};
