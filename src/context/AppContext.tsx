import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { INITIAL_PREAUTH_STATE } from '../data/mockData';
import { apiFetch, getAuthToken, setAuthToken } from '../services/apiClient';
import { paymentService, PaymentStatusCheckResult } from '../services/paymentService';
import {
  AppState,
  BillCategory,
  BureauName,
  ConsentPreferences,
  LanguageMode,
  MainTab,
  NotificationPreferences,
  OnboardingStep,
  SubRoute,
  ThemeMode,
  TransactionStatus,
  UserProfile,
} from '../types';

const UI_PREFS_KEY = 'rupyo_ui_prefs_v1';
const LEGACY_STATE_KEY = 'rupyo_prototype_state_v2';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'emerald' | 'amber' | 'crimson';
}

interface AppContextValue {
  state: AppState;
  activeTab: MainTab;
  subRoute: SubRoute;
  payViewMode: 'scan' | 'history';
  setPayViewMode: (mode: 'scan' | 'history') => void;
  openPayHistory: () => void;
  toast: ToastMessage | null;
  showToast: (text: string, tone?: 'emerald' | 'amber' | 'crimson') => void;
  clearToast: () => void;
  setActiveTab: (tab: MainTab) => void;
  openRoute: (route: SubRoute, tab?: MainTab) => void;
  goBack: () => void;
  // Server state hydration
  applyAuthenticatedSession: (token: string, serverState: AppState) => void;
  replaceServerState: (serverState: AppState) => void;
  refreshState: () => Promise<void>;
  // Theme & Language
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  setLanguage: (lang: LanguageMode) => Promise<void>;
  // Onboarding & Auth
  setOnboardingStep: (step: OnboardingStep) => void;
  setAuthMode: (mode: 'signup' | 'signin') => void;
  updateUserProfile: (patch: Partial<UserProfile>) => void;
  updateSecurityConfig: (patch: { mpin?: string; biometricEnabled?: boolean }) => Promise<void>;
  toggleConsent: (key: keyof ConsentPreferences, value?: boolean) => Promise<void>;
  toggleNotificationPref: (key: keyof NotificationPreferences, value?: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  resetToIntroAfterDeletion: () => void;
  revokeSession: (sessionId: string) => Promise<void>;
  revokeOtherSessions: () => Promise<void>;
  // Profile Avatar
  uploadAvatar: (dataUrl: string) => Promise<void>;
  removeAvatar: () => Promise<void>;
  // Cards & OTP-gated Controls
  toggleCardSettingWithOtp: (params: {
    cardId: string;
    setting: 'autopayEnabled' | 'cardFrozen' | 'internationalEnabled';
    otpSessionId: string;
    otp: string;
  }) => Promise<void>;
  // Banks
  setPrimaryBank: (bankId: string) => Promise<void>;
  toggleUpiLite: (bankId: string) => Promise<void>;
  updateBankVpa: (bankId: string, newVpa: string) => Promise<void>;
  linkBankAccount: (bankName: string, accountLastFour: string, vpa: string, nickname?: string) => Promise<void>;
  // Bureau, Credit Builder & Shield
  setSelectedBureau: (bureau: BureauName) => void;
  resolveProtectAlert: (alertId: string) => Promise<void>;
  toggleCreditBuilderGoal: (goalId: string) => Promise<void>;
  // Rewards & Cashback
  redeemCashbackWallet: () => Promise<void>;
  spinWheel: () => Promise<{ chosenIdx: number; prize: { id?: string; label: string; coins: number } } | null>;
  claimScratchReward: () => Promise<{ coins: number; label: string } | null>;
  redeemVoucher: (voucherId: string) => Promise<boolean>;
  // Notifications
  markNotificationRead: (notifId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  // Pending Status Check & Legacy Reconciliation
  checkPendingTransactionStatus: (txnId: string) => Promise<PaymentStatusCheckResult>;
  reconcilePendingTransaction: (txnId: string, outcome: 'Success' | 'Failed') => Promise<void>;
  // Convenience status helper
  lastOutcomeRefreshPending: (status: TransactionStatus) => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

function loadUiPrefs(): { themeMode: ThemeMode; language: LanguageMode } {
  try {
    // Purge legacy plaintext PII storage if present from earlier client-only version
    localStorage.removeItem(LEGACY_STATE_KEY);
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return { themeMode: 'dark', language: 'en' };
    const parsed = JSON.parse(raw) as Partial<{ themeMode: ThemeMode; language: LanguageMode }>;
    return {
      themeMode: parsed.themeMode === 'light' ? 'light' : 'dark',
      language: parsed.language === 'hi' ? 'hi' : 'en',
    };
  } catch {
    return { themeMode: 'dark', language: 'en' };
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialPrefs = loadUiPrefs();
  const [state, setState] = useState<AppState>({
    ...INITIAL_PREAUTH_STATE,
    themeMode: initialPrefs.themeMode,
    language: initialPrefs.language,
  });
  const [activeTab, setActiveTabState] = useState<MainTab>('home');
  const [subRoute, setSubRoute] = useState<SubRoute>({ view: 'root' });
  const [payViewMode, setPayViewMode] = useState<'scan' | 'history'>('scan');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', state.themeMode === 'dark');
    try {
      localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ themeMode: state.themeMode, language: state.language }));
    } catch {
      // Ignore storage quota restrictions
    }
  }, [state.themeMode, state.language]);

  const showToast = useCallback((text: string, tone: 'emerald' | 'amber' | 'crimson' = 'emerald') => {
    setToast({ id: Date.now(), text, tone });
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const applyAuthenticatedSession = useCallback((token: string, serverState: AppState) => {
    setAuthToken(token);
    setState(serverState);
    setActiveTabState('home');
    setSubRoute({ view: 'root' });
  }, []);

  const replaceServerState = useCallback((serverState: AppState) => {
    setState(serverState);
  }, []);

  const refreshState = useCallback(async () => {
    if (!getAuthToken()) return;
    const res = await apiFetch<{ state: AppState }>('/api/state');
    setState(res.state);
  }, []);

  const setActiveTab = useCallback((tab: MainTab) => {
    setActiveTabState(tab);
    setSubRoute({ view: 'root' });
    if (tab === 'pay') {
      setPayViewMode('scan');
    }
  }, []);

  const openPayHistory = useCallback(() => {
    setPayViewMode('history');
    setActiveTabState('pay');
    setSubRoute({ view: 'root' });
  }, []);

  const openRoute = useCallback((route: SubRoute, tab?: MainTab) => {
    if (tab) setActiveTabState(tab);
    setSubRoute(route);
  }, []);

  const goBack = useCallback(() => {
    setSubRoute({ view: 'root' });
  }, []);

  const setThemeMode = useCallback(
    async (themeMode: ThemeMode) => {
      setState((prev) => ({ ...prev, themeMode }));
      if (getAuthToken()) {
        try {
          const res = await apiFetch<{ state: AppState }>('/api/preferences', {
            method: 'PATCH',
            body: { themeMode },
          });
          setState(res.state);
        } catch {
          // Keep optimistic UI theme
        }
      }
      showToast(`Switched to ${themeMode === 'dark' ? 'Dark' : 'White'} Mode`, 'emerald');
    },
    [showToast]
  );

  const setLanguage = useCallback(
    async (language: LanguageMode) => {
      setState((prev) => ({ ...prev, language }));
      if (getAuthToken()) {
        try {
          const res = await apiFetch<{ state: AppState }>('/api/preferences', {
            method: 'PATCH',
            body: { language },
          });
          setState(res.state);
        } catch {
          // Keep UI language
        }
      }
      showToast(language === 'hi' ? 'भाषा हिंदी में बदली गई' : 'Language set to English', 'emerald');
    },
    [showToast]
  );

  const setOnboardingStep = useCallback((step: OnboardingStep) => {
    setState((prev) => ({
      ...prev,
      authState: { ...prev.authState, onboardingStep: step },
    }));
  }, []);

  const setAuthMode = useCallback((authMode: 'signup' | 'signin') => {
    setState((prev) => ({
      ...prev,
      authState: { ...prev.authState, authMode },
    }));
  }, []);

  const updateUserProfile = useCallback((patch: Partial<UserProfile>) => {
    setState((prev) => ({
      ...prev,
      userProfile: { ...prev.userProfile, ...patch },
    }));
  }, []);

  const updateSecurityConfig = useCallback(
    async (patch: { mpin?: string; biometricEnabled?: boolean }) => {
      if (!getAuthToken()) {
        setState((prev) => ({
          ...prev,
          authState: {
            ...prev.authState,
            biometricEnabled: patch.biometricEnabled ?? prev.authState.biometricEnabled,
          },
        }));
        return;
      }
      const res = await apiFetch<{ state: AppState }>('/api/preferences', {
        method: 'PATCH',
        body: patch,
      });
      setState(res.state);
    },
    []
  );

  const toggleConsent = useCallback(
    async (key: keyof ConsentPreferences, value?: boolean) => {
      const nextPrefs: ConsentPreferences = {
        ...state.consentPreferences,
        [key]: typeof value === 'boolean' ? value : !state.consentPreferences[key],
      };
      setState((prev) => ({ ...prev, consentPreferences: nextPrefs }));
      if (getAuthToken()) {
        const res = await apiFetch<{ state: AppState }>('/api/preferences', {
          method: 'PATCH',
          body: { consentPreferences: nextPrefs },
        });
        setState(res.state);
      }
    },
    [state.consentPreferences]
  );

  const toggleNotificationPref = useCallback(
    async (key: keyof NotificationPreferences, value?: boolean) => {
      const defaults: NotificationPreferences = {
        billReminders: true,
        paymentAlerts: true,
        securityAlerts: true,
        rewardsOffers: true,
        scoreUpdates: true,
      };
      const current = state.notificationPreferences || defaults;
      const nextPrefs: NotificationPreferences = {
        ...current,
        [key]: typeof value === 'boolean' ? value : !current[key],
      };
      setState((prev) => ({ ...prev, notificationPreferences: nextPrefs }));
      if (getAuthToken()) {
        const res = await apiFetch<{ state: AppState }>('/api/preferences', {
          method: 'PATCH',
          body: { notificationPreferences: nextPrefs },
        });
        setState(res.state);
      }
    },
    [state.notificationPreferences]
  );

  const resetToIntroAfterDeletion = useCallback(() => {
    setAuthToken(null);
    setState((prev) => ({
      ...INITIAL_PREAUTH_STATE,
      themeMode: prev.themeMode,
      language: prev.language,
      authState: {
        ...INITIAL_PREAUTH_STATE.authState,
        onboardingStep: 'SCR-02',
      },
    }));
    setActiveTabState('home');
    setSubRoute({ view: 'root' });
  }, []);

  const signOut = useCallback(async () => {
    try {
      if (getAuthToken()) {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // Clear local session regardless
    }
    setAuthToken(null);
    setState((prev) => ({
      ...INITIAL_PREAUTH_STATE,
      themeMode: prev.themeMode,
      language: prev.language,
      authState: {
        ...INITIAL_PREAUTH_STATE.authState,
        onboardingStep: 'SCR-02',
      },
    }));
    setActiveTabState('home');
    setSubRoute({ view: 'root' });
    showToast('Signed out securely', 'amber');
  }, [showToast]);

  const revokeSession = useCallback(
    async (sessionId: string) => {
      const res = await apiFetch<{ state: AppState }>(`/api/auth/sessions/${sessionId}/revoke`, {
        method: 'POST',
      });
      setState(res.state);
      showToast('Device session revoked', 'emerald');
    },
    [showToast]
  );

  const revokeOtherSessions = useCallback(async () => {
    const res = await apiFetch<{ revokedCount: number; state: AppState }>('/api/auth/sessions/revoke-others', {
      method: 'POST',
    });
    setState(res.state);
    showToast(
      res.revokedCount > 0
        ? `Signed out ${res.revokedCount} other session${res.revokedCount > 1 ? 's' : ''}`
        : 'No other active sessions found',
      'emerald'
    );
  }, [showToast]);

  const uploadAvatar = useCallback(
    async (dataUrl: string) => {
      const res = await apiFetch<{ state: AppState }>('/api/profile/avatar', {
        method: 'POST',
        body: { avatarData: dataUrl },
      });
      setState(res.state);
      showToast('Profile photo updated', 'emerald');
    },
    [showToast]
  );

  const removeAvatar = useCallback(async () => {
    const res = await apiFetch<{ state: AppState }>('/api/profile/avatar', {
      method: 'DELETE',
    });
    setState(res.state);
    showToast('Profile photo removed', 'amber');
  }, [showToast]);

  const toggleCardSettingWithOtp = useCallback(
    async (params: {
      cardId: string;
      setting: 'autopayEnabled' | 'cardFrozen' | 'internationalEnabled';
      otpSessionId: string;
      otp: string;
    }) => {
      const res = await apiFetch<{ state: AppState }>(`/api/cards/${params.cardId}/toggle-setting`, {
        method: 'POST',
        body: {
          setting: params.setting,
          otpSessionId: params.otpSessionId,
          otp: params.otp,
        },
      });
      setState(res.state);
      showToast('Card security control updated after OTP verification', 'emerald');
    },
    [showToast]
  );

  const setPrimaryBank = useCallback(
    async (bankId: string) => {
      const res = await apiFetch<{ state: AppState }>(`/api/banks/${bankId}/primary`, { method: 'POST' });
      setState(res.state);
      showToast('Primary UPI bank updated', 'emerald');
    },
    [showToast]
  );

  const toggleUpiLite = useCallback(
    async (bankId: string) => {
      const res = await apiFetch<{ state: AppState }>(`/api/banks/${bankId}/upi-lite`, { method: 'POST' });
      setState(res.state);
      showToast('UPI Lite preference updated', 'emerald');
    },
    [showToast]
  );

  const updateBankVpa = useCallback(
    async (bankId: string, newVpa: string) => {
      const res = await apiFetch<{ state: AppState }>(`/api/banks/${bankId}/vpa`, {
        method: 'POST',
        body: { vpa: newVpa },
      });
      setState(res.state);
      showToast(`Custom VPA set to ${newVpa}`, 'emerald');
    },
    [showToast]
  );

  const linkBankAccount = useCallback(
    async (bankName: string, lastFour: string, vpa: string, nickname?: string) => {
      const res = await apiFetch<{ state: AppState }>('/api/banks/link', {
        method: 'POST',
        body: { bankName, lastFour, vpa, nickname },
      });
      setState(res.state);
      showToast(`${bankName} linked to UPI`, 'emerald');
    },
    [showToast]
  );

  const setSelectedBureau = useCallback((bureau: BureauName) => {
    setState((prev) => ({ ...prev, selectedBureau: bureau }));
  }, []);

  const resolveProtectAlert = useCallback(
    async (alertId: string) => {
      const res = await apiFetch<{ state: AppState }>(`/api/alerts/${alertId}/resolve`, { method: 'POST' });
      setState(res.state);
      showToast('Dispute logged & alert marked resolved', 'emerald');
    },
    [showToast]
  );

  const toggleCreditBuilderGoal = useCallback(async (goalId: string) => {
    const res = await apiFetch<{ state: AppState }>('/api/credit-builder/toggle-goal', {
      method: 'POST',
      body: { goalId },
    });
    setState(res.state);
  }, []);

  const redeemCashbackWallet = useCallback(async () => {
    const res = await apiFetch<{ redeemedAmount: number; state: AppState }>('/api/cashback/redeem', {
      method: 'POST',
    });
    setState(res.state);
    showToast(`Transferred ₹${res.redeemedAmount.toLocaleString('en-IN')} cashback to your primary bank account`, 'emerald');
  }, [showToast]);

  const spinWheel = useCallback(async () => {
    try {
      const res = await apiFetch<{
        chosenIdx: number;
        prize: { id?: string; label: string; coins: number };
        state: AppState;
      }>('/api/rewards/spin', { method: 'POST' });
      setTimeout(() => {
        setState(res.state);
        if (res.prize.coins > 0) {
          showToast(`Won ${res.prize.label}.`, 'emerald');
        } else {
          showToast('Better luck next time.', 'amber');
        }
      }, 2800);
      return { chosenIdx: res.chosenIdx, prize: res.prize };
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to spin right now', 'crimson');
      return null;
    }
  }, [showToast]);

  const claimScratchReward = useCallback(async () => {
    try {
      const res = await apiFetch<{ coins: number; label?: string; state: AppState }>('/api/rewards/scratch', {
        method: 'POST',
      });
      setState(res.state);
      const label = res.label || (res.coins > 0 ? `${res.coins} Coins` : 'Better Luck Next Time');
      if (res.coins > 0) {
        showToast(`Scratch reward: ${label}.`, 'emerald');
      } else {
        showToast('Better luck next time.', 'amber');
      }
      return { coins: res.coins, label };
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to reveal scratch card', 'crimson');
      return null;
    }
  }, [showToast]);

  const redeemVoucher = useCallback(
    async (voucherId: string): Promise<boolean> => {
      try {
        const res = await apiFetch<{ state: AppState }>(`/api/rewards/vouchers/${voucherId}/redeem`, {
          method: 'POST',
        });
        setState(res.state);
        showToast('Voucher promo code unlocked', 'emerald');
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to redeem voucher', 'crimson');
        return false;
      }
    },
    [showToast]
  );

  const markNotificationRead = useCallback(async (notifId: string) => {
    const res = await apiFetch<{ state: AppState }>(`/api/notifications/${notifId}/read`, { method: 'POST' });
    setState(res.state);
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    const res = await apiFetch<{ state: AppState }>('/api/notifications/read-all', { method: 'POST' });
    setState(res.state);
    showToast('All notifications marked as read', 'emerald');
  }, [showToast]);

  const checkPendingTransactionStatus = useCallback(
    async (txnId: string): Promise<PaymentStatusCheckResult> => {
      const res = await paymentService.checkPaymentStatus(txnId);
      if (res.state) {
        setState(res.state);
      }
      if (res.status === 'Success') {
        showToast(res.reason || 'Payment confirmed settled.', 'emerald');
      } else if (res.status === 'Failed') {
        showToast(res.reason || 'Payment failed; hold released.', 'amber');
      }
      return res;
    },
    [showToast]
  );

  const reconcilePendingTransaction = useCallback(
    async (txnId: string, outcome: 'Success' | 'Failed') => {
      const res = await apiFetch<{ ok: boolean; status: string; state: AppState }>(
        `/api/payments/${txnId}/reconcile`,
        {
          method: 'POST',
          body: { outcome },
        }
      );
      setState(res.state);
      showToast(
        outcome === 'Success'
          ? 'Pending payment settled cleanly (no duplicate debit)'
          : 'Hold released back to your available bank balance',
        outcome === 'Success' ? 'emerald' : 'amber'
      );
    },
    [showToast]
  );

  const lastOutcomeRefreshPending = useCallback((_status: TransactionStatus) => {
    // Kept for optional hooks
  }, []);

  return (
    <AppContext.Provider
      value={{
        state,
        activeTab,
        subRoute,
        payViewMode,
        setPayViewMode,
        openPayHistory,
        toast,
        showToast,
        clearToast,
        setActiveTab,
        openRoute,
        goBack,
        applyAuthenticatedSession,
        replaceServerState,
        refreshState,
        setThemeMode,
        setLanguage,
        setOnboardingStep,
        setAuthMode,
        updateUserProfile,
        updateSecurityConfig,
        toggleConsent,
        toggleNotificationPref,
        signOut,
        resetToIntroAfterDeletion,
        revokeSession,
        revokeOtherSessions,
        uploadAvatar,
        removeAvatar,
        toggleCardSettingWithOtp,
        setPrimaryBank,
        toggleUpiLite,
        updateBankVpa,
        linkBankAccount,
        setSelectedBureau,
        resolveProtectAlert,
        toggleCreditBuilderGoal,
        redeemCashbackWallet,
        spinWheel,
        claimScratchReward,
        redeemVoucher,
        markNotificationRead,
        markAllNotificationsRead,
        checkPendingTransactionStatus,
        reconcilePendingTransaction,
        lastOutcomeRefreshPending,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
