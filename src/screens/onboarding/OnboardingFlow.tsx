import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  Camera,
  CheckCircle2,
  CreditCard,
  Fingerprint,
  Lock,
  MessageSquareText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AcademicDemoNotice } from '../../components/common/AcademicDemoNotice';
import { MpinFlowSheet } from '../../components/common/MpinFlowSheet';
import { PinInput } from '../../components/common/PinInput';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import { IntroHeroCard } from '../../components/onboarding/IntroHeroCard';
import { useApp } from '../../context/AppContext';
import { RUPYO_APP_ICON_URL } from '../../data/mockData';
import {
  DEMO_WAITLIST_SCORE,
  deriveDemoEligibleScore,
  deriveInternalMemberId,
} from '../../../shared/demoScore';
import { authService } from '../../services/authService';
import { bureauService } from '../../services/bureauService';
import { OnboardingStep } from '../../types';

const INTRO_AUTO_ADVANCE_MS = 4500;

const HERO_SLIDES = [
  {
    id: 'organise',
    title: 'Your finances. Beautifully organised.',
    body: 'Manage cards, bills and payments from one place.',
  },
  {
    id: 'control',
    title: 'Every payment, under control.',
    body: 'Track dues, manage bills and simplify everyday payments.',
  },
  {
    id: 'rewards',
    title: 'More from every financial decision.',
    body: 'Explore rewards, monitor your credit and build better habits.',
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
    openRoute,
    showToast,
  } = useApp();

  const step = state.authState.onboardingStep;
  const authMode = state.authState.authMode;
  const [forgotMpinOpen, setForgotMpinOpen] = useState(false);

  const prefersReducedMotion = useReducedMotion();
  const [slideIndex, setSlideIndex] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const swipeStartXRef = useRef<number | null>(null);
  const [countryCode, setCountryCode] = useState('+91');
  const [mobile, setMobile] = useState('');
  const [otpStage, setOtpStage] = useState(false);
  const [otpSessionId, setOtpSessionId] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [otpAuthMode, setOtpAuthMode] = useState<'development' | 'external_adapter'>('development');
  const [otp, setOtp] = useState('');
  const [resendTimer, setResendTimer] = useState(0);
  const [cooldownMobile, setCooldownMobile] = useState('');
  const [signinMpinStage, setSigninMpinStage] = useState(false);
  const [signinMpin, setSigninMpin] = useState('');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');

  const [newMpin, setNewMpin] = useState('');
  const [confirmMpin, setConfirmMpin] = useState('');
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);

  const [pan, setPan] = useState('');
  const [bureauConsent, setBureauConsent] = useState(true);
  const [forceLowScore, setForceLowScore] = useState(false);
  const [inquiryResult, setInquiryResult] = useState<{ approved: boolean; score: number; reason: string } | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [accountExistsConflict, setAccountExistsConflict] = useState(false);
  const [signupTicket, setSignupTicket] = useState('');
  const inFlightRef = useRef(false);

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
    if (step !== 'SCR-03') return;
    if (resendTimer <= 0) {
      if (cooldownMobile) setCooldownMobile('');
      return;
    }
    const interval = setInterval(() => {
      setResendTimer((t) => Math.max(0, t - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [step, resendTimer, cooldownMobile]);

  // Auto-advance introductory carousel every 4.5s (pauses on interaction or reduced motion)
  useEffect(() => {
    if (step !== 'SCR-02' || carouselPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % HERO_SLIDES.length);
    }, INTRO_AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [step, carouselPaused, prefersReducedMotion, slideIndex]);

  const isMobileValid = /^[6-9]\d{9}$/.test(mobile);
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const isSignupCooldownActive = authMode === 'signup' && resendTimer > 0 && mobile === cooldownMobile;

  const handleSendOtp = async () => {
    if (inFlightRef.current) return;
    if (!isMobileValid) {
      setErrorMsg('Enter a valid 10-digit Indian mobile number starting with 6–9.');
      return;
    }
    if (resendTimer > 0 && mobile === cooldownMobile) {
      setErrorMsg(`Please wait ${resendTimer}s before requesting a new OTP.`);
      return;
    }
    inFlightRef.current = true;
    setLoading(true);
    setErrorMsg('');
    setAccountExistsConflict(false);
    try {
      const purpose = authMode === 'signin' ? 'login' : 'signup';
      const res = await authService.sendOtp(mobile, purpose);
      if (!res.success || !res.otpSessionId) {
        if (res.resendAfterSeconds > 0) {
          setCooldownMobile(mobile);
          setResendTimer(res.resendAfterSeconds);
        }
        if (res.code === 'ACCOUNT_EXISTS') {
          setAccountExistsConflict(true);
          setErrorMsg('Account already exists. Please sign in.');
          return;
        }
        setErrorMsg(res.message);
        return;
      }
      setOtpSessionId(res.otpSessionId);
      setSignupTicket('');
      setDevOtpHint(res.devOtp || null);
      setOtpAuthMode(res.authMode);
      setOtp('');
      updateUserProfile({ mobile });
      setOtpStage(true);
      setCooldownMobile(mobile);
      setResendTimer(res.resendAfterSeconds || 60);
      showToast(
        res.authMode === 'development'
          ? 'Development verification OTP generated (valid for 5 minutes)'
          : res.message,
        'emerald'
      );
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setErrorMsg('');
    try {
      const purpose = authMode === 'signin' ? 'login' : 'signup';
      const res = await authService.verifyOtp({
        otpSessionId,
        mobile,
        purpose,
        otp,
      });
      if (!res.verified) {
        setErrorMsg(res.message);
        return;
      }

      if (authMode === 'signin') {
        if (!res.accountExists) {
          setAuthMode('signup');
          setOtpStage(false);
          setSigninMpinStage(false);
          setOtp('');
          setOtpSessionId('');
          setDevOtpHint(null);
          setSignupTicket('');
          setCooldownMobile(mobile);
          setErrorMsg('No account found for this number. Please request a signup OTP to create an account.');
          return;
        }
        setSigninMpinStage(true);
      } else {
        if (!res.signupTicket) {
          setErrorMsg('Verification ticket could not be issued. Please request a fresh OTP.');
          return;
        }
        setSignupTicket(res.signupTicket);
        setOnboardingStep('SCR-03B');
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleVerifySigninMpin = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await authService.loginWithMpin(mobile, signinMpin);
      applyAuthenticatedSession(res.token, res.state);
      showToast(`Welcome back, ${res.state.userProfile.fullName.split(' ')[0]}`, 'emerald');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Incorrect MPIN.');
    } finally {
      inFlightRef.current = false;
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
      setErrorMsg('MPINs do not match. Please try again.');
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
    const res = await bureauService.performSoftInquiry(targetPan, useLow, mobile);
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

  const finalizeRegistration = async (lowScoreMode = false, openBuilderAfter = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setErrorMsg('');
    try {
      if (!/^\d{4}$/.test(newMpin) || newMpin !== confirmMpin) {
        setErrorMsg('Please set and confirm a valid 4-digit MPIN.');
        return;
      }
      const normalizedPan = pan.trim().toUpperCase();
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalizedPan)) {
        setErrorMsg('Enter a valid 10-character PAN.');
        return;
      }
      if (!signupTicket) {
        setErrorMsg('Please verify your mobile number via OTP again before completing registration.');
        return;
      }

      const res = await authService.completeSignup({
        mobile,
        fullName: fullName.trim(),
        email: email.trim(),
        pan: normalizedPan,
        mpin: newMpin,
        confirmMpin,
        biometricEnabled,
        forceLowScore: lowScoreMode || forceLowScore,
        signupTicket,
      });
      setSignupTicket('');
      applyAuthenticatedSession(res.token, res.state);
      if (openBuilderAfter) {
        openRoute({ view: 'credit-builder' }, 'home');
      }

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
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  // SCR-01: Splash Screen
  const transitionEase = [0.16, 1, 0.3, 1] as const;

  if (step === 'SCR-01') {
    return (
      <AnimatePresence mode="wait">
        <motion.div
          key="scr-01"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.35, ease: transitionEase }}
          className="min-h-full flex flex-col items-center justify-between px-6 py-12 bg-[var(--rupyo-shell)] text-center"
        >
          <div />
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.45, ease: transitionEase }}
            className="flex flex-col items-center"
          >
            <div className="relative w-28 h-28 rounded-[26px] overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.45)] bg-black">
              <img src={RUPYO_APP_ICON_URL} alt="RUPYO App Icon" className="w-full h-full object-cover" />
            </div>
            <h1 className="mt-6 font-editorial text-[34px] tracking-[0.2em] text-[var(--rupyo-text)]">RUPYO</h1>
            <p className="mt-2 text-xs text-[var(--rupyo-muted)] tracking-wide">
              Cards, Bills &amp; Personal Finance
            </p>
          </motion.div>

          <button
            type="button"
            onClick={() => setOnboardingStep('SCR-02')}
            className="min-h-[48px] px-6 rounded-xl text-xs font-medium text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] transition-colors"
          >
            Continue →
          </button>
        </motion.div>
      </AnimatePresence>
    );
  }

  // SCR-02: Redesigned Introductory Screen (Luxury Editorial Dark Canvas)
  if (step === 'SCR-02') {
    const activeSlide = HERO_SLIDES[slideIndex];

    const handleSwipeStart = (e: React.PointerEvent<HTMLDivElement>) => {
      swipeStartXRef.current = e.clientX;
      setCarouselPaused(true);
    };

    const handleSwipeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
      const startX = swipeStartXRef.current;
      swipeStartXRef.current = null;
      if (startX !== null) {
        const deltaX = e.clientX - startX;
        if (Math.abs(deltaX) > 40) {
          if (deltaX < 0) {
            setSlideIndex((prev) => (prev + 1) % HERO_SLIDES.length);
          } else {
            setSlideIndex((prev) => (prev - 1 + HERO_SLIDES.length) % HERO_SLIDES.length);
          }
        }
      }
      setCarouselPaused(false);
    };

    return (
      <AnimatePresence mode="wait">
        <motion.div
          key="scr-02"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.4, ease: transitionEase }}
          className="relative min-h-full w-full flex flex-col justify-between overflow-hidden px-5 sm:px-6 pt-6 pb-7 bg-[#0B0B0D] text-[#F5F3EF]"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 90% 45% at 50% 0%, rgba(214, 194, 138, 0.09) 0%, rgba(11, 11, 13, 0) 68%), radial-gradient(ellipse 75% 40% at 50% 100%, rgba(214, 194, 138, 0.05) 0%, rgba(11, 11, 13, 0) 70%)',
          }}
        >
          {/* 1. Prominent Brand Masthead */}
          <motion.header
            initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: transitionEase }}
            className="relative z-10 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-[13px] overflow-hidden border border-[#D6C28A]/40 bg-black shadow-[0_8px_22px_rgba(0,0,0,0.55),0_0_0_1px_rgba(214,194,138,0.12)_inset] shrink-0">
                <img
                  src={RUPYO_APP_ICON_URL}
                  alt="RUPYO"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex flex-col leading-none min-w-0">
                <span className="font-editorial text-[24px] tracking-[0.2em] champagne-gradient-text">
                  RUPYO
                </span>
                <span className="mt-1 text-[9.5px] font-medium uppercase tracking-[0.26em] text-[#D6C28A]/75">
                  Private Finance
                </span>
              </div>
            </div>
            <span
              className="h-px w-8 bg-gradient-to-l from-[#D6C28A]/55 to-transparent shrink-0"
              aria-hidden="true"
            />
          </motion.header>

          {/* 2. Connected Center Stage: Floating Metallic Card + Swipeable Carousel + Unified Overview */}
          <div className="relative z-10 my-auto py-5 sm:py-6 flex flex-col gap-5 sm:gap-6">
            {/* Floating Metallic Card Visual */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.6, delay: 0.08, ease: transitionEase }}
            >
              <IntroHeroCard activeSlideIndex={slideIndex} />
            </motion.div>

            {/* 3-Slide Editorial Carousel with Swipe & Animated Progress Tracks */}
            <div
              onPointerDown={handleSwipeStart}
              onPointerUp={handleSwipeEnd}
              onPointerCancel={() => {
                swipeStartXRef.current = null;
                setCarouselPaused(false);
              }}
              onMouseEnter={() => setCarouselPaused(true)}
              onMouseLeave={() => setCarouselPaused(false)}
              className="space-y-4 touch-pan-y cursor-grab active:cursor-grabbing"
              aria-roledescription="carousel"
              aria-label="RUPYO introduction"
            >
              <div className="min-h-[112px] sm:min-h-[118px] flex flex-col justify-start">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeSlide.id}
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
                    transition={{ duration: prefersReducedMotion ? 0.01 : 0.34, ease: transitionEase }}
                    className="space-y-2 text-center"
                  >
                    <h1 className="font-editorial text-[30px] sm:text-[32px] text-[#F5F3EF] leading-[1.12] tracking-[-0.01em] text-balance px-1">
                      {activeSlide.title}
                    </h1>
                    <p className="text-[13.5px] sm:text-[14px] text-[#9E9A92] leading-relaxed max-w-[320px] mx-auto">
                      {activeSlide.body}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Refined Animated Progress Indicators */}
              <div className="flex items-center justify-center gap-2" role="tablist" aria-label="Intro slides">
                {HERO_SLIDES.map((s, idx) => {
                  const isActive = idx === slideIndex;
                  const isPast = idx < slideIndex;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Go to slide ${idx + 1}: ${s.title}`}
                      onClick={() => setSlideIndex(idx)}
                      className="py-2 flex items-center focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D6C28A] rounded"
                    >
                      <span
                        className={`relative block h-[2.5px] rounded-full overflow-hidden transition-[width] duration-300 ease-out ${
                          isActive ? 'w-10 bg-white/15' : 'w-4 bg-white/15'
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            key={`progress-${slideIndex}-${carouselPaused ? 'paused' : 'run'}`}
                            initial={{ scaleX: carouselPaused || prefersReducedMotion ? 1 : 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{
                              duration: carouselPaused || prefersReducedMotion ? 0 : INTRO_AUTO_ADVANCE_MS / 1000,
                              ease: 'linear',
                            }}
                            className="absolute inset-0 origin-left rounded-full bg-gradient-to-r from-[#E6D6A6] to-[#C8B276]"
                          />
                        )}
                        {!isActive && isPast && (
                          <span className="absolute inset-0 rounded-full bg-[#D6C28A]/45" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Redesigned Minimal Financial Overview Card */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.16, ease: transitionEase }}
              className="rounded-2xl border border-white/[0.08] bg-[#141417]/88 px-3 py-3.5 backdrop-blur-sm"
            >
              <div className="grid grid-cols-3 divide-x divide-white/[0.07]">
                <div className="flex flex-col items-center gap-1.5 px-2">
                  <CreditCard className="w-[17px] h-[17px] text-[#D6C28A]" strokeWidth={1.6} />
                  <span className="text-[12px] font-medium text-[#F5F3EF] tracking-[0.01em]">Cards</span>
                </div>
                <div className="flex flex-col items-center gap-1.5 px-2">
                  <ArrowLeftRight className="w-[17px] h-[17px] text-[#D6C28A]" strokeWidth={1.6} />
                  <span className="text-[12px] font-medium text-[#F5F3EF] tracking-[0.01em]">Payments</span>
                </div>
                <div className="flex flex-col items-center gap-1.5 px-2">
                  <Sparkles className="w-[17px] h-[17px] text-[#D6C28A]" strokeWidth={1.6} />
                  <span className="text-[12px] font-medium text-[#F5F3EF] tracking-[0.01em]">Rewards</span>
                </div>
              </div>
            </motion.div>
          </div>

          {/* 3. Primary Actions & Understated Secondary Navigation */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.22, ease: transitionEase }}
            className="relative z-10 space-y-2.5"
          >
            <motion.button
              whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
              transition={{ duration: 0.14 }}
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setMobile('');
                setFullName('');
                setEmail('');
                setPan('');
                setOtp('');
                setOtpStage(false);
                setSigninMpinStage(false);
                setErrorMsg('');
                setOnboardingStep('SCR-03');
              }}
              className="w-full min-h-[50px] rounded-[13px] font-semibold text-[14.5px] tracking-[0.01em] text-[#14120D] flex items-center justify-center transition-[filter,transform] duration-150 hover:brightness-105 active:brightness-95 shadow-[0_8px_24px_rgba(214,194,138,0.16),0_1px_0_rgba(255,250,235,0.4)_inset]"
              style={{
                background: 'linear-gradient(135deg, #E8D8A8 0%, #D6C28A 55%, #C3AB6B 100%)',
              }}
            >
              Become a Member
            </motion.button>

            <motion.button
              whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
              transition={{ duration: 0.14 }}
              type="button"
              onClick={() => {
                setAuthMode('signin');
                setMobile('');
                setOtp('');
                setOtpStage(false);
                setSigninMpinStage(false);
                setErrorMsg('');
                setOnboardingStep('SCR-03');
              }}
              className="w-full min-h-[50px] rounded-[13px] font-medium text-[14.5px] tracking-[0.01em] text-[#F5F3EF] bg-white/[0.02] border border-white/[0.15] hover:bg-white/[0.06] hover:border-white/[0.24] flex items-center justify-center transition-colors duration-150"
            >
              Sign In
            </motion.button>

            <div className="pt-2 flex items-center justify-center gap-6 text-[12px]">
              <button
                type="button"
                disabled={loading}
                onClick={async () => {
                  setLoading(true);
                  try {
                    const res = await authService.quickAccessMember('9820451930');
                    applyAuthenticatedSession(res.token, res.state);
                    showToast('Signed in to Demo Vault', 'emerald');
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Unable to sign in', 'crimson');
                  } finally {
                    setLoading(false);
                  }
                }}
                className="min-h-[38px] px-1 inline-flex items-center gap-1.5 text-[#9A958C] hover:text-[#E5DEC9] transition-colors disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#D6C28A]/75" strokeWidth={1.65} />
                <span>Demo Vault</span>
              </button>
              <span className="h-3 w-px bg-white/[0.12]" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setMobile('');
                  setFullName('');
                  setEmail('');
                  setPan('');
                  setForceLowScore(true);
                  setOnboardingStep('SCR-03');
                }}
                className="min-h-[38px] px-1 inline-flex items-center gap-1.5 text-[#9A958C] hover:text-[#E5DEC9] transition-colors"
              >
                <TrendingUp className="w-3.5 h-3.5 text-[#D6C28A]/75" strokeWidth={1.65} />
                <span>Credit Builder</span>
              </button>
            </div>
            <AcademicDemoNotice compact className="mt-2 border-[#D6C28A]/25 bg-[#D6C28A]/[0.07] text-[#C8C3B9]" />
          </motion.div>
        </motion.div>
      </AnimatePresence>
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
        <h2 className="font-editorial text-[28px] leading-[1.12] text-[var(--rupyo-text)]">{title}</h2>
        <p className="text-sm text-[var(--rupyo-muted)] mt-1.5">{subtitle}</p>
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
              <button
                type="button"
                onClick={() => setForgotMpinOpen(true)}
                className="min-h-[36px] text-xs font-medium text-[var(--rupyo-accent)] hover:underline"
              >
                Forgot MPIN?
              </button>
            </div>

            {biometricSupported && (
              <button
                type="button"
                disabled={loading}
                onClick={handleWebAuthnSignin}
                className="w-full min-h-[48px] rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-[var(--rupyo-text)] text-sm font-medium flex items-center justify-center gap-2"
              >
                <Fingerprint className="w-4 h-4 text-[var(--rupyo-accent)]" />
                <span>Biometric Login</span>
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={loading || signinMpin.length !== 4}
            onClick={handleVerifySigninMpin}
            className="w-full min-h-[50px] rounded-xl btn-primary font-semibold text-sm disabled:opacity-45"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>

          <MpinFlowSheet
            open={forgotMpinOpen}
            onClose={() => setForgotMpinOpen(false)}
            initialMode="forgot"
            mobileOverride={mobile}
            unauthenticated
            onResetSuccess={(token, nextState) => {
              if (token) {
                applyAuthenticatedSession(token, nextState);
              }
            }}
          />
        </div>
      );
    }

    if (otpStage) {
      const maskedDisplay = `${countryCode} ${mobile.slice(0, 2)}•••• ${mobile.slice(-3)}`;
      return (
        <motion.div
          key="scr-03-otp"
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.28, ease: transitionEase }}
          className="min-h-full flex flex-col justify-between gap-8 px-6 py-6 bg-[var(--rupyo-shell)]"
        >
          <div className="space-y-8">
            {renderStepHeader(
              'Verify OTP',
              `Enter the 6-digit code generated for ${maskedDisplay}.`,
              'SCR-02'
            )}

            <div className="space-y-6">
              <PinInput length={6} value={otp} onChange={setOtp} label="6-digit OTP" />
              {errorMsg && <p className="text-xs text-[var(--rupyo-crimson)]">{errorMsg}</p>}

              <div className="flex items-center justify-between text-xs text-[var(--rupyo-muted)] pt-1">
                <span>
                  {resendTimer > 0 ? `Resend in ${resendTimer}s · Expires in 5 min` : 'Code expires in 5 minutes'}
                </span>
                <button
                  type="button"
                  disabled={resendTimer > 0 || loading}
                  onClick={handleSendOtp}
                  className="min-h-[40px] px-2 text-xs font-semibold text-[var(--rupyo-accent)] disabled:opacity-40"
                >
                  Resend OTP
                </button>
              </div>

              {otpAuthMode === 'development' && devOtpHint && (
                <div className="px-3.5 py-3 rounded-[12px] bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/30 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-[var(--rupyo-amber)]">
                      Verification code (preview)
                    </p>
                    <p className="text-sm font-semibold tabular-nums tracking-[0.16em] text-[var(--rupyo-text)] mt-0.5">
                      {devOtpHint}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOtp(devOtpHint)}
                    className="min-h-[36px] px-3 rounded-lg bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-semibold text-[var(--rupyo-text)] shrink-0"
                  >
                    Fill
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="pt-4">
            <button
              type="button"
              disabled={loading || otp.length !== 6}
              onClick={handleVerifyOtp}
              className="w-full btn-primary disabled:opacity-45"
            >
              {loading ? 'Verifying...' : 'Verify & Continue'}
            </button>
          </div>
        </motion.div>
      );
    }

    return (
      <motion.div
        key="scr-03-mobile"
        initial={{ opacity: 0, x: 14 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -12 }}
        transition={{ duration: 0.28, ease: transitionEase }}
        className="min-h-full flex flex-col justify-between gap-8 px-6 py-6 bg-[var(--rupyo-shell)]"
      >
        <div className="space-y-8">
          {renderStepHeader(
            authMode === 'signin' ? 'Sign in' : 'Create your account',
            'Enter your mobile number to continue.',
            'SCR-02'
          )}

          <div className="space-y-3 pt-1">
            <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="mobile-input">
              Mobile Number
            </label>
            <div className="flex items-center gap-2.5 w-full min-w-0">
              <select
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                aria-label="Country code"
                className="rupyo-input w-[78px] shrink-0 tabular-nums px-2.5 text-sm font-medium"
              >
                <option value="+91">+91</option>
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
                  setAccountExistsConflict(false);
                }}
                placeholder="Enter 10-digit mobile"
                className="rupyo-input flex-1 min-w-0 text-base tabular-nums"
              />
            </div>
            {errorMsg && (
              <div className="space-y-2 pt-1">
                <p role="alert" className="text-xs text-[var(--rupyo-crimson)]">
                  {errorMsg}
                </p>
                {accountExistsConflict && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signin');
                      setAccountExistsConflict(false);
                      setErrorMsg('');
                      setOtpStage(false);
                      setSigninMpinStage(false);
                    }}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-accent)]/50 text-xs font-semibold text-[var(--rupyo-accent)] hover:bg-[var(--rupyo-surface-hover)] transition-colors"
                  >
                    Switch to Sign In
                  </button>
                )}
              </div>
            )}
            {isSignupCooldownActive && (
              <p className="text-xs text-[var(--rupyo-muted)] tabular-nums">
                You can request a signup OTP in {resendTimer}s.
              </p>
            )}
            <AcademicDemoNotice compact className="mt-3" />
          </div>
        </div>

        <div className="pt-4">
          <button
            type="button"
            disabled={loading || mobile.length !== 10 || isSignupCooldownActive}
            onClick={handleSendOtp}
            className="w-full btn-primary disabled:opacity-45"
          >
            {loading
              ? 'Sending code...'
              : isSignupCooldownActive
              ? `Wait ${resendTimer}s`
              : 'Continue'}
          </button>
        </div>
      </motion.div>
    );
  }

  // SCR-03B: User Information Collection
  if (step === 'SCR-03B') {
    return (
      <div className="min-h-full flex flex-col justify-between gap-5 px-6 py-6 bg-[var(--rupyo-shell)]">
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
                placeholder="Enter your full name"
                className="w-full min-h-[50px] px-4 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] focus:outline-none focus:border-[var(--rupyo-accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="email-input">
                Email Address
              </label>
              <input
                id="email-input"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="Enter your email address"
                className="w-full min-h-[50px] px-4 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] focus:outline-none focus:border-[var(--rupyo-accent)]"
              />
            </div>
            {errorMsg && <p className="text-xs text-[var(--rupyo-crimson)]">{errorMsg}</p>}
            <AcademicDemoNotice compact />
          </div>
        </div>

        <button
          type="button"
          onClick={handleUserInfoSubmit}
          className="w-full mt-5 min-h-[50px] rounded-xl btn-primary font-semibold text-sm"
        >
          Verify Eligibility
        </button>
      </div>
    );
  }

  // SCR-04: Security Setup
  if (step === 'SCR-04') {
    const isMpinMatch =
      newMpin.length === 4 && confirmMpin.length === 4 && newMpin === confirmMpin;
    const showMismatchError = errorMsg === 'MPINs do not match. Please try again.';

    return (
      <div className="min-h-full flex flex-col justify-between gap-5 px-6 py-6 bg-[var(--rupyo-shell)]">
        <div className="space-y-6">
          {renderStepHeader(
            'Set your MPIN',
            'Choose a 4-digit PIN to authorize payments.',
            'SCR-03B'
          )}

          <div className="space-y-5">
            <div className="space-y-2.5">
              <span className="text-xs font-medium text-[var(--rupyo-muted)] block">
                Step 1 · Create 4-Digit MPIN
              </span>
              <PinInput
                length={4}
                value={newMpin}
                onChange={(next) => {
                  setNewMpin(next);
                  if (next.length < 4) {
                    if (confirmMpin) setConfirmMpin('');
                    setErrorMsg('');
                  } else if (confirmMpin.length === 4) {
                    setErrorMsg(
                      next !== confirmMpin ? 'MPINs do not match. Please try again.' : ''
                    );
                  } else {
                    setErrorMsg('');
                  }
                }}
                masked
                label="Create 4-digit MPIN"
              />
            </div>

            <div className="space-y-2.5">
              <span className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Step 2 · Confirm 4-Digit MPIN
              </span>
              <PinInput
                length={4}
                value={confirmMpin}
                disabled={newMpin.length !== 4}
                onChange={(next) => {
                  setConfirmMpin(next);
                  if (next.length === 4) {
                    setErrorMsg(
                      next !== newMpin ? 'MPINs do not match. Please try again.' : ''
                    );
                  } else {
                    setErrorMsg('');
                  }
                }}
                masked
                label="Confirm 4-digit MPIN"
              />

              {/* Reserved inline feedback slot immediately beneath confirmation inputs to prevent layout shift */}
              <div className="min-h-[20px] pt-0.5 text-left" aria-live="polite">
                {errorMsg ? (
                  <p
                    role="alert"
                    className="flex items-start gap-1.5 text-xs font-medium text-[var(--rupyo-crimson)] leading-snug break-words"
                  >
                    {showMismatchError && (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-[1px]" aria-hidden="true" />
                    )}
                    <span className="min-w-0">{errorMsg}</span>
                  </p>
                ) : newMpin.length !== 4 ? (
                  <p className="text-[11px] text-[var(--rupyo-muted)] leading-snug">
                    Enter all 4 digits above to enable confirmation.
                  </p>
                ) : null}
              </div>
            </div>

            <div className="p-4 rounded-2xl neo-card flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center shrink-0">
                  <Fingerprint className="w-5 h-5 text-[var(--rupyo-accent)]" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--rupyo-text)]">Biometric Login</p>
                  <p className="text-xs text-[var(--rupyo-muted)]">
                    {biometricSupported
                      ? 'Use Touch ID, Face ID, or device unlock'
                      : 'Unavailable in this browser — use MPIN'}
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
                className={`min-w-[52px] min-h-[32px] p-1 rounded-full transition-colors flex items-center shrink-0 disabled:opacity-40 ${
                  biometricEnabled ? 'bg-[var(--rupyo-success)] justify-end' : 'bg-[var(--rupyo-border-strong)] justify-start'
                }`}
              >
                <span className="w-6 h-6 rounded-full bg-white shadow" />
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={!isMpinMatch}
          onClick={handleSecuritySave}
          className="w-full mt-2 min-h-[50px] rounded-xl btn-primary font-semibold text-sm disabled:opacity-45 transition-opacity"
        >
          Save Security PIN
        </button>
      </div>
    );
  }

  // SCR-05: Bureau Check & KYC Verification
  if (step === 'SCR-05') {
    const score = inquiryResult?.score ?? deriveDemoEligibleScore(deriveInternalMemberId(mobile));
    const progress = Math.min(1, Math.max(0, (score - 300) / 600));
    const circumference = 2 * Math.PI * 52;

    return (
      <div className="min-h-full flex flex-col justify-between px-6 py-6 bg-[var(--rupyo-shell)]">
        <div className="space-y-5">
          {renderStepHeader(
            'Check your credit score',
            'We run a soft inquiry that does not affect your score.',
            'SCR-04'
          )}

          <AcademicDemoNotice compact />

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
                  Sample PAN (750+)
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
                  {DEMO_WAITLIST_SCORE} Builder PAN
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
              className="mt-0.5 w-5 h-5 accent-[var(--rupyo-accent)] shrink-0"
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
                  <circle cx="60" cy="60" r="52" fill="none" stroke="var(--rupyo-border)" strokeWidth="5.5" />
                  <motion.circle
                    cx="60"
                    cy="60"
                    r="52"
                    fill="none"
                    stroke={inquiryResult.approved ? 'var(--rupyo-success)' : 'var(--rupyo-amber)'}
                    strokeWidth="5.5"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    initial={{ strokeDashoffset: circumference }}
                    animate={{ strokeDashoffset: circumference * (1 - progress) }}
                    transition={{ duration: 0.75 }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-semibold font-mono-tabular text-[var(--rupyo-text)]">
                    {inquiryResult.score}
                  </span>
                  <span className="rupyo-label mt-0.5">CIBIL</span>
                </div>
              </div>
              <p
                className={`text-sm font-semibold ${
                  inquiryResult.approved ? 'text-[var(--rupyo-success)]' : 'text-[var(--rupyo-amber)]'
                }`}
              >
                {inquiryResult.approved ? 'Access Granted · 750+ Demo Eligible' : 'Credit Builder Track Recommended'}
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
          className="w-full min-h-[50px] rounded-xl btn-primary font-semibold text-sm disabled:opacity-50"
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
          <div className="w-16 h-16 rounded-2xl bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/35 flex items-center justify-center">
            <TrendingUp className="w-8 h-8 text-[var(--rupyo-amber)]" />
          </div>

          <div className="space-y-2">
            <p className="rupyo-label text-[var(--rupyo-amber)]">RUPYO Credit Builder Programme</p>
            <h2 className="font-editorial text-[28px] leading-[1.12] text-[var(--rupyo-text)]">Bridge the 38-Point Gap to 750+</h2>
            <p className="text-sm text-[var(--rupyo-muted)] leading-relaxed">
              Your simulated educational demo score is{' '}
              <span className="font-mono-tabular text-[var(--rupyo-text)] font-semibold">{DEMO_WAITLIST_SCORE}</span>{' '}
              (not bureau-verified). Join RUPYO&apos;s guided Credit Builder Programme to track dues coverage, utilization goals, and monthly progress toward 750+.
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
            onClick={() => finalizeRegistration(true, true)}
            className="w-full min-h-[50px] rounded-xl btn-primary font-semibold text-sm disabled:opacity-50"
          >
            {loading ? 'Opening Credit Builder...' : 'Enter Credit Builder Programme'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPan('');
              setForceLowScore(false);
              setInquiryResult(null);
              setOnboardingStep('SCR-05');
            }}
            className="w-full min-h-[48px] rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm font-medium text-[var(--rupyo-text)]"
          >
            Re-check Eligibility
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
                      enabled ? 'bg-[var(--rupyo-success)] justify-end' : 'bg-[var(--rupyo-border-strong)] justify-start'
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
            className="w-full min-h-[50px] rounded-xl btn-primary font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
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
        className="min-h-[48px] px-6 rounded-xl btn-primary font-semibold text-sm"
      >
        Open Welcome Screen
      </button>
    </div>
  );
};
