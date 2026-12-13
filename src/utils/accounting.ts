import type {
  AdjustmentTransaction,
  AnyTransaction,
  CustomerLedgerSummary,
  MilkTransaction,
  PaymentTransaction,
} from '../types';

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes deterministic financial accounting for a single customer.
 * - Excludes cancelled transactions.
 * - Preserves advance payments when Total Paid > Total Sales.
 */
export function computeCustomerLedgerSummary(
  customerId: string,
  milkSales: MilkTransaction[],
  payments: PaymentTransaction[],
  adjustments: AdjustmentTransaction[] = []
): CustomerLedgerSummary {
  let totalMilkLiters = 0;
  let totalMilkKg = 0;
  let totalSales = 0;
  let totalPaid = 0;
  let totalDebitAdjustments = 0;
  let totalCreditAdjustments = 0;
  let validMilkCount = 0;
  let validPaymentCount = 0;

  for (const m of milkSales) {
    if (m.customerId !== customerId || m.status === 'cancelled') continue;
    validMilkCount++;
    if (m.unit === 'Liter') {
      totalMilkLiters += m.quantity;
    } else {
      totalMilkKg += m.quantity;
    }
    totalSales += m.amount;
  }

  for (const p of payments) {
    if (p.customerId !== customerId || p.status === 'cancelled') continue;
    validPaymentCount++;
    totalPaid += p.amount;
  }

  for (const a of adjustments) {
    if (a.customerId !== customerId || a.status === 'cancelled') continue;
    if (a.direction === 'debit') {
      totalDebitAdjustments += a.amount;
    } else {
      totalCreditAdjustments += a.amount;
    }
  }

  const effectiveSales = roundCurrency(totalSales + totalDebitAdjustments);
  const effectivePaid = roundCurrency(totalPaid + totalCreditAdjustments);
  const netBalance = roundCurrency(effectiveSales - effectivePaid);
  const outstandingDue = netBalance > 0 ? netBalance : 0;
  const advanceBalance = netBalance < 0 ? roundCurrency(Math.abs(netBalance)) : 0;

  return {
    customerId,
    totalMilkLiters: roundCurrency(totalMilkLiters),
    totalMilkKg: roundCurrency(totalMilkKg),
    totalMilkQuantity: roundCurrency(totalMilkLiters + totalMilkKg),
    totalSales: roundCurrency(totalSales),
    totalPaid: roundCurrency(totalPaid),
    totalDebitAdjustments: roundCurrency(totalDebitAdjustments),
    totalCreditAdjustments: roundCurrency(totalCreditAdjustments),
    outstandingDue,
    advanceBalance,
    netBalance,
    validMilkCount,
    validPaymentCount,
  };
}

export interface GroupFinancialTotals {
  totalMilkLiters: number;
  totalMilkKg: number;
  totalMilkQuantity: number;
  totalSalesAmount: number;
  totalPaymentsReceived: number;
  totalOutstandingBalance: number;
  totalAdvanceBalance: number;
  validMilkCount: number;
  validPaymentCount: number;
}

export function computeGroupFinancialTotals(
  customerIds: string[],
  milkSales: MilkTransaction[],
  payments: PaymentTransaction[],
  adjustments: AdjustmentTransaction[] = []
): GroupFinancialTotals {
  let totalMilkLiters = 0;
  let totalMilkKg = 0;
  let totalSalesAmount = 0;
  let totalPaymentsReceived = 0;
  let totalOutstandingBalance = 0;
  let totalAdvanceBalance = 0;
  let validMilkCount = 0;
  let validPaymentCount = 0;

  const uniqueCustomerIds = Array.from(
    new Set([
      ...customerIds,
      ...milkSales.map((m) => m.customerId),
      ...payments.map((p) => p.customerId),
      ...adjustments.map((a) => a.customerId),
    ])
  );

  for (const cid of uniqueCustomerIds) {
    const summary = computeCustomerLedgerSummary(cid, milkSales, payments, adjustments);
    totalMilkLiters += summary.totalMilkLiters;
    totalMilkKg += summary.totalMilkKg;
    totalSalesAmount += summary.totalSales;
    totalPaymentsReceived += summary.totalPaid;
    totalOutstandingBalance += summary.outstandingDue;
    totalAdvanceBalance += summary.advanceBalance;
    validMilkCount += summary.validMilkCount;
    validPaymentCount += summary.validPaymentCount;
  }

  return {
    totalMilkLiters: roundCurrency(totalMilkLiters),
    totalMilkKg: roundCurrency(totalMilkKg),
    totalMilkQuantity: roundCurrency(totalMilkLiters + totalMilkKg),
    totalSalesAmount: roundCurrency(totalSalesAmount),
    totalPaymentsReceived: roundCurrency(totalPaymentsReceived),
    totalOutstandingBalance: roundCurrency(totalOutstandingBalance),
    totalAdvanceBalance: roundCurrency(totalAdvanceBalance),
    validMilkCount,
    validPaymentCount,
  };
}

export function sortTransactionsChronologically<T extends AnyTransaction>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const dateCmp = b.transactionDate.localeCompare(a.transactionDate);
    if (dateCmp !== 0) return dateCmp;
    return b.localCreatedAt.localeCompare(a.localCreatedAt);
  });
}
