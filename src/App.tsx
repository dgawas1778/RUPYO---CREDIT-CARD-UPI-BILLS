/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { BottomNav } from './components/layout/BottomNav';
import { RyoAiWidget } from './components/common/RyoAiWidget';
import { Snackbar } from './components/common/Snackbar';
import { AppProvider, useApp } from './context/AppContext';
import { CardsScreen } from './screens/cards/CardsScreen';
import { DashboardScreen } from './screens/dashboard/DashboardScreen';
import { OnboardingFlow } from './screens/onboarding/OnboardingFlow';
import { AutopayScreen } from './screens/pay/AutopayScreen';
import { MerchantDirectoryScreen } from './screens/pay/MerchantDirectoryScreen';
import { PayScreen } from './screens/pay/PayScreen';
import { NotificationsScreen } from './screens/profile/NotificationsScreen';
import { NotificationSettingsScreen } from './screens/profile/NotificationSettingsScreen';
import { BankAccountsScreen } from './screens/profile/BankAccountsScreen';
import { PrivacyConsentScreen } from './screens/profile/PrivacyConsentScreen';
import { ProfileScreen } from './screens/profile/ProfileScreen';
import { SupportChatScreen } from './screens/profile/SupportChatScreen';
import { SupportScreen } from './screens/profile/SupportScreen';
import { ProtectScreen } from './screens/protect/ProtectScreen';
import { RewardsScreen } from './screens/rewards/RewardsScreen';
import { CreditBuilderScreen } from './screens/score/CreditBuilderScreen';
import { ScoreScreen } from './screens/score/ScoreScreen';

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
        <main className="flex-1 overflow-y-auto no-scrollbar">{renderMainContent()}</main>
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
