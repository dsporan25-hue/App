import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Calendar,
  CheckCircle2,
  CreditCard,
  Droplets,
  Plus,
  Search,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  cancelTransaction,
  executeAtomicAdjustment,
  executeAtomicMilkSale,
  executeAtomicPayment,
  updateTransactionDate,
} from '../services/firestoreService';
import { computeCustomerLedgerSummary, sortTransactionsChronologically } from '../utils/accounting';
import { formatBDT, formatDhakaDateTime, getBanglaDateInfo, getDhakaTodayDateStr } from '../utils/banglaDate';
import { enqueueOfflineItem, generateIdempotencyKey, generateLocalTempId } from '../utils/offlineQueue';
import type { AnyTransaction, PaymentMethod, UnitType } from '../types';

export const MilkEntryScreen: React.FC = () => {
  const {
    activeGroup,
    activeMember,
    firebaseUser,
    publicProfile,
    customers,
    selectedCustomerId,
    holidays,
    isOnline,
    refreshOfflineQueue,
    navigate,
    showToast,
  } = useApp();

  const activeCustomers = useMemo(() => customers.filter((c) => c.status === 'active'), [customers]);

  const [customerId, setCustomerId] = useState(
    selectedCustomerId && activeCustomers.some((c) => c.id === selectedCustomerId)
      ? selectedCustomerId
      : activeCustomers[0]?.id || ''
  );
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState<UnitType>(activeGroup?.defaultUnit || 'Liter');
  const [unitPrice, setUnitPrice] = useState(String(activeGroup?.milkPrice || 80));
  const [transactionDate, setTransactionDate] = useState(getDhakaTodayDateStr());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSavedTxId, setLastSavedTxId] = useState<{ txId: string; isOffline: boolean; amount: number; customer: string } | null>(null);

  if (!activeGroup || !activeMember || !firebaseUser) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">Select an active group before entering milk sales.</p>
      </div>
    );
  }

  const canOverridePrice =
    activeMember.role === 'admin' ||
    (activeGroup.allowMemberPriceOverride && activeMember.permissions.canOverridePrice);

  const qtyNum = Number(quantity);
  const priceNum = canOverridePrice ? Number(unitPrice) : activeGroup.milkPrice;
  const totalAmount =
    Number.isFinite(qtyNum) && qtyNum > 0 && Number.isFinite(priceNum) && priceNum > 0
      ? Math.round(qtyNum * priceNum * 100) / 100
      : 0;

  const dateInfo = getBanglaDateInfo(transactionDate, holidays);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const customer = customers.find((c) => c.id === customerId);
    if (!customer) {
      setError('Please select a customer.');
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setError('Enter a valid positive milk quantity.');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setError('Enter a valid positive price per unit.');
      return;
    }

    setSaving(true);
    setError(null);
    const idempotencyKey = generateIdempotencyKey();
    const localCreatedAt = new Date().toISOString();
    const creatorName = publicProfile?.displayName || firebaseUser.displayName || 'User';

    try {
      if (!isOnline) {
        const localTempId = generateLocalTempId();
        enqueueOfflineItem({
          kind: 'milk_sale',
          idempotencyKey,
          localTempId,
          groupId: activeGroup.id,
          creatorId: firebaseUser.uid,
          creatorName,
          customerId: customer.id,
          customerName: customer.name,
          quantity: qtyNum,
          unit,
          unitPrice: priceNum,
          amount: totalAmount,
          transactionDate,
          notes: notes.trim() || undefined,
          localCreatedAt,
          syncStatus: 'pending',
          retries: 0,
        });
        refreshOfflineQueue();
        setLastSavedTxId({ txId: localTempId, isOffline: true, amount: totalAmount, customer: customer.name });
        showToast('info', `Saved offline (${localTempId}). Permanent ID will be assigned when online.`);
      } else {
        const res = await executeAtomicMilkSale({
          groupId: activeGroup.id,
          creatorId: firebaseUser.uid,
          creatorName,
          customerId: customer.id,
          customerName: customer.name,
          quantity: qtyNum,
          unit,
          unitPrice: priceNum,
          transactionDate,
          notes,
          idempotencyKey,
          localCreatedAt,
        });
        setLastSavedTxId({ txId: res.transactionId, isOffline: false, amount: totalAmount, customer: customer.name });
        showToast('success', `Milk sale saved! Transaction ID: #${res.transactionId}`);
      }
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save milk sale.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {lastSavedTxId && (
        <div className="bg-emerald-900 text-white rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-300 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs text-emerald-200 font-medium">
                {lastSavedTxId.isOffline ? 'Queued Offline (Will Sync Automatically)' : 'Saved & Synced'}
              </p>
              <h2 className="font-display text-lg font-bold">
                Transaction ID: <span className="font-mono-num">#{lastSavedTxId.txId}</span>
              </h2>
              <p className="text-xs text-emerald-100 mt-0.5">
                {lastSavedTxId.customer} · {formatBDT(lastSavedTxId.amount)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('customer-ledger', { customerId })}
            className="px-3.5 py-2 bg-white text-emerald-950 text-xs font-semibold rounded-xl whitespace-nowrap"
          >
            View Customer Ledger
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">Milk Sales Entry</h1>
            <p className="mt-1 text-sm text-slate-600">
              Automatic Random Transaction ID ({activeMember.minDigits}–{activeMember.maxDigits} digits) · Group price locked on entry
            </p>
          </div>
        </div>

        {activeCustomers.length === 0 ? (
          <div className="mt-6 p-6 bg-slate-50 border border-slate-200 rounded-xl text-center">
            <p className="text-sm text-slate-700">Add an active customer first before recording milk sales.</p>
            <button
              type="button"
              onClick={() => navigate('add-customer', { customerId: '' })}
              className="mt-3 px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl"
            >
              Add Customer
            </button>
          </div>
        ) : (
          <form onSubmit={handleSave} className="mt-6 space-y-5">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="milk-customer" className="block text-sm font-medium text-slate-700 mb-1.5">
                Customer Name <span className="text-red-600">*</span>
              </label>
              <select
                id="milk-customer"
                required
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-800"
              >
                {activeCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="milk-qty" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Milk Quantity <span className="text-red-600">*</span>
                </label>
                <input
                  id="milk-qty"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100000"
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full h-11 px-3.5 text-sm font-mono-num border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
                />
              </div>

              <div>
                <label htmlFor="milk-unit" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Unit
                </label>
                <select
                  id="milk-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as UnitType)}
                  className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-800"
                >
                  <option value="Liter">Liter</option>
                  <option value="Kilogram">Kilogram</option>
                </select>
              </div>

              <div>
                <label htmlFor="milk-price" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Price / {unit} (BDT ৳)
                </label>
                <input
                  id="milk-price"
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="10000"
                  disabled={!canOverridePrice}
                  value={canOverridePrice ? unitPrice : String(activeGroup.milkPrice)}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  className={`w-full h-11 px-3.5 text-sm font-mono-num border rounded-xl ${
                    canOverridePrice
                      ? 'bg-white border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-800'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                />
              </div>
            </div>

            {/* Automatic Calculation Readout */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Total Amount</span>
              <span className="font-mono-num text-2xl font-bold text-slate-900">
                {formatBDT(totalAmount)}
              </span>
            </div>

            {/* Date & Automatic Bengali Weekday */}
            <div>
              <label htmlFor="milk-date" className="block text-sm font-medium text-slate-700 mb-1.5">
                Transaction Date (Asia/Dhaka)
              </label>
              <input
                id="milk-date"
                type="date"
                required
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="w-full h-11 px-3.5 text-sm font-mono-num border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className={`font-semibold ${dateInfo.colorClass}`}>
                  বার: {dateInfo.banglaWeekday} ({dateInfo.englishWeekday})
                </span>
                {dateInfo.holidayLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-red-600 font-medium">{dateInfo.holidayLabel}</span>
                  </>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="milk-notes" className="block text-sm font-medium text-slate-700 mb-1.5">
                Notes (Optional, Bengali / English)
              </label>
              <textarea
                id="milk-notes"
                rows={2}
                maxLength={400}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="সকালের দুধ / Morning delivery..."
                className="w-full p-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => navigate('group-dashboard')}
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-6 py-2.5 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center gap-2 disabled:opacity-60"
              >
                <Droplets className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Milk Sale'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export const PaymentEntryScreen: React.FC = () => {
  const {
    activeGroup,
    activeMember,
    firebaseUser,
    publicProfile,
    customers,
    selectedCustomerId,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
    holidays,
    isOnline,
    refreshOfflineQueue,
    navigate,
    showToast,
  } = useApp();

  const activeCustomers = useMemo(() => customers.filter((c) => c.status === 'active'), [customers]);

  const [customerId, setCustomerId] = useState(
    selectedCustomerId && activeCustomers.some((c) => c.id === selectedCustomerId)
      ? selectedCustomerId
      : activeCustomers[0]?.id || ''
  );
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [transactionDate, setTransactionDate] = useState(getDhakaTodayDateStr());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSavedTxId, setLastSavedTxId] = useState<{ txId: string; isOffline: boolean; amount: number; customer: string } | null>(null);

  const selectedSummary = useMemo(() => {
    if (!customerId) return null;
    return computeCustomerLedgerSummary(customerId, milkTransactions, paymentTransactions, adjustmentTransactions);
  }, [customerId, milkTransactions, paymentTransactions, adjustmentTransactions]);

  if (!activeGroup || !activeMember || !firebaseUser) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">Select an active group before recording payments.</p>
      </div>
    );
  }

  const amountNum = Number(amount);
  const dateInfo = getBanglaDateInfo(transactionDate, holidays);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const customer = customers.find((c) => c.id === customerId);
    if (!customer) {
      setError('Please select a customer.');
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setError('Enter a valid positive payment amount in BDT.');
      return;
    }

    setSaving(true);
    setError(null);
    const idempotencyKey = generateIdempotencyKey();
    const localCreatedAt = new Date().toISOString();
    const creatorName = publicProfile?.displayName || firebaseUser.displayName || 'User';

    try {
      if (!isOnline) {
        const localTempId = generateLocalTempId();
        enqueueOfflineItem({
          kind: 'payment',
          idempotencyKey,
          localTempId,
          groupId: activeGroup.id,
          creatorId: firebaseUser.uid,
          creatorName,
          customerId: customer.id,
          customerName: customer.name,
          paymentMethod,
          amount: Math.round(amountNum * 100) / 100,
          transactionDate,
          notes: notes.trim() || undefined,
          localCreatedAt,
          syncStatus: 'pending',
          retries: 0,
        });
        refreshOfflineQueue();
        setLastSavedTxId({ txId: localTempId, isOffline: true, amount: amountNum, customer: customer.name });
        showToast('info', `Payment queued offline (${localTempId}).`);
      } else {
        const res = await executeAtomicPayment({
          groupId: activeGroup.id,
          creatorId: firebaseUser.uid,
          creatorName,
          customerId: customer.id,
          customerName: customer.name,
          paymentMethod,
          amount: amountNum,
          transactionDate,
          notes,
          idempotencyKey,
          localCreatedAt,
        });
        setLastSavedTxId({ txId: res.transactionId, isOffline: false, amount: amountNum, customer: customer.name });
        showToast('success', `Payment saved! Transaction ID: #${res.transactionId}`);
      }
      setAmount('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save payment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {lastSavedTxId && (
        <div className="bg-emerald-900 text-white rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-300 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs text-emerald-200 font-medium">
                {lastSavedTxId.isOffline ? 'Queued Offline' : 'Payment Recorded'}
              </p>
              <h2 className="font-display text-lg font-bold">
                Transaction ID: <span className="font-mono-num">#{lastSavedTxId.txId}</span>
              </h2>
              <p className="text-xs text-emerald-100 mt-0.5">
                {lastSavedTxId.customer} · Received {formatBDT(lastSavedTxId.amount)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('customer-ledger', { customerId })}
            className="px-3.5 py-2 bg-white text-emerald-950 text-xs font-semibold rounded-xl whitespace-nowrap"
          >
            View Customer Ledger
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <h1 className="font-display text-2xl font-bold text-slate-900">Record Customer Payment</h1>
        <p className="mt-1 text-sm text-slate-600">
          Supports partial payments and advance balances · Automatic random Transaction ID ({activeMember.minDigits}–{activeMember.maxDigits} digits)
        </p>

        {activeCustomers.length === 0 ? (
          <div className="mt-6 p-6 bg-slate-50 border border-slate-200 rounded-xl text-center">
            <p className="text-sm text-slate-700">Add a customer before recording payments.</p>
          </div>
        ) : (
          <form onSubmit={handleSave} className="mt-6 space-y-5">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="pay-customer" className="block text-sm font-medium text-slate-700 mb-1.5">
                Customer <span className="text-red-600">*</span>
              </label>
              <select
                id="pay-customer"
                required
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-800"
              >
                {activeCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {selectedSummary && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-slate-600">
                    Total Sales: <strong className="font-mono-num">{formatBDT(selectedSummary.totalSales)}</strong>
                  </span>
                  <span className="text-emerald-700">
                    Paid: <strong className="font-mono-num">{formatBDT(selectedSummary.totalPaid)}</strong>
                  </span>
                  {selectedSummary.outstandingDue > 0 ? (
                    <span className="text-red-600 font-semibold">
                      Current Due: <span className="font-mono-num">{formatBDT(selectedSummary.outstandingDue)}</span>
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-semibold">
                      Advance: <span className="font-mono-num">{formatBDT(selectedSummary.advanceBalance)}</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="pay-amount" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Payment Amount (BDT ৳) <span className="text-red-600">*</span>
                </label>
                <input
                  id="pay-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100000000"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 500"
                  className="w-full h-11 px-3.5 text-sm font-mono-num border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
                />
              </div>

              <div>
                <label htmlFor="pay-method" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Payment Method
                </label>
                <select
                  id="pay-method"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-800"
                >
                  <option value="Cash">Cash</option>
                  <option value="Mobile Banking">Mobile Banking (bKash/Nagad/Rocket)</option>
                  <option value="Bank">Bank</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            {selectedSummary && Number.isFinite(amountNum) && amountNum > 0 && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs flex items-center justify-between">
                <span className="text-slate-600">Projected Balance After Payment</span>
                {selectedSummary.netBalance - amountNum > 0 ? (
                  <span className="font-mono-num font-bold text-red-600">
                    Remaining Due: {formatBDT(selectedSummary.netBalance - amountNum)}
                  </span>
                ) : selectedSummary.netBalance - amountNum < 0 ? (
                  <span className="font-mono-num font-bold text-emerald-700">
                    Advance Credit: {formatBDT(Math.abs(selectedSummary.netBalance - amountNum))}
                  </span>
                ) : (
                  <span className="font-mono-num font-bold text-emerald-700">Settled (৳0)</span>
                )}
              </div>
            )}

            <div>
              <label htmlFor="pay-date" className="block text-sm font-medium text-slate-700 mb-1.5">
                Transaction Date (Asia/Dhaka)
              </label>
              <input
                id="pay-date"
                type="date"
                required
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="w-full h-11 px-3.5 text-sm font-mono-num border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className={`font-semibold ${dateInfo.colorClass}`}>
                  বার: {dateInfo.banglaWeekday} ({dateInfo.englishWeekday})
                </span>
                {dateInfo.holidayLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-red-600 font-medium">{dateInfo.holidayLabel}</span>
                  </>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="pay-notes" className="block text-sm font-medium text-slate-700 mb-1.5">
                Notes (Optional)
              </label>
              <textarea
                id="pay-notes"
                rows={2}
                maxLength={400}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="bKash Ref / Cash received by..."
                className="w-full p-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => navigate('group-dashboard')}
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-6 py-2.5 bg-emerald-700 text-white text-sm font-medium rounded-xl hover:bg-emerald-600 inline-flex items-center gap-2 disabled:opacity-60"
              >
                <CreditCard className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Payment'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export const TransactionHistoryScreen: React.FC = () => {
  const {
    activeGroup,
    activeMember,
    firebaseUser,
    publicProfile,
    customers,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
    holidays,
    navigate,
    showToast,
  } = useApp();

  const [tab, setTab] = useState<'all' | 'milk_sale' | 'payment' | 'adjustment'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'valid' | 'cancelled'>('all');
  const [showAdjForm, setShowAdjForm] = useState(false);
  const [adjCustId, setAdjCustId] = useState(customers[0]?.id || '');
  const [adjDir, setAdjDir] = useState<'debit' | 'credit'>('credit');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjNotes, setAdjNotes] = useState('');
  const [savingAdj, setSavingAdj] = useState(false);

  const combined = useMemo(() => {
    let list: AnyTransaction[] = [];
    if (tab === 'all' || tab === 'milk_sale') list = list.concat(milkTransactions);
    if (tab === 'all' || tab === 'payment') list = list.concat(paymentTransactions);
    if (tab === 'all' || tab === 'adjustment') list = list.concat(adjustmentTransactions);
    if (statusFilter !== 'all') {
      list = list.filter((t) => t.status === statusFilter);
    }
    return sortTransactionsChronologically(list);
  }, [tab, statusFilter, milkTransactions, paymentTransactions, adjustmentTransactions]);

  const handleCreateAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !firebaseUser) return;
    const cust = customers.find((c) => c.id === adjCustId);
    const amt = Number(adjAmount);
    if (!cust || !Number.isFinite(amt) || amt <= 0) return;

    setSavingAdj(true);
    try {
      const res = await executeAtomicAdjustment({
        groupId: activeGroup.id,
        creatorId: firebaseUser.uid,
        creatorName: publicProfile?.displayName || firebaseUser.displayName || 'Admin',
        customerId: cust.id,
        customerName: cust.name,
        direction: adjDir,
        amount: amt,
        transactionDate: getDhakaTodayDateStr(),
        notes: adjNotes,
      });
      showToast('success', `Adjustment recorded (#${res.transactionId}).`);
      setShowAdjForm(false);
      setAdjAmount('');
      setAdjNotes('');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to create adjustment.');
    } finally {
      setSavingAdj(false);
    }
  };

  if (!activeGroup || !activeMember) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">Select an active group first.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Transaction History</h1>
          <p className="mt-1 text-sm text-slate-600">
            Complete audit-safe ledger for {activeGroup.name}
          </p>
        </div>
        {activeMember.role === 'admin' && customers.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setAdjCustId(customers[0].id);
              setShowAdjForm((v) => !v);
            }}
            className="min-h-[40px] px-4 py-2 bg-white border border-slate-300 text-slate-800 text-sm font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Add Adjustment</span>
          </button>
        )}
      </div>

      {showAdjForm && (
        <form
          onSubmit={handleCreateAdjustment}
          className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Customer</label>
            <select
              value={adjCustId}
              onChange={(e) => setAdjCustId(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl bg-white"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Direction</label>
            <select
              value={adjDir}
              onChange={(e) => setAdjDir(e.target.value as 'debit' | 'credit')}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="credit">Credit (Reduces Due)</option>
              <option value="debit">Debit (Adds Charge)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Amount (BDT ৳)</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={adjAmount}
              onChange={(e) => setAdjAmount(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono-num border border-slate-300 rounded-xl"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Reason..."
              value={adjNotes}
              onChange={(e) => setAdjNotes(e.target.value)}
              className="flex-1 h-10 px-3 text-sm border border-slate-300 rounded-xl"
            />
            <button
              type="submit"
              disabled={savingAdj}
              className="h-10 px-4 bg-emerald-900 text-white text-sm font-medium rounded-xl"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
          {(
            [
              ['all', 'All'],
              ['milk_sale', 'Milk Sales'],
              ['payment', 'Payments'],
              ['adjustment', 'Adjustments'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                tab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
          {(['all', 'valid', 'cancelled'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize ${
                statusFilter === s ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        {combined.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No transactions match the current filters.
          </div>
        ) : (
          combined.map((tx) => {
            const dateInfo = getBanglaDateInfo(tx.transactionDate, holidays);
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
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-sm font-bold text-slate-900">
                      #{tx.transactionId}
                    </span>
                    <span className="text-sm font-medium text-slate-900 truncate">
                      {tx.customerName}
                    </span>
                    {tx.isOfflinePending && (
                      <span className="text-xs text-amber-700 font-medium">· Pending Sync</span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span>
                      {tx.txType === 'milk_sale'
                        ? `${tx.quantity} ${tx.unit} @ ৳${tx.unitPrice}`
                        : tx.txType === 'payment'
                          ? `Payment (${tx.paymentMethod})`
                          : `Adjustment (${tx.direction})`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={dateInfo.colorClass}>
                      {tx.transactionDate} ({dateInfo.banglaWeekday})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>By {tx.creatorName}</span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p
                    className={`font-mono-num text-sm font-bold ${
                      tx.status === 'cancelled'
                        ? 'line-through text-slate-400'
                        : tx.txType === 'payment'
                          ? 'text-emerald-700'
                          : 'text-slate-900'
                    }`}
                  >
                    {formatBDT(tx.amount)}
                  </p>
                  <p className="text-[11px] text-slate-500 capitalize">{tx.status}</p>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};

export const TransactionDetailsScreen: React.FC = () => {
  const {
    selectedTransactionRef,
    globalBundles,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
    activeMember,
    firebaseUser,
    publicProfile,
    holidays,
    navigate,
    showToast,
  } = useApp();

  const tx: AnyTransaction | undefined = useMemo(() => {
    if (!selectedTransactionRef) return undefined;
    const { docId, txType, groupId } = selectedTransactionRef;
    const bundle = groupId ? globalBundles.find((b) => b.membership.groupId === groupId) : null;
    const milkList = bundle ? bundle.milkTransactions : milkTransactions;
    const payList = bundle ? bundle.paymentTransactions : paymentTransactions;
    const adjList = bundle ? bundle.adjustmentTransactions : adjustmentTransactions;

    if (txType === 'milk_sale') return milkList.find((m) => m.id === docId);
    if (txType === 'payment') return payList.find((p) => p.id === docId);
    return adjList.find((a) => a.id === docId);
  }, [selectedTransactionRef, globalBundles, milkTransactions, paymentTransactions, adjustmentTransactions]);

  const [newDate, setNewDate] = useState(tx?.transactionDate || '');
  const [newNotes, setNewNotes] = useState(tx?.notes || '');
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setNewDate(tx?.transactionDate || '');
    setNewNotes(tx?.notes || '');
    setCancelReason('');
  }, [tx?.id, tx?.transactionDate, tx?.notes]);

  if (!tx) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">Transaction record not found.</p>
        <button
          type="button"
          onClick={() => navigate('transactions')}
          className="mt-4 px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl"
        >
          Back to Transactions
        </button>
      </div>
    );
  }

  const dateInfo = getBanglaDateInfo(tx.transactionDate, holidays);
  const canEditDate =
    !tx.isOfflinePending &&
    tx.status === 'valid' &&
    (activeMember?.role === 'admin' || activeMember?.permissions.canEditDates);
  const canCancel =
    !tx.isOfflinePending &&
    tx.status === 'valid' &&
    (activeMember?.role === 'admin' || activeMember?.permissions.canCancelTransactions);

  const handleUpdateDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !newDate) return;
    setBusy(true);
    try {
      await updateTransactionDate({
        groupId: tx.groupId,
        txType: tx.txType,
        docId: tx.id,
        transactionId: tx.transactionId,
        oldDate: tx.transactionDate,
        newDate,
        notes: newNotes,
        actorId: firebaseUser.uid,
        actorName: publicProfile?.displayName || firebaseUser.displayName || 'User',
      });
      showToast('success', 'Transaction date updated. Original creation timestamp preserved.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to update date.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!firebaseUser) return;
    setBusy(true);
    try {
      await cancelTransaction({
        groupId: tx.groupId,
        txType: tx.txType,
        docId: tx.id,
        transactionId: tx.transactionId,
        reason: cancelReason,
        actorId: firebaseUser.uid,
        actorName: publicProfile?.displayName || firebaseUser.displayName || 'User',
      });
      showToast('info', `Transaction #${tx.transactionId} cancelled. Its ID is permanently retired.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to cancel transaction.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <button
        type="button"
        onClick={() => navigate('transactions')}
        className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to Transactions</span>
      </button>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
              {tx.txType === 'milk_sale'
                ? 'Milk Sale Receipt'
                : tx.txType === 'payment'
                  ? 'Payment Receipt'
                  : 'Ledger Adjustment'}
            </p>
            <h1 className="mt-1 font-mono-num text-3xl font-bold text-slate-900">
              #{tx.transactionId}
            </h1>
          </div>
          <div className="text-left sm:text-right">
            <p
              className={`font-mono-num text-2xl font-bold ${
                tx.status === 'cancelled'
                  ? 'line-through text-slate-400'
                  : tx.txType === 'payment'
                    ? 'text-emerald-700'
                    : 'text-slate-900'
              }`}
            >
              {formatBDT(tx.amount)}
            </p>
            <p className={`text-xs font-medium ${tx.status === 'cancelled' ? 'text-red-600' : 'text-emerald-700'}`}>
              Status: {tx.status === 'cancelled' ? 'Cancelled (ID Retired)' : 'Valid'}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Customer</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">{tx.customerName}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Recorded By</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{tx.creatorName}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Transaction Date &amp; Bangla Weekday</dt>
            <dd className={`mt-0.5 font-semibold ${dateInfo.colorClass}`}>
              {tx.transactionDate} · {dateInfo.banglaWeekday} ({dateInfo.englishWeekday})
            </dd>
            {dateInfo.holidayLabel && (
              <p className="text-xs text-red-600">{dateInfo.holidayLabel}</p>
            )}
          </div>
          <div>
            <dt className="text-xs text-slate-500">Original Creation Timestamp (Immutable)</dt>
            <dd className="mt-0.5 font-mono-num text-xs text-slate-700">
              {formatDhakaDateTime(tx.createdAt || tx.localCreatedAt)}
            </dd>
          </div>

          {tx.txType === 'milk_sale' && (
            <>
              <div>
                <dt className="text-xs text-slate-500">Quantity</dt>
                <dd className="mt-0.5 font-mono-num font-semibold text-slate-900">
                  {tx.quantity} {tx.unit}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Preserved Unit Price</dt>
                <dd className="mt-0.5 font-mono-num font-semibold text-slate-900">
                  {formatBDT(tx.unitPrice)} / {tx.unit}
                </dd>
              </div>
            </>
          )}

          {tx.txType === 'payment' && (
            <div>
              <dt className="text-xs text-slate-500">Payment Method</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">{tx.paymentMethod}</dd>
            </div>
          )}

          {tx.notes && (
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Notes</dt>
              <dd className="mt-0.5 text-slate-800">{tx.notes}</dd>
            </div>
          )}
        </dl>

        {/* Authorized Date Edit */}
        {canEditDate && (
          <form onSubmit={handleUpdateDate} className="pt-5 border-t border-slate-100 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-900" />
              <span>Correct Transaction Accounting Date</span>
            </h2>
            <p className="text-xs text-slate-500">
              Editing the accounting date keeps the original creation timestamp and Transaction ID intact.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                required
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="h-10 px-3 text-sm font-mono-num border border-slate-300 rounded-xl"
              />
              <input
                type="text"
                maxLength={400}
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Updated note..."
                className="h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] px-4 py-2 bg-emerald-900 text-white text-xs font-medium rounded-xl hover:bg-emerald-800 disabled:opacity-60"
            >
              Update Transaction Date
            </button>
          </form>
        )}

        {/* Authorized Cancel */}
        {canCancel && (
          <div className="pt-5 border-t border-slate-100 space-y-3">
            <h2 className="text-sm font-semibold text-red-700 flex items-center gap-2">
              <Ban className="w-4 h-4" />
              <span>Cancel Transaction</span>
            </h2>
            <p className="text-xs text-slate-500">
              Cancelled transactions are excluded from balances, and Transaction ID #{tx.transactionId} is permanently retired.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Cancellation reason..."
                className="flex-1 h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancel()}
                className="min-h-[40px] px-4 py-2 bg-red-600 text-white text-xs font-medium rounded-xl hover:bg-red-700 disabled:opacity-60"
              >
                Cancel Entry
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const SearchScreen: React.FC = () => {
  const { globalBundles, holidays, navigate } = useApp();
  const [queryText, setQueryText] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');

  const results = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const matched: Array<{ tx: AnyTransaction; groupName: string }> = [];

    for (const bundle of globalBundles) {
      if (groupFilter !== 'all' && bundle.membership.groupId !== groupFilter) continue;
      const gName = bundle.group?.name || bundle.membership.groupName;
      const allTx: AnyTransaction[] = [
        ...bundle.milkTransactions,
        ...bundle.paymentTransactions,
        ...bundle.adjustmentTransactions,
      ];
      for (const tx of allTx) {
        if (!q) {
          matched.push({ tx, groupName: gName });
          continue;
        }
        const hay = `${tx.customerName} ${tx.transactionId} ${tx.transactionDate} ${gName} ${tx.notes || ''}`.toLowerCase();
        if (hay.includes(q)) {
          matched.push({ tx, groupName: gName });
        }
      }
    }

    return matched.sort((a, b) => b.tx.transactionDate.localeCompare(a.tx.transactionDate)).slice(0, 100);
  }, [globalBundles, queryText, groupFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Global Transaction Search</h1>
        <p className="mt-1 text-sm text-slate-600">
          Search across your authorized groups by customer name (Bengali or English), Transaction ID, group, or date.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search রহিম, Rahim, #5837, 2026-12-13..."
            className="w-full h-11 pl-10 pr-4 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
          />
        </div>
        <select
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          className="h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl"
        >
          <option value="all">All Authorized Groups</option>
          {globalBundles.map((b) => (
            <option key={b.membership.groupId} value={b.membership.groupId}>
              {b.group?.name || b.membership.groupName}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        {results.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No matching transactions found.
          </div>
        ) : (
          results.map(({ tx, groupName }) => {
            const dateInfo = getBanglaDateInfo(tx.transactionDate, holidays);
            return (
              <button
                key={`${tx.groupId}_${tx.txType}_${tx.id}`}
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
                    <span className="font-mono-num">#{tx.transactionId}</span> · {tx.customerName}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span>{groupName}</span>
                    <span aria-hidden="true">·</span>
                    <span className={dateInfo.colorClass}>
                      {tx.transactionDate} ({dateInfo.banglaWeekday})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{tx.txType}</span>
                  </div>
                </div>
                <span
                  className={`font-mono-num text-sm font-bold shrink-0 ${
                    tx.status === 'cancelled'
                      ? 'line-through text-slate-400'
                      : tx.txType === 'payment'
                        ? 'text-emerald-700'
                        : 'text-slate-900'
                  }`}
                >
                  {formatBDT(tx.amount)}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
