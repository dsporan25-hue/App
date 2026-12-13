import React, { useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  CreditCard,
  Droplets,
  FileBarChart2,
  Home,
  Layers,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Settings,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { AppScreen } from '../types';

const ICON_PATH = '/src/assets/images/milk_khata_icon_1797150444673.jpg';

export const BrandLogo: React.FC<{ size?: 'sm' | 'md' | 'lg' }> = ({ size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const dim = size === 'sm' ? 'w-8 h-8 rounded-lg' : size === 'lg' ? 'w-16 h-16 rounded-2xl' : 'w-9 h-9 rounded-xl';

  if (imgFailed) {
    return (
      <div className={`${dim} bg-emerald-900 text-white flex items-center justify-center shrink-0`}>
        <Droplets className={size === 'lg' ? 'w-8 h-8' : 'w-5 h-5'} />
      </div>
    );
  }

  return (
    <img
      src={ICON_PATH}
      alt="Milk Khata"
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`${dim} object-cover shrink-0 border border-emerald-900/10`}
    />
  );
};

interface NavItem {
  id: AppScreen;
  label: string;
  icon: React.FC<{ className?: string }>;
  requiresGroup?: boolean;
}

const SIDEBAR_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'my-groups', label: 'My Groups', icon: Layers },
  { id: 'group-dashboard', label: 'Group Ledger', icon: BookOpen, requiresGroup: true },
  { id: 'customers', label: 'Customers', icon: Users, requiresGroup: true },
  { id: 'milk-entry', label: 'Milk Entry', icon: Droplets, requiresGroup: true },
  { id: 'payment-entry', label: 'Payment Entry', icon: CreditCard, requiresGroup: true },
  { id: 'transactions', label: 'Transactions', icon: BookOpen, requiresGroup: true },
  { id: 'reports', label: 'Reports', icon: FileBarChart2, requiresGroup: true },
  { id: 'holidays', label: 'Holiday Calendar', icon: CalendarDays, requiresGroup: true },
  { id: 'search', label: 'Global Search', icon: Search },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    screen,
    navigate,
    publicProfile,
    activeGroup,
    activeMember,
    memberships,
    activeGroupId,
    setActiveGroupId,
    isOnline,
    offlineQueue,
    isSyncingQueue,
    syncQueueNow,
    toast,
    clearToast,
    logout,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeMemberships = memberships.filter((m) => m.status === 'active');

  const handleNav = (id: AppScreen) => {
    setMobileMenuOpen(false);
    navigate(id);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200">
          <BrandLogo size="sm" />
          <span className="font-display font-bold text-lg tracking-tight text-slate-900 whitespace-nowrap">
            Milk Khata
          </span>
        </div>

        {/* Active Group Selector */}
        {activeMemberships.length > 0 && (
          <div className="px-4 py-3 border-b border-slate-100">
            <label htmlFor="desktop-group-select" className="block text-xs font-medium text-slate-500 mb-1.5">
              Active Group
            </label>
            <select
              id="desktop-group-select"
              value={activeGroupId ?? ''}
              onChange={(e) => {
                setActiveGroupId(e.target.value || null);
              }}
              className="w-full h-10 px-3 text-sm font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-800"
            >
              {activeMemberships.map((m) => (
                <option key={m.groupId} value={m.groupId}>
                  {m.groupName} ({m.role === 'admin' ? 'Admin' : 'Member'})
                </option>
              ))}
            </select>
            {activeGroup && activeMember && (
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                <span>৳{activeGroup.milkPrice}/{activeGroup.defaultUnit}</span>
                <span aria-hidden="true">·</span>
                <span>ID {activeMember.minDigits}–{activeMember.maxDigits}d</span>
              </div>
            )}
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {SIDEBAR_NAV.map((item) => {
            if (item.requiresGroup && !activeGroupId) return null;
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium text-slate-900 truncate max-w-[140px]">
              {publicProfile?.displayName || 'Account'}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 text-slate-600 hover:text-red-600 font-medium transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-400">Poran Studio · Asia/Dhaka</p>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Top Header Bar (3-zone on Desktop, Compact on Mobile) */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-6 pt-safe">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-slate-700 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden flex items-center gap-2 min-w-0">
              <BrandLogo size="sm" />
              <span className="font-display font-bold text-base text-slate-900 truncate">
                {activeGroup ? activeGroup.name : 'Milk Khata'}
              </span>
            </div>
            <div className="hidden lg:flex items-center gap-2 text-sm text-slate-500 min-w-0">
              <span className="font-medium text-slate-900 whitespace-nowrap">
                {activeGroup ? activeGroup.name : 'All Dairy Groups'}
              </span>
              {activeMember && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="whitespace-nowrap">
                    {activeMember.role === 'admin' ? 'Admin' : `Member #${activeMember.memberOrder}`}
                  </span>
                </>
              )}
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => handleNav('dashboard')}
              className="hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Overview
            </button>
            {activeGroupId && (
              <>
                <button
                  type="button"
                  onClick={() => handleNav('customers')}
                  className="hover:text-slate-900 whitespace-nowrap shrink-0"
                >
                  Customers
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('reports')}
                  className="hover:text-slate-900 whitespace-nowrap shrink-0"
                >
                  Reports
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => handleNav('search')}
              className="hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Search
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {activeGroupId ? (
              <button
                type="button"
                onClick={() => handleNav('milk-entry')}
                className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium text-white bg-emerald-900 rounded-xl hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
              >
                Add Milk
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleNav('create-group')}
                className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium text-white bg-emerald-900 rounded-xl hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
              >
                New Group
              </button>
            )}
          </div>
        </header>

        {/* Real Offline / Pending Queue Banner (only displayed when offline or items queued) */}
        {(!isOnline || offlineQueue.length > 0) && (
          <div
            className={`px-4 lg:px-8 py-2.5 border-b text-xs sm:text-sm flex items-center justify-between gap-4 ${
              !isOnline
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {!isOnline && <WifiOff className="w-4 h-4 shrink-0" />}
              <span>
                {!isOnline
                  ? `Offline mode active. ${offlineQueue.length} queued transaction(s) will sync automatically when internet returns.`
                  : `${offlineQueue.length} offline transaction(s) waiting to sync permanent Transaction IDs.`}
              </span>
            </div>
            {isOnline && offlineQueue.length > 0 && (
              <button
                type="button"
                disabled={isSyncingQueue}
                onClick={() => void syncQueueNow()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-900 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingQueue ? 'animate-spin' : ''}`} />
                <span>{isSyncingQueue ? 'Syncing...' : 'Sync Now'}</span>
              </button>
            )}
          </div>
        )}

        {/* Toast Feedback */}
        {toast && (
          <div className="px-4 lg:px-8 pt-4">
            <div
              role="status"
              className={`max-w-6xl mx-auto px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-4 ${
                toast.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : toast.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-slate-100 border-slate-200 text-slate-900'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={clearToast}
                aria-label="Dismiss notification"
                className="p-1 hover:opacity-75"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Main Scrollable Page Viewport */}
        <main className="flex-1 px-4 lg:px-8 py-6 pb-24 lg:pb-10">
          <div className="max-w-6xl mx-auto">{children}</div>
        </main>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <BrandLogo size="sm" />
                <span className="font-display font-bold text-base text-slate-900">Milk Khata</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {activeMemberships.length > 0 && (
              <div className="p-4 border-b border-slate-100">
                <label htmlFor="mobile-group-select" className="block text-xs font-medium text-slate-500 mb-1.5">
                  Active Group
                </label>
                <select
                  id="mobile-group-select"
                  value={activeGroupId ?? ''}
                  onChange={(e) => setActiveGroupId(e.target.value || null)}
                  className="w-full h-11 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                >
                  {activeMemberships.map((m) => (
                    <option key={m.groupId} value={m.groupId}>
                      {m.groupName} ({m.role === 'admin' ? 'Admin' : 'Member'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {SIDEBAR_NAV.map((item) => {
                if (item.requiresGroup && !activeGroupId) return null;
                const Icon = item.icon;
                const active = screen === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-xl ${
                      active ? 'bg-emerald-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-4 border-t border-slate-200 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700 truncate">
                {publicProfile?.displayName}
              </span>
              <button
                type="button"
                onClick={() => void logout()}
                className="min-h-[40px] px-3 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (Compact <= 15% mobile height) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe">
        <div className="grid grid-cols-5 h-16 items-center">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 ${
              screen === 'dashboard' ? 'text-emerald-900 font-semibold' : 'text-slate-500'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px]">Home</span>
          </button>
          <button
            type="button"
            onClick={() => handleNav(activeGroupId ? 'customers' : 'my-groups')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 ${
              screen === 'customers' || screen === 'my-groups'
                ? 'text-emerald-900 font-semibold'
                : 'text-slate-500'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[10px]">{activeGroupId ? 'Customers' : 'Groups'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleNav(activeGroupId ? 'milk-entry' : 'create-group')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 ${
              screen === 'milk-entry' ? 'text-emerald-900 font-semibold' : 'text-slate-500'
            }`}
          >
            <Droplets className="w-5 h-5" />
            <span className="text-[10px]">{activeGroupId ? 'Milk' : 'Create'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleNav(activeGroupId ? 'payment-entry' : 'join-group')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 ${
              screen === 'payment-entry' ? 'text-emerald-900 font-semibold' : 'text-slate-500'
            }`}
          >
            <CreditCard className="w-5 h-5" />
            <span className="text-[10px]">{activeGroupId ? 'Payment' : 'Join'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleNav('settings')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 ${
              screen === 'settings' ? 'text-emerald-900 font-semibold' : 'text-slate-500'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span className="text-[10px]">Settings</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
