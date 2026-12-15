import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Camera,
  CheckCircle2,
  Fingerprint,
  Lock,
  MessageSquareText,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { motion } from 'motion/react';
import { PinInput } from '../../components/common/PinInput';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import { useApp } from '../../context/AppContext';
import { RUPYO_APP_ICON_URL } from '../../data/mockData';
import { authService } from '../../services/authService';
import { bureauService } from '../../services/bureauService';
import { OnboardingStep } from '../../types';

const HERO_SLIDES = [
  {
    kicker: 'Card, EMI & Dues Readiness',
    title: 'Know instantly if your bank funds cover upcoming dues.',
    body: 'Track HDFC, SBI, Federal, and Axis card dues alongside BBPS utilities and loan EMIs with atomic balance accuracy.',
  },
  {
    kicker: 'Cashback & Member Rewards',
    title: 'Selective ₹ cashback with smart liquidity protection.',
    body: 'Earn verified merchant cashback, withdraw directly to your primary bank account, and redeem Coins for partner vouchers.',
  },
  {
    kicker: 'Ryo AI Shield & Ryo AI',
    title: 'Catch hidden bank fees and subscription hikes early.',
    body: 'Ryo AI Shield audits statements, flags price hikes, drafts English & Hindi disputes, and answers questions on live data.',
  },
];

