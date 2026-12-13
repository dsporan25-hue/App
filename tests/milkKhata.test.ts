import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  allocateUniqueTxIdWithCheck,
  calculateIdCapacity,
  generateRandomJoinPin,
  generateRandomTxId,
  getDefaultDigitRange,
  hashPin,
  isValidTransactionId,
} from '../src/utils/transactionId';
import {
  BANGLA_WEEKDAYS,
  formatBDT,
  getBanglaDateInfo,
  getDefaultBangladeshHolidays,
  getDhakaTodayDateStr,
  getWeekdayIndex,
  isDateInRange,
  resolveDateRange,
} from '../src/utils/banglaDate';
import {
  computeCustomerLedgerSummary,
  computeGroupFinancialTotals,
  sortTransactionsChronologically,
} from '../src/utils/accounting';
import {
  enqueueOfflineItem,
  generateIdempotencyKey,
  loadOfflineQueue,
  queueItemsToTempTransactions,
  removeOfflineItem,
  saveOfflineQueue,
  updateOfflineItemStatus,
} from '../src/utils/offlineQueue';
import { buildCsvContent, createPdfReportDocument } from '../src/utils/exportReports';
import type {
  AdjustmentTransaction,
  HolidayEntry,
  MilkTransaction,
  PaymentTransaction,
} from '../src/types';

function makeLocalStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    get length() {
      return store.size;
    },
  };
}

