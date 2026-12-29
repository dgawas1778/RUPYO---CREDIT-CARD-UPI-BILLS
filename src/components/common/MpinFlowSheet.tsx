import React, { useEffect, useState } from 'react';
import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { authService } from '../../services/authService';
import { BottomSheet } from './BottomSheet';
import { PinInput } from './PinInput';

export type MpinFlowMode = 'change' | 'forgot';

interface MpinFlowSheetProps {
  open: boolean;
  onClose: () => void;
  initialMode?: MpinFlowMode;
  mobileOverride?: string;
  unauthenticated?: boolean;
  onResetSuccess?: (token: string | undefined, state: ReturnType<typeof useApp>['state']) => void;
}

type ChangeStep = 'current' | 'new' | 'confirm' | 'otp' | 'done';
type ForgotStep = 'mobile' | 'otp' | 'new' | 'confirm' | 'done';

export const MpinFlowSheet: React.FC<MpinFlowSheetProps> = ({
  open,
  onClose,
  initialMode = 'change',
  mobileOverride,
  unauthenticated = false,
  onResetSuccess,
}) => {
  const { state, replaceServerState, showToast } = useApp();
  const [mode, setMode] = useState<MpinFlowMode>(unauthenticated ? 'forgot' : initialMode);
  const [changeStep, setChangeStep] = useState<ChangeStep>('current');
  const [forgotStep, setForgotStep] = useState<ForgotStep>(mobileOverride ? 'otp' : 'mobile');

  const [mobileInput, setMobileInput] = useState(mobileOverride || state.userProfile.mobile || '');
  const [currentMpin, setCurrentMpin] = useState('');
  const [newMpin, setNewMpin] = useState('');
  const [confirmMpin, setConfirmMpin] = useState('');
  const [changeTicket, setChangeTicket] = useState('');

  const [otp, setOtp] = useState('');
  const [otpSessionId, setOtpSessionId] = useState('');
  const [otpAuthMode, setOtpAuthMode] = useState<'development' | 'external_adapter'>('development');
  const [devOtpHint, setDevOtpHint] = useState('');
  const [resendTimer, setResendTimer] = useState(0);
  const [otpSentNotice, setOtpSentNotice] = useState('');

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const resolvedMobile = (mobileOverride || mobileInput || state.userProfile.mobile || '').replace(/\D/g, '');

  const resetAll = (nextMode: MpinFlowMode) => {
    setMode(unauthenticated ? 'forgot' : nextMode);
    setChangeStep('current');
    setForgotStep(mobileOverride || (!unauthenticated && state.userProfile.mobile) ? 'otp' : 'mobile');
    setMobileInput(mobileOverride || state.userProfile.mobile || '');
    setCurrentMpin('');
    setNewMpin('');
    setConfirmMpin('');
    setChangeTicket('');
    setOtp('');
    setOtpSessionId('');
    setDevOtpHint('');
    setResendTimer(0);
    setOtpSentNotice('');
    setError('');
    setBusy(false);
  };

  useEffect(() => {
    if (open) {
      resetAll(unauthenticated ? 'forgot' : initialMode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialMode, unauthenticated, mobileOverride]);

  useEffect(() => {
    if (!open || resendTimer <= 0) return;
    const t = setInterval(() => setResendTimer((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(t);
  }, [open, resendTimer]);

  const sendOtpForPurpose = async (purpose: 'mpin_change' | 'mpin_reset') => {
    if (busy) return;
    if (!/^[6-9]\d{9}$/.test(resolvedMobile)) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await authService.sendOtp(resolvedMobile, purpose);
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
      setOtpSentNotice('A 6-digit OTP has been generated.');
    } finally {
      setBusy(false);
    }
  };

  // Change MPIN handlers (6 sequential steps: current -> new -> confirm -> request OTP -> verify OTP -> updated)
  const handleVerifyCurrent = async () => {
    if (busy || currentMpin.length !== 4) return;
    setBusy(true);
    setError('');
    try {
      const res = await authService.verifyCurrentMpin(currentMpin);
      if (!res.verified || !res.changeTicket) {
        setError(res.error || 'Incorrect current MPIN.');
        return;
      }
      setChangeTicket(res.changeTicket);
      setChangeStep('new');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect current MPIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeNewNext = () => {
    if (newMpin.length !== 4) {
      setError('Enter a 4-digit MPIN.');
      return;
    }
    if (newMpin === currentMpin) {
      setError('Choose a new MPIN different from your current MPIN.');
      return;
    }
    setError('');
    setConfirmMpin('');
    setChangeStep('confirm');
  };

  const handleChangeConfirmNext = () => {
    if (confirmMpin.length !== 4) return;
    if (confirmMpin !== newMpin) {
      setError('MPINs do not match. Please try again.');
      return;
    }
    setError('');
    setChangeStep('otp');
    void sendOtpForPurpose('mpin_change');
  };

  const handleChangeComplete = async () => {
    if (busy || otp.length !== 6) return;
    setBusy(true);
    setError('');
    try {
      const res = await authService.completeMpinChange({
        changeTicket,
        newMpin,
        confirmMpin,
        otpSessionId,
        otp,
      });
      replaceServerState(res.state);
      setChangeStep('done');
      showToast('Your MPIN has been updated successfully.', 'emerald');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  // Forgot MPIN handlers (OTP first -> new -> confirm -> update & revoke other sessions)
  const handleForgotMobileSend = async () => {
    if (!/^[6-9]\d{9}$/.test(resolvedMobile)) {
      setError('Enter a valid 10-digit registered mobile number.');
      return;
    }
    setForgotStep('otp');
    await sendOtpForPurpose('mpin_reset');
  };

  const handleForgotOtpNext = () => {
    if (!otpSessionId) {
      setError('Request an OTP first.');
      return;
    }
    if (otp.length !== 6) {
      setError('Enter all 6 digits.');
      return;
    }
    setError('');
    setForgotStep('new');
  };

  const handleForgotNewNext = () => {
    if (newMpin.length !== 4) {
      setError('Enter a 4-digit MPIN.');
      return;
    }
    setError('');
    setConfirmMpin('');
    setForgotStep('confirm');
  };

  const handleForgotComplete = async () => {
    if (busy || confirmMpin.length !== 4) return;
    if (confirmMpin !== newMpin) {
      setError('MPINs do not match. Please try again.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await authService.completeForgotMpin({
        ...(unauthenticated ? { mobile: resolvedMobile } : {}),
        otpSessionId,
        otp,
        newMpin,
        confirmMpin,
      });
      if (onResetSuccess) {
        onResetSuccess(res.token, res.state);
      } else {
        replaceServerState(res.state);
      }
      setForgotStep('done');
      showToast('Your MPIN has been updated successfully.', 'emerald');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reset MPIN.';
      setError(msg);
      if (/otp|code|attempt|expired/i.test(msg)) {
        setForgotStep('otp');
      }
    } finally {
      setBusy(false);
    }
  };

  // Auto-send OTP when opening authenticated Forgot flow directly on OTP step
  useEffect(() => {
    if (open && mode === 'forgot' && forgotStep === 'otp' && !otpSessionId && !busy && /^[6-9]\d{9}$/.test(resolvedMobile)) {
      void sendOtpForPurpose('mpin_reset');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, forgotStep]);

  const title = mode === 'change' ? 'Change MPIN' : 'Forgot MPIN';
  const subtitle =
    mode === 'change'
      ? 'Verify your current MPIN, then confirm with OTP.'
      : 'Reset with OTP verification. Other active sessions will be signed out.';

  const renderOtpBox = (purpose: 'mpin_change' | 'mpin_reset') => (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-sm font-medium text-[var(--rupyo-text)]">OTP Verification</p>
        <p className="text-xs text-[var(--rupyo-muted)]">
          {otpSentNotice || `Enter the 6-digit OTP for +91 ${resolvedMobile.slice(0, 2)}•••• ${resolvedMobile.slice(-3)}.`}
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
          onClick={() => void sendOtpForPurpose(purpose)}
          className="min-h-[36px] px-2 font-semibold text-[var(--rupyo-accent)] disabled:opacity-40"
        >
          {otpSessionId ? 'Resend OTP' : 'Send OTP'}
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
    </div>
  );

  const isDone = (mode === 'change' && changeStep === 'done') || (mode === 'forgot' && forgotStep === 'done');

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={title}
      subtitle={isDone ? undefined : subtitle}
    >
      <div className="space-y-5">
        {!unauthenticated && !isDone && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[12px] bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
            <button
              type="button"
              onClick={() => resetAll('change')}
              className={`min-h-[38px] rounded-[9px] text-xs font-semibold transition-colors ${
                mode === 'change'
                  ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] border border-[var(--rupyo-border)]'
                  : 'text-[var(--rupyo-muted)]'
              }`}
            >
              Change MPIN
            </button>
            <button
              type="button"
              onClick={() => resetAll('forgot')}
              className={`min-h-[38px] rounded-[9px] text-xs font-semibold transition-colors ${
                mode === 'forgot'
                  ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-text)] border border-[var(--rupyo-border)]'
                  : 'text-[var(--rupyo-muted)]'
              }`}
            >
              Forgot MPIN?
            </button>
          </div>
        )}

        {isDone ? (
          <div className="py-4 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-[var(--rupyo-success-bg)] border border-[var(--rupyo-success)]/30 flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7 text-[var(--rupyo-success)]" />
            </div>
            <div className="space-y-1.5">
              <p className="text-base font-semibold text-[var(--rupyo-text)]">
                Your MPIN has been updated successfully.
              </p>
              <p className="text-xs text-[var(--rupyo-muted)]">
                {mode === 'forgot'
                  ? 'Other active device sessions have been revoked for security.'
                  : 'Use your new 4-digit MPIN to authorize future payments and balance checks.'}
              </p>
            </div>
            <button type="button" onClick={onClose} className="w-full btn-primary">
              Done
            </button>
          </div>
        ) : mode === 'change' ? (
          <div className="space-y-5">
            {changeStep === 'current' && (
              <>
                <div className="space-y-2.5">
                  <p className="text-xs text-[var(--rupyo-muted)] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Step 1 of 4 · Enter current 4-digit MPIN</span>
                  </p>
                  <PinInput
                    length={4}
                    value={currentMpin}
                    onChange={(next) => {
                      setCurrentMpin(next);
                      if (error) setError('');
                    }}
                    masked
                    label="Current MPIN"
                  />
                </div>
                {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                <button
                  type="button"
                  disabled={busy || currentMpin.length !== 4}
                  onClick={handleVerifyCurrent}
                  className="w-full btn-primary disabled:opacity-45"
                >
                  {busy ? 'Verifying...' : 'Verify Current MPIN'}
                </button>
                <button
                  type="button"
                  onClick={() => resetAll('forgot')}
                  className="w-full min-h-[38px] text-xs font-medium text-[var(--rupyo-accent)]"
                >
                  Forgot MPIN?
                </button>
              </>
            )}

            {changeStep === 'new' && (
              <>
                <div className="space-y-2.5">
                  <p className="text-xs text-[var(--rupyo-muted)]">Step 2 of 4 · Create new 4-digit MPIN</p>
                  <PinInput
                    length={4}
                    value={newMpin}
                    onChange={(next) => {
                      setNewMpin(next);
                      if (error) setError('');
                    }}
                    masked
                    label="New MPIN"
                  />
                </div>
                {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                <button
                  type="button"
                  disabled={newMpin.length !== 4}
                  onClick={handleChangeNewNext}
                  className="w-full btn-primary disabled:opacity-45"
                >
                  Continue
                </button>
              </>
            )}

            {changeStep === 'confirm' && (
              <>
                <div className="space-y-2.5">
                  <p className="text-xs text-[var(--rupyo-muted)]">Step 3 of 4 · Confirm new 4-digit MPIN</p>
                  <PinInput
                    length={4}
                    value={confirmMpin}
                    onChange={(next) => {
                      setConfirmMpin(next);
                      if (error) setError('');
                    }}
                    masked
                    label="Confirm new MPIN"
                  />
                </div>
                {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                <button
                  type="button"
                  disabled={busy || confirmMpin.length !== 4}
                  onClick={handleChangeConfirmNext}
                  className="w-full btn-primary disabled:opacity-45"
                >
                  Continue to OTP Verification
                </button>
              </>
            )}

            {changeStep === 'otp' && (
              <>
                {renderOtpBox('mpin_change')}
                {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                <button
                  type="button"
                  disabled={busy || otp.length !== 6 || !otpSessionId}
                  onClick={handleChangeComplete}
                  className="w-full btn-primary disabled:opacity-45"
                >
                  {busy ? 'Updating MPIN...' : 'Verify OTP & Update MPIN'}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {forgotStep === 'mobile' && (
              <>
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="forgot-mobile">
                    Registered Mobile Number
                  </label>
                  <input
                    id="forgot-mobile"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={mobileInput}
                    onChange={(e) => {
                      setMobileInput(e.target.value.replace(/\D/g, '').slice(0, 10));
                      setError('');
                    }}
                    placeholder="10-digit mobile number"
                    className="rupyo-input w-full text-base tabular-nums"
                  />
                </div>
                {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                <button
                  type="button"
                  disabled={busy || mobileInput.replace(/\D/g, '').length !== 10}
                  onClick={handleForgotMobileSend}
                  className="w-full btn-primary disabled:opacity-45"
                >
                  {busy ? 'Sending OTP...' : 'Send OTP'}
                </button>
              </>
            )}

            {forgotStep === 'otp' && (
              <>
                {renderOtpBox('mpin_reset')}
                {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                <button
                  type="button"
                  disabled={busy || otp.length !== 6 || !otpSessionId}
                  onClick={handleForgotOtpNext}
                  className="w-full btn-primary disabled:opacity-45"
                >
                  Continue
                </button>
              </>
            )}

            {forgotStep === 'new' && (
              <>
                <div className="space-y-2.5">
                  <p className="text-xs text-[var(--rupyo-muted)] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
                    <span>Create new 4-digit MPIN</span>
                  </p>
                  <PinInput
                    length={4}
                    value={newMpin}
                    onChange={(next) => {
                      setNewMpin(next);
                      if (error) setError('');
                    }}
                    masked
                    label="New MPIN"
                  />
                </div>
                {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                <button
                  type="button"
                  disabled={newMpin.length !== 4}
                  onClick={handleForgotNewNext}
                  className="w-full btn-primary disabled:opacity-45"
                >
                  Continue
                </button>
              </>
            )}

            {forgotStep === 'confirm' && (
              <>
                <div className="space-y-2.5">
                  <p className="text-xs text-[var(--rupyo-muted)]">Confirm new 4-digit MPIN</p>
                  <PinInput
                    length={4}
                    value={confirmMpin}
                    onChange={(next) => {
                      setConfirmMpin(next);
                      if (error) setError('');
                    }}
                    masked
                    label="Confirm new MPIN"
                  />
                </div>
                {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
                <button
                  type="button"
                  disabled={busy || confirmMpin.length !== 4}
                  onClick={handleForgotComplete}
                  className="w-full btn-primary disabled:opacity-45"
                >
                  {busy ? 'Resetting MPIN...' : 'Reset MPIN'}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