export const OnboardingFlow: React.FC = () => {
  const {
    state,
    setOnboardingStep,
    setAuthMode,
    updateUserProfile,
    toggleConsent,
    applyAuthenticatedSession,
    showToast,
  } = useApp();

  const step = state.authState.onboardingStep;
  const authMode = state.authState.authMode;

  const [slideIndex, setSlideIndex] = useState(0);
  const [countryCode, setCountryCode] = useState('+91');
  const [mobile, setMobile] = useState(state.userProfile.mobile || '9820451930');
  const [otpStage, setOtpStage] = useState(false);
  const [otpSessionId, setOtpSessionId] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [otpAuthMode, setOtpAuthMode] = useState<'development' | 'external_adapter'>('development');
  const [otp, setOtp] = useState('');
  const [resendTimer, setResendTimer] = useState(60);
  const [signinMpinStage, setSigninMpinStage] = useState(false);
  const [signinMpin, setSigninMpin] = useState('');

  const [fullName, setFullName] = useState(state.userProfile.fullName || 'Aarav Kulkarni');
  const [email, setEmail] = useState(state.userProfile.email || 'aarav.kulkarni@example.in');

  const [newMpin, setNewMpin] = useState('');
  const [confirmMpin, setConfirmMpin] = useState('');
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);

  const [pan, setPan] = useState('ABCPK4821M');
  const [bureauConsent, setBureauConsent] = useState(true);
  const [forceLowScore, setForceLowScore] = useState(false);
  const [inquiryResult, setInquiryResult] = useState<{ approved: boolean; score: number; reason: string } | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    void authService.isPlatformBiometricSupported().then(setBiometricSupported);
  }, []);

  useEffect(() => {
    if (step !== 'SCR-01') return;
    const timer = setTimeout(() => {
      setOnboardingStep('SCR-02');
    }, 1300);
    return () => clearTimeout(timer);
  }, [step, setOnboardingStep]);

  useEffect(() => {
    if (step !== 'SCR-03' || !otpStage || resendTimer <= 0) return;
    const interval = setInterval(() => setResendTimer((t) => t - 1), 1000);
    return () => clearInterval(interval);
  }, [step, otpStage, resendTimer]);

  const isMobileValid = /^[6-9]\d{9}$/.test(mobile);
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const handleSendOtp = async () => {
    if (!isMobileValid) {
      setErrorMsg('Enter a valid 10-digit Indian mobile number starting with 6–9.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    const purpose = authMode === 'signin' ? 'login' : 'signup';
    const res = await authService.sendOtp(mobile, purpose);
    setLoading(false);
    if (!res.success || !res.otpSessionId) {
      if (res.resendAfterSeconds > 0) {
        setResendTimer(res.resendAfterSeconds);
      }
      setErrorMsg(res.message);
      return;
    }
    setOtpSessionId(res.otpSessionId);
    setDevOtpHint(res.devOtp || null);
    setOtpAuthMode(res.authMode);
    setOtp('');
    updateUserProfile({ mobile });
    setOtpStage(true);
    setResendTimer(res.resendAfterSeconds || 60);
    showToast(
      res.authMode === 'development'
        ? 'Development verification OTP generated (valid for 5 minutes)'
        : res.message,
      'emerald'
    );
  };

  const handleVerifyOtp = async () => {
    setLoading(true);
    setErrorMsg('');
    const purpose = authMode === 'signin' ? 'login' : 'signup';
    const res = await authService.verifyOtp({
      otpSessionId,
      mobile,
      purpose,
      otp,
    });
    setLoading(false);
    if (!res.verified) {
      setErrorMsg(res.message);
      return;
    }

    if (authMode === 'signin') {
      if (!res.accountExists) {
        setErrorMsg('No existing account matches this mobile. Switched to Member Registration.');
        setAuthMode('signup');
        setOnboardingStep('SCR-03B');
        return;
      }
      setSigninMpinStage(true);
    } else {
      setOnboardingStep('SCR-03B');
    }
  };

  const handleVerifySigninMpin = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await authService.loginWithMpin(mobile, signinMpin);
      applyAuthenticatedSession(res.token, res.state);
      showToast(`Welcome back, ${res.state.userProfile.fullName.split(' ')[0]}`, 'emerald');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Incorrect MPIN.');
    } finally {
      setLoading(false);
    }
  };

  const handleWebAuthnSignin = async () => {
    setLoading(true);
    setErrorMsg('');
    const bioRes = await authService.verifyDeviceBiometric();
    if (!bioRes.ok || !bioRes.credentialId) {
      setLoading(false);
      setErrorMsg(bioRes.message);
      return;
    }
    try {
      const res = await fetch('/api/auth/webauthn/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile, credentialId: bioRes.credentialId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Biometric sign-in failed. Use your 4-digit MPIN.');
        return;
      }
      applyAuthenticatedSession(data.token, data.state);
      showToast('Biometric verified · Welcome back', 'emerald');
    } catch {
      setErrorMsg('Unable to complete biometric sign-in. Use MPIN.');
    } finally {
      setLoading(false);
    }
  };

  const handleUserInfoSubmit = () => {
    if (fullName.trim().length < 3) {
      setErrorMsg('Enter your full name as per PAN & bank records.');
      return;
    }
    if (!isEmailValid) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    setErrorMsg('');
    updateUserProfile({ fullName: fullName.trim(), email: email.trim() });
    setOnboardingStep('SCR-04');
  };

  const handleSecuritySave = () => {
    if (newMpin.length !== 4 || confirmMpin.length !== 4) {
      setErrorMsg('Create and confirm a 4-digit numeric MPIN.');
      return;
    }
    if (newMpin !== confirmMpin) {
      setErrorMsg('MPIN entries do not match.');
      return;
    }
    setErrorMsg('');
    setOnboardingStep('SCR-05');
  };

  const handleBureauCheck = async (overrideLow?: boolean) => {
    const targetPan = overrideLow ? 'WAITL0712X' : pan.trim().toUpperCase();
    if (!bureauService.validatePan(targetPan)) {
      setErrorMsg('Enter a valid 10-character PAN (e.g. ABCPK4821M).');
      return;
    }
    if (!bureauConsent) {
      setErrorMsg('Consent for credit bureau soft inquiry is required.');
      return;
    }
    setErrorMsg('');
    setLoading(true);
    setInquiryResult(null);
    const useLow = typeof overrideLow === 'boolean' ? overrideLow : forceLowScore;
    const res = await bureauService.performSoftInquiry(targetPan, useLow);
    setLoading(false);
    setInquiryResult(res);
    toggleConsent('bureauSoftInquiry', true);

    setTimeout(() => {
      if (res.approved) {
        setOnboardingStep('SCR-05B');
      } else {
        setOnboardingStep('SCR-05-WAITLIST');
      }
    }, 950);
  };

  const finalizeRegistration = async (lowScoreMode = false) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const mpinToSave = /^\d{4}$/.test(newMpin) ? newMpin : '2580';
      const panToSave = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan.trim().toUpperCase())
        ? pan.trim().toUpperCase()
        : lowScoreMode
        ? 'WAITL0712X'
        : 'ABCPK4821M';

      const res = await authService.completeSignup({
        mobile,
        fullName: fullName.trim() || 'Aarav Kulkarni',
        email: email.trim() || 'aarav.kulkarni@example.in',
        pan: panToSave,
        mpin: mpinToSave,
        biometricEnabled,
        forceLowScore: lowScoreMode || forceLowScore,
      });
      applyAuthenticatedSession(res.token, res.state);

      if (biometricEnabled) {
        const reg = await authService.registerDeviceBiometric(mobile, fullName);
        if (!reg.ok && !reg.cancelled) {
          showToast(reg.message, 'amber');
        }
      }

      showToast(
        lowScoreMode
          ? 'Credit Builder Programme activated'
          : `Welcome to RUPYO, ${res.state.userProfile.fullName.split(' ')[0]}`,
        'emerald'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  // SCR-01: Splash Screen
  if (step === 'SCR-01') {
    return (
      <div className="min-h-full flex flex-col items-center justify-between px-6 py-12 bg-[var(--rupyo-shell)] text-center">
        <div />
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45 }}
          className="flex flex-col items-center"
        >
          <div className="relative w-28 h-28 rounded-[26px] overflow-hidden border border-[#2C2C32] shadow-[0_0_48px_rgba(123,255,0,0.22)] bg-[#0A0A0A]">
            <img src={RUPYO_APP_ICON_URL} alt="RUPYO App Icon" className="w-full h-full object-cover" />
          </div>
          <h1 className="mt-6 text-3xl font-bold tracking-[0.18em] text-[var(--rupyo-text)]">RUPYO</h1>
          <p className="mt-2 text-xs text-[var(--rupyo-muted)] tracking-wide">
            Credit, Payments &amp; Financial Command
          </p>
        </motion.div>

        <button
          type="button"
          onClick={() => setOnboardingStep('SCR-02')}
          className="min-h-[48px] px-6 rounded-xl text-xs font-medium text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] transition-colors"
        >
          Continue →
        </button>
      </div>
    );
  }

  // SCR-02: Welcome Screen
  if (step === 'SCR-02') {
    const activeSlide = HERO_SLIDES[slideIndex];
    return (
      <div className="min-h-full flex flex-col justify-between px-6 py-8 bg-[var(--rupyo-shell)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src={RUPYO_APP_ICON_URL}
              alt="RUPYO"
              className="w-10 h-10 rounded-xl object-cover border border-[var(--rupyo-border)] bg-[#0A0A0A]"
            />
            <span className="text-lg font-bold tracking-[0.12em] text-[var(--rupyo-text)]">RUPYO</span>
          </div>
          <span className="text-xs font-medium text-[var(--rupyo-accent)]">750+ Credit Club</span>
        </div>

        <div className="my-auto py-8 space-y-6">
          <div className="neo-card rounded-3xl p-6 space-y-4">
            <p className="text-xs font-semibold text-[var(--rupyo-accent)] tracking-wide">{activeSlide.kicker}</p>
            <h2 className="text-2xl font-bold text-[var(--rupyo-text)] leading-tight">{activeSlide.title}</h2>
            <p className="text-sm text-[var(--rupyo-muted)] leading-relaxed">{activeSlide.body}</p>
            <div className="flex items-center gap-2 pt-2">
              {HERO_SLIDES.map((s, idx) => (
                <button
                  key={s.kicker}
                  type="button"
                  aria-label={`View slide ${idx + 1}`}
                  onClick={() => setSlideIndex(idx)}
                  className="min-h-[44px] flex items-center"
                >
                  <span
                    className={`h-1.5 rounded-full transition-all ${
                      idx === slideIndex ? 'w-8 bg-[#00E54F]' : 'w-2 bg-[var(--rupyo-border)]'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-2xl neo-inset">
            <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
              Encrypted session &amp; server-verified ledger: MPIN credentials are scrypt-hashed and sensitive IDs are AES-256-GCM encrypted.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              setAuthMode('signup');
              setOtpStage(false);
              setSigninMpinStage(false);
              setErrorMsg('');
              setOnboardingStep('SCR-03');
            }}
            className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm flex items-center justify-center"
          >
            Become a Member
          </button>

          <button
            type="button"
            onClick={() => {
              setAuthMode('signin');
              setOtpStage(false);
              setSigninMpinStage(false);
              setErrorMsg('');
              setOnboardingStep('SCR-03');
            }}
            className="w-full min-h-[48px] rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-[var(--rupyo-text)] font-medium text-sm hover:bg-[var(--rupyo-surface-hover)] transition-colors"
          >
            Sign In
          </button>

          <div className="pt-2 border-t border-[var(--rupyo-border)] flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                setLoading(true);
                try {
                  const res = await authService.quickAccessMember('9820451930');
                  applyAuthenticatedSession(res.token, res.state);
                  showToast('Signed in to member vault', 'emerald');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Unable to sign in', 'crimson');
                } finally {
                  setLoading(false);
                }
              }}
              className="min-h-[44px] text-xs font-medium text-[var(--rupyo-accent)] hover:underline disabled:opacity-50"
            >
              Quick-Enter Member Vault (785)
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setForceLowScore(true);
                setPan('WAITL0712X');
                setOnboardingStep('SCR-05');
              }}
              className="min-h-[44px] text-xs font-medium text-[var(--rupyo-amber)] hover:underline"
            >
              Explore Credit Builder (&lt;750)
            </button>
          </div>
        </div>
      </div>
    );
  }

  const renderStepHeader = (title: string, subtitle: string, backStep: OnboardingStep) => (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setErrorMsg('');
            if (step === 'SCR-03' && (otpStage || signinMpinStage)) {
              setOtpStage(false);
              setSigninMpinStage(false);
            } else {
              setOnboardingStep(backStep);
            }
          }}
          aria-label="Go back"
          className="min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <span className="text-xs text-[var(--rupyo-muted)]">
          {authMode === 'signin' ? 'Member Sign In' : 'Eligibility Onboarding'}
        </span>
      </div>
      <div>
        <h2 className="text-2xl font-bold text-[var(--rupyo-text)]">{title}</h2>
        <p className="text-sm text-[var(--rupyo-muted)] mt-1">{subtitle}</p>
      </div>
    </div>
  );

  // SCR-03: Mobile Registration & Dynamic Backend OTP Verification
  if (step === 'SCR-03') {
    if (signinMpinStage) {
      return (
        <div className="min-h-full flex flex-col justify-between px-6 py-6 bg-[var(--rupyo-shell)]">
          <div className="space-y-6">
            {renderStepHeader('Enter Your MPIN', `Unlock RUPYO for +91 ${mobile.slice(0, 2)}XXX XX${mobile.slice(-3)}.`, 'SCR-02')}

            <div className="space-y-3 pt-2">
              <span className="text-sm text-[var(--rupyo-text)] block">4-Digit MPIN</span>
              <PinInput length={4} value={signinMpin} onChange={setSigninMpin} masked label="Sign-in MPIN" />
              {errorMsg && <p className="text-xs text-[var(--rupyo-crimson)] leading-relaxed">{errorMsg}</p>}
            </div>

            {biometricSupported && (
              <button
                type="button"
                disabled={loading}
                onClick={handleWebAuthnSignin}
                className="w-full min-h-[48px] rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-[var(--rupyo-text)] text-sm font-medium flex items-center justify-center gap-2"
              >
                <Fingerprint className="w-4 h-4 text-[var(--rupyo-accent)]" />
                <span>Sign In with Device Biometric</span>
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={loading || signinMpin.length !== 4}
            onClick={handleVerifySigninMpin}
            className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-45"
          >
            {loading ? 'Unlocking Vault...' : 'Sign In to Dashboard'}
          </button>
        </div>
      );
    }

    if (otpStage) {
      return (
        <div className="min-h-full flex flex-col justify-between px-6 py-6 bg-[var(--rupyo-shell)]">
          <div className="space-y-6">
            {renderStepHeader(
              'Verify 6-Digit Code',
              `Enter the active 6-digit verification code for ${countryCode} ${mobile}.`,
              'SCR-02'
            )}

            <div className="space-y-4">
              <div className="p-3 rounded-2xl neo-inset text-xs text-[var(--rupyo-muted)] leading-relaxed">
                Code expires in <strong className="text-[var(--rupyo-text)]">5 minutes</strong> · Max 5 attempts ·
                Previous codes are automatically invalidated.
              </div>

              {otpAuthMode === 'development' && devOtpHint && (
                <div className="p-3.5 rounded-2xl bg-[#FFB800]/10 border border-[#FFB800]/45 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold tracking-wider uppercase text-[#FFB800]">
                      Development-Only Verification Panel
                    </span>
                    <button
                      type="button"
                      onClick={() => setOtp(devOtpHint)}
                      className="text-xs font-semibold text-[var(--rupyo-accent)] hover:underline"
                    >
                      Use Code
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--rupyo-muted)]">Generated Server OTP:</span>
                    <span className="text-base font-mono-tabular font-bold tracking-[0.2em] text-[var(--rupyo-text)]">
                      {devOtpHint}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--rupyo-muted)]">
                    For development &amp; evaluation testing only. Hidden in production mode.
                  </p>
                </div>
              )}

              <PinInput length={6} value={otp} onChange={setOtp} label="6-digit OTP" />
              {errorMsg && <p className="text-xs text-[var(--rupyo-crimson)]">{errorMsg}</p>}

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-[var(--rupyo-muted)]">
                  {resendTimer > 0 ? `Resend available in ${resendTimer}s` : 'Need a fresh verification code?'}
                </span>
                <button
                  type="button"
                  disabled={resendTimer > 0 || loading}
                  onClick={handleSendOtp}
                  className="min-h-[44px] px-2 text-xs font-medium text-[var(--rupyo-accent)] disabled:opacity-40"
                >
                  Resend OTP
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={loading || otp.length !== 6}
            onClick={handleVerifyOtp}
            className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-45"
          >
            {loading ? 'Verifying Code...' : 'Verify & Continue'}
          </button>
        </div>
      );
    }

    return (
      <div className="min-h-full flex flex-col justify-between px-6 py-6 bg-[var(--rupyo-shell)]">
        <div className="space-y-6">
          {renderStepHeader(
            authMode === 'signin' ? 'Sign In with Mobile' : 'Register Mobile Number',
            'Your mobile number links your credit profile and UPI handle.',
            'SCR-02'
          )}

          <div className="space-y-3">
            <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="mobile-input">
              Mobile Number
            </label>
            <div className="flex gap-2.5">
              <select
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                aria-label="Country code"
                className="min-h-[50px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm font-mono-tabular text-[var(--rupyo-text)] focus:outline-none focus:border-[var(--rupyo-accent)]"
              >
                <option value="+91">+91</option>
                <option value="+1">+1</option>
                <option value="+44">+44</option>
              </select>
              <input
                id="mobile-input"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={mobile}
                onChange={(e) => {
                  setMobile(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setErrorMsg('');
                }}
                placeholder="9820451930"
                className="flex-1 min-h-[50px] px-4 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-base font-mono-tabular text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none focus:border-[var(--rupyo-accent)]"
              />
            </div>
            {errorMsg && <p className="text-xs text-[var(--rupyo-crimson)]">{errorMsg}</p>}
          </div>

          <div className="p-4 rounded-2xl neo-inset space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--rupyo-text)]">
              <ShieldCheck className="w-4 h-4 text-[var(--rupyo-accent)]" />
              <span>Backend OTP Verification Security</span>
            </div>
            <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
              Generates a random single-use 6-digit verification code stored as a cryptographic hash on the server (5-minute validity, 60-second resend cooldown, max 5 attempts).
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading || mobile.length !== 10}
          onClick={handleSendOtp}
          className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-45"
        >
          {loading ? 'Generating Verification Code...' : 'Continue'}
        </button>
      </div>
    );
  }

  // SCR-03B: User Information Collection
  if (step === 'SCR-03B') {
    return (
      <div className="min-h-full flex flex-col justify-between px-6 py-6 bg-[var(--rupyo-shell)]">
        <div className="space-y-6">
          {renderStepHeader(
            'Tell Us About You',
            'Use your legal name matching PAN and bank records for accurate bureau lookup.',
            'SCR-03'
          )}

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="fullname-input">
                Full Name (As per PAN)
              </label>
              <input
                id="fullname-input"
                type="text"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="Aarav Kulkarni"
                className="w-full min-h-[50px] px-4 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] focus:outline-none focus:border-[var(--rupyo-accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="email-input">
                Primary Email Address
              </label>
              <input
                id="email-input"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="aarav.kulkarni@example.in"
                className="w-full min-h-[50px] px-4 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] focus:outline-none focus:border-[var(--rupyo-accent)]"
              />
            </div>
            {errorMsg && <p className="text-xs text-[var(--rupyo-crimson)]">{errorMsg}</p>}
          </div>
        </div>

        <button
          type="button"
          onClick={handleUserInfoSubmit}
          className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm"
        >
          Verify Eligibility
        </button>
      </div>
    );
  }

  // SCR-04: Security Setup
  if (step === 'SCR-04') {
    return (
      <div className="min-h-full flex flex-col justify-between px-6 py-6 bg-[var(--rupyo-shell)]">
        <div className="space-y-6">
          {renderStepHeader(
            'Secure Your Vault',
            'Set a 4-digit MPIN (scrypt-hashed on our server) to authorize UPI and bill payments.',
            'SCR-03B'
          )}

          <div className="space-y-4">
            <span className="text-xs font-medium text-[var(--rupyo-muted)] block">Create 4-Digit MPIN</span>
            <PinInput length={4} value={newMpin} onChange={setNewMpin} masked label="New MPIN" />

            <div className="pt-2 space-y-2">
              <span className="block text-xs font-medium text-[var(--rupyo-muted)]">Confirm 4-Digit MPIN</span>
              <PinInput length={4} value={confirmMpin} onChange={setConfirmMpin} masked label="Confirm MPIN" />
            </div>

            <div className="p-4 rounded-2xl neo-card flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center">
                  <Fingerprint className="w-5 h-5 text-[var(--rupyo-accent)]" />
                </div>
                <div>
                  <p className="text-sm font-medium text-[var(--rupyo-text)]">Device Biometric (WebAuthn)</p>
                  <p className="text-xs text-[var(--rupyo-muted)]">
                    {biometricSupported
                      ? 'Hardware Touch ID / Face ID / Windows Hello supported'
                      : 'Not available in this browser — MPIN fallback active'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                disabled={!biometricSupported}
                aria-checked={biometricEnabled}
                aria-label="Toggle device biometric access"
                onClick={() => setBiometricEnabled((v) => !v)}
                className={`min-w-[52px] min-h-[32px] p-1 rounded-full transition-colors flex items-center disabled:opacity-40 ${
                  biometricEnabled ? 'bg-[#00E54F] justify-end' : 'bg-[var(--rupyo-border)] justify-start'
                }`}
              >
                <span className="w-6 h-6 rounded-full bg-white shadow" />
              </button>
            </div>

            {errorMsg && <p className="text-xs text-[var(--rupyo-crimson)]">{errorMsg}</p>}
          </div>
        </div>

        <button
          type="button"
          onClick={handleSecuritySave}
          className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm"
        >
          Save Security PIN
        </button>
      </div>
    );
  }

  // SCR-05: Bureau Check & KYC Verification
  if (step === 'SCR-05') {
    const score = inquiryResult?.score ?? 785;
    const progress = Math.min(1, Math.max(0, (score - 300) / 600));
    const circumference = 2 * Math.PI * 52;

    return (
      <div className="min-h-full flex flex-col justify-between px-6 py-6 bg-[var(--rupyo-shell)]">
        <div className="space-y-5">
          {renderStepHeader(
            '750+ Credit Score Check',
            'PAN is encrypted at rest using AES-256-GCM before running a soft credit lookup.',
            'SCR-04'
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="pan-input">
                10-Character PAN
              </label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setPan('ABCPK4821M');
                    setForceLowScore(false);
                    setErrorMsg('');
                  }}
                  className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[32px]"
                >
                  785 Sample PAN
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPan('WAITL0712X');
                    setForceLowScore(true);
                    setErrorMsg('');
                  }}
                  className="text-xs font-medium text-[var(--rupyo-amber)] hover:underline min-h-[32px]"
                >
                  712 Builder PAN
                </button>
              </div>
            </div>

            <input
              id="pan-input"
              type="text"
              maxLength={10}
              value={pan}
              onChange={(e) => {
                setPan(e.target.value.toUpperCase());
                setForceLowScore(false);
                setErrorMsg('');
              }}
              placeholder="ABCPK4821M"
              className="w-full min-h-[50px] px-4 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-base font-mono-tabular uppercase tracking-wider text-[var(--rupyo-text)] focus:outline-none focus:border-[var(--rupyo-accent)]"
            />
          </div>

          <label className="flex items-start gap-3 p-3.5 rounded-2xl neo-inset cursor-pointer">
            <input
              type="checkbox"
              checked={bureauConsent}
              onChange={(e) => setBureauConsent(e.target.checked)}
              className="mt-0.5 w-5 h-5 accent-[#00E54F] shrink-0"
            />
            <span className="text-xs text-[var(--rupyo-text-secondary)] leading-relaxed">
              I authorize RUPYO to perform a soft credit inquiry per RBI &amp; DPDP guidelines. Soft inquiries do not affect your credit score.
            </span>
          </label>

          {loading && (
            <div className="p-5 rounded-2xl neo-card space-y-3 text-center">
              <SkeletonBlock className="h-28 w-28 rounded-full mx-auto" />
              <p className="text-xs text-[var(--rupyo-muted)]">Verifying score eligibility...</p>
            </div>
          )}

          {inquiryResult && !loading && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="p-5 rounded-2xl neo-card flex flex-col items-center text-center space-y-3"
            >
              <div className="relative w-32 h-32 flex items-center justify-center">
                <svg className="w-32 h-32 -rotate-90" viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r="52" fill="none" stroke="var(--rupyo-border)" strokeWidth="8" />
                  <motion.circle
                    cx="60"
                    cy="60"
                    r="52"
                    fill="none"
                    stroke={inquiryResult.approved ? '#00E54F' : '#FFB800'}
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    initial={{ strokeDashoffset: circumference }}
                    animate={{ strokeDashoffset: circumference * (1 - progress) }}
                    transition={{ duration: 0.75 }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-bold font-mono-tabular text-[var(--rupyo-text)]">
                    {inquiryResult.score}
                  </span>
                  <span className="text-xs text-[var(--rupyo-muted)]">CIBIL</span>
                </div>
              </div>
              <p
                className={`text-sm font-semibold ${
                  inquiryResult.approved ? 'text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-amber)]'
                }`}
              >
                {inquiryResult.approved ? 'Access Granted · 750+ Verified' : 'Credit Builder Track Recommended'}
              </p>
              <p className="text-xs text-[var(--rupyo-muted)]">{inquiryResult.reason}</p>
            </motion.div>
          )}

          {errorMsg && <p className="text-xs text-[var(--rupyo-crimson)]">{errorMsg}</p>}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => handleBureauCheck()}
          className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-50"
        >
          {loading ? 'Checking Eligibility...' : 'Check Credit Eligibility'}
        </button>
      </div>
    );
  }

  // SCR-05-WAITLIST -> Upgraded into Interactive Credit Builder Programme
  if (step === 'SCR-05-WAITLIST') {
    return (
      <div className="min-h-full flex flex-col justify-between px-6 py-8 bg-[var(--rupyo-shell)]">
        <div className="space-y-5 my-auto">
          <div className="w-16 h-16 rounded-2xl bg-[#FFB800]/15 border border-[#FFB800]/40 flex items-center justify-center">
            <TrendingUp className="w-8 h-8 text-[var(--rupyo-amber)]" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--rupyo-amber)]">RUPYO Credit Builder Programme</p>
            <h2 className="text-2xl font-bold text-[var(--rupyo-text)]">Bridge the 38-Point Gap to 750+</h2>
            <p className="text-sm text-[var(--rupyo-muted)] leading-relaxed">
              Your verified soft inquiry score is{' '}
              <span className="font-mono-tabular text-[var(--rupyo-text)] font-semibold">712</span>. Join RUPYO&apos;s guided Credit Builder Programme to track dues coverage, utilization goals, and monthly progress toward 750+.
            </p>
          </div>

          <div className="neo-card rounded-2xl p-4 space-y-2.5 text-xs">
            <p className="font-semibold text-[var(--rupyo-text)]">Your Guided Action Plan (Educational)</p>
            <ul className="space-y-1.5 text-[var(--rupyo-muted)]">
              <li>• Keep revolving credit card utilization below 30% before statement close.</li>
              <li>• Maintain 100% on-time bill &amp; EMI settlements with RUPYO reminders.</li>
              <li>• Avoid unverified hard credit inquiries for the next 90 days.</li>
            </ul>
          </div>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => finalizeRegistration(true)}
            className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-50"
          >
            {loading ? 'Activating Builder Track...' : 'Enter Credit Builder Programme'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPan('ABCPK4821M');
              setForceLowScore(false);
              setInquiryResult(null);
              setOnboardingStep('SCR-05');
            }}
            className="w-full min-h-[48px] rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm font-medium text-[var(--rupyo-text)]"
          >
            Re-check with 785 Sample PAN
          </button>
        </div>
      </div>
    );
  }

  // SCR-05B: Granular Permissions Request
  if (step === 'SCR-05B') {
    const permissions = [
      {
        key: 'pushNotifications' as const,
        icon: Bell,
        title: 'Push Bill Reminders',
        desc: 'Receive Tier 1 alerts before card & EMI deadlines to prevent late fees.',
      },
      {
        key: 'smsParsing' as const,
        icon: MessageSquareText,
        title: 'Statement & Fee Audit',
        desc: 'Powers Ryo AI Shield to flag hidden charges and subscription price hikes.',
      },
      {
        key: 'cameraAccess' as const,
        icon: Camera,
        title: 'Camera for UPI QR',
        desc: 'Scan merchant BharatQR & UPI codes directly from the Pay tab.',
      },
    ];

    return (
      <div className="min-h-full flex flex-col justify-between px-6 py-6 bg-[var(--rupyo-shell)]">
        <div className="space-y-5">
          {renderStepHeader(
            'Granular Permissions',
            'Control every data permission per DPDP Act guidelines. Revoke anytime in Profile.',
            'SCR-05'
          )}

          <div className="space-y-3">
            {permissions.map((perm) => {
              const Icon = perm.icon;
              const enabled = state.consentPreferences[perm.key];
              return (
                <div key={perm.key} className="neo-card rounded-2xl p-4 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5 text-[var(--rupyo-accent)]" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[var(--rupyo-text)]">{perm.title}</p>
                      <p className="text-xs text-[var(--rupyo-muted)] mt-0.5 leading-relaxed">{perm.desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`Toggle ${perm.title}`}
                    onClick={() => toggleConsent(perm.key)}
                    className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center shrink-0 ${
                      enabled ? 'bg-[#00E54F] justify-end' : 'bg-[var(--rupyo-border)] justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5 pt-4">
          <button
            type="button"
            disabled={loading}
            onClick={() => finalizeRegistration(false)}
            className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{loading ? 'Creating Encrypted Vault...' : 'Activate RUPYO Vault'}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => finalizeRegistration(false)}
            className="w-full min-h-[48px] rounded-xl text-xs font-medium text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]"
          >
            Skip Optional Permissions &amp; Enter
          </button>
        </div>
      </div>
    );
  }

  // Fallback
  return (
    <div className="min-h-full flex flex-col items-center justify-center px-6 py-8 bg-[var(--rupyo-shell)] text-center space-y-4">
      <ShieldAlert className="w-10 h-10 text-[var(--rupyo-accent)]" />
      <p className="text-sm text-[var(--rupyo-text)]">Ready to sign in to RUPYO</p>
      <button
        type="button"
        onClick={() => setOnboardingStep('SCR-02')}
        className="min-h-[48px] px-6 rounded-xl neo-button-volt font-semibold text-sm"
      >
        Open Welcome Screen
      </button>
    </div>
  );
};
