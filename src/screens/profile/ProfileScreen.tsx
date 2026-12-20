import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  ChevronRight,
  Fingerprint,
  Globe,
  HelpCircle,
  KeyRound,
  LogOut,
  Mail,
  MessageSquareText,
  Moon,
  Pencil,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { PinInput } from '../../components/common/PinInput';
import { useApp } from '../../context/AppContext';
import { authService } from '../../services/authService';
import { maskEmailAddress, maskMobile, maskPan } from '../../utils/formatters';
import { t } from '../../utils/i18n';

export const ProfileScreen: React.FC = () => {
  const {
    state,
    openRoute,
    setThemeMode,
    setLanguage,
    toggleConsent,
    updateSecurityConfig,
    uploadAvatar,
    removeAvatar,
    revokeSession,
    signOut,
    resetDemoData,
    replaceServerState,
    showToast,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mpinModalOpen, setMpinModalOpen] = useState(false);
  const [nextMpin, setNextMpin] = useState('');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Email verification & edit state
  const [emailEditOpen, setEmailEditOpen] = useState(false);
  const [draftEmail, setDraftEmail] = useState('');
  const [emailEditError, setEmailEditError] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);

  const [emailVerifyOpen, setEmailVerifyOpen] = useState(false);
  const [emailOtpSessionId, setEmailOtpSessionId] = useState('');
  const [emailOtp, setEmailOtp] = useState('');
  const [emailDevOtp, setEmailDevOtp] = useState<string | null>(null);
  const [emailOtpMode, setEmailOtpMode] = useState<'development' | 'external_adapter'>('development');
  const [emailOtpMasked, setEmailOtpMasked] = useState('');
  const [emailOtpError, setEmailOtpError] = useState('');
  const [emailOtpBusy, setEmailOtpBusy] = useState(false);
  const [emailResendTimer, setEmailResendTimer] = useState(0);

  useEffect(() => {
    if (emailResendTimer <= 0) return;
    const id = window.setInterval(() => {
      setEmailResendTimer((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [emailResendTimer]);

  const emailStatus = state.userProfile.emailVerificationStatus || (state.userProfile.emailVerified ? 'Verified' : 'Unverified');

  const handleRequestEmailOtp = async () => {
    setEmailOtpBusy(true);
    setEmailOtpError('');
    const res = await authService.sendEmailOtp();
    setEmailOtpBusy(false);
    setEmailOtpMode(res.authMode);
    setEmailOtpMasked(res.maskedEmail || maskEmailAddress(state.userProfile.email));
    if (res.state) {
      replaceServerState(res.state);
    }
    if (!res.success) {
      if (res.resendAfterSeconds > 0) {
        setEmailResendTimer(res.resendAfterSeconds);
      }
      setEmailDevOtp(null);
      setEmailOtpError(res.message);
      setEmailVerifyOpen(true);
      return;
    }
    setEmailOtpSessionId(res.otpSessionId || '');
    setEmailDevOtp(res.devOtp || null);
    setEmailOtp('');
    setEmailResendTimer(res.resendAfterSeconds || 60);
    setEmailVerifyOpen(true);
    showToast('Email verification OTP generated (valid for 5 minutes)', 'emerald');
  };

  const handleVerifyEmailOtp = async () => {
    if (emailOtp.length !== 6) {
      setEmailOtpError('Enter all 6 numeric digits.');
      return;
    }
    setEmailOtpBusy(true);
    setEmailOtpError('');
    const res = await authService.verifyEmailOtp({ otpSessionId: emailOtpSessionId, otp: emailOtp });
    setEmailOtpBusy(false);
    if (!res.verified) {
      setEmailOtpError(res.message);
      return;
    }
    if (res.state) {
      replaceServerState(res.state);
    }
    setEmailVerifyOpen(false);
    setEmailOtp('');
    setEmailDevOtp(null);
    setEmailOtpSessionId('');
    showToast('Email address verified successfully', 'emerald');
  };

  const handleSaveEmail = async () => {
    const cleaned = draftEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setEmailEditError('Enter a valid email address.');
      return;
    }
    setEmailSaving(true);
    setEmailEditError('');
    try {
      const res = await authService.updateEmail(cleaned);
      replaceServerState(res.state);
      setEmailEditOpen(false);
      setEmailOtpSessionId('');
      setEmailDevOtp(null);
      setEmailOtp('');
      setEmailResendTimer(0);
      showToast(res.message, 'emerald');
    } catch (err) {
      setEmailEditError(err instanceof Error ? err.message : 'Unable to update email address.');
    } finally {
      setEmailSaving(false);
    }
  };

  const handleAvatarSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      showToast('Select a PNG, JPEG, or WebP photo.', 'amber');
      return;
    }
    if (file.size > 1_800_000) {
      showToast('Photo must be smaller than 1.8 MB.', 'amber');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        try {
          await uploadAvatar(reader.result);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Unable to upload photo', 'crimson');
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handleToggleBiometric = async () => {
    const nextEnabled = !state.authState.biometricEnabled;
    if (nextEnabled) {
      const reg = await authService.registerDeviceBiometric(state.userProfile.mobile, state.userProfile.fullName);
      if (reg.ok) {
        await updateSecurityConfig({ biometricEnabled: true });
        showToast('Device biometric enrolled securely', 'emerald');
      } else {
        showToast(reg.message, 'amber');
      }
      return;
    }
    await updateSecurityConfig({ biometricEnabled: false });
    showToast('Biometric authorization disabled', 'amber');
  };

  const consentRows = [
    {
      key: 'pushNotifications' as const,
      icon: Bell,
      title: 'Bill & Risk Push Notifications',
      desc: '48h bill deadline reminders and urgent charge alerts',
    },
    {
      key: 'smsParsing' as const,
      icon: MessageSquareText,
      title: 'Statement & SMS Parsing',
      desc: 'Powers Ryo AI Shield anomaly detection and Ryo AI',
    },
    {
      key: 'cameraAccess' as const,
      icon: Camera,
      title: 'Camera QR Scanning',
      desc: 'Used inside the Pay tab for BharatQR & UPI codes',
    },
    {
      key: 'bureauSoftInquiry' as const,
      icon: ShieldCheck,
      title: 'Monthly Bureau Soft Refresh',
      desc: 'Zero-impact CIBIL, Experian, Equifax & CRIF updates',
    },
  ];

  const notificationRow = consentRows[0];
  const privacyRows = consentRows.slice(1);

  return (
    <div className="px-4 pt-5 pb-28 space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-[var(--rupyo-text)]">Profile</h1>
        <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">Account, security, and preferences</p>
      </div>

      {/* 1. Personal Information */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-muted)] px-0.5">
          Personal Information
        </h2>
        <NeoCard className="p-4 space-y-4">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl neo-inset border border-[var(--rupyo-border)] overflow-hidden flex items-center justify-center shrink-0">
              {state.userProfile.avatarUrl ? (
                <img
                  src={state.userProfile.avatarUrl}
                  alt={state.userProfile.fullName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-7 h-7 text-[var(--rupyo-accent)]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-[var(--rupyo-text)] truncate">{state.userProfile.fullName}</p>
              <p className="text-xs font-mono-tabular text-[var(--rupyo-text-secondary)] mt-0.5">
                {maskMobile(state.userProfile.mobile)} · PAN {maskPan(state.userProfile.pan)}
              </p>
              <p className="text-[11px] font-medium text-[var(--rupyo-accent)] mt-0.5">
                {state.userProfile.kycVerified ? 'KYC Verified' : 'Credit Builder Member'}
              </p>
            </div>
          </div>

          <div className="p-3 rounded-xl neo-inset space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--rupyo-muted)]">
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>Email Address</span>
                </div>
                <p className="text-xs font-medium text-[var(--rupyo-text)] truncate mt-0.5">
                  {state.userProfile.email}
                </p>
              </div>
              <span
                className={`text-[11px] font-semibold shrink-0 flex items-center gap-1 ${
                  emailStatus === 'Verified'
                    ? 'text-[var(--rupyo-accent)]'
                    : emailStatus === 'Verification Pending'
                    ? 'text-[var(--rupyo-amber)]'
                    : 'text-[var(--rupyo-muted)]'
                }`}
              >
                {emailStatus === 'Verified' && <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>{emailStatus}</span>
              </span>
            </div>

            <div className="flex gap-2">
              {emailStatus !== 'Verified' && (
                <button
                  type="button"
                  disabled={emailOtpBusy}
                  onClick={() => void handleRequestEmailOtp()}
                  className="flex-1 min-h-[38px] px-3 rounded-lg neo-button-volt text-xs font-semibold disabled:opacity-50"
                >
                  {emailOtpBusy ? 'Sending...' : 'Verify Email'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDraftEmail(state.userProfile.email);
                  setEmailEditError('');
                  setEmailEditOpen(true);
                }}
                className="min-h-[38px] px-3 rounded-lg bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5 text-[var(--rupyo-muted)]" />
                <span>Edit Email</span>
              </button>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleAvatarSelected}
            className="hidden"
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
              <span>{state.userProfile.avatarUrl ? 'Change Photo' : 'Upload Photo'}</span>
            </button>
            {state.userProfile.avatarUrl && (
              <button
                type="button"
                onClick={() => void removeAvatar()}
                className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rupyo-crimson-bg)] border border-[var(--rupyo-crimson)]/35 text-xs font-medium text-[var(--rupyo-crimson)] flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            )}
          </div>
        </NeoCard>
      </section>

      {/* 2. Linked Accounts */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-muted)] px-0.5">
          Linked Accounts
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <NeoCard onClick={() => openRoute({ view: 'root' }, 'cards')} className="p-4 space-y-1">
            <p className="text-xs text-[var(--rupyo-muted)]">Credit Cards</p>
            <p className="text-lg font-bold font-mono-tabular text-[var(--rupyo-text)]">
              {state.linkedCards.length} Cards
            </p>
            <p className="text-xs font-medium text-[var(--rupyo-accent)]">Manage →</p>
          </NeoCard>
          <NeoCard onClick={() => openRoute({ view: 'root' }, 'pay')} className="p-4 space-y-1">
            <p className="text-xs text-[var(--rupyo-muted)]">Bank Accounts</p>
            <p className="text-lg font-bold font-mono-tabular text-[var(--rupyo-text)]">
              {state.bankAccounts.length} Linked
            </p>
            <p className="text-xs font-medium text-[var(--rupyo-accent)]">Manage →</p>
          </NeoCard>
        </div>
      </section>

      {/* 3. Security & Access */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-muted)] px-0.5">
          Security &amp; Access
        </h2>
        <NeoCard className="p-4 space-y-3">
          <button
            type="button"
            onClick={() => setMpinModalOpen(true)}
            className="w-full min-h-[48px] py-2 flex items-center justify-between border-b border-[var(--rupyo-border)] text-left"
          >
            <div className="flex items-center gap-3">
              <KeyRound className="w-4 h-4 text-[var(--rupyo-accent)]" />
              <div>
                <p className="text-sm font-medium text-[var(--rupyo-text)]">Change 4-Digit MPIN</p>
                <p className="text-xs text-[var(--rupyo-muted)]">Used to authorize payments</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
          </button>

          <div className="py-2 flex items-center justify-between gap-3 border-b border-[var(--rupyo-border)]">
            <div className="flex items-center gap-3">
              <Fingerprint className="w-4 h-4 text-[var(--rupyo-accent)]" />
              <div>
                <p className="text-sm font-medium text-[var(--rupyo-text)]">Biometric Unlock</p>
                <p className="text-xs text-[var(--rupyo-muted)]">Face ID / Touch ID with MPIN fallback</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={state.authState.biometricEnabled}
              aria-label="Toggle biometric authorization"
              onClick={() => void handleToggleBiometric()}
              className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center shrink-0 ${
                state.authState.biometricEnabled
                  ? 'bg-[#1ED760] justify-end'
                  : 'bg-[var(--rupyo-border-strong)] justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow" />
            </button>
          </div>

          <div className="pt-1 space-y-2.5">
            <p className="text-xs font-medium text-[var(--rupyo-muted)]">Active Sessions</p>
            {state.authState.activeSessions.map((sess) => (
              <div key={sess.id} className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Smartphone className="w-4 h-4 text-[var(--rupyo-muted)] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[var(--rupyo-text)] font-medium truncate">{sess.device}</p>
                    <p className="text-[var(--rupyo-muted)]">
                      {sess.location} · {sess.lastActive}
                    </p>
                  </div>
                </div>
                {!sess.current && (
                  <button
                    type="button"
                    onClick={() => void revokeSession(sess.id)}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[var(--rupyo-crimson-bg)] text-[var(--rupyo-crimson)] font-medium shrink-0 flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Revoke</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </NeoCard>
      </section>

      {/* 4. Notifications */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-muted)] px-0.5">
          Notifications
        </h2>
        <NeoCard className="p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <notificationRow.icon className="w-4 h-4 text-[var(--rupyo-muted)] mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium text-[var(--rupyo-text)]">{notificationRow.title}</p>
                <p className="text-xs text-[var(--rupyo-muted)]">{notificationRow.desc}</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={state.consentPreferences[notificationRow.key]}
              aria-label={notificationRow.title}
              onClick={() => {
                const enabled = state.consentPreferences[notificationRow.key];
                void toggleConsent(notificationRow.key);
                showToast(
                  `${notificationRow.title} ${enabled ? 'paused' : 'enabled'}`,
                  enabled ? 'amber' : 'emerald'
                );
              }}
              className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center shrink-0 ${
                state.consentPreferences[notificationRow.key]
                  ? 'bg-[#1ED760] justify-end'
                  : 'bg-[var(--rupyo-border-strong)] justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow" />
            </button>
          </div>
        </NeoCard>
      </section>

      {/* 5. Privacy & Permissions (DPDP Consent Manager) */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-muted)] px-0.5">
          Privacy &amp; Permissions
        </h2>
        <NeoCard className="p-4 space-y-2.5">
          <p className="text-xs text-[var(--rupyo-muted)]">
            Manage data permissions aligned with India&apos;s DPDP Act.
          </p>
          {privacyRows.map((row) => {
            const Icon = row.icon;
            const enabled = state.consentPreferences[row.key];
            return (
              <div
                key={row.key}
                className="py-2 border-b border-[var(--rupyo-border)] last:border-0 flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <Icon className="w-4 h-4 text-[var(--rupyo-muted)] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-[var(--rupyo-text)]">{row.title}</p>
                    <p className="text-xs text-[var(--rupyo-muted)]">{row.desc}</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={row.title}
                  onClick={() => {
                    void toggleConsent(row.key);
                    showToast(`${row.title} ${enabled ? 'revoked' : 'granted'}`, enabled ? 'amber' : 'emerald');
                  }}
                  className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center shrink-0 ${
                    enabled ? 'bg-[#1ED760] justify-end' : 'bg-[var(--rupyo-border-strong)] justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow" />
                </button>
              </div>
            );
          })}
        </NeoCard>
      </section>

      {/* 6. Preferences (Theme & Language) */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-muted)] px-0.5">
          Preferences
        </h2>
        <NeoCard className="p-4 space-y-4">
          <div className="space-y-2">
            <div>
              <p className="text-sm font-medium text-[var(--rupyo-text)]">Appearance</p>
              <p className="text-xs text-[var(--rupyo-muted)]">Switch between Dark and Light mode</p>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
              <button
                type="button"
                onClick={() => void setThemeMode('dark')}
                className={`min-h-[42px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                  state.themeMode === 'dark'
                    ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                    : 'text-[var(--rupyo-muted)]'
                }`}
              >
                <Moon className="w-4 h-4" />
                <span>Dark Mode</span>
              </button>
              <button
                type="button"
                onClick={() => void setThemeMode('light')}
                className={`min-h-[42px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                  state.themeMode === 'light'
                    ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                    : 'text-[var(--rupyo-muted)]'
                }`}
              >
                <Sun className="w-4 h-4" />
                <span>Light Mode</span>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--rupyo-border)] space-y-2">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[var(--rupyo-accent)]" />
              <p className="text-sm font-medium text-[var(--rupyo-text)]">{t(state.language, 'languageLabel')}</p>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
              <button
                type="button"
                onClick={() => void setLanguage('en')}
                className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors ${
                  state.language === 'en'
                    ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                    : 'text-[var(--rupyo-muted)]'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => void setLanguage('hi')}
                className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors ${
                  state.language === 'hi'
                    ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                    : 'text-[var(--rupyo-muted)]'
                }`}
              >
                हिंदी (Hindi)
              </button>
            </div>
          </div>
        </NeoCard>
      </section>

      {/* 7. Support */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-muted)] px-0.5">
          Support
        </h2>
        <NeoCard onClick={() => openRoute({ view: 'support' })} className="p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <HelpCircle className="w-5 h-5 text-[var(--rupyo-accent)]" />
            <div>
              <p className="text-sm font-semibold text-[var(--rupyo-text)]">Helpdesk &amp; Grievance Redressal</p>
              <p className="text-xs text-[var(--rupyo-muted)]">3-tier support desk &amp; escalation officer</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
        </NeoCard>
      </section>

      {/* 8. Account Management (visually distinct) */}
      <section className="space-y-2.5 pt-1">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--rupyo-muted)] px-0.5">
          Account Management
        </h2>
        <button
          type="button"
          onClick={() => setResetConfirmOpen(true)}
          className="w-full min-h-[46px] rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border-strong)] text-xs font-semibold text-[var(--rupyo-amber)] flex items-center justify-center gap-2 hover:bg-[var(--rupyo-surface-hover)] transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Restore Account Baseline</span>
        </button>

        <button
          type="button"
          onClick={() => void signOut()}
          className="w-full min-h-[46px] rounded-xl bg-[var(--rupyo-crimson-bg)] border border-[var(--rupyo-crimson)]/35 text-xs font-semibold text-[var(--rupyo-crimson)] flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </section>

      <BottomSheet
        open={mpinModalOpen}
        onClose={() => {
          setNextMpin('');
          setMpinModalOpen(false);
        }}
        title="Update 4-Digit MPIN"
        subtitle="Applies to all future UPI and BBPS authorizations"
      >
        <div className="space-y-4">
          <PinInput length={4} value={nextMpin} onChange={setNextMpin} masked label="New 4-digit MPIN" />
          <button
            type="button"
            disabled={nextMpin.length !== 4}
            onClick={async () => {
              await updateSecurityConfig({ mpin: nextMpin });
              setNextMpin('');
              setMpinModalOpen(false);
              showToast('MPIN updated & salted hash saved', 'emerald');
            }}
            className="w-full min-h-[48px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-45"
          >
            Save New MPIN
          </button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Restore Baseline Financial Records?"
        subtitle="Restores initial sample cards, banks, bills, Coins, and transactions in your local SQLite store"
      >
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => setResetConfirmOpen(false)}
            className="flex-1 min-h-[48px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-sm font-medium text-[var(--rupyo-text)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              setResetConfirmOpen(false);
              void resetDemoData();
            }}
            className="flex-1 min-h-[48px] rounded-xl bg-[#FFB800] text-[#0D0D0D] text-sm font-semibold"
          >
            Restore Baseline
          </button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={emailEditOpen}
        onClose={() => {
          if (!emailSaving) {
            setEmailEditOpen(false);
            setEmailEditError('');
          }
        }}
        title="Edit Email Address"
        subtitle="Changing your email resets verification status to Unverified"
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="profile-email-input" className="block text-xs font-medium text-[var(--rupyo-muted)]">
              Email Address
            </label>
            <input
              id="profile-email-input"
              type="email"
              value={draftEmail}
              onChange={(e) => {
                setDraftEmail(e.target.value);
                setEmailEditError('');
              }}
              placeholder="name@example.in"
              className="rupyo-input text-sm"
            />
            {emailEditError && <p className="text-xs text-[var(--rupyo-crimson)]">{emailEditError}</p>}
          </div>
          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={emailSaving}
              onClick={() => setEmailEditOpen(false)}
              className="flex-1 min-h-[48px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-sm font-medium text-[var(--rupyo-text)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={emailSaving}
              onClick={() => void handleSaveEmail()}
              className="flex-1 min-h-[48px] rounded-xl neo-button-volt text-sm font-semibold disabled:opacity-45"
            >
              {emailSaving ? 'Saving...' : 'Save Email'}
            </button>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        open={emailVerifyOpen}
        onClose={() => {
          if (!emailOtpBusy) {
            setEmailVerifyOpen(false);
            setEmailOtpError('');
          }
        }}
        title="Verify Your Email"
        subtitle={`Code for ${emailOtpMasked || maskEmailAddress(state.userProfile.email)}`}
      >
        <div className="space-y-4">
          {emailOtpMode === 'development' && emailDevOtp && (
            <div className="p-3 rounded-xl bg-[var(--rupyo-accent-bg)] border border-[var(--rupyo-accent)]/35 space-y-1">
              <p className="text-[11px] font-medium text-[var(--rupyo-accent)]">
                Development Verification Mode (Academic MVP)
              </p>
              <p className="text-xs text-[var(--rupyo-text)]">
                Email OTP: <strong className="font-mono-tabular tracking-widest">{emailDevOtp}</strong>
              </p>
              <p className="text-[10px] text-[var(--rupyo-muted)]">
                Shown only in development mode — never exposed in production.
              </p>
            </div>
          )}

          {emailOtpMode === 'external_adapter' && emailOtpError ? (
            <p className="text-xs text-[var(--rupyo-amber)] p-3 rounded-xl neo-inset leading-relaxed">
              {emailOtpError}
            </p>
          ) : (
            <>
              <div className="space-y-2">
                <span className="block text-xs font-medium text-[var(--rupyo-muted)]">
                  Enter 6-Digit Email OTP
                </span>
                <PinInput
                  length={6}
                  value={emailOtp}
                  onChange={(next) => {
                    setEmailOtp(next);
                    if (emailOtpError) setEmailOtpError('');
                  }}
                  label="Email verification OTP"
                />
                {emailOtpError && <p className="text-xs text-[var(--rupyo-crimson)]">{emailOtpError}</p>}
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--rupyo-muted)]">Valid for 5 minutes</span>
                <button
                  type="button"
                  disabled={emailResendTimer > 0 || emailOtpBusy}
                  onClick={() => void handleRequestEmailOtp()}
                  className="font-medium text-[var(--rupyo-accent)] disabled:text-[var(--rupyo-muted)]"
                >
                  {emailResendTimer > 0 ? `Resend OTP in ${emailResendTimer}s` : 'Resend OTP'}
                </button>
              </div>

              <button
                type="button"
                disabled={emailOtpBusy || emailOtp.length !== 6}
                onClick={() => void handleVerifyEmailOtp()}
                className="w-full min-h-[48px] rounded-xl neo-button-volt text-sm font-semibold disabled:opacity-45"
              >
                {emailOtpBusy ? 'Verifying...' : 'Verify Email'}
              </button>
            </>
          )}
        </div>
      </BottomSheet>
    </div>
  );
};