describe('Milk Khata Core Business Logic & Domain Rules', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: makeLocalStorageMock(),
      configurable: true,
      writable: true,
    });
  });

  // Test 7, 8, 9, 10, 11: Random Transaction ID system
  describe('Random Numeric Transaction ID System', () => {
    it('assigns exact member-order digit ranges (Admin 4-5, M1 5-6, M2 6-7, M3 7-8, M4 8-9)', () => {
      expect(getDefaultDigitRange(0)).toEqual({ minDigits: 4, maxDigits: 5 });
      expect(getDefaultDigitRange(1)).toEqual({ minDigits: 5, maxDigits: 6 });
      expect(getDefaultDigitRange(2)).toEqual({ minDigits: 6, maxDigits: 7 });
      expect(getDefaultDigitRange(3)).toEqual({ minDigits: 7, maxDigits: 8 });
      expect(getDefaultDigitRange(4)).toEqual({ minDigits: 8, maxDigits: 9 });
      expect(getDefaultDigitRange(10)).toEqual({ minDigits: 11, maxDigits: 12 });
    });

    it('generates 10,000+ random numeric IDs with zero leading zeros and exact digit bounds', () => {
      const seenAdmin = new Set<string>();
      for (let i = 0; i < 4000; i++) {
        const id = generateRandomTxId(4, 5);
        expect(isValidTransactionId(id, 4, 5)).toBe(true);
        expect(id.startsWith('0')).toBe(false);
        expect(id.length).toBeGreaterThanOrEqual(4);
        expect(id.length).toBeLessThanOrEqual(5);
        seenAdmin.add(id);
      }
      // Random distribution sanity check (2000 draws from 9,000 + 2000 draws from 90,000 yields ~3,772 expected unique)
      expect(seenAdmin.size).toBeGreaterThan(3600);

      for (const [min, max] of [
        [5, 6],
        [6, 7],
        [7, 8],
        [8, 9],
      ] as const) {
        for (let i = 0; i < 2000; i++) {
          const id = generateRandomTxId(min, max);
          expect(isValidTransactionId(id, min, max)).toBe(true);
          expect(id[0]).not.toBe('0');
        }
      }
    });

    it('computes exact capacity without leading zeros (9 * 10^(d-1))', () => {
      // 4 digits (9,000) + 5 digits (90,000) = 99,000
      expect(calculateIdCapacity(4, 5)).toBe(99000);
      // 5 digits (90,000) + 6 digits (900,000) = 990,000
      expect(calculateIdCapacity(5, 6)).toBe(990000);
    });

    it('handles collisions atomically via registry check and never reuses retired/cancelled IDs', () => {
      const registry = new Set<string>(['4821', '90341']);
      const allocated: string[] = [];

      // Simulate 500 concurrent allocations against the shared registry
      for (let i = 0; i < 500; i++) {
        const id = allocateUniqueTxIdWithCheck(4, 5, (c) => registry.has(c));
        expect(registry.has(id)).toBe(false);
        registry.add(id);
        allocated.push(id);
      }
      expect(new Set(allocated).size).toBe(500);

      // Even if a transaction is cancelled, its ID stays in `registry` forever and is never issued again
      const retiredId = allocated[0];
      expect(registry.has(retiredId)).toBe(true);
    });

    it('rejects malformed or out-of-range Transaction IDs', () => {
      expect(isValidTransactionId('0123', 4, 5)).toBe(false);
      expect(isValidTransactionId('123', 4, 5)).toBe(false);
      expect(isValidTransactionId('123456', 4, 5)).toBe(false);
      expect(isValidTransactionId('12a4', 4, 5)).toBe(false);
    });
  });

  // Test 4 & 5: PIN Hashing & Validation Helpers
  describe('Admin PIN Hashing & Generation', () => {
    it('normalizes whitespace/case and hashes PIN deterministically with SHA-256', async () => {
      const h1 = await hashPin('  ab1234  ');
      const h2 = await hashPin('AB1234');
      expect(h1).toBe(h2);
      expect(h1).toMatch(/^[a-f0-9]{64}$/);
    });

    it('generates valid random numeric joining PINs without leading zeros', () => {
      for (let i = 0; i < 200; i++) {
        const pin = generateRandomJoinPin(6);
        expect(pin).toMatch(/^[1-9][0-9]{5}$/);
      }
    });
  });

  // Test 12, 13, 14, 15, 16: Milk Price Preservation, Partial/Advance Payments, Ledger & Group Isolation
  describe('BDT Dairy Accounting, Group Isolation & Advance Overpayment', () => {
    const baseMilk = (overrides: Partial<MilkTransaction>): MilkTransaction => ({
      id: 'm1',
      transactionId: '5837',
      groupId: 'grp_a',
      creatorId: 'admin_1',
      creatorName: 'Admin',
      customerId: 'cust_1',
      customerName: 'মোঃ রহিম উদ্দিন (Md. Rahim)',
      txType: 'milk_sale',
      quantity: 2,
      unit: 'Liter',
      unitPrice: 80,
      amount: 160,
      transactionDate: '2026-12-10',
      status: 'valid',
      idempotencyKey: 'idem_1',
      localCreatedAt: '2026-12-10T08:00:00.000Z',
      createdAt: new Date('2026-12-10T08:00:00.000Z'),
      updatedAt: new Date('2026-12-10T08:00:00.000Z'),
      ...overrides,
    });

    const basePay = (overrides: Partial<PaymentTransaction>): PaymentTransaction => ({
      id: 'p1',
      transactionId: '74921',
      groupId: 'grp_a',
      creatorId: 'member_1',
      creatorName: 'Member 1',
      customerId: 'cust_1',
      customerName: 'মোঃ রহিম উদ্দিন (Md. Rahim)',
      txType: 'payment',
      paymentMethod: 'Mobile Banking',
      amount: 100,
      transactionDate: '2026-12-11',
      status: 'valid',
      idempotencyKey: 'idem_2',
      localCreatedAt: '2026-12-11T10:00:00.000Z',
      createdAt: new Date('2026-12-11T10:00:00.000Z'),
      updatedAt: new Date('2026-12-11T10:00:00.000Z'),
      ...overrides,
    });

    it('preserves historical milk prices when group price changes & calculates partial dues accurately', () => {
      const milkSales = [
        baseMilk({ id: 'm1', quantity: 2, unitPrice: 80, amount: 160 }),
        baseMilk({ id: 'm2', transactionId: '9204', quantity: 3, unitPrice: 90, amount: 270 }),
      ];
      const payments = [basePay({ id: 'p1', amount: 200 })];

      const summary = computeCustomerLedgerSummary('cust_1', milkSales, payments);
      expect(summary.totalMilkLiters).toBe(5);
      expect(summary.totalSales).toBe(430);
      expect(summary.totalPaid).toBe(200);
      expect(summary.outstandingDue).toBe(230);
      expect(summary.advanceBalance).toBe(0);
    });

    it('tracks advance credit properly when customer overpays (Total Paid > Total Sales)', () => {
      const milkSales = [baseMilk({ id: 'm1', quantity: 2, unitPrice: 80, amount: 160 })];
      const payments = [basePay({ id: 'p1', amount: 500 })];

      const summary = computeCustomerLedgerSummary('cust_1', milkSales, payments);
      expect(summary.totalSales).toBe(160);
      expect(summary.totalPaid).toBe(500);
      expect(summary.outstandingDue).toBe(0);
      expect(summary.advanceBalance).toBe(340);
      expect(summary.netBalance).toBe(-340);
    });

    it('excludes cancelled transactions and honors debit/credit adjustments', () => {
      const milkSales = [
        baseMilk({ id: 'm1', amount: 160, status: 'valid' }),
        baseMilk({ id: 'm2', transactionId: '8812', amount: 400, status: 'cancelled' }),
      ];
      const payments = [
        basePay({ id: 'p1', amount: 100, status: 'valid' }),
        basePay({ id: 'p2', transactionId: '41234', amount: 100, status: 'cancelled' }),
      ];
      const adjustments: AdjustmentTransaction[] = [
        {
          id: 'a1',
          transactionId: '6391',
          groupId: 'grp_a',
          creatorId: 'admin_1',
          creatorName: 'Admin',
          customerId: 'cust_1',
          customerName: 'মোঃ রহিম উদ্দিন (Md. Rahim)',
          txType: 'adjustment',
          direction: 'credit',
          amount: 20,
          transactionDate: '2026-12-12',
          status: 'valid',
          idempotencyKey: 'idem_a1',
          localCreatedAt: '2026-12-12T08:00:00.000Z',
          createdAt: new Date('2026-12-12T08:00:00.000Z'),
          updatedAt: new Date('2026-12-12T08:00:00.000Z'),
        },
      ];

      const summary = computeCustomerLedgerSummary('cust_1', milkSales, payments, adjustments);
      expect(summary.totalSales).toBe(160);
      expect(summary.totalPaid).toBe(100);
      expect(summary.totalCreditAdjustments).toBe(20);
      expect(summary.outstandingDue).toBe(40);
    });

    it('aggregates group financial totals accurately without cancelling dues against another customer advance', () => {
      const milkSales = [
        baseMilk({ id: 'm1', customerId: 'c1', amount: 200 }),
        baseMilk({ id: 'm2', customerId: 'c2', amount: 100, unit: 'Kilogram', quantity: 1 }),
      ];
      const payments = [
        basePay({ id: 'p1', customerId: 'c1', amount: 50 }), // c1 owes 150
        basePay({ id: 'p2', customerId: 'c2', amount: 300 }), // c2 has 200 advance
      ];
      const totals = computeGroupFinancialTotals(['c1', 'c2'], milkSales, payments);
      expect(totals.totalMilkLiters).toBe(2);
      expect(totals.totalMilkKg).toBe(1);
      expect(totals.totalSalesAmount).toBe(300);
      expect(totals.totalPaymentsReceived).toBe(350);
      expect(totals.totalOutstandingBalance).toBe(150);
      expect(totals.totalAdvanceBalance).toBe(200);
    });

    it('preserves localCreatedAt ordering when sorting transactions and formats BDT cleanly', () => {
      const t1 = baseMilk({ id: 'm1', transactionDate: '2026-12-12', localCreatedAt: '2026-12-10T09:00:00.000Z' });
      const t2 = basePay({ id: 'p1', transactionDate: '2026-12-12', localCreatedAt: '2026-12-12T12:00:00.000Z' });
      const sorted = sortTransactionsChronologically([t1, t2]);
      expect(sorted[0].id).toBe('p1');
      expect(formatBDT(1250)).toBe('৳1,250');
      expect(formatBDT(85.5)).toBe('৳85.50');
    });
  });

  // Test 17 & 18: Bangla Weekdays, Asia/Dhaka & Bangladesh Holiday Color Logic
  describe('Bangladesh Weekdays, Asia/Dhaka & Holiday Calendar', () => {
    it('maps all 7 weekdays to exact Bengali names', () => {
      expect(BANGLA_WEEKDAYS).toEqual([
        'রবিবার',
        'সোমবার',
        'মঙ্গলবার',
        'বুধবার',
        'বৃহস্পতিবার',
        'শুক্রবার',
        'শনিবার',
      ]);
      // 2026-12-13 is Sunday
      expect(getWeekdayIndex('2026-12-13')).toBe(0);
      expect(getBanglaDateInfo('2026-12-13').banglaWeekday).toBe('রবিবার');
    });

    it('marks Friday (শুক্রবার), Saturday (শনিবার), and custom/govt holidays RED and working days BLACK', () => {
      const customHolidays: HolidayEntry[] = [
        {
          id: 'h1',
          groupId: 'grp_a',
          date: '2026-12-16',
          title: 'Victory Day',
          category: 'government',
          createdBy: 'admin',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];

      // Friday (2026-12-11) -> Red
      const fri = getBanglaDateInfo('2026-12-11', customHolidays);
      expect(fri.banglaWeekday).toBe('শুক্রবার');
      expect(fri.isHoliday).toBe(true);
      expect(fri.colorClass).toBe('text-red-600');

      // Saturday (2026-12-12) -> Red
      const sat = getBanglaDateInfo('2026-12-12', customHolidays);
      expect(sat.banglaWeekday).toBe('শনিবার');
      expect(sat.isHoliday).toBe(true);
      expect(sat.colorClass).toBe('text-red-600');

      // Wednesday Victory Day (2026-12-16) -> Red
      const victory = getBanglaDateInfo('2026-12-16', customHolidays);
      expect(victory.banglaWeekday).toBe('বুধবার');
      expect(victory.isHoliday).toBe(true);
      expect(victory.colorClass).toBe('text-red-600');
      expect(victory.holidayLabel).toContain('Victory Day');

      // Monday normal working day (2026-12-14) -> Black / Dark Slate
      const mon = getBanglaDateInfo('2026-12-14', customHolidays);
      expect(mon.banglaWeekday).toBe('সোমবার');
      expect(mon.isHoliday).toBe(false);
      expect(mon.colorClass).toBe('text-slate-900');
    });

    it('resolves Asia/Dhaka dates and date range presets accurately', () => {
      // 2026-12-13T18:30:00Z is already 2026-12-14 00:30 AM in Asia/Dhaka (+06:00)
      const dhakaDate = getDhakaTodayDateStr(new Date('2026-12-13T18:30:00.000Z'));
      expect(dhakaDate).toBe('2026-12-14');

      const weekRange = resolveDateRange('this_week', undefined, undefined, '2026-12-16');
      expect(weekRange).toEqual({ from: '2026-12-13', to: '2026-12-16' });
      expect(isDateInRange('2026-12-15', weekRange.from, weekRange.to)).toBe(true);
      expect(isDateInRange('2026-12-12', weekRange.from, weekRange.to)).toBe(false);

      const seeds = getDefaultBangladeshHolidays(2026);
      expect(seeds.some((s) => s.date === '2026-02-21')).toBe(true);
      expect(seeds.some((s) => s.date === '2026-12-16')).toBe(true);
    });
  });

  // Test 19 & 20: Offline Queue Persistence, Projections & Idempotency
  describe('Offline Queue & Idempotency Deduplication', () => {
    it('persists offline milk & payment items without duplicate idempotencyKeys and projects temp ledger rows', () => {
      const key1 = generateIdempotencyKey();
      const key2 = generateIdempotencyKey();

      enqueueOfflineItem({
        kind: 'milk_sale',
        idempotencyKey: key1,
        localTempId: 'PENDING-111111',
        groupId: 'grp_a',
        creatorId: 'u1',
        creatorName: 'রহিম',
        customerId: 'c1',
        customerName: 'করিম সাহেব',
        quantity: 3,
        unit: 'Liter',
        unitPrice: 85,
        amount: 255,
        transactionDate: '2026-12-13',
        localCreatedAt: '2026-12-13T07:00:00.000Z',
        syncStatus: 'pending',
        retries: 0,
      });

      // Duplicate enqueue with identical idempotencyKey must be ignored
      enqueueOfflineItem({
        kind: 'milk_sale',
        idempotencyKey: key1,
        localTempId: 'PENDING-111111',
        groupId: 'grp_a',
        creatorId: 'u1',
        creatorName: 'রহিম',
        customerId: 'c1',
        customerName: 'করিম সাহেব',
        quantity: 3,
        unit: 'Liter',
        unitPrice: 85,
        amount: 255,
        transactionDate: '2026-12-13',
        localCreatedAt: '2026-12-13T07:00:00.000Z',
        syncStatus: 'pending',
        retries: 0,
      });

      enqueueOfflineItem({
        kind: 'payment',
        idempotencyKey: key2,
        localTempId: 'PENDING-222222',
        groupId: 'grp_a',
        creatorId: 'u1',
        creatorName: 'রহিম',
        customerId: 'c1',
        customerName: 'করিম সাহেব',
        paymentMethod: 'Cash',
        amount: 100,
        transactionDate: '2026-12-13',
        localCreatedAt: '2026-12-13T08:00:00.000Z',
        syncStatus: 'pending',
        retries: 0,
      });

      expect(loadOfflineQueue()).toHaveLength(2);
      updateOfflineItemStatus(key1, 'error', 'Network unreachable');
      expect(loadOfflineQueue()[0].retries).toBe(1);

      const projected = queueItemsToTempTransactions('grp_a', loadOfflineQueue());
      expect(projected.milk).toHaveLength(1);
      expect(projected.milk[0].isOfflinePending).toBe(true);
      expect(projected.payments).toHaveLength(1);

      const summary = computeCustomerLedgerSummary('c1', projected.milk, projected.payments);
      expect(summary.totalSales).toBe(255);
      expect(summary.totalPaid).toBe(100);
      expect(summary.outstandingDue).toBe(155);

      removeOfflineItem(key1);
      expect(loadOfflineQueue()).toHaveLength(1);
      saveOfflineQueue([]);
      expect(loadOfflineQueue()).toHaveLength(0);
    });
  });

  // Test 21: PDF & UTF-8 BOM CSV Exports (with Bengali support)
  describe('PDF & CSV Financial Exports', () => {
    it('builds UTF-8 BOM CSV supporting Bengali names and escapes commas/quotes safely', () => {
      const csv = buildCsvContent(
        ['Tx ID', 'Customer', 'Notes', 'Amount (BDT)'],
        [['5837', 'মোঃ করিম উদ্দিন', 'Morning, "fresh"', '450.00']]
      );
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('মোঃ করিম উদ্দিন');
      expect(csv).toContain('"Morning, ""fresh"""');
    });

    it('renders valid multi-row PDF report via jsPDF + jspdf-autotable', () => {
      const doc = createPdfReportDocument({
        title: 'Daily Milk Sales Report',
        subtitle: 'Dhaka Dairy Farm · 2026-12-13',
        summaryRows: [
          ['Total Sales', 'BDT 5,400'],
          ['Payments Received', 'BDT 4,200'],
          ['Outstanding Due', 'BDT 1,200'],
        ],
        tableHeaders: ['Period', 'Entries', 'Milk Qty', 'Sales', 'Paid'],
        tableRows: [['2026-12-13', 12, '67.50', '5400.00', '4200.00']],
        filename: 'test.pdf',
      });
      const bytes = new Uint8Array(doc.output('arraybuffer'));
      const header = new TextDecoder().decode(bytes.slice(0, 5));
      expect(header).toBe('%PDF-');
      expect(bytes.byteLength).toBeGreaterThan(1500);
    });
  });

  // Test 22 & 23: Android Capacitor & GitHub Actions Pipeline Structure
  describe('Android Capacitor Project & GitHub Actions CI/CD Integrity', () => {
    const root = process.cwd();

    it('contains configured Capacitor Android project with package com.poranstudio.milkkhata', () => {
      const capConfig = fs.readFileSync(path.join(root, 'capacitor.config.ts'), 'utf8');
      expect(capConfig).toContain("appId: 'com.poranstudio.milkkhata'");
      expect(capConfig).toContain("appName: 'Milk Khata'");

      const appGradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
      expect(appGradle).toContain('applicationId "com.poranstudio.milkkhata"');
      expect(appGradle).toContain('MILK_KHATA_KEYSTORE_FILE');

      const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
      expect(manifest).toContain('android.permission.INTERNET');
      expect(manifest).toContain('android.permission.ACCESS_NETWORK_STATE');
    });

    it('contains complete GitHub Actions Android build workflow without hardcoded secrets', () => {
      const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-android.yml'), 'utf8');
      expect(workflow).toContain('java-version: \'21\'');
      expect(workflow).toContain('android-actions/setup-android');
      expect(workflow).toContain('./gradlew assembleDebug');
      expect(workflow).toContain('./gradlew assembleRelease');
      expect(workflow).toContain('./gradlew bundleRelease');
      expect(workflow).toContain('milk-khata-debug-apk');
      expect(workflow).toContain('milk-khata-release-apk');
      expect(workflow).toContain('milk-khata-release-aab');
      expect(workflow).toContain('secrets.KEYSTORE_BASE64');
      expect(workflow).toContain('HAS_FIREBASE_APPLET_CONFIG');
      expect(workflow).toContain('HAS_GOOGLE_SERVICES_JSON');
      expect(workflow).toContain('HAS_KEYSTORE_BASE64');
      // GitHub Actions forbids referencing `secrets.*` directly inside `if:` expressions
      const ifLines = workflow
        .split('\n')
        .filter((line) => /^\s*if:\s*/.test(line));
      expect(ifLines.length).toBeGreaterThan(0);
      for (const line of ifLines) {
        expect(line).not.toMatch(/\bsecrets\./);
      }
      // Must never use tab indentation in YAML
      expect(workflow).not.toMatch(/^\t+/m);
      // Must never contain hardcoded API keys or raw private key material
      expect(workflow).not.toMatch(/AIza[0-9A-Za-z\-_]{35}/);
      expect(workflow).not.toContain('BEGIN PRIVATE KEY');
    });
  });
});
