import React, { useRef, useState } from 'react';
import {
  Bell,
  Camera,
  ChevronRight,
  Fingerprint,
  Globe,
  HelpCircle,
  KeyRound,
  LogOut,
  MessageSquareText,
  Moon,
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
import { maskMobile, maskPan } from '../../utils/formatters';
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
    showToast,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mpinModalOpen, setMpinModalOpen] = useState(false);
  const [nextMpin, setNextMpin] = useState('');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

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

  return (
    <div className="px-4 pt-5 pb-28 space-y-5">
      {/* Member Identity Card with Clean Default User Icon & Photo Upload/Remove */}
      <NeoCard className="p-5 space-y-4">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl neo-inset border border-[var(--rupyo-border)] overflow-hidden flex items-center justify-center shrink-0">
            {state.userProfile.avatarUrl ? (
              <img
                src={state.userProfile.avatarUrl}
                alt={state.userProfile.fullName}
                className="w-full h-full object-cover"
              />
            ) : (
              <User className="w-8 h-8 text-[var(--rupyo-accent)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold text-[var(--rupyo-text)] truncate">{state.userProfile.fullName}</h1>
            <p className="text-xs text-[var(--rupyo-muted)] truncate">{state.userProfile.email}</p>
            <p className="text-xs font-mono-tabular text-[var(--rupyo-text-secondary)] mt-1">
              {maskMobile(state.userProfile.mobile)} · PAN {maskPan(state.userProfile.pan)}
            </p>
            <p className="text-xs font-medium text-[var(--rupyo-accent)] mt-1">
              {state.userProfile.kycVerified
                ? '✓ KYC Verified · 750+ Member'
                : 'Credit Builder Member · Score < 750'}
            </p>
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
            className="flex-1 min-h-[42px] px-3 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
            <span>{state.userProfile.avatarUrl ? 'Change Photo' : 'Upload Photo'}</span>
          </button>
          {state.userProfile.avatarUrl && (
            <button
              type="button"
              onClick={() => void removeAvatar()}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#FF3B30]/10 border border-[#FF3B30]/35 text-xs font-medium text-[#FF3B30] flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          )}
        </div>
      </NeoCard>

      {/* Interface Appearance & Language Switchers */}
      <NeoCard className="p-4 space-y-4">
        <div className="space-y-2.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Interface Appearance</h2>
            <p className="text-xs text-[var(--rupyo-muted)]">Choose between Dark or White mode</p>
          </div>
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
            <button
              type="button"
              onClick={() => void setThemeMode('dark')}
              className={`min-h-[44px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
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
              className={`min-h-[44px] rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                state.themeMode === 'light'
                  ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                  : 'text-[var(--rupyo-muted)]'
              }`}
            >
              <Sun className="w-4 h-4" />
              <span>White Mode</span>
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--rupyo-border)] space-y-2.5">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--rupyo-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">{t(state.language, 'languageLabel')}</h2>
          </div>
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
            <button
              type="button"
              onClick={() => void setLanguage('en')}
              className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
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
              className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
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

      {/* Linked Summary */}
      <div className="grid grid-cols-2 gap-3">
        <NeoCard onClick={() => openRoute({ view: 'root' }, 'cards')} className="p-4 space-y-1">
          <p className="text-xs text-[var(--rupyo-muted)]">Linked Credit Cards</p>
          <p className="text-xl font-bold font-mono-tabular text-[var(--rupyo-text)]">
            {state.linkedCards.length} Cards
          </p>
          <p className="text-xs font-medium text-[var(--rupyo-accent)]">Manage cards →</p>
        </NeoCard>
        <NeoCard onClick={() => openRoute({ view: 'root' }, 'pay')} className="p-4 space-y-1">
          <p className="text-xs text-[var(--rupyo-muted)]">UPI Bank Accounts</p>
          <p className="text-xl font-bold font-mono-tabular text-[var(--rupyo-text)]">
            {state.bankAccounts.length} Linked
          </p>
          <p className="text-xs font-medium text-[var(--rupyo-accent)]">Manage VPAs →</p>
        </NeoCard>
      </div>

      {/* Security & Active Sessions */}
      <NeoCard className="p-4 space-y-3">
        <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Security &amp; Access</h2>

        <button
          type="button"
          onClick={() => setMpinModalOpen(true)}
          className="w-full min-h-[48px] py-2 flex items-center justify-between border-b border-[var(--rupyo-border)] text-left"
        >
          <div className="flex items-center gap-3">
            <KeyRound className="w-4 h-4 text-[var(--rupyo-accent)]" />
            <div>
              <p className="text-sm font-medium text-[var(--rupyo-text)]">Change 4-Digit MPIN</p>
              <p className="text-xs text-[var(--rupyo-muted)]">Salted scrypt protected · Used for payment auth</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
        </button>

        <div className="py-2 flex items-center justify-between gap-3 border-b border-[var(--rupyo-border)]">
          <div className="flex items-center gap-3">
            <Fingerprint className="w-4 h-4 text-[var(--rupyo-accent)]" />
            <div>
              <p className="text-sm font-medium text-[var(--rupyo-text)]">Biometric Authorization (WebAuthn)</p>
              <p className="text-xs text-[var(--rupyo-muted)]">Platform Touch ID / Face ID with MPIN fallback</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={state.authState.biometricEnabled}
            aria-label="Toggle biometric authorization"
            onClick={() => void handleToggleBiometric()}
            className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center shrink-0 ${
              state.authState.biometricEnabled ? 'bg-[#00E54F] justify-end' : 'bg-[var(--rupyo-border)] justify-start'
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
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#FF3B30]/15 text-[var(--rupyo-crimson)] font-medium shrink-0 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Revoke</span>
                </button>
              )}
            </div>
          ))}
        </div>
      </NeoCard>

      {/* DPDP Act Privacy & Consent Manager */}
      <NeoCard className="p-4 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">DPDP Privacy &amp; Consent Manager</h2>
          <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">
            Granular data permissions aligned with India&apos;s Digital Personal Data Protection Act
          </p>
        </div>

        <div className="space-y-2.5">
          {consentRows.map((row) => {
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
                    enabled ? 'bg-[#00E54F] justify-end' : 'bg-[var(--rupyo-border)] justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow" />
                </button>
              </div>
            );
          })}
        </div>
      </NeoCard>

      {/* Support & Account Controls */}
      <div className="space-y-2.5">
        <NeoCard onClick={() => openRoute({ view: 'support' })} className="p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <HelpCircle className="w-5 h-5 text-[var(--rupyo-accent)]" />
            <div>
              <p className="text-sm font-semibold text-[var(--rupyo-text)]">Support &amp; Grievance Redressal</p>
              <p className="text-xs text-[var(--rupyo-muted)]">3-tier helpdesk, email &amp; escalation officer</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
        </NeoCard>

        <button
          type="button"
          onClick={() => setResetConfirmOpen(true)}
          className="w-full min-h-[48px] rounded-2xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-semibold text-[var(--rupyo-amber)] flex items-center justify-center gap-2"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Restore Account Baseline</span>
        </button>

        <button
          type="button"
          onClick={() => void signOut()}
          className="w-full min-h-[48px] rounded-2xl bg-[var(--rupyo-surface)] border border-[#FF3B30]/35 text-xs font-semibold text-[var(--rupyo-crimson)] flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>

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
    </div>
  );
};
