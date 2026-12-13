import type { Timestamp } from 'firebase/firestore';

export const SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_\-]+$/,
  DATE_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
  TX_ID_PATTERN: /^[1-9][0-9]{3,11}$/,
  PIN_HASH_PATTERN: /^[a-f0-9]+$/,
  DISPLAY_NAME_MAX: 100,
  PHONE_MAX: 30,
  GROUP_NAME_MAX: 100,
  GROUP_DESC_MAX: 400,
  CUSTOMER_NAME_MAX: 120,
  ADDRESS_MAX: 240,
  NOTES_MAX: 400,
  HOLIDAY_TITLE_MAX: 120,
  PRICE_MAX: 10000,
  QTY_MAX: 100000,
  AMOUNT_MAX: 100000000,
} as const;

export type UnitType = 'Liter' | 'Kilogram';
export type PaymentMethod = 'Cash' | 'Bank' | 'Mobile Banking' | 'Other';
export type TransactionType = 'milk_sale' | 'payment' | 'adjustment';
export type TransactionStatus = 'valid' | 'cancelled';
export type MemberRole = 'admin' | 'member';
export type MemberStatus = 'active' | 'pending' | 'removed';

export interface MemberPermissions {
  canAddMilk: boolean;
  canRecordPayment: boolean;
  canManageCustomers: boolean;
  canViewLedgers: boolean;
  canEditDates: boolean;
  canOverridePrice: boolean;
  canViewReports: boolean;
  canCancelTransactions: boolean;
}

export const DEFAULT_ADMIN_PERMISSIONS: MemberPermissions = {
  canAddMilk: true,
  canRecordPayment: true,
  canManageCustomers: true,
  canViewLedgers: true,
  canEditDates: true,
  canOverridePrice: true,
  canViewReports: true,
  canCancelTransactions: true,
};

export const DEFAULT_MEMBER_PERMISSIONS: MemberPermissions = {
  canAddMilk: false,
  canRecordPayment: false,
  canManageCustomers: false,
  canViewLedgers: true,
  canEditDates: false,
  canOverridePrice: false,
  canViewReports: true,
  canCancelTransactions: false,
};

