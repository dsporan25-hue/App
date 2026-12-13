/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { SplashScreen as CapacitorSplash } from '@capacitor/splash-screen';
import { AppProvider, useApp } from './context/AppContext';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen, ProfileSetupScreen, SplashScreen } from './screens/AuthScreens';
import {
  CreateGroupScreen,
  DashboardScreen,
  GroupDashboardScreen,
  JoinGroupScreen,
  MyGroupsScreen,
} from './screens/DashboardAndGroupScreens';
import {
  AddCustomerScreen,
  CustomerDetailsScreen,
  CustomerLedgerScreen,
  CustomerListScreen,
} from './screens/CustomerScreens';
import {
  MilkEntryScreen,
  PaymentEntryScreen,
  SearchScreen,
  TransactionDetailsScreen,
  TransactionHistoryScreen,
} from './screens/TransactionScreens';
import {
  ApplicationSettingsScreen,
  HolidayCalendarScreen,
  MemberManagementScreen,
  MilkPriceSettingsScreen,
  ReportsScreen,
  TransactionIdSettingsScreen,
} from './screens/AdminAndSettingsScreens';

const ScreenRouter: React.FC = () => {
  const { authReady, firebaseUser, screen, navigate } = useApp();

  useEffect(() => {
    CapacitorSplash.hide().catch(() => {});
    const subPromise = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (screen !== 'dashboard' && screen !== 'login') {
        navigate('dashboard');
      } else if (!canGoBack) {
        CapacitorApp.exitApp().catch(() => {});
      }
    });
    return () => {
      void subPromise.then((h) => h.remove()).catch(() => {});
    };
  }, [screen, navigate]);

  if (!authReady || screen === 'splash') {
    return <SplashScreen />;
  }

  if (!firebaseUser || screen === 'login') {
    return <LoginScreen />;
  }

  const renderScreen = () => {
    switch (screen) {
      case 'profile-setup':
        return <ProfileSetupScreen />;
      case 'dashboard':
        return <DashboardScreen />;
      case 'my-groups':
        return <MyGroupsScreen />;
      case 'create-group':
        return <CreateGroupScreen />;
      case 'join-group':
        return <JoinGroupScreen />;
      case 'group-dashboard':
        return <GroupDashboardScreen />;
      case 'customers':
        return <CustomerListScreen />;
      case 'add-customer':
        return <AddCustomerScreen />;
      case 'customer-details':
        return <CustomerDetailsScreen />;
      case 'milk-entry':
        return <MilkEntryScreen />;
      case 'payment-entry':
        return <PaymentEntryScreen />;
      case 'customer-ledger':
        return <CustomerLedgerScreen />;
      case 'transactions':
        return <TransactionHistoryScreen />;
      case 'transaction-details':
        return <TransactionDetailsScreen />;
      case 'search':
        return <SearchScreen />;
      case 'tx-id-settings':
        return <TransactionIdSettingsScreen />;
      case 'milk-price-settings':
        return <MilkPriceSettingsScreen />;
      case 'reports':
        return <ReportsScreen />;
      case 'members':
        return <MemberManagementScreen />;
      case 'holidays':
        return <HolidayCalendarScreen />;
      case 'settings':
        return <ApplicationSettingsScreen />;
      default:
        return <DashboardScreen />;
    }
  };

  return <AppShell>{renderScreen()}</AppShell>;
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <ScreenRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
