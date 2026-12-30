/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import { BottomNav } from './components/layout/BottomNav';
import { RyoAiWidget } from './components/common/RyoAiWidget';
import { SkeletonBlock } from './components/common/SkeletonLoader';
import { Snackbar } from './components/common/Snackbar';
import { AppProvider, useApp } from './context/AppContext';

const CardsScreen = lazy(() => import('./screens/cards/CardsScreen').then((m) => ({ default: m.CardsScreen })));
const DashboardScreen = lazy(() =>
  import('./screens/dashboard/DashboardScreen').then((m) => ({ default: m.DashboardScreen }))
);
const OnboardingFlow = lazy(() =>
  import('./screens/onboarding/OnboardingFlow').then((m) => ({ default: m.OnboardingFlow }))
);
const AutopayScreen = lazy(() =>
  import('./screens/pay/AutopayScreen').then((m) => ({ default: m.AutopayScreen }))
);
const MerchantDirectoryScreen = lazy(() =>
  import('./screens/pay/MerchantDirectoryScreen').then((m) => ({ default: m.MerchantDirectoryScreen }))
);
const PayScreen = lazy(() => import('./screens/pay/PayScreen').then((m) => ({ default: m.PayScreen })));
const NotificationsScreen = lazy(() =>
  import('./screens/profile/NotificationsScreen').then((m) => ({ default: m.NotificationsScreen }))
);
const NotificationSettingsScreen = lazy(() =>
  import('./screens/profile/NotificationSettingsScreen').then((m) => ({ default: m.NotificationSettingsScreen }))
);
const BankAccountsScreen = lazy(() =>
  import('./screens/profile/BankAccountsScreen').then((m) => ({ default: m.BankAccountsScreen }))
);
const PrivacyConsentScreen = lazy(() =>
  import('./screens/profile/PrivacyConsentScreen').then((m) => ({ default: m.PrivacyConsentScreen }))
);
const ProfileScreen = lazy(() =>
  import('./screens/profile/ProfileScreen').then((m) => ({ default: m.ProfileScreen }))
);
const SupportChatScreen = lazy(() =>
  import('./screens/profile/SupportChatScreen').then((m) => ({ default: m.SupportChatScreen }))
);
const SupportScreen = lazy(() =>
  import('./screens/profile/SupportScreen').then((m) => ({ default: m.SupportScreen }))
);
const ProtectScreen = lazy(() =>
  import('./screens/protect/ProtectScreen').then((m) => ({ default: m.ProtectScreen }))
);
const RewardsScreen = lazy(() =>
  import('./screens/rewards/RewardsScreen').then((m) => ({ default: m.RewardsScreen }))
);
const CreditBuilderScreen = lazy(() =>
  import('./screens/score/CreditBuilderScreen').then((m) => ({ default: m.CreditBuilderScreen }))
);
const ScoreScreen = lazy(() => import('./screens/score/ScoreScreen').then((m) => ({ default: m.ScoreScreen })));

const ScreenLoadingFallback: React.FC = () => (
  <div className="px-5 pt-6 pb-24 space-y-4" aria-busy="true" aria-label="Loading screen">
    <SkeletonBlock className="h-8 w-40 rounded-xl" />
    <SkeletonBlock className="h-32 w-full rounded-2xl" />
    <SkeletonBlock className="h-24 w-full rounded-2xl" />
    <SkeletonBlock className="h-24 w-full rounded-2xl" />
  </div>
);

const RupyoShell: React.FC = () => {
  const { state, activeTab, subRoute } = useApp();

  const renderMainContent = () => {
    if (!state.authState.isAuthenticated) {
      return <OnboardingFlow />;
    }

    if (subRoute.view === 'protect') return <ProtectScreen />;
    if (subRoute.view === 'score') return <ScoreScreen />;
    if (subRoute.view === 'credit-builder') return <CreditBuilderScreen />;
    if (subRoute.view === 'autopay') return <AutopayScreen />;
    if (subRoute.view === 'merchants') return <MerchantDirectoryScreen />;
    if (subRoute.view === 'notifications') return <NotificationsScreen />;
    if (subRoute.view === 'notification-settings') return <NotificationSettingsScreen />;
    if (subRoute.view === 'support') return <SupportScreen />;
    if (subRoute.view === 'support-chat') return <SupportChatScreen initialTicketId={subRoute.ticketId} />;
    if (subRoute.view === 'bank-accounts') return <BankAccountsScreen />;
    if (subRoute.view === 'privacy-consent') return <PrivacyConsentScreen />;

    switch (activeTab) {
      case 'home':
        return <DashboardScreen />;
      case 'cards':
        return <CardsScreen />;
      case 'pay':
        return <PayScreen />;
      case 'rewards':
        return <RewardsScreen />;
      case 'profile':
        return <ProfileScreen />;
      default:
        return <DashboardScreen />;
    }
  };

  const showBottomNav = state.authState.isAuthenticated;
  const showFloatingRyo = showBottomNav && activeTab === 'home' && subRoute.view === 'root';

  return (
    <div className="min-h-screen w-full bg-[var(--rupyo-backdrop)] flex flex-col items-center justify-center sm:py-6 sm:px-4 transition-colors duration-200">
      {/* Centered Mobile Shell (mobile full-width, tablet 480px, desktop 430px) */}
      <div className="w-full md:max-w-[480px] lg:max-w-[430px] min-h-screen sm:min-h-[820px] sm:max-h-[900px] sm:rounded-[30px] bg-[var(--rupyo-shell)] sm:border sm:border-[var(--rupyo-border)] sm:shadow-[0_24px_70px_rgba(0,0,0,0.12)] dark:sm:shadow-[0_32px_90px_rgba(0,0,0,0.58)] flex flex-col overflow-hidden relative transition-colors duration-200">
        <main className="flex-1 overflow-y-auto no-scrollbar">
          <Suspense fallback={<ScreenLoadingFallback />}>{renderMainContent()}</Suspense>
        </main>
        {showFloatingRyo && <RyoAiWidget />}
        {showBottomNav && <BottomNav />}
      </div>

      <p className="hidden sm:block mt-3 text-[11px] tracking-[0.06em] uppercase text-[var(--rupyo-muted)] text-center">
        RUPYO · Credit, Payments &amp; Financial Command
      </p>

      <Snackbar />
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <RupyoShell />
    </AppProvider>
  );
}