export interface UserPublic {
  uid: string;
  displayName: string;
  photoURL?: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface UserPrivate {
  uid: string;
  email: string;
  phoneNumber?: string;
  updatedAt?: Timestamp | Date | null;
}

export interface UserGroupMembership {
  groupId: string;
  groupName: string;
  role: MemberRole;
  status: MemberStatus;
  joinedAt?: Timestamp | Date | null;
}

export interface Group {
  id: string;
  name: string;
  description?: string;
  milkPrice: number;
  defaultUnit: UnitType;
  requireJoinApproval: boolean;
  allowMemberPriceOverride: boolean;
  adminId: string;
  memberCount: number;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface GroupMember {
  userId: string;
  groupId: string;
  displayName: string;
  role: MemberRole;
  memberOrder: number;
  minDigits: number;
  maxDigits: number;
  txCount: number;
  status: MemberStatus;
  pinHash?: string;
  permissions: MemberPermissions;
  joinedAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface PinDirectoryEntry {
  pinHash: string;
  groupId: string;
  groupName: string;
  active: boolean;
  requireApproval: boolean;
  maxUses: number;
  usedCount: number;
  expiresAt: Timestamp | Date;
  createdBy: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface Customer {
  id: string;
  groupId: string;
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
  status: 'active' | 'inactive';
  createdBy: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface MilkTransaction {
  id: string;
  transactionId: string;
  groupId: string;
  creatorId: string;
  creatorName: string;
  customerId: string;
  customerName: string;
  txType: 'milk_sale';
  quantity: number;
  unit: UnitType;
  unitPrice: number;
  amount: number;
  transactionDate: string; // YYYY-MM-DD (Asia/Dhaka)
  notes?: string;
  status: TransactionStatus;
  idempotencyKey: string;
  localCreatedAt: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
  isOfflinePending?: boolean;
}

export interface PaymentTransaction {
  id: string;
  transactionId: string;
  groupId: string;
  creatorId: string;
  creatorName: string;
  customerId: string;
  customerName: string;
  txType: 'payment';
  paymentMethod: PaymentMethod;
  amount: number;
  transactionDate: string; // YYYY-MM-DD (Asia/Dhaka)
  notes?: string;
  status: TransactionStatus;
  idempotencyKey: string;
  localCreatedAt: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
  isOfflinePending?: boolean;
}

export interface AdjustmentTransaction {
  id: string;
  transactionId: string;
  groupId: string;
  creatorId: string;
  creatorName: string;
  customerId: string;
  customerName: string;
  txType: 'adjustment';
  direction: 'debit' | 'credit';
  amount: number;
  transactionDate: string;
  notes?: string;
  status: TransactionStatus;
  idempotencyKey: string;
  localCreatedAt: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
  isOfflinePending?: boolean;
}

export type AnyTransaction = MilkTransaction | PaymentTransaction | AdjustmentTransaction;

export interface PriceHistoryEntry {
  id: string;
  groupId: string;
  oldPrice: number;
  newPrice: number;
  unit: UnitType;
  note?: string;
  changedBy: string;
  changedByName: string;
  createdAt?: Timestamp | Date | null;
}

export interface HolidayEntry {
  id: string;
  groupId: string;
  date: string; // YYYY-MM-DD
  title: string;
  category: 'government' | 'custom';
  notes?: string;
  createdBy: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface AuditLog {
  id: string;
  groupId: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt?: Timestamp | Date | null;
}

export interface CustomerLedgerSummary {
  customerId: string;
  totalMilkLiters: number;
  totalMilkKg: number;
  totalMilkQuantity: number;
  totalSales: number;
  totalPaid: number;
  totalDebitAdjustments: number;
  totalCreditAdjustments: number;
  outstandingDue: number;
  advanceBalance: number;
  netBalance: number; // positive = due, negative = advance
  validMilkCount: number;
  validPaymentCount: number;
}

export type OfflineQueuePayload =
  | {
      kind: 'milk_sale';
      idempotencyKey: string;
      localTempId: string;
      groupId: string;
      creatorId: string;
      creatorName: string;
      customerId: string;
      customerName: string;
      quantity: number;
      unit: UnitType;
      unitPrice: number;
      amount: number;
      transactionDate: string;
      notes?: string;
      localCreatedAt: string;
      syncStatus: 'pending' | 'syncing' | 'error';
      errorMessage?: string;
      retries: number;
    }
  | {
      kind: 'payment';
      idempotencyKey: string;
      localTempId: string;
      groupId: string;
      creatorId: string;
      creatorName: string;
      customerId: string;
      customerName: string;
      paymentMethod: PaymentMethod;
      amount: number;
      transactionDate: string;
      notes?: string;
      localCreatedAt: string;
      syncStatus: 'pending' | 'syncing' | 'error';
      errorMessage?: string;
      retries: number;
    }
  | {
      kind: 'adjustment';
      idempotencyKey: string;
      localTempId: string;
      groupId: string;
      creatorId: string;
      creatorName: string;
      customerId: string;
      customerName: string;
      direction: 'debit' | 'credit';
      amount: number;
      transactionDate: string;
      notes?: string;
      localCreatedAt: string;
      syncStatus: 'pending' | 'syncing' | 'error';
      errorMessage?: string;
      retries: number;
    };

export type AppScreen =
  | 'splash'
  | 'login'
  | 'profile-setup'
  | 'dashboard'
  | 'my-groups'
  | 'create-group'
  | 'join-group'
  | 'group-dashboard'
  | 'customers'
  | 'add-customer'
  | 'customer-details'
  | 'milk-entry'
  | 'payment-entry'
  | 'customer-ledger'
  | 'transactions'
  | 'transaction-details'
  | 'search'
  | 'tx-id-settings'
  | 'milk-price-settings'
  | 'reports'
  | 'members'
  | 'holidays'
  | 'settings';
