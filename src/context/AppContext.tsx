import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Network } from '@capacitor/network';
import { auth, db, googleProvider, handleFirestoreError, OperationType, testConnection } from '../lib/firebase';
import {
  loadGroupSnapshotOnce,
  syncSingleOfflinePayload,
  syncUserOnSignIn,
} from '../services/firestoreService';
import type {
  AdjustmentTransaction,
  AppScreen,
  AuditLog,
  Customer,
  Group,
  GroupMember,
  HolidayEntry,
  MilkTransaction,
  OfflineQueuePayload,
  PaymentTransaction,
  PriceHistoryEntry,
  UserGroupMembership,
  UserPrivate,
  UserPublic,
} from '../types';
import {
  loadOfflineQueue,
  queueItemsToTempTransactions,
  removeOfflineItem,
  updateOfflineItemStatus,
} from '../utils/offlineQueue';
import { computeGroupFinancialTotals, sortTransactionsChronologically } from '../utils/accounting';

export interface GlobalGroupBundle {
  membership: UserGroupMembership;
  group: Group | null;
  customers: Customer[];
  milkTransactions: MilkTransaction[];
  paymentTransactions: PaymentTransaction[];
  adjustmentTransactions: AdjustmentTransaction[];
}

interface AppContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  publicProfile: UserPublic | null;
  privateProfile: UserPrivate | null;
  needsProfileSetup: boolean;
  setNeedsProfileSetup: (v: boolean) => void;
  refreshUserProfile: () => Promise<void>;

  screen: AppScreen;
  navigate: (screen: AppScreen, opts?: { customerId?: string; transactionDocId?: string; txType?: 'milk_sale' | 'payment' | 'adjustment'; groupId?: string }) => void;
  selectedCustomerId: string | null;
  selectedTransactionRef: { docId: string; txType: 'milk_sale' | 'payment' | 'adjustment'; groupId?: string } | null;

  memberships: UserGroupMembership[];
  activeGroupId: string | null;
  setActiveGroupId: (id: string | null) => void;
  activeGroup: Group | null;
  activeMember: GroupMember | null;
  members: GroupMember[];
  customers: Customer[];
  milkTransactions: MilkTransaction[];
  paymentTransactions: PaymentTransaction[];
  adjustmentTransactions: AdjustmentTransaction[];
  holidays: HolidayEntry[];
  priceHistory: PriceHistoryEntry[];
  auditLogs: AuditLog[];

  globalBundles: GlobalGroupBundle[];
  refreshGlobalBundles: () => Promise<void>;

  isOnline: boolean;
  offlineQueue: OfflineQueuePayload[];
  isSyncingQueue: boolean;
  syncQueueNow: () => Promise<{ synced: number; failed: number }>;
  refreshOfflineQueue: () => void;

  toast: { type: 'success' | 'error' | 'info'; message: string } | null;
  showToast: (type: 'success' | 'error' | 'info', message: string) => void;
  clearToast: () => void;

  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const ACTIVE_GROUP_STORAGE_KEY = 'milk_khata_active_group_id';

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [publicProfile, setPublicProfile] = useState<UserPublic | null>(null);
  const [privateProfile, setPrivateProfile] = useState<UserPrivate | null>(null);
  const [needsProfileSetup, setNeedsProfileSetup] = useState(false);

  const [screen, setScreen] = useState<AppScreen>('splash');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedTransactionRef, setSelectedTransactionRef] = useState<{
    docId: string;
    txType: 'milk_sale' | 'payment' | 'adjustment';
    groupId?: string;
  } | null>(null);

  const [memberships, setMemberships] = useState<UserGroupMembership[]>([]);
  const [activeGroupId, setActiveGroupIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  const [activeGroup, setActiveGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [liveMilkTx, setLiveMilkTx] = useState<MilkTransaction[]>([]);
  const [livePayTx, setLivePayTx] = useState<PaymentTransaction[]>([]);
  const [liveAdjTx, setLiveAdjTx] = useState<AdjustmentTransaction[]>([]);
  const [holidays, setHolidays] = useState<HolidayEntry[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [globalBundles, setGlobalBundles] = useState<GlobalGroupBundle[]>([]);

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuePayload[]>(() => loadOfflineQueue());
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 5000);
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  const setActiveGroupId = useCallback((id: string | null) => {
    setActiveGroupIdState(id);
    try {
      if (id) localStorage.setItem(ACTIVE_GROUP_STORAGE_KEY, id);
      else localStorage.removeItem(ACTIVE_GROUP_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  }, []);

  const navigate = useCallback(
    (
      nextScreen: AppScreen,
      opts?: {
        customerId?: string;
        transactionDocId?: string;
        txType?: 'milk_sale' | 'payment' | 'adjustment';
        groupId?: string;
      }
    ) => {
      if (opts?.groupId) {
        setActiveGroupId(opts.groupId);
      }
      if (opts?.customerId !== undefined) {
        setSelectedCustomerId(opts.customerId);
      }
      if (opts?.transactionDocId && opts?.txType) {
        setSelectedTransactionRef({
          docId: opts.transactionDocId,
          txType: opts.txType,
          groupId: opts.groupId,
        });
      }
      setScreen(nextScreen);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [setActiveGroupId]
  );

  // Startup connection validation
  useEffect(() => {
    void testConnection();
  }, []);

  // Network listeners (Web + Capacitor native)
  useEffect(() => {
    const onWebOnline = () => setIsOnline(true);
    const onWebOffline = () => setIsOnline(false);
    window.addEventListener('online', onWebOnline);
    window.addEventListener('offline', onWebOffline);

    let networkHandle: { remove: () => Promise<void> } | null = null;
    Network.getStatus()
      .then((status) => setIsOnline(status.connected))
      .catch(() => {});
    Network.addListener('networkStatusChange', (status) => {
      setIsOnline(status.connected);
    })
      .then((handle) => {
        networkHandle = handle;
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('online', onWebOnline);
      window.removeEventListener('offline', onWebOffline);
      if (networkHandle) {
        void networkHandle.remove();
      }
    };
  }, []);

  const refreshUserProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    const res = await syncUserOnSignIn(auth.currentUser);
    setPublicProfile(res.publicProfile);
    setPrivateProfile(res.privateProfile);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setPublicProfile(null);
        setPrivateProfile(null);
        setMemberships([]);
        setActiveGroup(null);
        setGlobalBundles([]);
        setAuthReady(true);
        setScreen('login');
        return;
      }

      try {
        const res = await syncUserOnSignIn(user);
        setPublicProfile(res.publicProfile);
        setPrivateProfile(res.privateProfile);
        setNeedsProfileSetup(res.needsProfileSetup);
        setAuthReady(true);
        setScreen(res.needsProfileSetup ? 'profile-setup' : 'dashboard');
      } catch (err) {
        console.error('Failed syncing user profile:', err);
        setAuthReady(true);
        setScreen('dashboard');
      }
    });
    return unsub;
  }, []);

  // Live listener on user's group memberships
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const path = `userGroups/${firebaseUser.uid}/memberships`;
    const q = query(collection(db, path), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserGroupMembership);
        setMemberships(list);
        const activeList = list.filter((m) => m.status === 'active');
        if (activeList.length > 0 && (!activeGroupId || !activeList.some((m) => m.groupId === activeGroupId))) {
          setActiveGroupId(activeList[0].groupId);
        } else if (activeList.length === 0) {
          setActiveGroupId(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [authReady, firebaseUser, activeGroupId, setActiveGroupId]);

  // Global cross-group loader for Dashboard & Global Search
  const refreshGlobalBundles = useCallback(async () => {
    if (!firebaseUser || memberships.length === 0) {
      setGlobalBundles([]);
      return;
    }
    const activeMemberships = memberships.filter((m) => m.status === 'active');
    const results = await Promise.all(
      activeMemberships.map(async (membership) => {
        try {
          const snap = await loadGroupSnapshotOnce(membership.groupId);
          return {
            membership,
            group: snap.group,
            customers: snap.customers,
            milkTransactions: snap.milkTransactions,
            paymentTransactions: snap.paymentTransactions,
            adjustmentTransactions: snap.adjustmentTransactions,
          };
        } catch {
          return {
            membership,
            group: null,
            customers: [],
            milkTransactions: [],
            paymentTransactions: [],
            adjustmentTransactions: [],
          };
        }
      })
    );
    setGlobalBundles(results);
  }, [firebaseUser, memberships]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    void refreshGlobalBundles();
  }, [authReady, firebaseUser, memberships, refreshGlobalBundles]);

  // Live listeners for currently selected active group
  useEffect(() => {
    if (!authReady || !firebaseUser || !activeGroupId) {
      setActiveGroup(null);
      setMembers([]);
      setCustomers([]);
      setLiveMilkTx([]);
      setLivePayTx([]);
      setLiveAdjTx([]);
      setHolidays([]);
      setPriceHistory([]);
      setAuditLogs([]);
      return;
    }

    const isMemberActive = memberships.some(
      (m) => m.groupId === activeGroupId && m.status === 'active'
    );
    if (!isMemberActive) return;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'groups', activeGroupId),
        (snap) => setActiveGroup(snap.exists() ? (snap.data() as Group) : null),
        (err) => handleFirestoreError(err, OperationType.GET, `groups/${activeGroupId}`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `groups/${activeGroupId}/members`), limit(200)),
        (snap) =>
          setMembers(
            snap.docs
              .map((d) => d.data() as GroupMember)
              .sort((a, b) => a.memberOrder - b.memberOrder)
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/members`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, `groups/${activeGroupId}/customers`), limit(500)),
        (snap) =>
          setCustomers(
            snap.docs
              .map((d) => d.data() as Customer)
              .sort((a, b) => a.name.localeCompare(b.name))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/customers`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, `groups/${activeGroupId}/milkTransactions`),
          orderBy('transactionDate', 'desc'),
          limit(500)
        ),
        (snap) => setLiveMilkTx(snap.docs.map((d) => d.data() as MilkTransaction)),
        (err) =>
          handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/milkTransactions`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, `groups/${activeGroupId}/paymentTransactions`),
          orderBy('transactionDate', 'desc'),
          limit(500)
        ),
        (snap) => setLivePayTx(snap.docs.map((d) => d.data() as PaymentTransaction)),
        (err) =>
          handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/paymentTransactions`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, `groups/${activeGroupId}/adjustmentTransactions`),
          orderBy('transactionDate', 'desc'),
          limit(200)
        ),
        (snap) => setLiveAdjTx(snap.docs.map((d) => d.data() as AdjustmentTransaction)),
        (err) =>
          handleFirestoreError(
            err,
            OperationType.LIST,
            `groups/${activeGroupId}/adjustmentTransactions`
          )
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, `groups/${activeGroupId}/holidayCalendar`),
          orderBy('date', 'asc'),
          limit(200)
        ),
        (snap) => setHolidays(snap.docs.map((d) => d.data() as HolidayEntry)),
        (err) =>
          handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/holidayCalendar`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, `groups/${activeGroupId}/priceHistory`),
          orderBy('createdAt', 'desc'),
          limit(100)
        ),
        (snap) => setPriceHistory(snap.docs.map((d) => d.data() as PriceHistoryEntry)),
        (err) =>
          handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/priceHistory`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, `groups/${activeGroupId}/auditLogs`),
          orderBy('createdAt', 'desc'),
          limit(200)
        ),
        (snap) => setAuditLogs(snap.docs.map((d) => d.data() as AuditLog)),
        (err) =>
          handleFirestoreError(err, OperationType.LIST, `groups/${activeGroupId}/auditLogs`)
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser, activeGroupId, memberships]);

  const activeMember = useMemo(() => {
    if (!firebaseUser) return null;
    return members.find((m) => m.userId === firebaseUser.uid) ?? null;
  }, [firebaseUser, members]);

  // Merge offline queue items into active group views
  const { milkTransactions, paymentTransactions, adjustmentTransactions } = useMemo(() => {
    if (!activeGroupId) {
      return {
        milkTransactions: liveMilkTx,
        paymentTransactions: livePayTx,
        adjustmentTransactions: liveAdjTx,
      };
    }
    const pending = queueItemsToTempTransactions(activeGroupId, offlineQueue);
    const liveKeys = new Set([
      ...liveMilkTx.map((t) => t.idempotencyKey),
      ...livePayTx.map((t) => t.idempotencyKey),
      ...liveAdjTx.map((t) => t.idempotencyKey),
    ]);
    return {
      milkTransactions: sortTransactionsChronologically([
        ...pending.milk.filter((p) => !liveKeys.has(p.idempotencyKey)),
        ...liveMilkTx,
      ]),
      paymentTransactions: sortTransactionsChronologically([
        ...pending.payments.filter((p) => !liveKeys.has(p.idempotencyKey)),
        ...livePayTx,
      ]),
      adjustmentTransactions: sortTransactionsChronologically([
        ...pending.adjustments.filter((p) => !liveKeys.has(p.idempotencyKey)),
        ...liveAdjTx,
      ]),
    };
  }, [activeGroupId, liveMilkTx, livePayTx, liveAdjTx, offlineQueue]);

  // Keep globalBundles synchronized with live activeGroup updates
  const mergedGlobalBundles = useMemo(() => {
    if (!activeGroupId || !activeGroup) return globalBundles;
    const existsInGlobal = globalBundles.some((b) => b.membership.groupId === activeGroupId);
    if (!existsInGlobal) return globalBundles;
    return globalBundles.map((b) =>
      b.membership.groupId === activeGroupId
        ? {
            ...b,
            group: activeGroup,
            customers,
            milkTransactions,
            paymentTransactions,
            adjustmentTransactions,
          }
        : b
    );
  }, [
    globalBundles,
    activeGroupId,
    activeGroup,
    customers,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
  ]);

  const refreshOfflineQueue = useCallback(() => {
    setOfflineQueue(loadOfflineQueue());
  }, []);

  const syncQueueNow = useCallback(async (): Promise<{ synced: number; failed: number }> => {
    if (!isOnline || !firebaseUser || isSyncingQueue) {
      return { synced: 0, failed: 0 };
    }
    const current = loadOfflineQueue();
    if (current.length === 0) return { synced: 0, failed: 0 };

    setIsSyncingQueue(true);
    let synced = 0;
    let failed = 0;

    for (const item of current) {
      if (item.creatorId !== firebaseUser.uid) continue;
      setOfflineQueue(updateOfflineItemStatus(item.idempotencyKey, 'syncing'));
      try {
        await syncSingleOfflinePayload(item);
        setOfflineQueue(removeOfflineItem(item.idempotencyKey));
        synced++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Sync failed';
        setOfflineQueue(updateOfflineItemStatus(item.idempotencyKey, 'error', msg));
        failed++;
      }
    }

    setIsSyncingQueue(false);
    if (synced > 0) {
      showToast('success', `Synced ${synced} offline transaction${synced > 1 ? 's' : ''} with permanent Transaction IDs.`);
      void refreshGlobalBundles();
    } else if (failed > 0) {
      showToast('error', `${failed} offline item${failed > 1 ? 's' : ''} failed to sync. Check Sync Manager.`);
    }
    return { synced, failed };
  }, [isOnline, firebaseUser, isSyncingQueue, showToast, refreshGlobalBundles]);

  // Automatically trigger sync when connectivity returns
  useEffect(() => {
    if (isOnline && authReady && firebaseUser && offlineQueue.length > 0 && !isSyncingQueue) {
      void syncQueueNow();
    }
  }, [isOnline, authReady, firebaseUser, offlineQueue.length, isSyncingQueue, syncQueueNow]);

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      showToast('error', msg);
      throw err;
    }
  }, [showToast]);

  const logout = useCallback(async () => {
    await signOut(auth);
    setActiveGroupId(null);
    setScreen('login');
  }, [setActiveGroupId]);

  const value: AppContextValue = {
    authReady,
    firebaseUser,
    publicProfile,
    privateProfile,
    needsProfileSetup,
    setNeedsProfileSetup,
    refreshUserProfile,
    screen,
    navigate,
    selectedCustomerId,
    selectedTransactionRef,
    memberships,
    activeGroupId,
    setActiveGroupId,
    activeGroup,
    activeMember,
    members,
    customers,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
    holidays,
    priceHistory,
    auditLogs,
    globalBundles: mergedGlobalBundles,
    refreshGlobalBundles,
    isOnline,
    offlineQueue,
    isSyncingQueue,
    syncQueueNow,
    refreshOfflineQueue,
    toast,
    showToast,
    clearToast,
    signInWithGoogle,
    logout,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export function useGlobalFinancialSummary() {
  const { globalBundles } = useApp();
  return useMemo(() => {
    let totalCustomers = 0;
    let totalMilkSold = 0;
    let totalSalesAmount = 0;
    let totalPaymentsReceived = 0;
    let totalOutstandingBalance = 0;
    let totalAdvanceBalance = 0;

    const allMilk: MilkTransaction[] = [];
    const allPayments: PaymentTransaction[] = [];

    for (const bundle of globalBundles) {
      totalCustomers += bundle.customers.length;
      const totals = computeGroupFinancialTotals(
        bundle.customers.map((c) => c.id),
        bundle.milkTransactions,
        bundle.paymentTransactions,
        bundle.adjustmentTransactions
      );
      totalMilkSold += totals.totalMilkQuantity;
      totalSalesAmount += totals.totalSalesAmount;
      totalPaymentsReceived += totals.totalPaymentsReceived;
      totalOutstandingBalance += totals.totalOutstandingBalance;
      totalAdvanceBalance += totals.totalAdvanceBalance;

      allMilk.push(...bundle.milkTransactions);
      allPayments.push(...bundle.paymentTransactions);
    }

    return {
      totalGroups: globalBundles.length,
      totalCustomers,
      totalMilkSold,
      totalSalesAmount,
      totalPaymentsReceived,
      totalOutstandingBalance,
      totalAdvanceBalance,
      recentMilk: sortTransactionsChronologically(allMilk).slice(0, 6),
      recentPayments: sortTransactionsChronologically(allPayments).slice(0, 6),
    };
  }, [globalBundles]);
}
