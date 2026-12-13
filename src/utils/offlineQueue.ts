import type {
  AdjustmentTransaction,
  MilkTransaction,
  OfflineQueuePayload,
  PaymentTransaction,
} from '../types';

const QUEUE_STORAGE_KEY = 'milk_khata_offline_queue_v1';

export function generateIdempotencyKey(): string {
  if (globalThis.crypto?.randomUUID) {
    return `idem_${globalThis.crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `idem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function generateLocalTempId(): string {
  return `PENDING-${Date.now().toString().slice(-6)}`;
}

export function loadOfflineQueue(): OfflineQueuePayload[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(items: OfflineQueuePayload[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(items));
  } catch (err) {
    console.error('Failed to persist offline queue:', err);
  }
}

export function enqueueOfflineItem(item: OfflineQueuePayload): OfflineQueuePayload[] {
  const current = loadOfflineQueue();
  // Prevent duplicate idempotencyKey in local queue
  if (current.some((existing) => existing.idempotencyKey === item.idempotencyKey)) {
    return current;
  }
  const next = [...current, item];
  saveOfflineQueue(next);
  return next;
}

export function removeOfflineItem(idempotencyKey: string): OfflineQueuePayload[] {
  const current = loadOfflineQueue();
  const next = current.filter((item) => item.idempotencyKey !== idempotencyKey);
  saveOfflineQueue(next);
  return next;
}

export function updateOfflineItemStatus(
  idempotencyKey: string,
  status: 'pending' | 'syncing' | 'error',
  errorMessage?: string
): OfflineQueuePayload[] {
  const current = loadOfflineQueue();
  const next = current.map((item) =>
    item.idempotencyKey === idempotencyKey
      ? {
          ...item,
          syncStatus: status,
          errorMessage,
          retries: status === 'error' ? item.retries + 1 : item.retries,
        }
      : item
  );
  saveOfflineQueue(next);
  return next;
}

/**
 * Converts queued offline items into temporary transaction objects so the ledger
 * reflects offline accounting immediately until synced with a permanent Transaction ID.
 */
export function queueItemsToTempTransactions(
  groupId: string,
  queue: OfflineQueuePayload[]
): {
  milk: MilkTransaction[];
  payments: PaymentTransaction[];
  adjustments: AdjustmentTransaction[];
} {
  const milk: MilkTransaction[] = [];
  const payments: PaymentTransaction[] = [];
  const adjustments: AdjustmentTransaction[] = [];

  for (const item of queue) {
    if (item.groupId !== groupId) continue;
    if (item.kind === 'milk_sale') {
      milk.push({
        id: item.idempotencyKey,
        transactionId: item.localTempId,
        groupId: item.groupId,
        creatorId: item.creatorId,
        creatorName: item.creatorName,
        customerId: item.customerId,
        customerName: item.customerName,
        txType: 'milk_sale',
        quantity: item.quantity,
        unit: item.unit,
        unitPrice: item.unitPrice,
        amount: item.amount,
        transactionDate: item.transactionDate,
        notes: item.notes,
        status: 'valid',
        idempotencyKey: item.idempotencyKey,
        localCreatedAt: item.localCreatedAt,
        createdAt: new Date(item.localCreatedAt),
        updatedAt: new Date(item.localCreatedAt),
        isOfflinePending: true,
      });
    } else if (item.kind === 'payment') {
      payments.push({
        id: item.idempotencyKey,
        transactionId: item.localTempId,
        groupId: item.groupId,
        creatorId: item.creatorId,
        creatorName: item.creatorName,
        customerId: item.customerId,
        customerName: item.customerName,
        txType: 'payment',
        paymentMethod: item.paymentMethod,
        amount: item.amount,
        transactionDate: item.transactionDate,
        notes: item.notes,
        status: 'valid',
        idempotencyKey: item.idempotencyKey,
        localCreatedAt: item.localCreatedAt,
        createdAt: new Date(item.localCreatedAt),
        updatedAt: new Date(item.localCreatedAt),
        isOfflinePending: true,
      });
    } else if (item.kind === 'adjustment') {
      adjustments.push({
        id: item.idempotencyKey,
        transactionId: item.localTempId,
        groupId: item.groupId,
        creatorId: item.creatorId,
        creatorName: item.creatorName,
        customerId: item.customerId,
        customerName: item.customerName,
        txType: 'adjustment',
        direction: item.direction,
        amount: item.amount,
        transactionDate: item.transactionDate,
        notes: item.notes,
        status: 'valid',
        idempotencyKey: item.idempotencyKey,
        localCreatedAt: item.localCreatedAt,
        createdAt: new Date(item.localCreatedAt),
        updatedAt: new Date(item.localCreatedAt),
        isOfflinePending: true,
      });
    }
  }

  return { milk, payments, adjustments };
}
