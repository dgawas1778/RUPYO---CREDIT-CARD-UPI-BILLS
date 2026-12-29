import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  ChevronRight,
  Download,
  FileText,
  Fingerprint,
  Globe,
  HelpCircle,
  Info,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageSquareText,
  Moon,
  Pencil,
  Shield,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { MpinFlowSheet } from '../../components/common/MpinFlowSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { PinInput } from '../../components/common/PinInput';
import { useApp } from '../../context/AppContext';
import { authService } from '../../services/authService';
import { maskEmailAddress, maskMobile, maskPan } from '../../utils/formatters';
import { t } from '../../utils/i18n';

type InfoDocKey = 'about' | 'terms' | 'privacy';

const APP_VERSION = 'v1.0.0';

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'R';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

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
    revokeOtherSessions,
    signOut,
    resetToIntroAfterDeletion,
    replaceServerState,
    showToast,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const privacySectionRef = useRef<HTMLElement | null>(null);

  const [mpinModalOpen, setMpinModalOpen] = useState(false);
  const [mpinInitialMode, setMpinInitialMode] = useState<'change' | 'forgot'>('change');

  // Edit Personal Information (Full Name ONLY)
  const [nameEditOpen, setNameEditOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [nameEditError, setNameEditError] = useState('');
  const [nameSaving, setNameSaving] = useState(false);

  // Email verification & edit state (kept separate from Full Name)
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

  // Data export & retention-safe account deletion
  const [exportBusy, setExportBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteMpin, setDeleteMpin] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deleteOutcome, setDeleteOutcome] = useState<string | null>(null);

  // Revoke other sessions busy state
  const [revokingOthers, setRevokingOthers] = useState(false);

  // About / Legal in-app reading sheets
  const [infoDoc, setInfoDoc] = useState<InfoDocKey | null>(null);

  useEffect(() => {
    if (emailResendTimer <= 0) return;
    const id = window.setInterval(() => {
      setEmailResendTimer((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [emailResendTimer]);

  const emailStatus =
    state.userProfile.emailVerificationStatus || (state.userProfile.emailVerified ? 'Verified' : 'Unverified');
  const initials = getInitials(state.userProfile.fullName || '');
  const otherSessionsCount = state.authState.activeSessions.filter((s) => !s.current).length;

  const handleSaveName = async () => {
    const cleaned = draftName.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 2 || cleaned.length > 80) {
      setNameEditError('Enter a valid full name between 2 and 80 characters.');
      return;
    }
    setNameSaving(true);
    setNameEditError('');
    try {
      const res = await authService.updateFullName(cleaned);
      replaceServerState(res.state);
      setNameEditOpen(false);
      showToast(res.message, 'emerald');
    } catch (err) {
      setNameEditError(err instanceof Error ? err.message : 'Unable to update your name.');
    } finally {
      setNameSaving(false);
    }
  };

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

  const handleDownloadData = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const data = await authService.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'rupyo-my-data.json';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Data export downloaded', 'emerald');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to export account data', 'crimson');
    } finally {
      setExportBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteBusy) return;
    if (deleteMpin.length !== 4) {
      setDeleteError('Enter your current 4-digit MPIN.');
      return;
    }
    if (deleteConfirmText.trim() !== 'DELETE') {
      setDeleteError('Type DELETE in uppercase to confirm.');
      return;
    }
    setDeleteBusy(true);
    setDeleteError('');
    try {
      const res = await authService.deleteAccount({
        mpin: deleteMpin,
        confirmation: deleteConfirmText.trim(),
      });
      setDeleteMpin('');
      setDeleteConfirmText('');
      setDeleteOutcome(res.summary.retainedRecordsNote);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete account.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const biometricLimit = state.biometricPaymentLimit ?? 5000;

  const privacyRows = [
    {
      key: 'smsParsing' as const,
      icon: MessageSquareText,
      title: 'Statement & SMS Parsing',
      desc: 'Analyse transactions and identify unusual activity.',
    },
    {
      key: 'cameraAccess' as const,
      icon: Camera,
      title: 'Camera QR Scanning',
      desc: 'Allow camera access for QR payments.',
    },
    {
      key: 'bureauSoftInquiry' as const,
      icon: ShieldCheck,
      title: 'Monthly Bureau Soft Refresh',
      desc: 'Refresh eligible credit information with consent.',
    },
  ];

  const infoSheetContent: Record<InfoDocKey, { title: string; subtitle: string; paragraphs: string[] }> = {
    about: {
      title: 'About RUPYO',
      subtitle: `Private Finance · Version ${APP_VERSION}`,
      paragraphs: [
        'RUPYO brings credit card management, bill payments, UPI workflows, rewards, and illustrative credit insights into a single calm interface.',
        'Where live banking, credit bureau, or email delivery integrations are not configured on the server, RUPYO clearly labels simulated data and never claims unverified actions occurred.',
      ],
    },
    terms: {
      title: 'Terms & Conditions',
      subtitle: 'Usage overview & account responsibilities',
      paragraphs: [
        'You are responsible for safeguarding your 4-digit MPIN, device biometrics, and active sessions. Never share OTPs, MPINs, CVVs, or full card numbers in support chats.',
        'Illustrative credit scores, loan eligibility checks, and simulated bank accounts are provided strictly for informational and demonstration purposes unless backed by a live licensed partner.',
        'When changing your MPIN or terminating sessions, outdated credentials and unused payment authorisation grants are invalidated immediately.',
      ],
    },
    privacy: {
      title: 'Privacy Policy',
      subtitle: 'Data minimisation, permissions, and retention',
      paragraphs: [
        'Sensitive fields such as PAN, card numbers, and mobile numbers are masked in the interface. Full PANs, raw card numbers, CVVs, MPIN hashes, and OTPs are never included in data exports.',
        'Device and data permissions in Privacy & Permissions are controlled by you and can be toggled or revoked at any time.',
        'When you delete your account, personal profile identifiers and active sessions are removed or anonymised and active autopay mandates are cancelled, while anonymised financial and grievance records are retained where required for legal and audit purposes.',
      ],
    },
  };

  const activeInfoDoc = infoDoc ? infoSheetContent[infoDoc] : null;

  return (
    <div className="px-5 pt-4 pb-28 space-y-6">
      <div>
        <h1 className="font-editorial text-[30px] leading-tight text-[var(--rupyo-text)]">Profile</h1>
        <p className="text-xs text-[var(--rupyo-muted)] mt-1">Account, security, and preferences</p>
      </div>

      {/* 1. Personal Information */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="rupyo-label">Personal Information</h2>
          <button
            type="button"
            onClick={() => {
              setDraftName(state.userProfile.fullName);
              setNameEditError('');
              setNameEditOpen(true);
            }}
            className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[28px] inline-flex items-center gap-1"
          >
            <Pencil className="w-3 h-3" />
            <span>Edit Personal Info</span>
          </button>
        </div>

        <NeoCard className="p-4 space-y-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label={state.userProfile.avatarUrl ? 'Change profile photo' : 'Upload profile photo'}
              className="group relative w-16 h-16 rounded-full bg-[var(--rupyo-inset)] border border-[var(--rupyo-accent)]/40 hover:border-[var(--rupyo-accent)] overflow-hidden flex items-center justify-center shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)]"
            >
              {state.userProfile.avatarUrl ? (
                <img
                  src={state.userProfile.avatarUrl}
                  alt={state.userProfile.fullName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-lg font-semibold tracking-[0.04em] text-[var(--rupyo-accent)]">
                  {initials}
                </span>
              )}
              <span className="absolute bottom-0 inset-x-0 py-0.5 bg-black/55 text-[#F5F3EF] flex items-center justify-center">
                <Camera className="w-3 h-3" />
              </span>
            </button>

            <div className="min-w-0 flex-1">
              <p className="font-editorial text-[22px] leading-tight text-[var(--rupyo-text)] truncate">
                {state.userProfile.fullName || 'Member'}
              </p>
              <p className="text-xs font-mono-tabular text-[var(--rupyo-text-secondary)] mt-1 truncate">
                {state.userProfile.mobile ? maskMobile(state.userProfile.mobile) : 'Mobile unavailable'} · PAN{' '}
                {state.userProfile.pan ? maskPan(state.userProfile.pan) : 'Unavailable'}
              </p>
              <p
                className={`text-[11px] font-medium mt-1 flex items-center gap-1 ${
                  state.userProfile.kycVerified ? 'text-[var(--rupyo-success)]' : 'text-[var(--rupyo-amber)]'
                }`}
              >
                {state.userProfile.kycVerified && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                <span>{state.userProfile.kycVerified ? 'KYC Verified' : 'KYC Pending'}</span>
              </p>
            </div>
          </div>

          {/* Separate Email block */}
          <div className="p-3 rounded-xl neo-inset space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--rupyo-muted)]">
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>Email Address</span>
                </div>
                <p className="text-xs font-medium text-[var(--rupyo-text)] truncate mt-0.5">
                  {state.userProfile.email || 'Not provided'}
                </p>
              </div>
              <span
                className={`text-[11px] font-semibold shrink-0 flex items-center gap-1 ${
                  emailStatus === 'Verified'
                    ? 'text-[var(--rupyo-success)]'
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
              {emailStatus !== 'Verified' && state.userProfile.email && (
                <button
                  type="button"
                  disabled={emailOtpBusy}
                  onClick={() => void handleRequestEmailOtp()}
                  className="flex-1 min-h-[38px] px-3 rounded-lg btn-primary text-xs font-semibold disabled:opacity-50"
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

          {state.userProfile.avatarUrl && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void removeAvatar()}
                className="min-h-[36px] px-3 rounded-xl bg-[var(--rupyo-crimson-bg)] border border-[var(--rupyo-crimson)]/35 text-xs font-medium text-[var(--rupyo-crimson)] flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Photo</span>
              </button>
            </div>
          )}
        </NeoCard>
      </section>

      {/* 2. Linked Accounts */}
      <section className="space-y-2.5">
        <h2 className="rupyo-label px-0.5">Linked Accounts</h2>
        <div className="grid grid-cols-2 gap-3">
          <NeoCard
            onClick={() => openRoute({ view: 'root', initialTab: 'cards' }, 'cards')}
            className="p-4 space-y-1"
          >
            <p className="text-xs text-[var(--rupyo-muted)]">Credit Cards</p>
            <p className="text-lg font-semibold tabular-nums text-[var(--rupyo-text)]">
              {state.linkedCards.length} Cards
            </p>
            <p className="text-xs font-medium text-[var(--rupyo-accent)]">Manage →</p>
          </NeoCard>
          <NeoCard onClick={() => openRoute({ view: 'bank-accounts' })} className="p-4 space-y-1">
            <p className="text-xs text-[var(--rupyo-muted)]">Bank Accounts</p>
            <p className="text-lg font-semibold tabular-nums text-[var(--rupyo-text)]">
              {state.bankAccounts.length} Accounts
            </p>
            <p className="text-xs font-medium text-[var(--rupyo-accent)]">Manage →</p>
          </NeoCard>
        </div>
      </section>

      {/* 3. Security & Access */}
      <section className="space-y-2.5">
        <h2 className="rupyo-label px-0.5">Security &amp; Access</h2>
        <NeoCard className="p-4 space-y-3">
          <div className="pb-3 border-b border-[var(--rupyo-border)] space-y-1">
            <button
              type="button"
              onClick={() => {
                setMpinInitialMode('change');
                setMpinModalOpen(true);
              }}
              className="w-full min-h-[44px] flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <KeyRound className="w-4 h-4 text-[var(--rupyo-text-secondary)] shrink-0" strokeWidth={1.65} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--rupyo-text)]">Change MPIN</p>
                  <p className="text-xs text-[var(--rupyo-muted)]">
                    Current MPIN, new PIN, and OTP verification
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" />
            </button>

            <div className="pl-7">
              <button
                type="button"
                onClick={() => {
                  setMpinInitialMode('forgot');
                  setMpinModalOpen(true);
                }}
                className="text-xs font-medium text-[var(--rupyo-accent)] hover:underline min-h-[28px]"
              >
                Forgot MPIN? Reset via OTP
              </button>
            </div>
          </div>

          <div className="pb-3 border-b border-[var(--rupyo-border)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Fingerprint className="w-4 h-4 text-[var(--rupyo-text-secondary)] shrink-0" strokeWidth={1.65} />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--rupyo-text)]">Biometric Login</p>
                <p className="text-xs text-[var(--rupyo-muted)]">
                  Fingerprint or Face ID · MPIN fallback · Up to ₹{biometricLimit.toLocaleString('en-IN')}
                </p>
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
                  ? 'bg-[var(--rupyo-success)] justify-end'
                  : 'bg-[var(--rupyo-border-strong)] justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow" />
            </button>
          </div>

          <div className="pt-0.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[var(--rupyo-muted)]">Active Sessions</p>
              {otherSessionsCount > 0 && (
                <button
                  type="button"
                  disabled={revokingOthers}
                  onClick={async () => {
                    setRevokingOthers(true);
                    try {
                      await revokeOtherSessions();
                    } finally {
                      setRevokingOthers(false);
                    }
                  }}
                  className="text-[11px] font-medium text-[var(--rupyo-crimson)] hover:underline disabled:opacity-50"
                >
                  {revokingOthers ? 'Signing out...' : 'Sign out other devices'}
                </button>
              )}
            </div>

            {state.authState.activeSessions.map((sess) => (
              <div key={sess.id} className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Smartphone className="w-4 h-4 text-[var(--rupyo-muted)] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[var(--rupyo-text)] font-medium truncate">
                      {sess.device}
                      {sess.current && (
                        <span className="text-[var(--rupyo-accent)] font-normal"> · This device</span>
                      )}
                    </p>
                    <p className="text-[var(--rupyo-muted)] truncate">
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
      <section className="space-y-2.5">
        <h2 className="rupyo-label px-0.5">Notifications</h2>
        <NeoCard className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Bell className="w-4 h-4 text-[var(--rupyo-muted)] mt-0.5 shrink-0" strokeWidth={1.65} />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--rupyo-text)]">Bill &amp; Payment Notifications</p>
                <p className="text-xs text-[var(--rupyo-muted)]">Due date reminders and payment updates.</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={state.consentPreferences.pushNotifications}
              aria-label="Bill and payment notifications"
              onClick={() => {
                const enabled = state.consentPreferences.pushNotifications;
                void toggleConsent('pushNotifications');
                showToast(
                  `Notifications ${enabled ? 'paused' : 'enabled'}`,
                  enabled ? 'amber' : 'emerald'
                );
              }}
              className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center shrink-0 ${
                state.consentPreferences.pushNotifications
                  ? 'bg-[var(--rupyo-success)] justify-end'
                  : 'bg-[var(--rupyo-border-strong)] justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => openRoute({ view: 'notification-settings' })}
            className="w-full pt-3 border-t border-[var(--rupyo-border)] flex items-center justify-between text-xs font-medium text-[var(--rupyo-accent)] min-h-[32px]"
          >
            <span>Manage notification categories</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </NeoCard>
      </section>

      {/* 5. Privacy & Permissions */}
      <section ref={privacySectionRef} id="privacy-consent-section" className="space-y-2.5 scroll-mt-4">
        <h2 className="rupyo-label px-0.5">Privacy &amp; Permissions</h2>
        <NeoCard className="p-4 space-y-2.5">
          <p className="text-xs text-[var(--rupyo-muted)]">
            Control how RUPYO accesses your data and device permissions.
          </p>
          {privacyRows.map((row) => {
            const Icon = row.icon;
            const enabled = state.consentPreferences[row.key];
            return (
              <div
                key={row.key}
                className="py-2.5 border-b border-[var(--rupyo-border)] last:border-0 flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 text-[var(--rupyo-muted)] mt-0.5 shrink-0" strokeWidth={1.65} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--rupyo-text)]">{row.title}</p>
                    <p className="text-xs text-[var(--rupyo-muted)]">{row.desc}</p>
                    {row.key === 'bureauSoftInquiry' && state.creditScoreSource !== 'live' && (
                      <p className="text-[11px] text-[var(--rupyo-muted)] mt-0.5">
                        Scores shown are illustrative demo figures; your preference is saved.
                      </p>
                    )}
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
                    enabled ? 'bg-[var(--rupyo-success)] justify-end' : 'bg-[var(--rupyo-border-strong)] justify-start'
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
      <section className="space-y-2.5">
        <h2 className="rupyo-label px-0.5">Preferences</h2>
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
              <Globe className="w-4 h-4 text-[var(--rupyo-text-secondary)]" strokeWidth={1.65} />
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

      {/* 7. Customer Support */}
      <section className="space-y-2.5">
        <h2 className="rupyo-label px-0.5">Support</h2>
        <NeoCard onClick={() => openRoute({ view: 'support' })} className="p-4 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <HelpCircle className="w-5 h-5 text-[var(--rupyo-text-secondary)] shrink-0" strokeWidth={1.65} />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--rupyo-text)]">Customer Support</p>
              <p className="text-xs text-[var(--rupyo-muted)]">Tier-1 chat, tickets &amp; Tier-2 escalation</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" />
        </NeoCard>
      </section>

      {/* 8. Account & Data Management */}
      <section className="space-y-2.5">
        <h2 className="rupyo-label px-0.5">Account &amp; Data Management</h2>
        <NeoCard className="p-2 divide-y divide-[var(--rupyo-border)]">
          <button
            type="button"
            disabled={exportBusy}
            onClick={() => void handleDownloadData()}
            className="w-full min-h-[48px] px-2.5 flex items-center justify-between text-left hover:bg-[var(--rupyo-surface-hover)] rounded-xl transition-colors disabled:opacity-50"
          >
            <div className="flex items-center gap-3">
              <Download className="w-4 h-4 text-[var(--rupyo-text-secondary)]" strokeWidth={1.65} />
              <span className="text-sm font-medium text-[var(--rupyo-text)]">
                {exportBusy ? 'Preparing export...' : 'Download My Data'}
              </span>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => privacySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="w-full min-h-[48px] px-2.5 flex items-center justify-between text-left hover:bg-[var(--rupyo-surface-hover)] rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3">
              <Shield className="w-4 h-4 text-[var(--rupyo-text-secondary)]" strokeWidth={1.65} />
              <span className="text-sm font-medium text-[var(--rupyo-text)]">Manage Privacy Consent</span>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setDeleteMpin('');
              setDeleteConfirmText('');
              setDeleteError('');
              setDeleteOutcome(null);
              setDeleteOpen(true);
            }}
            className="w-full min-h-[48px] px-2.5 flex items-center justify-between text-left hover:bg-[var(--rupyo-crimson-bg)] rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3">
              <Trash2 className="w-4 h-4 text-[var(--rupyo-crimson)]" strokeWidth={1.65} />
              <span className="text-sm font-medium text-[var(--rupyo-crimson)]">Delete Account</span>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-crimson)]/70" />
          </button>
        </NeoCard>
      </section>

      {/* 9. About RUPYO */}
      <section className="space-y-2.5">
        <h2 className="rupyo-label px-0.5">About RUPYO</h2>
        <NeoCard className="p-2 divide-y divide-[var(--rupyo-border)]">
          <button
            type="button"
            onClick={() => setInfoDoc('about')}
            className="w-full min-h-[46px] px-2.5 flex items-center justify-between text-left hover:bg-[var(--rupyo-surface-hover)] rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3">
              <Info className="w-4 h-4 text-[var(--rupyo-muted)]" strokeWidth={1.65} />
              <span className="text-sm font-medium text-[var(--rupyo-text)]">About RUPYO</span>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => setInfoDoc('terms')}
            className="w-full min-h-[46px] px-2.5 flex items-center justify-between text-left hover:bg-[var(--rupyo-surface-hover)] rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3">
              <FileText className="w-4 h-4 text-[var(--rupyo-muted)]" strokeWidth={1.65} />
              <span className="text-sm font-medium text-[var(--rupyo-text)]">Terms &amp; Conditions</span>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => setInfoDoc('privacy')}
            className="w-full min-h-[46px] px-2.5 flex items-center justify-between text-left hover:bg-[var(--rupyo-surface-hover)] rounded-xl transition-colors"
          >
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-4 h-4 text-[var(--rupyo-muted)]" strokeWidth={1.65} />
              <span className="text-sm font-medium text-[var(--rupyo-text)]">Privacy Policy</span>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
          </button>

          <div className="min-h-[46px] px-2.5 flex items-center justify-between text-xs">
            <span className="text-[var(--rupyo-muted)]">Application Version</span>
            <span className="font-mono-tabular font-medium text-[var(--rupyo-text)]">{APP_VERSION}</span>
          </div>
        </NeoCard>
      </section>

      {/* 10. Sign Out */}
      <section className="space-y-2.5 pt-1">
        <button
          type="button"
          onClick={() => void signOut()}
          className="w-full min-h-[46px] rounded-xl bg-[var(--rupyo-crimson-bg)] border border-[var(--rupyo-crimson)]/35 text-xs font-semibold text-[var(--rupyo-crimson)] flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </section>

      {/* MPIN Change / Forgot Sheet */}
      <MpinFlowSheet
        open={mpinModalOpen}
        onClose={() => setMpinModalOpen(false)}
        initialMode={mpinInitialMode}
      />

      {/* Edit Personal Information Sheet (Full Name ONLY) */}
      <BottomSheet
        open={nameEditOpen}
        onClose={() => {
          if (!nameSaving) {
            setNameEditOpen(false);
            setNameEditError('');
          }
        }}
        title="Edit Personal Information"
        subtitle="Email, PAN, and mobile number are managed separately"
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="profile-name-input" className="block text-xs font-medium text-[var(--rupyo-muted)]">
              Full Name
            </label>
            <input
              id="profile-name-input"
              type="text"
              maxLength={80}
              value={draftName}
              onChange={(e) => {
                setDraftName(e.target.value);
                setNameEditError('');
              }}
              placeholder="Enter your full name"
              className="rupyo-input text-sm"
            />
            {nameEditError && <p className="text-xs text-[var(--rupyo-crimson)]">{nameEditError}</p>}
          </div>

          <div className="p-3 rounded-xl neo-inset text-xs text-[var(--rupyo-muted)] space-y-1">
            <p className="flex items-center gap-1.5 text-[var(--rupyo-text-secondary)] font-medium">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Protected fields</span>
            </p>
            <p>
              Mobile ({maskMobile(state.userProfile.mobile)}) and PAN ({maskPan(state.userProfile.pan)}) cannot be edited here without identity verification.
            </p>
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={nameSaving}
              onClick={() => setNameEditOpen(false)}
              className="flex-1 min-h-[48px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-sm font-medium text-[var(--rupyo-text)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={nameSaving}
              onClick={() => void handleSaveName()}
              className="flex-1 min-h-[48px] rounded-xl btn-primary text-sm font-semibold disabled:opacity-45"
            >
              {nameSaving ? 'Saving...' : 'Save Name'}
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Edit Email Sheet */}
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
              placeholder="Enter email address"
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
              className="flex-1 min-h-[48px] rounded-xl btn-primary text-sm font-semibold disabled:opacity-45"
            >
              {emailSaving ? 'Saving...' : 'Save Email'}
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Verify Email OTP Sheet */}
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
                Development Verification Mode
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
                className="w-full min-h-[48px] rounded-xl btn-primary text-sm font-semibold disabled:opacity-45"
              >
                {emailOtpBusy ? 'Verifying...' : 'Verify Email'}
              </button>
            </>
          )}
        </div>
      </BottomSheet>

      {/* Delete Account Sheet (MPIN + typed DELETE, retention-safe erasure) */}
      <BottomSheet
        open={deleteOpen}
        onClose={() => {
          if (deleteBusy) return;
          if (deleteOutcome) {
            setDeleteOpen(false);
            resetToIntroAfterDeletion();
            return;
          }
          setDeleteOpen(false);
          setDeleteError('');
        }}
        title={deleteOutcome ? 'Account Deactivated' : 'Delete Account'}
        subtitle={
          deleteOutcome
            ? 'Your personal details have been removed or anonymised'
            : 'Requires fresh MPIN verification and typed confirmation'
        }
      >
        {deleteOutcome ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl neo-inset space-y-2 text-xs text-[var(--rupyo-text-secondary)] leading-relaxed">
              <p className="font-semibold text-[var(--rupyo-text)] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--rupyo-success)] shrink-0" />
                <span>Deletion request completed</span>
              </p>
              <p>{deleteOutcome}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDeleteOpen(false);
                resetToIntroAfterDeletion();
              }}
              className="w-full btn-primary"
            >
              Return to Welcome
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-[var(--rupyo-crimson-bg)] border border-[var(--rupyo-crimson)]/30 text-[11.5px] text-[var(--rupyo-text-secondary)] leading-relaxed space-y-1">
              <p className="font-semibold text-[var(--rupyo-crimson)]">What happens when you delete:</p>
              <p>• Active sessions are revoked and active autopay mandates are cancelled.</p>
              <p>• Your personal info (name, email, mobile, PAN, avatar, biometric keys) is removed or anonymised.</p>
              <p>• Anonymised transaction, payment, loan, and grievance records are retained where required for legal and audit purposes.</p>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Enter your 4-digit MPIN
              </span>
              <PinInput
                length={4}
                value={deleteMpin}
                onChange={(next) => {
                  setDeleteMpin(next);
                  if (deleteError) setDeleteError('');
                }}
                masked
                label="MPIN to confirm deletion"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="delete-confirm-input" className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Type <strong className="text-[var(--rupyo-text)]">DELETE</strong> to confirm
              </label>
              <input
                id="delete-confirm-input"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => {
                  setDeleteConfirmText(e.target.value);
                  if (deleteError) setDeleteError('');
                }}
                placeholder="DELETE"
                className="rupyo-input text-sm tracking-[0.06em]"
              />
            </div>

            {deleteError && <p className="text-xs text-[var(--rupyo-crimson)]">{deleteError}</p>}

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteOpen(false)}
                className="flex-1 min-h-[48px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-sm font-medium text-[var(--rupyo-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteBusy || deleteMpin.length !== 4 || deleteConfirmText.trim() !== 'DELETE'}
                onClick={() => void handleDeleteAccount()}
                className="flex-1 min-h-[48px] rounded-xl bg-[var(--rupyo-crimson)] text-white text-sm font-semibold disabled:opacity-40"
              >
                {deleteBusy ? 'Processing...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* About / Terms / Privacy In-App Reading Sheet */}
      <BottomSheet
        open={Boolean(activeInfoDoc)}
        onClose={() => setInfoDoc(null)}
        title={activeInfoDoc?.title || ''}
        subtitle={activeInfoDoc?.subtitle}
      >
        {activeInfoDoc && (
          <div className="space-y-3.5 text-xs text-[var(--rupyo-text-secondary)] leading-relaxed">
            {activeInfoDoc.paragraphs.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
            <button type="button" onClick={() => setInfoDoc(null)} className="w-full btn-primary mt-2">
              Close
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
