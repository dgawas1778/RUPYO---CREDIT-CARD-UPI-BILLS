import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Mail, ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../services/apiClient';
import { protectAiService } from '../../services/protectAiService';
import { AppState } from '../../types';
import { t } from '../../utils/i18n';
import { BottomSheet } from './BottomSheet';

function maskEmailClient(email: string): string {
  const clean = email.trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return clean;
  const local = clean.slice(0, at);
  const domain = clean.slice(at);
  return `${local.slice(0, 1)}****${domain}`;
}

interface EmailReportModalProps {
  open: boolean;
  onClose: () => void;
  docType: 'credit-report' | 'data-export';
  bureau?: string;
}

export const EmailReportModal: React.FC<EmailReportModalProps> = ({ open, onClose, docType, bureau }) => {
  const { state, replaceServerState, showToast } = useApp();
  const lang = state.language;

  const isVerified = Boolean(state.userProfile.emailVerified && state.userProfile.email);
  const [stage, setStage] = useState<'sending' | 'sent' | 'error' | 'verify-email'>('sending');
  const [statusMessage, setStatusMessage] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [emailInput, setEmailInput] = useState(state.userProfile.email || '');
  const [otpInput, setOtpInput] = useState('');
  const [otpSessionId, setOtpSessionId] = useState('');
  const [devOtp, setDevOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const [emailJustVerified, setEmailJustVerified] = useState(false);

  const docTitle = docType === 'credit-report' ? t(lang, 'creditReportLabel') : t(lang, 'dataExportLabel');

  const triggerSend = async (fromVerification = false) => {
    setStage('sending');
    setInlineError('');
    setStatusMessage(t(lang, 'sendingReport'));
    try {
      const res = await protectAiService.requestReportEmail(docType, bureau);
      if (res.sent) {
        setMaskedEmail(res.maskedEmail || maskEmailClient(state.userProfile.email || emailInput));
        setEmailJustVerified(fromVerification);
        setStatusMessage(
          fromVerification ? t(lang, 'reportWillSendVerified') : t(lang, 'reportSentConfirm')
        );
        setStage('sent');
        showToast(fromVerification ? t(lang, 'reportWillSendVerified') : t(lang, 'reportSentConfirm'), 'emerald');
      } else if (res.needsEmailVerification) {
        setEmailInput(state.userProfile.email || '');
        setStage('verify-email');
      } else {
        setMaskedEmail(res.maskedEmail || '');
        setStatusMessage(res.message || res.error || t(lang, 'emailDeliveryNotConfigured'));
        setStage('error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t(lang, 'somethingWentWrong');
      setStatusMessage(msg);
      setStage('error');
    }
  };

  useEffect(() => {
    if (!open) {
      setOtpInput('');
      setOtpSessionId('');
      setDevOtp('');
      setInlineError('');
      setEmailJustVerified(false);
      return;
    }
    if (isVerified) {
      void triggerSend(false);
    } else {
      setEmailInput(state.userProfile.email || '');
      setStage('verify-email');
    }
  }, [open, docType, bureau]);

  const handleRequestOtp = async () => {
    const cleaned = emailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setInlineError(t(lang, 'enterValidEmail'));
      return;
    }
    setBusy(true);
    setInlineError('');
    try {
      if (cleaned !== (state.userProfile.email || '').trim().toLowerCase()) {
        const updateRes = await apiFetch<{ state: AppState }>('/api/profile/email', {
          method: 'PUT',
          body: { email: cleaned },
        });
        replaceServerState(updateRes.state);
      }
      const otpRes = await apiFetch<{
        success: boolean;
        otpSessionId: string;
        maskedEmail: string;
        devOtp?: string;
        message?: string;
        error?: string;
        state?: AppState;
      }>('/api/auth/email-otp/send', { method: 'POST' });

      if (otpRes.state) replaceServerState(otpRes.state);
      if (!otpRes.success) {
        setInlineError(otpRes.error || otpRes.message || t(lang, 'somethingWentWrong'));
        return;
      }
      setOtpSessionId(otpRes.otpSessionId);
      setMaskedEmail(otpRes.maskedEmail || maskEmailClient(cleaned));
      setDevOtp(otpRes.devOtp || '');
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : t(lang, 'somethingWentWrong'));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAndSend = async () => {
    const digits = otpInput.replace(/\D/g, '');
    if (digits.length !== 6) {
      setInlineError(t(lang, 'enterSixDigitOtp'));
      return;
    }
    setBusy(true);
    setInlineError('');
    try {
      const verifyRes = await apiFetch<{
        verified: boolean;
        state?: AppState;
        error?: string;
      }>('/api/auth/email-otp/verify', {
        method: 'POST',
        body: { otpSessionId, otp: digits },
      });
      if (verifyRes.state) replaceServerState(verifyRes.state);
      if (!verifyRes.verified) {
        setInlineError(verifyRes.error || t(lang, 'somethingWentWrong'));
        return;
      }
      await triggerSend(true);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : t(lang, 'somethingWentWrong'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t(lang, 'emailReportTitle')}
      subtitle={docTitle}
    >
      <div className="space-y-4">
        {stage === 'sending' && (
          <div className="py-6 flex flex-col items-center text-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[var(--rupyo-accent)]/12 border border-[var(--rupyo-accent)]/30 flex items-center justify-center animate-pulse">
              <Mail className="w-5 h-5 text-[var(--rupyo-accent)]" strokeWidth={1.7} />
            </div>
            <p className="text-sm text-[var(--rupyo-text)]">{t(lang, 'sendingReport')}</p>
          </div>
        )}

        {stage === 'sent' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.8} />
              <div className="space-y-1">
                <p className="text-sm font-medium text-[var(--rupyo-text)]">
                  {emailJustVerified ? t(lang, 'reportWillSendVerified') : t(lang, 'reportSentConfirm')}
                </p>
                {maskedEmail && (
                  <p className="text-xs text-[var(--rupyo-muted)] tabular-nums">{maskedEmail}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[46px] rounded-xl btn-primary text-sm font-semibold"
            >
              {t(lang, 'done')}
            </button>
          </div>
        )}

        {stage === 'error' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" strokeWidth={1.8} />
              <div className="space-y-1">
                <p className="text-sm font-medium text-[var(--rupyo-text)]">{statusMessage}</p>
                {maskedEmail && (
                  <p className="text-xs text-[var(--rupyo-muted)]">{maskedEmail}</p>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl border border-[var(--rupyo-border)] text-sm font-medium text-[var(--rupyo-text)]"
              >
                {t(lang, 'close')}
              </button>
              <button
                type="button"
                onClick={() => triggerSend(false)}
                className="min-h-[44px] rounded-xl btn-primary text-sm font-semibold"
              >
                {t(lang, 'retry')}
              </button>
            </div>
          </div>
        )}

        {stage === 'verify-email' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[var(--rupyo-accent)] shrink-0 mt-0.5" strokeWidth={1.75} />
              <p className="text-xs text-[var(--rupyo-text-secondary)] leading-relaxed">
                {t(lang, 'verifyEmailFirst')}
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-[var(--rupyo-muted)] block">Email</label>
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                disabled={Boolean(otpSessionId) || busy}
                placeholder="name@example.com"
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] focus:outline-none focus:border-[var(--rupyo-accent)] disabled:opacity-65"
              />
            </div>

            {otpSessionId && (
              <div className="space-y-2">
                <label className="text-xs text-[var(--rupyo-muted)] block">OTP ({maskedEmail})</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit OTP"
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm tracking-[0.25em] tabular-nums text-[var(--rupyo-text)] focus:outline-none focus:border-[var(--rupyo-accent)]"
                />
                {devOtp && (
                  <p className="text-[11px] text-[var(--rupyo-accent)] tabular-nums">
                    Development OTP: <span className="font-semibold">{devOtp}</span>
                  </p>
                )}
              </div>
            )}

            {inlineError && (
              <p className="text-xs text-amber-400">{inlineError}</p>
            )}

            {!otpSessionId ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleRequestOtp}
                className="w-full min-h-[46px] rounded-xl btn-primary text-sm font-semibold disabled:opacity-50"
              >
                {busy ? t(lang, 'loading') : t(lang, 'sendOtp')}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || otpInput.length !== 6}
                onClick={handleVerifyAndSend}
                className="w-full min-h-[46px] rounded-xl btn-primary text-sm font-semibold disabled:opacity-50"
              >
                {busy ? t(lang, 'loading') : t(lang, 'verifyAndSend')}
              </button>
            )}
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
