import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CreditCard,
  Droplets,
  KeyRound,
  Layers,
  Plus,
  Search,
  Settings,
  UserPlus,
  Users,
} from 'lucide-react';
import { useApp, useGlobalFinancialSummary } from '../context/AppContext';
import { createGroup, joinGroupByPin } from '../services/firestoreService';
import { computeGroupFinancialTotals, sortTransactionsChronologically } from '../utils/accounting';
import { formatBDT, getBanglaDateInfo } from '../utils/banglaDate';
import type { UnitType } from '../types';

export const DashboardScreen: React.FC = () => {
  const {
    publicProfile,
    memberships,
    activeGroupId,
    setActiveGroupId,
    globalBundles,
    navigate,
    holidays,
  } = useApp();
  const summary = useGlobalFinancialSummary();

  const activeMemberships = memberships.filter((m) => m.status === 'active');
  const pendingMemberships = memberships.filter((m) => m.status === 'pending');

  return (
    <div className="space-y-8">
      {/* Header & Quick Actions */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Welcome back, {publicProfile?.displayName || 'Dairy Manager'}
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Dairy Accounting Overview
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {activeGroupId ? (
            <>
              <button
                type="button"
                onClick={() => navigate('add-customer')}
                className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 text-slate-800 text-xs sm:text-sm font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                <span>Quick Add Customer</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('milk-entry')}
                className="min-h-[42px] px-3.5 py-2 bg-emerald-900 text-white text-xs sm:text-sm font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Droplets className="w-4 h-4" />
                <span>Quick Add Milk</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('payment-entry')}
                className="min-h-[42px] px-3.5 py-2 bg-emerald-700 text-white text-xs sm:text-sm font-medium rounded-xl hover:bg-emerald-600 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <CreditCard className="w-4 h-4" />
                <span>Quick Add Payment</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate('join-group')}
                className="min-h-[42px] px-4 py-2 bg-white border border-slate-300 text-slate-800 text-sm font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap"
              >
                <KeyRound className="w-4 h-4" />
                <span>Join Group with PIN</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('create-group')}
                className="min-h-[42px] px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Create Group</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => navigate('search')}
            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 text-slate-700 text-xs sm:text-sm font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Search className="w-4 h-4" />
            <span>Search Transaction</span>
          </button>
        </div>
      </div>

      {/* Pending approval notice if any */}
      {pendingMemberships.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-900">
          Pending Admin approval for: {pendingMemberships.map((p) => p.groupName).join(', ')}.
        </div>
      )}

      {/* 6 Core Financial KPIs */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Groups</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-slate-900">{summary.totalGroups}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Customers</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-slate-900">{summary.totalCustomers}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Milk Sold</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-slate-900">
            {summary.totalMilkSold.toFixed(1)} <span className="text-xs font-normal text-slate-500">qty</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Sales Amount</p>
          <p className="mt-2 font-mono-num text-xl font-bold text-slate-900">
            {formatBDT(summary.totalSalesAmount)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Payments Received</p>
          <p className="mt-2 font-mono-num text-xl font-bold text-emerald-700">
            {formatBDT(summary.totalPaymentsReceived)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Outstanding Due</p>
          <p className="mt-2 font-mono-num text-xl font-bold text-red-600">
            {formatBDT(summary.totalOutstandingBalance)}
          </p>
        </div>
      </section>

      {/* My Groups Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-slate-900">My Groups</h2>
          <button
            type="button"
            onClick={() => navigate('my-groups')}
            className="text-sm font-medium text-emerald-800 hover:text-emerald-900 inline-flex items-center gap-1"
          >
            <span>Manage Groups</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {activeMemberships.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
            <Layers className="w-10 h-10 text-slate-400 mx-auto" />
            <h3 className="mt-3 font-display text-base font-semibold text-slate-900">No dairy groups yet</h3>
            <p className="mt-1 text-sm text-slate-600 max-w-md mx-auto">
              Create your own dairy accounting group to become its Admin, or join an existing group using an Admin PIN.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => navigate('create-group')}
                className="min-h-[44px] px-5 py-2.5 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800"
              >
                Create First Group
              </button>
              <button
                type="button"
                onClick={() => navigate('join-group')}
                className="min-h-[44px] px-5 py-2.5 bg-white border border-slate-300 text-slate-800 text-sm font-medium rounded-xl hover:bg-slate-50"
              >
                Join with PIN
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {globalBundles.map(({ membership, group, customers, milkTransactions, paymentTransactions, adjustmentTransactions }) => {
              const totals = computeGroupFinancialTotals(
                customers.map((c) => c.id),
                milkTransactions,
                paymentTransactions,
                adjustmentTransactions
              );
              const isSelected = activeGroupId === membership.groupId;
              return (
                <button
                  key={membership.groupId}
                  type="button"
                  onClick={() => {
                    setActiveGroupId(membership.groupId);
                    navigate('group-dashboard', { groupId: membership.groupId });
                  }}
                  className={`text-left bg-white border rounded-2xl p-5 transition-colors hover:border-emerald-700 ${
                    isSelected ? 'border-emerald-800 ring-1 ring-emerald-800' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display font-bold text-base text-slate-900 truncate">
                      {group?.name || membership.groupName}
                    </h3>
                    <span className="text-xs font-medium text-emerald-800 whitespace-nowrap">
                      {membership.role === 'admin' ? 'Admin' : 'Member'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
                    <span>{customers.length} customers</span>
                    <span aria-hidden="true">·</span>
                    <span>৳{group?.milkPrice ?? '—'}/{group?.defaultUnit ?? 'Liter'}</span>
                    {isSelected && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-800 font-medium">Active</span>
                      </>
                    )}
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">Received</span>
                      <span className="font-mono-num font-semibold text-emerald-700 text-sm">
                        {formatBDT(totals.totalPaymentsReceived)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Due</span>
                      <span className="font-mono-num font-semibold text-red-600 text-sm">
                        {formatBDT(totals.totalOutstandingBalance)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Milk Sales & Recent Payments */}
      {activeMemberships.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Recent Milk Transactions */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display font-bold text-base text-slate-900">Recent Milk Sales</h2>
              <button
                type="button"
                onClick={() => navigate('transactions')}
                className="text-xs font-medium text-emerald-800 hover:underline"
              >
                View All
              </button>
            </div>
            {summary.recentMilk.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No milk sales recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {summary.recentMilk.map((tx) => {
                  const dateInfo = getBanglaDateInfo(tx.transactionDate, holidays);
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() =>
                        navigate('transaction-details', {
                          groupId: tx.groupId,
                          transactionDocId: tx.id,
                          txType: 'milk_sale',
                        })
                      }
                      className="w-full px-5 py-3.5 text-left hover:bg-slate-50 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {tx.customerName}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono-num text-slate-700">#{tx.transactionId}</span>
                          <span aria-hidden="true">·</span>
                          <span>{tx.quantity} {tx.unit}</span>
                          <span aria-hidden="true">·</span>
                          <span className={dateInfo.colorClass}>
                            {tx.transactionDate} ({dateInfo.banglaWeekday})
                          </span>
                          {tx.isOfflinePending && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700 font-medium">Pending Sync</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`font-mono-num text-sm font-bold ${tx.status === 'cancelled' ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                          {formatBDT(tx.amount)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {tx.status === 'cancelled' ? 'Cancelled' : `৳${tx.unitPrice}/${tx.unit}`}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Recent Payments */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display font-bold text-base text-slate-900">Recent Payments</h2>
              <button
                type="button"
                onClick={() => navigate('payment-entry')}
                className="text-xs font-medium text-emerald-800 hover:underline"
              >
                Record Payment
              </button>
            </div>
            {summary.recentPayments.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No payments recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {summary.recentPayments.map((tx) => {
                  const dateInfo = getBanglaDateInfo(tx.transactionDate, holidays);
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() =>
                        navigate('transaction-details', {
                          groupId: tx.groupId,
                          transactionDocId: tx.id,
                          txType: 'payment',
                        })
                      }
                      className="w-full px-5 py-3.5 text-left hover:bg-slate-50 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {tx.customerName}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono-num text-slate-700">#{tx.transactionId}</span>
                          <span aria-hidden="true">·</span>
                          <span>{tx.paymentMethod}</span>
                          <span aria-hidden="true">·</span>
                          <span className={dateInfo.colorClass}>
                            {tx.transactionDate} ({dateInfo.banglaWeekday})
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`font-mono-num text-sm font-bold ${tx.status === 'cancelled' ? 'line-through text-slate-400' : 'text-emerald-700'}`}>
                          {formatBDT(tx.amount)}
                        </p>
                        <p className="text-[11px] text-emerald-700">
                          {tx.status === 'cancelled' ? 'Cancelled' : 'Paid'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export const MyGroupsScreen: React.FC = () => {
  const { memberships, activeGroupId, setActiveGroupId, navigate } = useApp();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">My Groups</h1>
          <p className="mt-1 text-sm text-slate-600">
            Each group maintains completely isolated customers, milk prices, ledgers, and Transaction ID sequences.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('join-group')}
            className="min-h-[42px] px-4 py-2 bg-white border border-slate-300 text-slate-800 text-sm font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap"
          >
            <KeyRound className="w-4 h-4" />
            <span>Join with PIN</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('create-group')}
            className="min-h-[42px] px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Create Group</span>
          </button>
        </div>
      </div>

      {memberships.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <p className="text-sm text-slate-600">You are not a member of any group yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {memberships.map((m) => {
            const isCurrent = activeGroupId === m.groupId;
            return (
              <div
                key={m.groupId}
                className={`bg-white border rounded-2xl p-5 flex flex-col justify-between gap-4 ${
                  isCurrent ? 'border-emerald-800 ring-1 ring-emerald-800' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-bold text-slate-900 truncate">
                      {m.groupName}
                    </h2>
                    <span className="text-xs font-medium text-slate-600">
                      {m.role === 'admin' ? 'Admin' : 'Member'} · {m.status}
                    </span>
                  </div>
                  <p className="mt-1 font-mono-num text-xs text-slate-400">ID: {m.groupId}</p>
                </div>

                <div className="flex items-center gap-2.5">
                  {m.status === 'active' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveGroupId(m.groupId);
                          navigate('group-dashboard', { groupId: m.groupId });
                        }}
                        className="flex-1 min-h-[40px] px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800"
                      >
                        Open Group Ledger
                      </button>
                      {m.role === 'admin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveGroupId(m.groupId);
                            navigate('members', { groupId: m.groupId });
                          }}
                          className="min-h-[40px] px-3.5 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50"
                        >
                          Members &amp; PIN
                        </button>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-amber-700 font-medium">
                      Status: {m.status === 'pending' ? 'Waiting for Group Admin approval' : m.status}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const CreateGroupScreen: React.FC = () => {
  const { firebaseUser, publicProfile, setActiveGroupId, navigate, showToast } = useApp();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [milkPrice, setMilkPrice] = useState('80');
  const [defaultUnit, setDefaultUnit] = useState<UnitType>('Liter');
  const [requireJoinApproval, setRequireJoinApproval] = useState(false);
  const [allowMemberPriceOverride, setAllowMemberPriceOverride] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const priceNum = Number(milkPrice);
    if (!name.trim()) {
      setError('Group Name is required.');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setError('Enter a valid positive Milk Price in BDT.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const groupId = await createGroup({
        uid: firebaseUser.uid,
        creatorName: publicProfile?.displayName || firebaseUser.displayName || 'Group Admin',
        name,
        description,
        milkPrice: priceNum,
        defaultUnit,
        requireJoinApproval,
        allowMemberPriceOverride,
      });
      setActiveGroupId(groupId);
      showToast('success', `Group "${name.trim()}" created. You are the Group Admin (4–5 digit IDs).`);
      navigate('group-dashboard', { groupId });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create group.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <h1 className="font-display text-2xl font-bold text-slate-900">Create Dairy Group</h1>
        <p className="mt-1 text-sm text-slate-600">
          You will become the Group Admin with 4–5 digit random Transaction IDs and full control over members, PINs, and milk pricing.
        </p>

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div>
            <label htmlFor="grp-name" className="block text-sm font-medium text-slate-700 mb-1.5">
              Group Name <span className="text-red-600">*</span>
            </label>
            <input
              id="grp-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Shonar Bangla Dairy / সোনার বাংলা ডেইরি"
              className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
            />
          </div>

          <div>
            <label htmlFor="grp-desc" className="block text-sm font-medium text-slate-700 mb-1.5">
              Description (Optional)
            </label>
            <textarea
              id="grp-desc"
              rows={2}
              maxLength={400}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Collection zone, morning/evening route notes..."
              className="w-full p-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="grp-price" className="block text-sm font-medium text-slate-700 mb-1.5">
                Default Milk Price (BDT ৳) <span className="text-red-600">*</span>
              </label>
              <input
                id="grp-price"
                type="number"
                step="0.5"
                min="1"
                max="10000"
                required
                value={milkPrice}
                onChange={(e) => setMilkPrice(e.target.value)}
                className="w-full h-11 px-3.5 text-sm font-mono-num border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
              />
            </div>

            <div>
              <label htmlFor="grp-unit" className="block text-sm font-medium text-slate-700 mb-1.5">
                Default Unit
              </label>
              <select
                id="grp-unit"
                value={defaultUnit}
                onChange={(e) => setDefaultUnit(e.target.value as UnitType)}
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-800"
              >
                <option value="Liter">Liter</option>
                <option value="Kilogram">Kilogram</option>
              </select>
            </div>
          </div>

          <div className="pt-2 space-y-3 border-t border-slate-100">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={requireJoinApproval}
                onChange={(e) => setRequireJoinApproval(e.target.checked)}
                className="mt-1 w-4 h-4 accent-emerald-900"
              />
              <span className="text-sm text-slate-700">
                Require Admin approval when new members join with a PIN
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowMemberPriceOverride}
                onChange={(e) => setAllowMemberPriceOverride(e.target.checked)}
                className="mt-1 w-4 h-4 accent-emerald-900"
              />
              <span className="text-sm text-slate-700">
                Allow authorized members to override milk price per entry
              </span>
            </label>
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => navigate('my-groups')}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2.5 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 disabled:opacity-60"
            >
              {saving ? 'Creating...' : 'Create Group'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const JoinGroupScreen: React.FC = () => {
  const { firebaseUser, publicProfile, setActiveGroupId, navigate, showToast } = useApp();
  const [pin, setPin] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (pin.trim().length < 4) {
      setError('Enter the joining PIN provided by the Group Admin.');
      return;
    }

    setJoining(true);
    setError(null);
    try {
      const res = await joinGroupByPin({
        uid: firebaseUser.uid,
        displayName: publicProfile?.displayName || firebaseUser.displayName || 'Member',
        pinCode: pin,
      });
      if (res.status === 'active') {
        setActiveGroupId(res.groupId);
        showToast(
          'success',
          `Joined "${res.groupName}" as Member #${res.memberOrder} (${4 + res.memberOrder}–${5 + res.memberOrder} digit IDs).`
        );
        navigate('group-dashboard', { groupId: res.groupId });
      } else {
        showToast(
          'info',
          `Join request sent to "${res.groupName}". Waiting for Group Admin approval.`
        );
        navigate('my-groups');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join with this PIN.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <h1 className="font-display text-2xl font-bold text-slate-900">Join Group with Admin PIN</h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Enter the secure joining PIN shared by a Group Admin. Expired, revoked, or exhausted PINs are rejected automatically.
        </p>

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleJoin} className="mt-6 space-y-5">
          <div>
            <label htmlFor="join-pin" className="block text-sm font-medium text-slate-700 mb-1.5">
              Joining PIN
            </label>
            <input
              id="join-pin"
              type="text"
              required
              maxLength={20}
              value={pin}
              onChange={(e) => setPin(e.target.value.toUpperCase())}
              placeholder="e.g. 482915"
              className="w-full h-12 px-4 text-lg font-mono-num tracking-widest uppercase border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
            />
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => navigate('my-groups')}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={joining}
              className="min-h-[44px] px-5 py-2.5 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 disabled:opacity-60"
            >
              {joining ? 'Verifying PIN...' : 'Verify & Join Group'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const GroupDashboardScreen: React.FC = () => {
  const {
    activeGroup,
    activeMember,
    customers,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
    holidays,
    navigate,
  } = useApp();

  const totals = useMemo(
    () =>
      computeGroupFinancialTotals(
        customers.map((c) => c.id),
        milkTransactions,
        paymentTransactions,
        adjustmentTransactions
      ),
    [customers, milkTransactions, paymentTransactions, adjustmentTransactions]
  );

  const recentCombined = useMemo(
    () =>
      sortTransactionsChronologically([
        ...milkTransactions,
        ...paymentTransactions,
        ...adjustmentTransactions,
      ]).slice(0, 10),
    [milkTransactions, paymentTransactions, adjustmentTransactions]
  );

  if (!activeGroup || !activeMember) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">Select or create an active group to view its ledger.</p>
        <button
          type="button"
          onClick={() => navigate('my-groups')}
          className="mt-4 min-h-[42px] px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl"
        >
          Go to My Groups
        </button>
      </div>
    );
  }

  const isAdmin = activeMember.role === 'admin';

  return (
    <div className="space-y-6">
      {/* Group Title Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>{isAdmin ? 'Admin' : `Member #${activeMember.memberOrder}`}</span>
            <span aria-hidden="true">·</span>
            <span>Allowed Tx ID: {activeMember.minDigits}–{activeMember.maxDigits} digits</span>
            <span aria-hidden="true">·</span>
            <span>Price: ৳{activeGroup.milkPrice}/{activeGroup.defaultUnit}</span>
          </div>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900">
            {activeGroup.name}
          </h1>
          {activeGroup.description && (
            <p className="mt-1 text-sm text-slate-600">{activeGroup.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(isAdmin || activeMember.permissions.canAddMilk) && (
            <button
              type="button"
              onClick={() => navigate('milk-entry')}
              className="min-h-[42px] px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center gap-1.5"
            >
              <Droplets className="w-4 h-4" />
              <span>Add Milk Sale</span>
            </button>
          )}
          {(isAdmin || activeMember.permissions.canRecordPayment) && (
            <button
              type="button"
              onClick={() => navigate('payment-entry')}
              className="min-h-[42px] px-4 py-2 bg-emerald-700 text-white text-sm font-medium rounded-xl hover:bg-emerald-600 inline-flex items-center gap-1.5"
            >
              <CreditCard className="w-4 h-4" />
              <span>Record Payment</span>
            </button>
          )}
          {(isAdmin || activeMember.permissions.canManageCustomers) && (
            <button
              type="button"
              onClick={() => navigate('add-customer')}
              className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 text-slate-800 text-sm font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add Customer</span>
            </button>
          )}
        </div>
      </div>

      {/* Group Financial Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Customers &amp; Volume</p>
          <p className="mt-1.5 font-mono-num text-xl font-bold text-slate-900">
            {customers.length} <span className="text-xs font-normal text-slate-500">customers</span>
          </p>
          <p className="mt-1 font-mono-num text-xs text-slate-500">
            {totals.totalMilkLiters.toFixed(1)} L · {totals.totalMilkKg.toFixed(1)} Kg
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Milk Sales</p>
          <p className="mt-1.5 font-mono-num text-xl font-bold text-slate-900">
            {formatBDT(totals.totalSalesAmount)}
          </p>
          <p className="mt-1 text-xs text-slate-500">{totals.validMilkCount} valid entries</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Payments Received</p>
          <p className="mt-1.5 font-mono-num text-xl font-bold text-emerald-700">
            {formatBDT(totals.totalPaymentsReceived)}
          </p>
          <p className="mt-1 text-xs text-emerald-700">{totals.validPaymentCount} paid receipts</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Outstanding Due</p>
          <p className="mt-1.5 font-mono-num text-xl font-bold text-red-600">
            {formatBDT(totals.totalOutstandingBalance)}
          </p>
          {totals.totalAdvanceBalance > 0 && (
            <p className="mt-1 text-xs text-emerald-700">
              Advance held: {formatBDT(totals.totalAdvanceBalance)}
            </p>
          )}
        </div>
      </div>

      {/* Group Management Quick Links */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => navigate('customers')}
          className="bg-white border border-slate-200 rounded-xl p-3.5 text-left hover:border-emerald-700 flex items-center gap-3"
        >
          <Users className="w-5 h-5 text-emerald-900 shrink-0" />
          <span className="text-sm font-medium text-slate-900">Customer List</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('reports')}
          className="bg-white border border-slate-200 rounded-xl p-3.5 text-left hover:border-emerald-700 flex items-center gap-3"
        >
          <BookOpen className="w-5 h-5 text-emerald-900 shrink-0" />
          <span className="text-sm font-medium text-slate-900">Reports &amp; Export</span>
        </button>
        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => navigate('milk-price-settings')}
              className="bg-white border border-slate-200 rounded-xl p-3.5 text-left hover:border-emerald-700 flex items-center gap-3"
            >
              <Settings className="w-5 h-5 text-emerald-900 shrink-0" />
              <span className="text-sm font-medium text-slate-900">Milk Price</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('members')}
              className="bg-white border border-slate-200 rounded-xl p-3.5 text-left hover:border-emerald-700 flex items-center gap-3"
            >
              <KeyRound className="w-5 h-5 text-emerald-900 shrink-0" />
              <span className="text-sm font-medium text-slate-900">Members &amp; PIN</span>
            </button>
          </>
        )}
      </div>

      {/* Recent Group Transactions */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-display font-bold text-base text-slate-900">Recent Group Activity</h2>
          <button
            type="button"
            onClick={() => navigate('transactions')}
            className="text-xs font-medium text-emerald-800 hover:underline"
          >
            All Transactions
          </button>
        </div>
        {recentCombined.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No transactions yet in {activeGroup.name}. Add a customer and log your first milk sale.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentCombined.map((tx) => {
              const dateInfo = getBanglaDateInfo(tx.transactionDate, holidays);
              const isPay = tx.txType === 'payment';
              return (
                <button
                  key={`${tx.txType}_${tx.id}`}
                  type="button"
                  onClick={() =>
                    navigate('transaction-details', {
                      groupId: tx.groupId,
                      transactionDocId: tx.id,
                      txType: tx.txType,
                    })
                  }
                  className="w-full px-5 py-3.5 text-left hover:bg-slate-50 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {tx.customerName}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <span className="font-mono-num text-slate-700">#{tx.transactionId}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {tx.txType === 'milk_sale'
                          ? `Milk (${tx.quantity} ${tx.unit})`
                          : tx.txType === 'payment'
                            ? `Payment (${tx.paymentMethod})`
                            : `Adjustment (${tx.direction})`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={dateInfo.colorClass}>
                        {tx.transactionDate} ({dateInfo.banglaWeekday})
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono-num text-sm font-bold ${
                        tx.status === 'cancelled'
                          ? 'line-through text-slate-400'
                          : isPay
                            ? 'text-emerald-700'
                            : 'text-slate-900'
                      }`}
                    >
                      {formatBDT(tx.amount)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {tx.status === 'cancelled' ? 'Cancelled' : tx.creatorName}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
