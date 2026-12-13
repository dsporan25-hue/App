import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CreditCard,
  Download,
  Droplets,
  Edit3,
  FileText,
  Phone,
  Search,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { saveCustomer } from '../services/firestoreService';
import { computeCustomerLedgerSummary, sortTransactionsChronologically } from '../utils/accounting';
import {
  formatBDT,
  formatDhakaDateTime,
  getBanglaDateInfo,
  isDateInRange,
  resolveDateRange,
  type DateRangePreset,
} from '../utils/banglaDate';
import { buildCsvContent, downloadOrShareCsv, exportPdfReport } from '../utils/exportReports';

export const CustomerListScreen: React.FC = () => {
  const {
    activeGroup,
    activeMember,
    customers,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
    navigate,
  } = useApp();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'due' | 'advance' | 'inactive'>('all');

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .map((customer) => ({
        customer,
        summary: computeCustomerLedgerSummary(
          customer.id,
          milkTransactions,
          paymentTransactions,
          adjustmentTransactions
        ),
      }))
      .filter(({ customer, summary }) => {
        if (q) {
          const matchesName = customer.name.toLowerCase().includes(q);
          const matchesPhone = (customer.phone || '').toLowerCase().includes(q);
          if (!matchesName && !matchesPhone) return false;
        }
        if (filter === 'due') return customer.status === 'active' && summary.outstandingDue > 0;
        if (filter === 'advance') return customer.status === 'active' && summary.advanceBalance > 0;
        if (filter === 'inactive') return customer.status === 'inactive';
        return true;
      });
  }, [customers, milkTransactions, paymentTransactions, adjustmentTransactions, search, filter]);

  if (!activeGroup || !activeMember) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">Select an active group first to view customers.</p>
      </div>
    );
  }

  const canManage = activeMember.role === 'admin' || activeMember.permissions.canManageCustomers;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Customers</h1>
          <p className="mt-1 text-sm text-slate-600">
            Supports Bengali (বাংলা) and English names · {customers.length} total in {activeGroup.name}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => navigate('add-customer', { customerId: '' })}
            className="min-h-[42px] px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center gap-2 whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Customer</span>
          </button>
        )}
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Bengali or English name, or phone..."
            className="w-full h-11 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
          {(
            [
              ['all', 'All'],
              ['due', 'With Due'],
              ['advance', 'Advance'],
              ['inactive', 'Inactive'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
                filter === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Customer List */}
      {rows.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <p className="text-sm text-slate-600">
            {customers.length === 0
              ? 'No customers added yet. Add your first dairy customer in Bengali or English.'
              : 'No customers match your search filter.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
          {rows.map(({ customer, summary }) => (
            <div
              key={customer.id}
              className="p-4 sm:px-5 hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <button
                type="button"
                onClick={() => navigate('customer-details', { customerId: customer.id })}
                className="text-left flex-1 min-w-0"
              >
                <div className="flex items-center gap-2">
                  <h2 className="font-display font-semibold text-base text-slate-900 truncate">
                    {customer.name}
                  </h2>
                  {customer.status === 'inactive' && (
                    <span className="text-xs text-slate-400">· Inactive</span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  {customer.phone && <span>{customer.phone}</span>}
                  {customer.phone && <span aria-hidden="true">·</span>}
                  <span className="font-mono-num">
                    Sales: {formatBDT(summary.totalSales)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num text-emerald-700">
                    Paid: {formatBDT(summary.totalPaid)}
                  </span>
                </div>
              </button>

              <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                <div className="text-left sm:text-right">
                  {summary.outstandingDue > 0 ? (
                    <>
                      <p className="font-mono-num text-base font-bold text-red-600">
                        {formatBDT(summary.outstandingDue)}
                      </p>
                      <p className="text-[11px] text-red-600 font-medium">Outstanding Due</p>
                    </>
                  ) : summary.advanceBalance > 0 ? (
                    <>
                      <p className="font-mono-num text-base font-bold text-emerald-700">
                        {formatBDT(summary.advanceBalance)}
                      </p>
                      <p className="text-[11px] text-emerald-700 font-medium">Advance Balance</p>
                    </>
                  ) : (
                    <>
                      <p className="font-mono-num text-base font-bold text-slate-900">৳0</p>
                      <p className="text-[11px] text-slate-500">Settled</p>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => navigate('customer-ledger', { customerId: customer.id })}
                  className="min-h-[40px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl whitespace-nowrap"
                >
                  Open Ledger
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AddCustomerScreen: React.FC = () => {
  const {
    activeGroupId,
    firebaseUser,
    publicProfile,
    customers,
    selectedCustomerId,
    navigate,
    showToast,
  } = useApp();

  const existing = useMemo(
    () => (selectedCustomerId ? customers.find((c) => c.id === selectedCustomerId) ?? null : null),
    [customers, selectedCustomerId]
  );

  const [name, setName] = useState(existing?.name || '');
  const [phone, setPhone] = useState(existing?.phone || '');
  const [address, setAddress] = useState(existing?.address || '');
  const [notes, setNotes] = useState(existing?.notes || '');
  const [status, setStatus] = useState<'active' | 'inactive'>(existing?.status || 'active');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!activeGroupId || !firebaseUser) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">Select an active group first.</p>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Customer name is mandatory.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const custId = await saveCustomer({
        groupId: activeGroupId,
        actorId: firebaseUser.uid,
        actorName: publicProfile?.displayName || firebaseUser.displayName || 'User',
        existingCustomerId: existing?.id,
        name,
        phone,
        address,
        notes,
        status,
      });
      showToast('success', existing ? `Updated customer "${name.trim()}".` : `Added customer "${name.trim()}".`);
      navigate('customer-details', { customerId: custId });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          {existing ? 'Edit Customer' : 'Add Customer'}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter customer name in Bengali (e.g. রহিম / করিম) or English.
        </p>

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="cust-name" className="block text-sm font-medium text-slate-700 mb-1.5">
              Customer Name (Bengali / English) <span className="text-red-600">*</span>
            </label>
            <input
              id="cust-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. রহিম / Rahim"
              className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
            />
          </div>

          <div>
            <label htmlFor="cust-phone" className="block text-sm font-medium text-slate-700 mb-1.5">
              Phone Number (Optional)
            </label>
            <input
              id="cust-phone"
              type="tel"
              maxLength={30}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 017XXXXXXXX"
              className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
            />
          </div>

          <div>
            <label htmlFor="cust-address" className="block text-sm font-medium text-slate-700 mb-1.5">
              Address (Optional)
            </label>
            <input
              id="cust-address"
              type="text"
              maxLength={240}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Village, Road, House..."
              className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
            />
          </div>

          <div>
            <label htmlFor="cust-notes" className="block text-sm font-medium text-slate-700 mb-1.5">
              Notes (Optional)
            </label>
            <textarea
              id="cust-notes"
              rows={2}
              maxLength={400}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Morning delivery schedule, container notes..."
              className="w-full p-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-800"
            />
          </div>

          {existing && (
            <div>
              <label htmlFor="cust-status" className="block text-sm font-medium text-slate-700 mb-1.5">
                Customer Status
              </label>
              <select
                id="cust-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl bg-white"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => navigate('customers')}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2.5 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 disabled:opacity-60"
            >
              {saving ? 'Saving...' : existing ? 'Update Customer' : 'Save Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const CustomerDetailsScreen: React.FC = () => {
  const {
    customers,
    selectedCustomerId,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
    activeMember,
    holidays,
    navigate,
  } = useApp();

  const customer = customers.find((c) => c.id === selectedCustomerId);
  if (!customer) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">Customer not found.</p>
        <button
          type="button"
          onClick={() => navigate('customers')}
          className="mt-4 px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl"
        >
          Back to Customers
        </button>
      </div>
    );
  }

  const summary = computeCustomerLedgerSummary(
    customer.id,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions
  );

  const recent = sortTransactionsChronologically([
    ...milkTransactions.filter((m) => m.customerId === customer.id),
    ...paymentTransactions.filter((p) => p.customerId === customer.id),
    ...adjustmentTransactions.filter((a) => a.customerId === customer.id),
  ]).slice(0, 8);

  const canManage = activeMember?.role === 'admin' || activeMember?.permissions.canManageCustomers;
  const canMilk = activeMember?.role === 'admin' || activeMember?.permissions.canAddMilk;
  const canPay = activeMember?.role === 'admin' || activeMember?.permissions.canRecordPayment;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigate('customers')}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Customers</span>
          </button>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            {customer.name}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Status: {customer.status}</span>
            {customer.phone && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3 h-3" />
                  {customer.phone}
                </span>
              </>
            )}
            {customer.address && (
              <>
                <span aria-hidden="true">·</span>
                <span>{customer.address}</span>
              </>
            )}
          </div>
          {customer.notes && <p className="mt-2 text-sm text-slate-600">{customer.notes}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canMilk && (
            <button
              type="button"
              onClick={() => navigate('milk-entry', { customerId: customer.id })}
              className="min-h-[42px] px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center gap-1.5"
            >
              <Droplets className="w-4 h-4" />
              <span>Add Milk</span>
            </button>
          )}
          {canPay && (
            <button
              type="button"
              onClick={() => navigate('payment-entry', { customerId: customer.id })}
              className="min-h-[42px] px-4 py-2 bg-emerald-700 text-white text-sm font-medium rounded-xl hover:bg-emerald-600 inline-flex items-center gap-1.5"
            >
              <CreditCard className="w-4 h-4" />
              <span>Record Payment</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('customer-ledger', { customerId: customer.id })}
            className="min-h-[42px] px-4 py-2 bg-white border border-slate-300 text-slate-800 text-sm font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <BookOpen className="w-4 h-4" />
            <span>Full Ledger</span>
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => navigate('add-customer', { customerId: customer.id })}
              className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <Edit3 className="w-4 h-4" />
              <span>Edit</span>
            </button>
          )}
        </div>
      </div>

      {/* Accounting Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Milk Sold</p>
          <p className="mt-1.5 font-mono-num text-xl font-bold text-slate-900">
            {summary.totalMilkQuantity.toFixed(2)} <span className="text-xs font-normal text-slate-500">qty</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary.totalMilkLiters.toFixed(1)} L · {summary.totalMilkKg.toFixed(1)} Kg
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Sales Bill</p>
          <p className="mt-1.5 font-mono-num text-xl font-bold text-slate-900">
            {formatBDT(summary.totalSales)}
          </p>
          <p className="mt-1 text-xs text-slate-500">{summary.validMilkCount} entries</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Paid</p>
          <p className="mt-1.5 font-mono-num text-xl font-bold text-emerald-700">
            {formatBDT(summary.totalPaid)}
          </p>
          <p className="mt-1 text-xs text-emerald-700">{summary.validPaymentCount} payments</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">
            {summary.advanceBalance > 0 ? 'Advance Balance' : 'Outstanding Balance'}
          </p>
          <p
            className={`mt-1.5 font-mono-num text-xl font-bold ${
              summary.outstandingDue > 0
                ? 'text-red-600'
                : summary.advanceBalance > 0
                  ? 'text-emerald-700'
                  : 'text-slate-900'
            }`}
          >
            {summary.advanceBalance > 0
              ? formatBDT(summary.advanceBalance)
              : formatBDT(summary.outstandingDue)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary.outstandingDue > 0
              ? 'Remaining Due'
              : summary.advanceBalance > 0
                ? 'Overpaid Advance'
                : 'Fully Settled'}
          </p>
        </div>
      </div>

      {/* Recent Transactions */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-display font-bold text-base text-slate-900">Recent History</h2>
          <button
            type="button"
            onClick={() => navigate('customer-ledger', { customerId: customer.id })}
            className="text-xs font-medium text-emerald-800 hover:underline"
          >
            Open Full Ledger
          </button>
        </div>
        {recent.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No transactions recorded for {customer.name} yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recent.map((tx) => {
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
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      <span className="font-mono-num">#{tx.transactionId}</span> ·{' '}
                      {tx.txType === 'milk_sale'
                        ? `Milk Sale (${tx.quantity} ${tx.unit} @ ৳${tx.unitPrice})`
                        : tx.txType === 'payment'
                          ? `Payment (${tx.paymentMethod})`
                          : `Adjustment (${tx.direction})`}
                    </p>
                    <p className={`mt-0.5 text-xs ${dateInfo.colorClass}`}>
                      {tx.transactionDate} ({dateInfo.banglaWeekday})
                      {dateInfo.holidayLabel ? ` · ${dateInfo.holidayLabel}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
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
                    <p className="text-[11px] text-slate-500">
                      {tx.status === 'cancelled' ? 'Cancelled' : tx.creatorName}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const CustomerLedgerScreen: React.FC = () => {
  const {
    activeGroup,
    customers,
    selectedCustomerId,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
    holidays,
    navigate,
    showToast,
  } = useApp();

  const [preset, setPreset] = useState<DateRangePreset>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const customer = customers.find((c) => c.id === selectedCustomerId);

  const { from, to } = useMemo(
    () => resolveDateRange(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const allCustomerMilk = useMemo(
    () =>
      milkTransactions.filter(
        (m) => m.customerId === selectedCustomerId && isDateInRange(m.transactionDate, from, to)
      ),
    [milkTransactions, selectedCustomerId, from, to]
  );

  const allCustomerPayments = useMemo(
    () =>
      paymentTransactions.filter(
        (p) => p.customerId === selectedCustomerId && isDateInRange(p.transactionDate, from, to)
      ),
    [paymentTransactions, selectedCustomerId, from, to]
  );

  const allCustomerAdj = useMemo(
    () =>
      adjustmentTransactions.filter(
        (a) => a.customerId === selectedCustomerId && isDateInRange(a.transactionDate, from, to)
      ),
    [adjustmentTransactions, selectedCustomerId, from, to]
  );

  const timeline = useMemo(
    () => sortTransactionsChronologically([...allCustomerMilk, ...allCustomerPayments, ...allCustomerAdj]),
    [allCustomerMilk, allCustomerPayments, allCustomerAdj]
  );

  if (!customer) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">Select a customer to view their ledger.</p>
      </div>
    );
  }

  const filteredSummary = computeCustomerLedgerSummary(
    customer.id,
    allCustomerMilk,
    allCustomerPayments,
    allCustomerAdj
  );

  const lifetimeSummary = computeCustomerLedgerSummary(
    customer.id,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions
  );

  const handleExportCsv = async () => {
    const headers = [
      'Transaction ID',
      'Date',
      'Bangla Weekday',
      'Type',
      'Details',
      'Amount (BDT)',
      'Status',
      'Created Timestamp',
      'Recorded By',
    ];
    const rows = timeline.map((tx) => {
      const info = getBanglaDateInfo(tx.transactionDate, holidays);
      const details =
        tx.txType === 'milk_sale'
          ? `${tx.quantity} ${tx.unit} @ ৳${tx.unitPrice}`
          : tx.txType === 'payment'
            ? tx.paymentMethod
            : tx.direction;
      return [
        tx.transactionId,
        tx.transactionDate,
        info.banglaWeekday,
        tx.txType,
        details,
        tx.amount,
        tx.status,
        formatDhakaDateTime(tx.createdAt || tx.localCreatedAt),
        tx.creatorName,
      ];
    });
    const csv = buildCsvContent(headers, rows);
    await downloadOrShareCsv(`ledger_${customer.id}.csv`, csv);
    showToast('success', 'Customer ledger CSV exported.');
  };

  const handleExportPdf = async () => {
    await exportPdfReport({
      title: `Customer Ledger — ${customer.name}`,
      subtitle: `${activeGroup?.name || 'Milk Khata'} (${preset})`,
      summaryRows: [
        ['Customer', customer.name],
        ['Total Milk Sold', `${filteredSummary.totalMilkQuantity.toFixed(2)} qty`],
        ['Total Sales', formatBDT(filteredSummary.totalSales)],
        ['Total Paid', formatBDT(filteredSummary.totalPaid)],
        [
          filteredSummary.advanceBalance > 0 ? 'Advance Balance' : 'Outstanding Due',
          formatBDT(
            filteredSummary.advanceBalance > 0
              ? filteredSummary.advanceBalance
              : filteredSummary.outstandingDue
          ),
        ],
      ],
      tableHeaders: ['Tx ID', 'Date', 'Type', 'Details', 'Amount', 'Status'],
      tableRows: timeline.map((tx) => [
        tx.transactionId,
        tx.transactionDate,
        tx.txType,
        tx.txType === 'milk_sale'
          ? `${tx.quantity} ${tx.unit} x ${tx.unitPrice}`
          : tx.txType === 'payment'
            ? tx.paymentMethod
            : tx.direction,
        `BDT ${tx.amount}`,
        tx.status,
      ]),
      filename: `ledger_${customer.id}.pdf`,
    });
    showToast('success', 'Customer ledger PDF exported.');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigate('customer-details', { customerId: customer.id })}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to {customer.name}</span>
          </button>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Ledger: {customer.name}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Lifetime Outstanding Due:{' '}
            <span className="font-mono-num font-bold text-red-600">
              {formatBDT(lifetimeSummary.outstandingDue)}
            </span>
            {lifetimeSummary.advanceBalance > 0 && (
              <>
                {' '}
                · Advance:{' '}
                <span className="font-mono-num font-bold text-emerald-700">
                  {formatBDT(lifetimeSummary.advanceBalance)}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="min-h-[40px] px-3.5 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            className="min-h-[40px] px-3.5 py-2 bg-emerald-900 text-white text-xs font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center gap-1.5"
          >
            <FileText className="w-4 h-4" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', 'All Time'],
              ['today', 'Today'],
              ['yesterday', 'Yesterday'],
              ['this_week', 'This Week'],
              ['this_month', 'This Month'],
              ['custom', 'Custom Range'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPreset(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                preset === key
                  ? 'bg-emerald-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div>
              <label htmlFor="ledger-from" className="block text-xs text-slate-500 mb-1">
                From Date
              </label>
              <input
                id="ledger-from"
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="ledger-to" className="block text-xs text-slate-500 mb-1">
                To Date
              </label>
              <input
                id="ledger-to"
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>
        )}
      </div>

      {/* Filtered Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-xs text-slate-500">Milk Quantity</span>
          <p className="mt-1 font-mono-num font-bold text-slate-900">
            {filteredSummary.totalMilkQuantity.toFixed(2)} qty
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-xs text-slate-500">Period Sales</span>
          <p className="mt-1 font-mono-num font-bold text-slate-900">
            {formatBDT(filteredSummary.totalSales)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-xs text-slate-500">Period Paid</span>
          <p className="mt-1 font-mono-num font-bold text-emerald-700">
            {formatBDT(filteredSummary.totalPaid)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <span className="text-xs text-slate-500">
            {filteredSummary.advanceBalance > 0 ? 'Period Advance' : 'Period Due'}
          </span>
          <p
            className={`mt-1 font-mono-num font-bold ${
              filteredSummary.outstandingDue > 0 ? 'text-red-600' : 'text-emerald-700'
            }`}
          >
            {filteredSummary.advanceBalance > 0
              ? formatBDT(filteredSummary.advanceBalance)
              : formatBDT(filteredSummary.outstandingDue)}
          </p>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {timeline.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No transactions in this date range.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Tx ID</th>
                  <th className="py-3 px-4">Date &amp; Weekday</th>
                  <th className="py-3 px-4">Type / Details</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Created Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {timeline.map((tx) => {
                  const dateInfo = getBanglaDateInfo(tx.transactionDate, holidays);
                  return (
                    <tr
                      key={`${tx.txType}_${tx.id}`}
                      onClick={() =>
                        navigate('transaction-details', {
                          groupId: tx.groupId,
                          transactionDocId: tx.id,
                          txType: tx.txType,
                        })
                      }
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono-num font-semibold text-slate-900 whitespace-nowrap">
                        #{tx.transactionId}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className={`font-medium ${dateInfo.colorClass}`}>
                          {tx.transactionDate} · {dateInfo.banglaWeekday}
                        </div>
                        {dateInfo.holidayLabel && (
                          <div className="text-[11px] text-red-600">{dateInfo.holidayLabel}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">
                          {tx.txType === 'milk_sale'
                            ? `Milk Sale · ${tx.quantity} ${tx.unit} @ ৳${tx.unitPrice}`
                            : tx.txType === 'payment'
                              ? `Payment · ${tx.paymentMethod}`
                              : `Adjustment · ${tx.direction}`}
                        </div>
                        <div className="text-xs text-slate-500">
                          {tx.status === 'cancelled' ? 'Cancelled' : `By ${tx.creatorName}`}
                          {tx.notes ? ` · ${tx.notes}` : ''}
                        </div>
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono-num font-bold whitespace-nowrap ${
                          tx.status === 'cancelled'
                            ? 'line-through text-slate-400'
                            : tx.txType === 'payment'
                              ? 'text-emerald-700'
                              : 'text-slate-900'
                        }`}
                      >
                        {formatBDT(tx.amount)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                        {formatDhakaDateTime(tx.createdAt || tx.localCreatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
