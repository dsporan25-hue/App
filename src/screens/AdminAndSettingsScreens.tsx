import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Copy,
  Download,
  FileText,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  createGroupPin,
  deleteHolidayEntry,
  listAdminPins,
  removeGroupMember,
  revokeOrDeleteGroupPin,
  saveHolidayEntry,
  updateGroupMilkPrice,
  updateGroupSettings,
  updateMemberStatusOrPermissions,
  updateUserProfile,
  type AdminPinMeta,
} from '../services/firestoreService';
import { computeCustomerLedgerSummary, computeGroupFinancialTotals } from '../utils/accounting';
import {
  formatBDT,
  formatDhakaDateTime,
  getBanglaDateInfo,
  getDhakaTodayDateStr,
} from '../utils/banglaDate';
import { buildCsvContent, downloadOrShareCsv, exportPdfReport } from '../utils/exportReports';
import { calculateIdCapacity, generateRandomJoinPin } from '../utils/transactionId';
import type { MemberPermissions, UnitType } from '../types';

// ---------------------------------------------------------------------------
// 18. Transaction ID Settings
// ---------------------------------------------------------------------------
export const TransactionIdSettingsScreen: React.FC = () => {
  const { activeGroup, activeMember, members, firebaseUser, publicProfile, showToast } = useApp();
  const [edits, setEdits] = useState<Record<string, { min: string; max: string }>>({});
  const [savingUid, setSavingUid] = useState<string | null>(null);

  if (!activeGroup || !activeMember) {
    return <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">Select an active group first.</div>;
  }

  const isAdmin = activeMember.role === 'admin';

  const handleSaveRange = async (memberUid: string, currentMin: number, currentMax: number) => {
    if (!firebaseUser || !isAdmin) return;
    const entry = edits[memberUid];
    const min = Number(entry?.min ?? currentMin);
    const max = Number(entry?.max ?? currentMax);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 4 || max > 12 || min > max) {
      showToast('error', 'Digit range must use whole numbers between 4 and 12 (min <= max).');
      return;
    }

    setSavingUid(memberUid);
    try {
      await updateMemberStatusOrPermissions({
        groupId: activeGroup.id,
        targetUserId: memberUid,
        adminId: firebaseUser.uid,
        adminName: publicProfile?.displayName || 'Admin',
        minDigits: min,
        maxDigits: max,
      });
      showToast('success', `Updated future Transaction ID digit range to ${min}–${max} digits.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update digit range.');
    } finally {
      setSavingUid(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Transaction ID Settings</h1>
        <p className="mt-1 text-sm text-slate-600">
          Cryptographically random numeric IDs allocated atomically per member order (first digit never zero; previously saved IDs are never modified or reused).
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Order</th>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Digit Range</th>
                <th className="py-3 px-4 text-right">Available Capacity</th>
                <th className="py-3 px-4 text-right">Tx Count</th>
                {isAdmin && <th className="py-3 px-4 text-right">Update</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {members.map((m) => {
                const edit = edits[m.userId] ?? { min: String(m.minDigits), max: String(m.maxDigits) };
                const minVal = Number(edit.min) || m.minDigits;
                const maxVal = Number(edit.max) || m.maxDigits;
                const capacity = calculateIdCapacity(minVal, maxVal);
                return (
                  <tr key={m.userId}>
                    <td className="py-3.5 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                      {m.role === 'admin' ? '#0 (Admin)' : `#${m.memberOrder}`}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">{m.displayName}</p>
                      <p className="text-xs text-slate-500 capitalize">{m.status}</p>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {isAdmin ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            min={4}
                            max={12}
                            value={edit.min}
                            onChange={(e) =>
                              setEdits((prev) => ({
                                ...prev,
                                [m.userId]: { ...edit, min: e.target.value },
                              }))
                            }
                            aria-label={`Min digits for ${m.displayName}`}
                            className="w-14 h-9 px-2 text-center font-mono-num text-sm border border-slate-300 rounded-lg"
                          />
                          <span className="text-slate-400">–</span>
                          <input
                            type="number"
                            min={4}
                            max={12}
                            value={edit.max}
                            onChange={(e) =>
                              setEdits((prev) => ({
                                ...prev,
                                [m.userId]: { ...edit, max: e.target.value },
                              }))
                            }
                            aria-label={`Max digits for ${m.displayName}`}
                            className="w-14 h-9 px-2 text-center font-mono-num text-sm border border-slate-300 rounded-lg"
                          />
                        </div>
                      ) : (
                        <span className="font-mono-num font-medium">
                          {m.minDigits}–{m.maxDigits} digits
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num text-slate-700 whitespace-nowrap">
                      {capacity.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-slate-900">
                      {m.txCount || 0}
                    </td>
                    {isAdmin && (
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={savingUid === m.userId}
                          onClick={() => void handleSaveRange(m.userId, m.minDigits, m.maxDigits)}
                          className="min-h-[36px] px-3 py-1.5 bg-emerald-900 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 disabled:opacity-60"
                        >
                          {savingUid === m.userId ? 'Saving...' : 'Save Range'}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 19. Milk Price Settings
// ---------------------------------------------------------------------------
export const MilkPriceSettingsScreen: React.FC = () => {
  const { activeGroup, activeMember, priceHistory, firebaseUser, publicProfile, showToast } = useApp();
  const [newPrice, setNewPrice] = useState(String(activeGroup?.milkPrice || 80));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (activeGroup) {
      setNewPrice(String(activeGroup.milkPrice));
    }
  }, [activeGroup?.id, activeGroup?.milkPrice]);

  if (!activeGroup || !activeMember) {
    return <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">Select an active group first.</div>;
  }

  const isAdmin = activeMember.role === 'admin';

  const handleUpdatePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !isAdmin) return;
    const priceNum = Number(newPrice);
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      showToast('error', 'Enter a valid positive milk price.');
      return;
    }

    setSaving(true);
    try {
      await updateGroupMilkPrice({
        groupId: activeGroup.id,
        actorId: firebaseUser.uid,
        actorName: publicProfile?.displayName || 'Admin',
        oldPrice: activeGroup.milkPrice,
        newPrice: priceNum,
        unit: activeGroup.defaultUnit,
        note,
      });
      setNote('');
      showToast('success', `Default milk price updated to ৳${priceNum}/${activeGroup.defaultUnit}. Past transactions remain unchanged.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update price.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Milk Price Settings</h1>
        <p className="mt-1 text-sm text-slate-600">
          Changing the current group milk price only affects future entries; past transactions permanently preserve their original unit price.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6">
          <p className="text-xs font-medium text-slate-500">Current Group Price</p>
          <p className="mt-2 font-mono-num text-3xl font-bold text-emerald-900">
            {formatBDT(activeGroup.milkPrice)}{' '}
            <span className="text-sm font-normal text-slate-500">/ {activeGroup.defaultUnit}</span>
          </p>

          {isAdmin && (
            <form onSubmit={handleUpdatePrice} className="mt-6 pt-5 border-t border-slate-100 space-y-4">
              <div>
                <label htmlFor="new-milk-price" className="block text-sm font-medium text-slate-700 mb-1">
                  New Milk Price (BDT ৳)
                </label>
                <input
                  id="new-milk-price"
                  type="number"
                  step="0.5"
                  min="1"
                  max="10000"
                  required
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  className="w-full h-11 px-3.5 text-sm font-mono-num border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label htmlFor="price-note" className="block text-sm font-medium text-slate-700 mb-1">
                  Change Note (Optional)
                </label>
                <input
                  id="price-note"
                  type="text"
                  maxLength={240}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Seasonal rate adjustment..."
                  className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-[44px] bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 disabled:opacity-60"
              >
                {saving ? 'Updating...' : 'Save New Price'}
              </button>
            </form>
          )}
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="font-display font-bold text-base text-slate-900">Price Change History</h2>
          </div>
          {priceHistory.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">No price changes recorded yet.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {priceHistory.map((entry) => (
                <div key={entry.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 font-mono-num">
                      {entry.oldPrice > 0 ? `${formatBDT(entry.oldPrice)} → ` : 'Initial: '}
                      {formatBDT(entry.newPrice)} / {entry.unit}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      By {entry.changedByName}
                      {entry.note ? ` · ${entry.note}` : ''}
                    </p>
                  </div>
                  <span className="text-xs text-slate-500 whitespace-nowrap">
                    {formatDhakaDateTime(entry.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 20. Reports & Exports (PDF + CSV)
// ---------------------------------------------------------------------------
type ReportKind =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'customer'
  | 'payments'
  | 'dues'
  | 'summary'
  | 'members';

export const ReportsScreen: React.FC = () => {
  const {
    activeGroup,
    customers,
    members,
    milkTransactions,
    paymentTransactions,
    adjustmentTransactions,
    showToast,
  } = useApp();

  const [reportKind, setReportKind] = useState<ReportKind>('daily');

  const validMilk = useMemo(() => milkTransactions.filter((m) => m.status === 'valid'), [milkTransactions]);
  const validPayments = useMemo(() => paymentTransactions.filter((p) => p.status === 'valid'), [paymentTransactions]);

  const groupTotals = useMemo(
    () =>
      computeGroupFinancialTotals(
        customers.map((c) => c.id),
        milkTransactions,
        paymentTransactions,
        adjustmentTransactions
      ),
    [customers, milkTransactions, paymentTransactions, adjustmentTransactions]
  );

  const reportData = useMemo(() => {
    if (reportKind === 'daily' || reportKind === 'weekly' || reportKind === 'monthly') {
      const bucketMap = new Map<string, { qty: number; sales: number; paid: number; count: number }>();
      const getBucket = (dateStr: string) => {
        if (reportKind === 'daily') return dateStr;
        if (reportKind === 'monthly') return dateStr.slice(0, 7);
        // Weekly: group by Sunday-start week
        const d = new Date(`${dateStr}T12:00:00Z`);
        const dow = d.getUTCDay();
        const sun = new Date(d.getTime() - dow * 86400000);
        return `Week of ${sun.toISOString().slice(0, 10)}`;
      };
      for (const m of validMilk) {
        const key = getBucket(m.transactionDate);
        const cur = bucketMap.get(key) ?? { qty: 0, sales: 0, paid: 0, count: 0 };
        cur.qty += m.quantity;
        cur.sales += m.amount;
        cur.count += 1;
        bucketMap.set(key, cur);
      }
      for (const p of validPayments) {
        const key = getBucket(p.transactionDate);
        const cur = bucketMap.get(key) ?? { qty: 0, sales: 0, paid: 0, count: 0 };
        cur.paid += p.amount;
        bucketMap.set(key, cur);
      }
      const rows = Array.from(bucketMap.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([period, v]) => [period, v.count, v.qty.toFixed(2), v.sales.toFixed(2), v.paid.toFixed(2)]);
      return {
        title: `${reportKind.charAt(0).toUpperCase() + reportKind.slice(1)} Milk Sales Report`,
        headers: ['Period', 'Entries', 'Milk Qty', 'Sales (BDT)', 'Payments (BDT)'],
        rows,
      };
    }

    if (reportKind === 'customer' || reportKind === 'dues') {
      const list = customers
        .map((c) => ({
          c,
          s: computeCustomerLedgerSummary(c.id, milkTransactions, paymentTransactions, adjustmentTransactions),
        }))
        .filter(({ s }) => (reportKind === 'dues' ? s.outstandingDue > 0 : true))
        .sort((a, b) => b.s.outstandingDue - a.s.outstandingDue);
      return {
        title: reportKind === 'dues' ? 'Customer Due Report' : 'Customer-Wise Sales Report',
        headers: ['Customer', 'Milk Qty', 'Total Sales (BDT)', 'Total Paid (BDT)', 'Due / Advance (BDT)'],
        rows: list.map(({ c, s }) => [
          c.name,
          s.totalMilkQuantity.toFixed(2),
          s.totalSales.toFixed(2),
          s.totalPaid.toFixed(2),
          s.advanceBalance > 0 ? `Advance ${s.advanceBalance.toFixed(2)}` : s.outstandingDue.toFixed(2),
        ]),
      };
    }

    if (reportKind === 'payments') {
      return {
        title: 'Payment Collection Report',
        headers: ['Tx ID', 'Date', 'Customer', 'Method', 'Amount (BDT)', 'Recorded By'],
        rows: validPayments.map((p) => [
          p.transactionId,
          p.transactionDate,
          p.customerName,
          p.paymentMethod,
          p.amount.toFixed(2),
          p.creatorName,
        ]),
      };
    }

    if (reportKind === 'members') {
      return {
        title: 'Member Activity Report',
        headers: ['Member', 'Role', 'Digit Range', 'Tx Count', 'Milk Entries', 'Payments'],
        rows: members.map((m) => {
          const mCount = validMilk.filter((x) => x.creatorId === m.userId).length;
          const pCount = validPayments.filter((x) => x.creatorId === m.userId).length;
          return [
            m.displayName,
            m.role,
            `${m.minDigits}-${m.maxDigits}d`,
            m.txCount,
            mCount,
            pCount,
          ];
        }),
      };
    }

    // Group Financial Summary
    return {
      title: 'Group Financial Summary',
      headers: ['Metric', 'Value'],
      rows: [
        ['Total Customers', customers.length],
        ['Total Milk (Liters)', groupTotals.totalMilkLiters.toFixed(2)],
        ['Total Milk (Kilograms)', groupTotals.totalMilkKg.toFixed(2)],
        ['Total Sales (BDT)', groupTotals.totalSalesAmount.toFixed(2)],
        ['Payments Received (BDT)', groupTotals.totalPaymentsReceived.toFixed(2)],
        ['Outstanding Dues (BDT)', groupTotals.totalOutstandingBalance.toFixed(2)],
        ['Advance Balances Held (BDT)', groupTotals.totalAdvanceBalance.toFixed(2)],
      ],
    };
  }, [reportKind, validMilk, validPayments, customers, milkTransactions, paymentTransactions, adjustmentTransactions, members, groupTotals]);

  if (!activeGroup) {
    return <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">Select an active group first.</div>;
  }

  const handleCsv = async () => {
    try {
      const csv = buildCsvContent(reportData.headers, reportData.rows);
      await downloadOrShareCsv(`milk_khata_${reportKind}_${getDhakaTodayDateStr()}.csv`, csv);
      showToast('success', `${reportData.title} exported as CSV.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to export CSV.');
    }
  };

  const handlePdf = async () => {
    try {
      await exportPdfReport({
        title: reportData.title,
        subtitle: `${activeGroup.name} · Generated ${getDhakaTodayDateStr()}`,
        summaryRows: [
          ['Group', activeGroup.name],
          ['Total Sales', formatBDT(groupTotals.totalSalesAmount)],
          ['Total Received', formatBDT(groupTotals.totalPaymentsReceived)],
          ['Outstanding Due', formatBDT(groupTotals.totalOutstandingBalance)],
        ],
        tableHeaders: reportData.headers,
        tableRows: reportData.rows,
        filename: `milk_khata_${reportKind}_${getDhakaTodayDateStr()}.pdf`,
      });
      showToast('success', `${reportData.title} exported as PDF.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to export PDF.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Financial Reports</h1>
          <p className="mt-1 text-sm text-slate-600">{activeGroup.name} · Export PDF or UTF-8 CSV</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCsv()}
            className="min-h-[40px] px-3.5 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handlePdf()}
            className="min-h-[40px] px-3.5 py-2 bg-emerald-900 text-white text-xs font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center gap-1.5"
          >
            <FileText className="w-4 h-4" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 bg-slate-100 rounded-xl">
        {(
          [
            ['daily', 'Daily Sales'],
            ['weekly', 'Weekly Sales'],
            ['monthly', 'Monthly Sales'],
            ['customer', 'Customer Sales'],
            ['payments', 'Payments'],
            ['dues', 'Due Report'],
            ['summary', 'Group Summary'],
            ['members', 'Member Activity'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setReportKind(k)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
              reportKind === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Report Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="font-display font-bold text-base text-slate-900">{reportData.title}</h2>
        </div>
        {reportData.rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No records for this report yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  {reportData.headers.map((h) => (
                    <th key={h} className="py-3 px-4 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {reportData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="py-3 px-4 font-mono-num whitespace-nowrap">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 21. Member Management & Admin PINs
// ---------------------------------------------------------------------------
const PERMISSION_LABELS: Array<{ key: keyof MemberPermissions; label: string }> = [
  { key: 'canAddMilk', label: 'Add Milk Entries' },
  { key: 'canRecordPayment', label: 'Record Payments' },
  { key: 'canManageCustomers', label: 'Add / Edit Customers' },
  { key: 'canViewLedgers', label: 'View Customer Ledgers' },
  { key: 'canEditDates', label: 'Edit Transaction Dates' },
  { key: 'canOverridePrice', label: 'Override Milk Price' },
  { key: 'canViewReports', label: 'View Reports' },
  { key: 'canCancelTransactions', label: 'Cancel Transactions' },
];

export const MemberManagementScreen: React.FC = () => {
  const { activeGroup, activeMember, members, firebaseUser, publicProfile, navigate, showToast } = useApp();
  const [pins, setPins] = useState<AdminPinMeta[]>([]);
  const [customPin, setCustomPin] = useState(() => generateRandomJoinPin(6));
  const [maxUses, setMaxUses] = useState('5');
  const [expiresHours, setExpiresHours] = useState('48');
  const [requireApproval, setRequireApproval] = useState(activeGroup?.requireJoinApproval ?? false);
  const [pinBusy, setPinBusy] = useState(false);

  const [permDrafts, setPermDrafts] = useState<Record<string, MemberPermissions>>({});
  const [savingUid, setSavingUid] = useState<string | null>(null);

  const isAdmin = activeMember?.role === 'admin';

  useEffect(() => {
    if (!activeGroup || !isAdmin) return;
    listAdminPins(activeGroup.id)
      .then(setPins)
      .catch(() => {});
  }, [activeGroup, isAdmin]);

  if (!activeGroup || !activeMember) {
    return <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">Select an active group first.</div>;
  }

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
        <p className="text-sm text-slate-700">Only Group Admins can manage PINs and member permissions.</p>
        <button
          type="button"
          onClick={() => navigate('group-dashboard')}
          className="px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl"
        >
          Back to Group Dashboard
        </button>
      </div>
    );
  }

  const handleCreatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setPinBusy(true);
    try {
      const maxOrder = members.reduce((max, m) => Math.max(max, m.memberOrder), 0);
      const created = await createGroupPin({
        groupId: activeGroup.id,
        groupName: activeGroup.name,
        pinCode: customPin,
        adminId: firebaseUser.uid,
        adminName: publicProfile?.displayName || 'Admin',
        requireApproval,
        maxUses: Number(maxUses) || 5,
        nextMemberOrder: maxOrder + 1,
        expiresInHours: Number(expiresHours) || 48,
      });
      setPins((prev) => [created, ...prev]);
      setCustomPin(generateRandomJoinPin(6));
      showToast('success', `PIN ${created.pinCode} created and activated.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to create PIN.');
    } finally {
      setPinBusy(false);
    }
  };

  const handlePinAction = async (pinHash: string, mode: 'revoke' | 'delete') => {
    if (!firebaseUser) return;
    try {
      await revokeOrDeleteGroupPin(
        activeGroup.id,
        pinHash,
        firebaseUser.uid,
        publicProfile?.displayName || 'Admin',
        mode
      );
      setPins((prev) =>
        mode === 'delete'
          ? prev.filter((p) => p.pinHash !== pinHash)
          : prev.map((p) => (p.pinHash === pinHash ? { ...p, active: false } : p))
      );
      showToast('info', mode === 'delete' ? 'PIN deleted.' : 'PIN revoked.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleSavePermissions = async (uid: string, perms: MemberPermissions, newStatus?: 'active' | 'removed') => {
    if (!firebaseUser) return;
    setSavingUid(uid);
    try {
      await updateMemberStatusOrPermissions({
        groupId: activeGroup.id,
        targetUserId: uid,
        adminId: firebaseUser.uid,
        adminName: publicProfile?.displayName || 'Admin',
        status: newStatus,
        permissions: perms,
      });
      showToast('success', 'Member permissions updated.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update member.');
    } finally {
      setSavingUid(null);
    }
  };

  const handleRemoveMember = async (uid: string, name: string) => {
    if (!firebaseUser) return;
    setSavingUid(uid);
    try {
      await removeGroupMember(activeGroup.id, uid, firebaseUser.uid, publicProfile?.displayName || 'Admin');
      showToast('info', `Removed ${name} from the group.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to remove member.');
    } finally {
      setSavingUid(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Members &amp; Joining PINs</h1>
          <p className="mt-1 text-sm text-slate-600">
            Generate time-limited PINs, approve members, and enforce role-based access in Firestore Security Rules.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('tx-id-settings')}
          className="min-h-[40px] px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-xl hover:bg-slate-50"
        >
          Transaction ID Ranges
        </button>
      </div>

      {/* PIN Generator */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-emerald-900" />
          <h2 className="font-display font-bold text-lg text-slate-900">Group Joining PIN Controls</h2>
        </div>

        <form onSubmit={handleCreatePin} className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">PIN Code</label>
            <div className="flex gap-1.5">
              <input
                type="text"
                required
                minLength={4}
                maxLength={20}
                value={customPin}
                onChange={(e) => setCustomPin(e.target.value.toUpperCase())}
                className="flex-1 h-10 px-3 text-sm font-mono-num uppercase border border-slate-300 rounded-xl"
              />
              <button
                type="button"
                onClick={() => setCustomPin(generateRandomJoinPin(6))}
                title="Randomize PIN"
                className="h-10 px-2.5 bg-slate-100 rounded-xl text-slate-700 hover:bg-slate-200"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Expires In (Hours)</label>
            <input
              type="number"
              min={1}
              max={720}
              value={expiresHours}
              onChange={(e) => setExpiresHours(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono-num border border-slate-300 rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Usage Limit</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono-num border border-slate-300 rounded-xl"
            />
          </div>

          <button
            type="submit"
            disabled={pinBusy}
            className="h-10 px-4 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 disabled:opacity-60"
          >
            {pinBusy ? 'Generating...' : 'Generate PIN'}
          </button>
        </form>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={requireApproval}
            onChange={(e) => setRequireApproval(e.target.checked)}
            className="w-4 h-4 accent-emerald-900"
          />
          <span>Require manual Admin approval after PIN validation</span>
        </label>

        {pins.length > 0 && (
          <div className="pt-4 border-t border-slate-100 divide-y divide-slate-100">
            {pins.map((p) => {
              const expDate = p.expiresAt instanceof Date ? p.expiresAt : p.expiresAt.toDate();
              const isExpired = Date.now() >= expDate.getTime();
              return (
                <div key={p.pinHash} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num text-base font-bold text-slate-900 tracking-wider">
                        {p.pinCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(p.pinCode);
                          showToast('info', `Copied PIN ${p.pinCode}`);
                        }}
                        className="p-1 text-slate-500 hover:text-slate-900"
                        aria-label="Copy PIN"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <span className={`text-xs font-medium ${!p.active || isExpired ? 'text-red-600' : 'text-emerald-700'}`}>
                        {!p.active ? 'Revoked' : isExpired ? 'Expired' : 'Active'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Uses: {p.usedCount}/{p.maxUses} · Expires: {formatDhakaDateTime(expDate)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {p.active && !isExpired && (
                      <button
                        type="button"
                        onClick={() => void handlePinAction(p.pinHash, 'revoke')}
                        className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg"
                      >
                        Revoke
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handlePinAction(p.pinHash, 'delete')}
                      className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Member List & Permissions */}
      <section className="space-y-4">
        <h2 className="font-display font-bold text-lg text-slate-900">Group Members ({members.length})</h2>
        {members.map((m) => {
          const perms = permDrafts[m.userId] ?? m.permissions;
          const isSelfAdmin = m.role === 'admin';
          return (
            <div key={m.userId} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-base text-slate-900">
                    {m.displayName}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {m.role === 'admin' ? 'Admin (#0)' : `Member #${m.memberOrder}`} · Status:{' '}
                    <span className={m.status === 'active' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                      {m.status}
                    </span>{' '}
                    · Tx IDs: {m.minDigits}–{m.maxDigits} digits
                  </p>
                </div>

                {!isSelfAdmin && (
                  <div className="flex flex-wrap items-center gap-2">
                    {m.status === 'pending' && (
                      <button
                        type="button"
                        disabled={savingUid === m.userId}
                        onClick={() => void handleSavePermissions(m.userId, perms, 'active')}
                        className="min-h-[36px] px-3.5 py-1.5 bg-emerald-900 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Approve Member</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingUid === m.userId}
                      onClick={() => void handleRemoveMember(m.userId, m.displayName)}
                      className="min-h-[36px] px-3 py-1.5 bg-white border border-red-200 text-red-600 text-xs font-medium rounded-lg hover:bg-red-50"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              {!isSelfAdmin && (
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {PERMISSION_LABELS.map(({ key, label }) => (
                      <label key={key} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={perms[key]}
                          onChange={(e) =>
                            setPermDrafts((prev) => ({
                              ...prev,
                              [m.userId]: { ...perms, [key]: e.target.checked },
                            }))
                          }
                          className="w-4 h-4 accent-emerald-900"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingUid === m.userId}
                      onClick={() => void handleSavePermissions(m.userId, perms)}
                      className="min-h-[38px] px-4 py-1.5 bg-emerald-900 text-white text-xs font-medium rounded-xl hover:bg-emerald-800 disabled:opacity-60"
                    >
                      {savingUid === m.userId ? 'Saving...' : 'Save Permissions'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 22. Holiday Calendar & Bangla Weekday System
// ---------------------------------------------------------------------------
export const HolidayCalendarScreen: React.FC = () => {
  const { activeGroup, activeMember, holidays, firebaseUser, publicProfile, showToast } = useApp();
  const [checkDate, setCheckDate] = useState(getDhakaTodayDateStr());
  const [dateInput, setDateInput] = useState(getDhakaTodayDateStr());
  const [titleInput, setTitleInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<'government' | 'custom'>('government');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!activeGroup || !activeMember) {
    return <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">Select an active group first.</div>;
  }

  const isAdmin = activeMember.role === 'admin';
  const checkedInfo = getBanglaDateInfo(checkDate, holidays);

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !isAdmin) return;
    setSaving(true);
    try {
      await saveHolidayEntry({
        groupId: activeGroup.id,
        actorId: firebaseUser.uid,
        actorName: publicProfile?.displayName || 'Admin',
        existingId: editingId || undefined,
        date: dateInput,
        title: titleInput,
        category: categoryInput,
      });
      showToast('success', editingId ? 'Holiday updated.' : 'Holiday added to calendar.');
      setTitleInput('');
      setEditingId(null);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save holiday.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!firebaseUser || !isAdmin) return;
    try {
      await deleteHolidayEntry(activeGroup.id, id, firebaseUser.uid, publicProfile?.displayName || 'Admin');
      showToast('info', 'Holiday removed.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete holiday.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Bangladesh Holiday Calendar &amp; Bangla Weekdays
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Friday (<span className="text-red-600 font-medium">শুক্রবার</span>) and Saturday (
          <span className="text-red-600 font-medium">শনিবার</span>) are regular weekly holidays shown in RED. Special government &amp; custom holidays are also shown in RED.
        </p>
      </div>

      {/* Live Weekday & Color Checker */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <label htmlFor="holiday-checker" className="block text-xs font-medium text-slate-500 mb-1">
            Check Date Weekday &amp; Holiday Status
          </label>
          <input
            id="holiday-checker"
            type="date"
            value={checkDate}
            onChange={(e) => setCheckDate(e.target.value)}
            className="h-10 px-3 text-sm font-mono-num border border-slate-300 rounded-xl"
          />
        </div>
        <div className="text-left sm:text-right">
          <p className={`text-lg font-bold ${checkedInfo.colorClass}`}>
            {checkedInfo.banglaWeekday} ({checkedInfo.englishWeekday})
          </p>
          <p className={`text-xs ${checkedInfo.isHoliday ? 'text-red-600 font-medium' : 'text-slate-600'}`}>
            {checkedInfo.holidayLabel || 'Regular Working Day (Black Display)'}
          </p>
        </div>
      </div>

      {/* Weekly Holidays Reference */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <h2 className="font-display font-bold text-base text-slate-900">
          Regular Weekly Holidays (সাপ্তাহিক ছুটি)
        </h2>
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-7 gap-2 text-center text-xs">
          {[
            ['রবিবার', 'Sun', false],
            ['সোমবার', 'Mon', false],
            ['মঙ্গলবার', 'Tue', false],
            ['বুধবার', 'Wed', false],
            ['বৃহস্পতিবার', 'Thu', false],
            ['শুক্রবার', 'Fri (Holiday)', true],
            ['শনিবার', 'Sat (Holiday)', true],
          ].map(([bn, en, isHol]) => (
            <div
              key={String(en)}
              className={`p-2.5 rounded-xl border ${
                isHol ? 'bg-red-50 border-red-200 text-red-700' : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            >
              <p className="font-bold">{bn}</p>
              <p className="mt-0.5 text-[11px]">{en}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Special Government & Custom Holidays */}
      {isAdmin && (
        <form
          onSubmit={handleSaveHoliday}
          className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Holiday Date</label>
            <input
              type="date"
              required
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono-num border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Holiday Title</label>
            <input
              type="text"
              required
              maxLength={120}
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="e.g. Eid-ul-Fitr / পহেলা বৈশাখ"
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
            <select
              value={categoryInput}
              onChange={(e) => setCategoryInput(e.target.value as 'government' | 'custom')}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl bg-white"
            >
              <option value="government">Government Holiday</option>
              <option value="custom">Custom Holiday</option>
            </select>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 h-10 px-4 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800 inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>{editingId ? 'Update' : 'Add Holiday'}</span>
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setTitleInput('');
                }}
                className="h-10 px-3 bg-slate-100 text-slate-700 text-xs rounded-xl"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="font-display font-bold text-base text-slate-900">
            Special Official &amp; Custom Holidays ({holidays.length})
          </h2>
        </div>
        {holidays.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">No special holidays configured.</div>
        ) : (
          holidays.map((h) => {
            const info = getBanglaDateInfo(h.date, holidays);
            return (
              <div key={h.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-red-600">{h.title}</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    <span className="font-mono-num text-red-600">{h.date}</span> · {info.banglaWeekday} ·{' '}
                    {h.category === 'government' ? 'Bangladesh Govt. Holiday' : 'Custom Holiday'}
                  </p>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(h.id);
                        setDateInput(h.date);
                        setTitleInput(h.title);
                        setCategoryInput(h.category);
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(h.id)}
                      aria-label={`Delete ${h.title}`}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 23. Application Settings
// ---------------------------------------------------------------------------
export const ApplicationSettingsScreen: React.FC = () => {
  const {
    firebaseUser,
    publicProfile,
    privateProfile,
    refreshUserProfile,
    activeGroup,
    activeMember,
    customers,
    milkTransactions,
    paymentTransactions,
    isOnline,
    offlineQueue,
    isSyncingQueue,
    syncQueueNow,
    navigate,
    logout,
    showToast,
  } = useApp();

  const [name, setName] = useState(publicProfile?.displayName || '');
  const [phone, setPhone] = useState(privateProfile?.phoneNumber || '');
  const [grpName, setGrpName] = useState(activeGroup?.name || '');
  const [grpDesc, setGrpDesc] = useState(activeGroup?.description || '');
  const [grpUnit, setGrpUnit] = useState<UnitType>(activeGroup?.defaultUnit || 'Liter');
  const [grpReqApproval, setGrpReqApproval] = useState(activeGroup?.requireJoinApproval ?? false);
  const [grpOverride, setGrpOverride] = useState(activeGroup?.allowMemberPriceOverride ?? false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(publicProfile?.displayName || '');
    setPhone(privateProfile?.phoneNumber || '');
  }, [publicProfile?.displayName, privateProfile?.phoneNumber]);

  useEffect(() => {
    if (activeGroup) {
      setGrpName(activeGroup.name);
      setGrpDesc(activeGroup.description || '');
      setGrpUnit(activeGroup.defaultUnit);
      setGrpReqApproval(activeGroup.requireJoinApproval);
      setGrpOverride(activeGroup.allowMemberPriceOverride);
    }
  }, [
    activeGroup?.id,
    activeGroup?.name,
    activeGroup?.description,
    activeGroup?.defaultUnit,
    activeGroup?.requireJoinApproval,
    activeGroup?.allowMemberPriceOverride,
  ]);

  const isAdmin = activeMember?.role === 'admin';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSaving(true);
    try {
      await updateUserProfile(
        firebaseUser.uid,
        name,
        phone,
        firebaseUser.email || privateProfile?.email || ''
      );
      await refreshUserProfile();
      showToast('success', 'Profile updated.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGroupSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !firebaseUser || !isAdmin) return;
    setSaving(true);
    try {
      await updateGroupSettings(
        activeGroup.id,
        firebaseUser.uid,
        publicProfile?.displayName || 'Admin',
        {
          name: grpName,
          description: grpDesc,
          defaultUnit: grpUnit,
          requireJoinApproval: grpReqApproval,
          allowMemberPriceOverride: grpOverride,
        }
      );
      showToast('success', 'Group settings updated.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to update group settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleFullBackup = async () => {
    if (!activeGroup) return;
    const rows = [
      ...milkTransactions.map((m) => [
        m.transactionId,
        'milk_sale',
        m.transactionDate,
        m.customerName,
        `${m.quantity} ${m.unit}`,
        m.amount,
        m.status,
      ]),
      ...paymentTransactions.map((p) => [
        p.transactionId,
        'payment',
        p.transactionDate,
        p.customerName,
        p.paymentMethod,
        p.amount,
        p.status,
      ]),
    ];
    const csv = buildCsvContent(
      ['Tx ID', 'Type', 'Date', 'Customer', 'Details', 'Amount', 'Status'],
      rows
    );
    await downloadOrShareCsv(`backup_${activeGroup.id}_${getDhakaTodayDateStr()}.csv`, csv);
    showToast('success', `Backed up ${customers.length} customers and ${rows.length} transactions.`);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Application Settings</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your profile, group configuration, offline synchronization, and exports.
        </p>
      </div>

      {/* Quick Navigation Shortcuts */}
      {activeGroup && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => navigate('milk-price-settings')}
            className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-emerald-700 flex items-center gap-3"
          >
            <Sliders className="w-5 h-5 text-emerald-900" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Milk Price Settings</p>
              <p className="text-xs text-slate-500">৳{activeGroup.milkPrice}/{activeGroup.defaultUnit}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => navigate('tx-id-settings')}
            className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-emerald-700 flex items-center gap-3"
          >
            <ShieldCheck className="w-5 h-5 text-emerald-900" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Transaction ID Settings</p>
              <p className="text-xs text-slate-500">
                {activeMember?.minDigits}–{activeMember?.maxDigits} digit range
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => navigate('members')}
            className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-emerald-700 flex items-center gap-3"
          >
            <Users className="w-5 h-5 text-emerald-900" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Member Permissions &amp; PIN</p>
              <p className="text-xs text-slate-500">Role-based access control</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => navigate('holidays')}
            className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-emerald-700 flex items-center gap-3"
          >
            <CalendarDays className="w-5 h-5 text-emerald-900" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Holiday Calendar</p>
              <p className="text-xs text-slate-500">Bangladesh holidays</p>
            </div>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile Settings */}
        <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="font-display font-bold text-lg text-slate-900">Profile Settings</h2>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Google Email</label>
            <input
              type="email"
              disabled
              value={firebaseUser?.email || privateProfile?.email || ''}
              className="w-full h-10 px-3 text-sm bg-slate-100 border border-slate-200 rounded-xl text-slate-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Display Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Phone Number</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-4 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800"
          >
            Save Profile
          </button>
        </form>

        {/* Data Sync & Backup */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <h2 className="font-display font-bold text-lg text-slate-900">
            Data Synchronization &amp; Backup
          </h2>
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-sm">
            <p className="font-medium text-slate-900">
              Connection: {isOnline ? 'Online (Real-time Firestore Sync)' : 'Offline (Local Queue Active)'}
            </p>
            <p className="text-xs text-slate-600">
              Pending Offline Entries: <strong className="font-mono-num">{offlineQueue.length}</strong>
            </p>
            {offlineQueue.length > 0 && (
              <button
                type="button"
                disabled={!isOnline || isSyncingQueue}
                onClick={() => void syncQueueNow()}
                className="mt-2 px-3.5 py-2 bg-emerald-900 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingQueue ? 'animate-spin' : ''}`} />
                <span>{isSyncingQueue ? 'Syncing...' : 'Sync Pending Queue'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {activeGroup && (
              <button
                type="button"
                onClick={() => void handleFullBackup()}
                className="min-h-[42px] px-4 py-2 bg-white border border-slate-300 text-slate-800 text-sm font-medium rounded-xl hover:bg-slate-50 inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Backup Group CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              className="min-h-[42px] px-4 py-2 bg-red-50 border border-red-200 text-red-700 text-sm font-medium rounded-xl hover:bg-red-100 inline-flex items-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </div>

      {/* Group Settings (Admin Only) */}
      {activeGroup && isAdmin && (
        <form onSubmit={handleSaveGroupSettings} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h2 className="font-display font-bold text-lg text-slate-900">Group Settings</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Group Name</label>
              <input
                type="text"
                required
                value={grpName}
                onChange={(e) => setGrpName(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Default Unit</label>
              <select
                value={grpUnit}
                onChange={(e) => setGrpUnit(e.target.value as UnitType)}
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl bg-white"
              >
                <option value="Liter">Liter</option>
                <option value="Kilogram">Kilogram</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
            <input
              type="text"
              value={grpDesc}
              onChange={(e) => setGrpDesc(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div className="flex flex-wrap gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={grpReqApproval}
                onChange={(e) => setGrpReqApproval(e.target.checked)}
                className="w-4 h-4 accent-emerald-900"
              />
              <span>Require Admin approval for PIN joins</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={grpOverride}
                onChange={(e) => setGrpOverride(e.target.checked)}
                className="w-4 h-4 accent-emerald-900"
              />
              <span>Allow authorized price overrides</span>
            </label>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-5 py-2 bg-emerald-900 text-white text-sm font-medium rounded-xl hover:bg-emerald-800"
          >
            Save Group Settings
          </button>
        </form>
      )}
    </div>
  );
};
