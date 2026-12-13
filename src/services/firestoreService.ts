import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_MEMBER_PERMISSIONS,
  SCHEMA_LIMITS,
  type AdjustmentTransaction,
  type AuditLog,
  type Customer,
  type Group,
  type GroupMember,
  type HolidayEntry,
  type MemberPermissions,
  type MilkTransaction,
  type OfflineQueuePayload,
  type PaymentMethod,
  type PaymentTransaction,
  type PriceHistoryEntry,
  type UnitType,
  type UserGroupMembership,
  type UserPrivate,
  type UserPublic,
} from '../types';
import { getDefaultBangladeshHolidays, getDhakaTodayDateStr } from '../utils/banglaDate';
import { generateRandomTxId, getDefaultDigitRange, hashPin } from '../utils/transactionId';
import { generateIdempotencyKey } from '../utils/offlineQueue';

function newDocId(prefix: string): string {
  const rand = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function throwIfPermissionError(error: unknown, op: OperationType, path: string): void {
  const msg = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: string } | null)?.code;
  if (code === 'permission-denied' || msg.toLowerCase().includes('insufficient permissions')) {
    handleFirestoreError(error, op, path);
  }
}

export interface AdminPinMeta {
  pinHash: string;
  pinCode: string;
  groupId: string;
  active: boolean;
  requireApproval: boolean;
  maxUses: number;
  usedCount: number;
  expiresAt: Timestamp | Date;
  createdBy: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

// ---------------------------------------------------------------------------
// 1. User Profile (PII-isolated)
// ---------------------------------------------------------------------------
export async function syncUserOnSignIn(user: User): Promise<{
  publicProfile: UserPublic;
  privateProfile: UserPrivate;
  needsProfileSetup: boolean;
}> {
  const pubRef = doc(db, 'users', user.uid);
  const privRef = doc(db, 'users', user.uid, 'private', 'info');

  try {
    const [pubSnap, privSnap] = await Promise.all([getDoc(pubRef), getDoc(privRef)]);
    const cleanName = (user.displayName || '').trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
    const email = (user.email || '').trim().slice(0, 150);

    if (!pubSnap.exists()) {
      const initialName = cleanName || email.split('@')[0] || 'Dairy User';
      const batch = writeBatch(db);
      batch.set(pubRef, {
        uid: user.uid,
        displayName: initialName,
        ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 500) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(privRef, {
        uid: user.uid,
        email,
        phoneNumber: '',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        publicProfile: { uid: user.uid, displayName: initialName, photoURL: user.photoURL ?? undefined },
        privateProfile: { uid: user.uid, email, phoneNumber: '' },
        needsProfileSetup: true,
      };
    }

    const pubData = pubSnap.data() as UserPublic;
    const privData = privSnap.exists()
      ? (privSnap.data() as UserPrivate)
      : { uid: user.uid, email, phoneNumber: '' };

    if (!privSnap.exists()) {
      await setDoc(privRef, {
        uid: user.uid,
        email,
        phoneNumber: '',
        updatedAt: serverTimestamp(),
      });
    }

    return {
      publicProfile: pubData,
      privateProfile: privData,
      needsProfileSetup: !pubData.displayName || pubData.displayName.trim().length === 0,
    };
  } catch (error) {
    throwIfPermissionError(error, OperationType.WRITE, `users/${user.uid}`);
    throw error;
  }
}

export async function updateUserProfile(
  uid: string,
  displayName: string,
  phoneNumber: string,
  email: string
): Promise<void> {
  const cleanName = displayName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  if (!cleanName) throw new Error('User name is mandatory.');
  const cleanPhone = phoneNumber.trim().slice(0, SCHEMA_LIMITS.PHONE_MAX);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', uid, 'private', 'info'), {
      email: email.trim().slice(0, 150),
      phoneNumber: cleanPhone,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    throwIfPermissionError(error, OperationType.UPDATE, `users/${uid}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 2. Groups & PIN-Based Joining
// ---------------------------------------------------------------------------
export async function listUserMemberships(uid: string): Promise<UserGroupMembership[]> {
  const path = `userGroups/${uid}/memberships`;
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserGroupMembership);
  } catch (error) {
    throwIfPermissionError(error, OperationType.LIST, path);
    throw error;
  }
}

export async function createGroup(params: {
  uid: string;
  creatorName: string;
  name: string;
  description?: string;
  milkPrice: number;
  defaultUnit: UnitType;
  requireJoinApproval: boolean;
  allowMemberPriceOverride: boolean;
}): Promise<string> {
  const cleanName = params.name.trim().slice(0, SCHEMA_LIMITS.GROUP_NAME_MAX);
  if (!cleanName) throw new Error('Group name is required.');
  if (!Number.isFinite(params.milkPrice) || params.milkPrice <= 0 || params.milkPrice > SCHEMA_LIMITS.PRICE_MAX) {
    throw new Error('Enter a valid positive milk price.');
  }

  const groupId = newDocId('grp');
  const priceId = newDocId('prc');
  const logId = newDocId('log');
  const cleanDesc = (params.description || '').trim().slice(0, SCHEMA_LIMITS.GROUP_DESC_MAX);
  const { minDigits, maxDigits } = getDefaultDigitRange(0);
  const currentYear = Number(getDhakaTodayDateStr().slice(0, 4));
  const seedHolidays = getDefaultBangladeshHolidays(currentYear);

  try {
    const batch = writeBatch(db);

    batch.set(doc(db, 'groups', groupId), {
      id: groupId,
      name: cleanName,
      ...(cleanDesc ? { description: cleanDesc } : {}),
      milkPrice: Number(params.milkPrice),
      defaultUnit: params.defaultUnit,
      requireJoinApproval: params.requireJoinApproval,
      allowMemberPriceOverride: params.allowMemberPriceOverride,
      adminId: params.uid,
      memberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'groups', groupId, 'members', params.uid), {
      userId: params.uid,
      groupId,
      displayName: params.creatorName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'Group Admin',
      role: 'admin',
      memberOrder: 0,
      minDigits,
      maxDigits,
      txCount: 0,
      status: 'active',
      permissions: DEFAULT_ADMIN_PERMISSIONS,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'userGroups', params.uid, 'memberships', groupId), {
      groupId,
      groupName: cleanName,
      role: 'admin',
      status: 'active',
      joinedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'groups', groupId, 'priceHistory', priceId), {
      id: priceId,
      groupId,
      oldPrice: 0,
      newPrice: Number(params.milkPrice),
      unit: params.defaultUnit,
      note: 'Initial group milk price',
      changedBy: params.uid,
      changedByName: params.creatorName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'Group Admin',
      createdAt: serverTimestamp(),
    });

    for (const h of seedHolidays) {
      const hid = newDocId('hol');
      batch.set(doc(db, 'groups', groupId, 'holidayCalendar', hid), {
        id: hid,
        groupId,
        date: h.date,
        title: h.title,
        category: h.category,
        notes: 'Official Bangladesh public holiday',
        createdBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'groups', groupId, 'auditLogs', logId), {
      id: logId,
      groupId,
      actorId: params.uid,
      actorName: params.creatorName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'Group Admin',
      action: 'GROUP_CREATED',
      targetType: 'group',
      targetId: groupId,
      summary: `Created dairy group "${cleanName}" at ৳${params.milkPrice}/${params.defaultUnit}`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return groupId;
  } catch (error) {
    throwIfPermissionError(error, OperationType.CREATE, `groups/${groupId}`);
    throw error;
  }
}

export async function updateGroupSettings(
  groupId: string,
  actorId: string,
  actorName: string,
  updates: {
    name: string;
    description: string;
    defaultUnit: UnitType;
    requireJoinApproval: boolean;
    allowMemberPriceOverride: boolean;
  }
): Promise<void> {
  const cleanName = updates.name.trim().slice(0, SCHEMA_LIMITS.GROUP_NAME_MAX);
  if (!cleanName) throw new Error('Group name is required.');
  const logId = newDocId('log');

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', groupId), {
      name: cleanName,
      description: updates.description.trim().slice(0, SCHEMA_LIMITS.GROUP_DESC_MAX),
      defaultUnit: updates.defaultUnit,
      requireJoinApproval: updates.requireJoinApproval,
      allowMemberPriceOverride: updates.allowMemberPriceOverride,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', groupId, 'auditLogs', logId), {
      id: logId,
      groupId,
      actorId,
      actorName,
      action: 'GROUP_SETTINGS_UPDATED',
      targetType: 'group',
      targetId: groupId,
      summary: `Updated group settings for "${cleanName}"`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    throwIfPermissionError(error, OperationType.UPDATE, `groups/${groupId}`);
    throw error;
  }
}

export async function updateGroupMilkPrice(params: {
  groupId: string;
  actorId: string;
  actorName: string;
  oldPrice: number;
  newPrice: number;
  unit: UnitType;
  note?: string;
}): Promise<void> {
  if (!Number.isFinite(params.newPrice) || params.newPrice <= 0 || params.newPrice > SCHEMA_LIMITS.PRICE_MAX) {
    throw new Error('Milk price must be greater than 0 and at most 10,000 BDT.');
  }
  const priceId = newDocId('prc');
  const logId = newDocId('log');
  const cleanNote = (params.note || '').trim().slice(0, 240);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', params.groupId), {
      milkPrice: Number(params.newPrice),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', params.groupId, 'priceHistory', priceId), {
      id: priceId,
      groupId: params.groupId,
      oldPrice: Number(params.oldPrice),
      newPrice: Number(params.newPrice),
      unit: params.unit,
      ...(cleanNote ? { note: cleanNote } : {}),
      changedBy: params.actorId,
      changedByName: params.actorName,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', params.groupId, 'auditLogs', logId), {
      id: logId,
      groupId: params.groupId,
      actorId: params.actorId,
      actorName: params.actorName,
      action: 'MILK_PRICE_CHANGED',
      targetType: 'priceHistory',
      targetId: priceId,
      summary: `Changed milk price from ৳${params.oldPrice} to ৳${params.newPrice}/${params.unit}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    throwIfPermissionError(error, OperationType.UPDATE, `groups/${params.groupId}`);
    throw error;
  }
}

export async function createGroupPin(params: {
  groupId: string;
  groupName: string;
  pinCode: string;
  adminId: string;
  adminName: string;
  requireApproval: boolean;
  maxUses: number;
  nextMemberOrder: number;
  expiresInHours: number;
}): Promise<AdminPinMeta> {
  const cleanPin = params.pinCode.trim().toUpperCase();
  if (cleanPin.length < 4 || cleanPin.length > 20) {
    throw new Error('PIN must be 4 to 20 characters.');
  }
  const pinHash = await hashPin(cleanPin);
  const expiresDate = new Date(Date.now() + Math.max(1, params.expiresInHours) * 3600 * 1000);
  const expiresAt = Timestamp.fromDate(expiresDate);
  const logId = newDocId('log');

  try {
    // Check if an existing pin with same hash exists
    const existingPinSnap = await getDoc(doc(db, 'pinDirectory', pinHash));
    if (existingPinSnap.exists()) {
      throw new Error('This PIN is already in use. Generate or choose another PIN.');
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'pinDirectory', pinHash), {
      pinHash,
      groupId: params.groupId,
      groupName: params.groupName,
      active: true,
      requireApproval: params.requireApproval,
      maxUses: Math.max(1, Math.min(1000, Math.floor(params.maxUses))),
      usedCount: 0,
      nextMemberOrder: Math.max(1, Math.floor(params.nextMemberOrder)),
      expiresAt,
      createdBy: params.adminId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', params.groupId, 'adminPins', pinHash), {
      pinHash,
      pinCode: cleanPin,
      groupId: params.groupId,
      active: true,
      requireApproval: params.requireApproval,
      maxUses: Math.max(1, Math.min(1000, Math.floor(params.maxUses))),
      usedCount: 0,
      expiresAt,
      createdBy: params.adminId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', params.groupId, 'auditLogs', logId), {
      id: logId,
      groupId: params.groupId,
      actorId: params.adminId,
      actorName: params.adminName,
      action: 'PIN_CREATED',
      targetType: 'adminPin',
      targetId: pinHash.slice(0, 16),
      summary: `Generated group joining PIN (max uses: ${params.maxUses}, expires in ${params.expiresInHours}h)`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return {
      pinHash,
      pinCode: cleanPin,
      groupId: params.groupId,
      active: true,
      requireApproval: params.requireApproval,
      maxUses: params.maxUses,
      usedCount: 0,
      expiresAt: expiresDate,
      createdBy: params.adminId,
    };
  } catch (error) {
    throwIfPermissionError(error, OperationType.CREATE, `pinDirectory/${pinHash}`);
    throw error;
  }
}

export async function revokeOrDeleteGroupPin(
  groupId: string,
  pinHash: string,
  adminId: string,
  adminName: string,
  mode: 'revoke' | 'delete'
): Promise<void> {
  const logId = newDocId('log');
  try {
    const batch = writeBatch(db);
    if (mode === 'delete') {
      batch.delete(doc(db, 'pinDirectory', pinHash));
      batch.delete(doc(db, 'groups', groupId, 'adminPins', pinHash));
    } else {
      batch.update(doc(db, 'pinDirectory', pinHash), {
        active: false,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'groups', groupId, 'adminPins', pinHash), {
        active: false,
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'groups', groupId, 'auditLogs', logId), {
      id: logId,
      groupId,
      actorId: adminId,
      actorName: adminName,
      action: mode === 'delete' ? 'PIN_DELETED' : 'PIN_REVOKED',
      targetType: 'adminPin',
      targetId: pinHash.slice(0, 16),
      summary: `${mode === 'delete' ? 'Deleted' : 'Revoked'} joining PIN`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    throwIfPermissionError(error, OperationType.UPDATE, `pinDirectory/${pinHash}`);
    throw error;
  }
}

export async function listAdminPins(groupId: string): Promise<AdminPinMeta[]> {
  const path = `groups/${groupId}/adminPins`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(25)));
    return snap.docs.map((d) => d.data() as AdminPinMeta);
  } catch (error) {
    throwIfPermissionError(error, OperationType.LIST, path);
    throw error;
  }
}

export async function joinGroupByPin(params: {
  uid: string;
  displayName: string;
  pinCode: string;
}): Promise<{ groupId: string; groupName: string; status: 'active' | 'pending'; memberOrder: number }> {
  const cleanPin = params.pinCode.trim().toUpperCase();
  if (cleanPin.length < 4) {
    throw new Error('Please enter a valid joining PIN.');
  }
  const pinHash = await hashPin(cleanPin);
  const pinRef = doc(db, 'pinDirectory', pinHash);

  try {
    const result = await runTransaction(db, async (tx) => {
      const pinSnap = await tx.get(pinRef);
      if (!pinSnap.exists()) {
        throw new Error('Invalid PIN. No active group matches this PIN.');
      }

      const pinData = pinSnap.data() as {
        groupId: string;
        groupName: string;
        active: boolean;
        requireApproval: boolean;
        maxUses: number;
        usedCount: number;
        nextMemberOrder: number;
        expiresAt: Timestamp;
      };

      if (!pinData.active) {
        throw new Error('This PIN has been revoked by the Group Admin.');
      }
      if (pinData.usedCount >= pinData.maxUses) {
        throw new Error('This PIN has reached its maximum usage limit.');
      }
      const expiresMs = pinData.expiresAt.toDate().getTime();
      if (Date.now() >= expiresMs) {
        throw new Error('This PIN has expired. Ask the Group Admin for a new PIN.');
      }

      const memberRef = doc(db, 'groups', pinData.groupId, 'members', params.uid);
      const existingMemberSnap = await tx.get(memberRef);
      if (existingMemberSnap.exists()) {
        throw new Error('You are already registered or pending approval in this group.');
      }

      const memberOrder = pinData.nextMemberOrder;
      const { minDigits, maxDigits } = getDefaultDigitRange(memberOrder);
      const status: 'active' | 'pending' = pinData.requireApproval ? 'pending' : 'active';

      tx.update(pinRef, {
        usedCount: pinData.usedCount + 1,
        nextMemberOrder: pinData.nextMemberOrder + 1,
        updatedAt: serverTimestamp(),
      });

      tx.set(memberRef, {
        userId: params.uid,
        groupId: pinData.groupId,
        displayName: params.displayName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'Member',
        role: 'member',
        memberOrder,
        minDigits,
        maxDigits,
        txCount: 0,
        status,
        pinHash,
        permissions: DEFAULT_MEMBER_PERMISSIONS,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'userGroups', params.uid, 'memberships', pinData.groupId), {
        groupId: pinData.groupId,
        groupName: pinData.groupName,
        role: 'member',
        status,
        joinedAt: serverTimestamp(),
      });

      return {
        groupId: pinData.groupId,
        groupName: pinData.groupName,
        status,
        memberOrder,
      };
    });

    return result;
  } catch (error) {
    throwIfPermissionError(error, OperationType.WRITE, `pinDirectory/${pinHash}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 3. Member Management & Digit Range Configuration
// ---------------------------------------------------------------------------
export async function updateMemberStatusOrPermissions(params: {
  groupId: string;
  targetUserId: string;
  adminId: string;
  adminName: string;
  status?: 'active' | 'pending' | 'removed';
  permissions?: MemberPermissions;
  minDigits?: number;
  maxDigits?: number;
}): Promise<void> {
  const memberRef = doc(db, 'groups', params.groupId, 'members', params.targetUserId);
  const userMembershipRef = doc(db, 'userGroups', params.targetUserId, 'memberships', params.groupId);
  const logId = newDocId('log');

  try {
    const batch = writeBatch(db);
    const memberUpdate: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (params.status) {
      memberUpdate.status = params.status;
      batch.update(userMembershipRef, { status: params.status });
    }
    if (params.permissions) {
      memberUpdate.permissions = params.permissions;
    }
    if (params.minDigits !== undefined && params.maxDigits !== undefined) {
      if (params.minDigits < 4 || params.maxDigits > 12 || params.minDigits > params.maxDigits) {
        throw new Error('Digit range must be between 4 and 12, with min <= max.');
      }
      memberUpdate.minDigits = params.minDigits;
      memberUpdate.maxDigits = params.maxDigits;
    }

    batch.update(memberRef, memberUpdate);
    batch.set(doc(db, 'groups', params.groupId, 'auditLogs', logId), {
      id: logId,
      groupId: params.groupId,
      actorId: params.adminId,
      actorName: params.adminName,
      action: 'MEMBER_UPDATED',
      targetType: 'member',
      targetId: params.targetUserId,
      summary: `Updated member settings for ${params.targetUserId}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    throwIfPermissionError(error, OperationType.UPDATE, `groups/${params.groupId}/members/${params.targetUserId}`);
    throw error;
  }
}

export async function removeGroupMember(
  groupId: string,
  targetUserId: string,
  adminId: string,
  adminName: string
): Promise<void> {
  const logId = newDocId('log');
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupId, 'members', targetUserId));
    batch.delete(doc(db, 'userGroups', targetUserId, 'memberships', groupId));
    batch.set(doc(db, 'groups', groupId, 'auditLogs', logId), {
      id: logId,
      groupId,
      actorId: adminId,
      actorName: adminName,
      action: 'MEMBER_REMOVED',
      targetType: 'member',
      targetId: targetUserId,
      summary: `Removed member ${targetUserId} from group`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    throwIfPermissionError(error, OperationType.DELETE, `groups/${groupId}/members/${targetUserId}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 4. Customer Management
// ---------------------------------------------------------------------------
export async function saveCustomer(params: {
  groupId: string;
  actorId: string;
  actorName: string;
  existingCustomerId?: string;
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
  status?: 'active' | 'inactive';
}): Promise<string> {
  const cleanName = params.name.trim().slice(0, SCHEMA_LIMITS.CUSTOMER_NAME_MAX);
  if (!cleanName) throw new Error('Customer name is mandatory.');
  const cleanPhone = (params.phone || '').trim().slice(0, SCHEMA_LIMITS.PHONE_MAX);
  const cleanAddress = (params.address || '').trim().slice(0, SCHEMA_LIMITS.ADDRESS_MAX);
  const cleanNotes = (params.notes || '').trim().slice(0, SCHEMA_LIMITS.NOTES_MAX);

  const customerId = params.existingCustomerId ?? newDocId('cust');
  const custRef = doc(db, 'groups', params.groupId, 'customers', customerId);
  const logId = newDocId('log');

  try {
    const batch = writeBatch(db);
    if (params.existingCustomerId) {
      batch.update(custRef, {
        name: cleanName,
        phone: cleanPhone,
        address: cleanAddress,
        notes: cleanNotes,
        status: params.status ?? 'active',
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(custRef, {
        id: customerId,
        groupId: params.groupId,
        name: cleanName,
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        ...(cleanAddress ? { address: cleanAddress } : {}),
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        status: params.status ?? 'active',
        createdBy: params.actorId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'groups', params.groupId, 'auditLogs', logId), {
      id: logId,
      groupId: params.groupId,
      actorId: params.actorId,
      actorName: params.actorName,
      action: params.existingCustomerId ? 'CUSTOMER_UPDATED' : 'CUSTOMER_CREATED',
      targetType: 'customer',
      targetId: customerId,
      summary: `${params.existingCustomerId ? 'Updated' : 'Added'} customer "${cleanName}"`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return customerId;
  } catch (error) {
    throwIfPermissionError(error, OperationType.WRITE, `groups/${params.groupId}/customers/${customerId}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 5. Atomic Random Transaction ID Allocation (Milk Sales, Payments, Adjustments)
// ---------------------------------------------------------------------------
export async function executeAtomicMilkSale(params: {
  groupId: string;
  creatorId: string;
  creatorName: string;
  customerId: string;
  customerName: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number;
  transactionDate: string;
  notes?: string;
  idempotencyKey?: string;
  localCreatedAt?: string;
}): Promise<{ docId: string; transactionId: string }> {
  const idemKey = params.idempotencyKey ?? generateIdempotencyKey();
  const localCreatedAt = params.localCreatedAt ?? new Date().toISOString();
  const amount = Math.round(params.quantity * params.unitPrice * 100) / 100;
  if (amount <= 0) throw new Error('Total amount must be positive.');

  const path = `groups/${params.groupId}/milkTransactions`;

  try {
    return await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'groups', params.groupId, 'idempotencyRecords', idemKey);
      const idemSnap = await tx.get(idemRef);
      if (idemSnap.exists()) {
        const prev = idemSnap.data() as { docId: string; transactionId: string };
        return { docId: prev.docId, transactionId: prev.transactionId };
      }

      const memberRef = doc(db, 'groups', params.groupId, 'members', params.creatorId);
      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists()) throw new Error('Membership record not found.');
      const member = memberSnap.data() as GroupMember;
      if (member.status !== 'active') throw new Error('Membership is not active.');

      let chosenTxId = '';
      for (let attempt = 0; attempt < 15; attempt++) {
        const candidate = generateRandomTxId(member.minDigits, member.maxDigits);
        const regRef = doc(db, 'groups', params.groupId, 'transactionIdRegistry', candidate);
        const regSnap = await tx.get(regRef);
        if (!regSnap.exists()) {
          chosenTxId = candidate;
          break;
        }
      }
      if (!chosenTxId) {
        throw new Error('Could not allocate a unique Transaction ID. Ask Admin to expand your digit range.');
      }

      const docId = newDocId('mlk');
      const txRef = doc(db, 'groups', params.groupId, 'milkTransactions', docId);
      const regRef = doc(db, 'groups', params.groupId, 'transactionIdRegistry', chosenTxId);
      const logRef = doc(db, 'groups', params.groupId, 'auditLogs', newDocId('log'));
      const cleanNotes = (params.notes || '').trim().slice(0, SCHEMA_LIMITS.NOTES_MAX);

      tx.set(regRef, {
        transactionId: chosenTxId,
        groupId: params.groupId,
        docId,
        txType: 'milk_sale',
        creatorId: params.creatorId,
        digitLength: chosenTxId.length,
        createdAt: serverTimestamp(),
      });

      tx.set(txRef, {
        id: docId,
        transactionId: chosenTxId,
        groupId: params.groupId,
        creatorId: params.creatorId,
        creatorName: params.creatorName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'User',
        customerId: params.customerId,
        customerName: params.customerName.trim().slice(0, SCHEMA_LIMITS.CUSTOMER_NAME_MAX),
        txType: 'milk_sale',
        quantity: Number(params.quantity),
        unit: params.unit,
        unitPrice: Number(params.unitPrice),
        amount,
        transactionDate: params.transactionDate,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        status: 'valid',
        idempotencyKey: idemKey,
        localCreatedAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(idemRef, {
        key: idemKey,
        groupId: params.groupId,
        docId,
        transactionId: chosenTxId,
        creatorId: params.creatorId,
        createdAt: serverTimestamp(),
      });

      tx.update(memberRef, {
        txCount: (member.txCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });

      tx.set(logRef, {
        id: logRef.id,
        groupId: params.groupId,
        actorId: params.creatorId,
        actorName: params.creatorName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'User',
        action: 'MILK_SALE_CREATED',
        targetType: 'milkTransaction',
        targetId: docId,
        summary: `Recorded milk sale #${chosenTxId} (${params.quantity} ${params.unit} = ৳${amount}) for ${params.customerName}`,
        createdAt: serverTimestamp(),
      });

      return { docId, transactionId: chosenTxId };
    });
  } catch (error) {
    throwIfPermissionError(error, OperationType.WRITE, path);
    throw error;
  }
}

export async function executeAtomicPayment(params: {
  groupId: string;
  creatorId: string;
  creatorName: string;
  customerId: string;
  customerName: string;
  paymentMethod: PaymentMethod;
  amount: number;
  transactionDate: string;
  notes?: string;
  idempotencyKey?: string;
  localCreatedAt?: string;
}): Promise<{ docId: string; transactionId: string }> {
  const idemKey = params.idempotencyKey ?? generateIdempotencyKey();
  const localCreatedAt = params.localCreatedAt ?? new Date().toISOString();
  const amount = Math.round(params.amount * 100) / 100;
  if (amount <= 0) throw new Error('Payment amount must be positive.');

  const path = `groups/${params.groupId}/paymentTransactions`;

  try {
    return await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'groups', params.groupId, 'idempotencyRecords', idemKey);
      const idemSnap = await tx.get(idemRef);
      if (idemSnap.exists()) {
        const prev = idemSnap.data() as { docId: string; transactionId: string };
        return { docId: prev.docId, transactionId: prev.transactionId };
      }

      const memberRef = doc(db, 'groups', params.groupId, 'members', params.creatorId);
      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists()) throw new Error('Membership record not found.');
      const member = memberSnap.data() as GroupMember;
      if (member.status !== 'active') throw new Error('Membership is not active.');

      let chosenTxId = '';
      for (let attempt = 0; attempt < 15; attempt++) {
        const candidate = generateRandomTxId(member.minDigits, member.maxDigits);
        const regRef = doc(db, 'groups', params.groupId, 'transactionIdRegistry', candidate);
        const regSnap = await tx.get(regRef);
        if (!regSnap.exists()) {
          chosenTxId = candidate;
          break;
        }
      }
      if (!chosenTxId) {
        throw new Error('Could not allocate a unique Transaction ID. Ask Admin to expand your digit range.');
      }

      const docId = newDocId('pay');
      const txRef = doc(db, 'groups', params.groupId, 'paymentTransactions', docId);
      const regRef = doc(db, 'groups', params.groupId, 'transactionIdRegistry', chosenTxId);
      const logRef = doc(db, 'groups', params.groupId, 'auditLogs', newDocId('log'));
      const cleanNotes = (params.notes || '').trim().slice(0, SCHEMA_LIMITS.NOTES_MAX);

      tx.set(regRef, {
        transactionId: chosenTxId,
        groupId: params.groupId,
        docId,
        txType: 'payment',
        creatorId: params.creatorId,
        digitLength: chosenTxId.length,
        createdAt: serverTimestamp(),
      });

      tx.set(txRef, {
        id: docId,
        transactionId: chosenTxId,
        groupId: params.groupId,
        creatorId: params.creatorId,
        creatorName: params.creatorName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'User',
        customerId: params.customerId,
        customerName: params.customerName.trim().slice(0, SCHEMA_LIMITS.CUSTOMER_NAME_MAX),
        txType: 'payment',
        paymentMethod: params.paymentMethod,
        amount,
        transactionDate: params.transactionDate,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        status: 'valid',
        idempotencyKey: idemKey,
        localCreatedAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(idemRef, {
        key: idemKey,
        groupId: params.groupId,
        docId,
        transactionId: chosenTxId,
        creatorId: params.creatorId,
        createdAt: serverTimestamp(),
      });

      tx.update(memberRef, {
        txCount: (member.txCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });

      tx.set(logRef, {
        id: logRef.id,
        groupId: params.groupId,
        actorId: params.creatorId,
        actorName: params.creatorName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'User',
        action: 'PAYMENT_CREATED',
        targetType: 'paymentTransaction',
        targetId: docId,
        summary: `Recorded payment #${chosenTxId} (৳${amount} via ${params.paymentMethod}) from ${params.customerName}`,
        createdAt: serverTimestamp(),
      });

      return { docId, transactionId: chosenTxId };
    });
  } catch (error) {
    throwIfPermissionError(error, OperationType.WRITE, path);
    throw error;
  }
}

export async function executeAtomicAdjustment(params: {
  groupId: string;
  creatorId: string;
  creatorName: string;
  customerId: string;
  customerName: string;
  direction: 'debit' | 'credit';
  amount: number;
  transactionDate: string;
  notes?: string;
  idempotencyKey?: string;
  localCreatedAt?: string;
}): Promise<{ docId: string; transactionId: string }> {
  const idemKey = params.idempotencyKey ?? generateIdempotencyKey();
  const localCreatedAt = params.localCreatedAt ?? new Date().toISOString();
  const amount = Math.round(params.amount * 100) / 100;
  if (amount <= 0) throw new Error('Adjustment amount must be positive.');

  const path = `groups/${params.groupId}/adjustmentTransactions`;

  try {
    return await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'groups', params.groupId, 'idempotencyRecords', idemKey);
      const idemSnap = await tx.get(idemRef);
      if (idemSnap.exists()) {
        const prev = idemSnap.data() as { docId: string; transactionId: string };
        return { docId: prev.docId, transactionId: prev.transactionId };
      }

      const memberRef = doc(db, 'groups', params.groupId, 'members', params.creatorId);
      const memberSnap = await tx.get(memberRef);
      if (!memberSnap.exists()) throw new Error('Membership record not found.');
      const member = memberSnap.data() as GroupMember;

      let chosenTxId = '';
      for (let attempt = 0; attempt < 15; attempt++) {
        const candidate = generateRandomTxId(member.minDigits, member.maxDigits);
        const regRef = doc(db, 'groups', params.groupId, 'transactionIdRegistry', candidate);
        const regSnap = await tx.get(regRef);
        if (!regSnap.exists()) {
          chosenTxId = candidate;
          break;
        }
      }
      if (!chosenTxId) throw new Error('Could not allocate unique Transaction ID.');

      const docId = newDocId('adj');
      const txRef = doc(db, 'groups', params.groupId, 'adjustmentTransactions', docId);
      const regRef = doc(db, 'groups', params.groupId, 'transactionIdRegistry', chosenTxId);
      const logRef = doc(db, 'groups', params.groupId, 'auditLogs', newDocId('log'));
      const cleanNotes = (params.notes || '').trim().slice(0, SCHEMA_LIMITS.NOTES_MAX);

      tx.set(regRef, {
        transactionId: chosenTxId,
        groupId: params.groupId,
        docId,
        txType: 'adjustment',
        creatorId: params.creatorId,
        digitLength: chosenTxId.length,
        createdAt: serverTimestamp(),
      });

      tx.set(txRef, {
        id: docId,
        transactionId: chosenTxId,
        groupId: params.groupId,
        creatorId: params.creatorId,
        creatorName: params.creatorName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'User',
        customerId: params.customerId,
        customerName: params.customerName.trim().slice(0, SCHEMA_LIMITS.CUSTOMER_NAME_MAX),
        txType: 'adjustment',
        direction: params.direction,
        amount,
        transactionDate: params.transactionDate,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        status: 'valid',
        idempotencyKey: idemKey,
        localCreatedAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(idemRef, {
        key: idemKey,
        groupId: params.groupId,
        docId,
        transactionId: chosenTxId,
        creatorId: params.creatorId,
        createdAt: serverTimestamp(),
      });

      tx.update(memberRef, {
        txCount: (member.txCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });

      tx.set(logRef, {
        id: logRef.id,
        groupId: params.groupId,
        actorId: params.creatorId,
        actorName: params.creatorName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'User',
        action: 'ADJUSTMENT_CREATED',
        targetType: 'adjustmentTransaction',
        targetId: docId,
        summary: `Recorded ${params.direction} adjustment #${chosenTxId} (৳${amount}) for ${params.customerName}`,
        createdAt: serverTimestamp(),
      });

      return { docId, transactionId: chosenTxId };
    });
  } catch (error) {
    throwIfPermissionError(error, OperationType.WRITE, path);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 6. Transaction Date Edits & Cancellations (Preserves createdAt & ID!)
// ---------------------------------------------------------------------------
export async function updateTransactionDate(params: {
  groupId: string;
  txType: 'milk_sale' | 'payment' | 'adjustment';
  docId: string;
  transactionId: string;
  oldDate: string;
  newDate: string;
  notes?: string;
  actorId: string;
  actorName: string;
}): Promise<void> {
  const colName =
    params.txType === 'milk_sale'
      ? 'milkTransactions'
      : params.txType === 'payment'
        ? 'paymentTransactions'
        : 'adjustmentTransactions';
  const txRef = doc(db, 'groups', params.groupId, colName, params.docId);
  const logId = newDocId('log');

  try {
    const batch = writeBatch(db);
    batch.update(txRef, {
      transactionDate: params.newDate,
      ...(params.notes !== undefined ? { notes: params.notes.trim().slice(0, SCHEMA_LIMITS.NOTES_MAX) } : {}),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', params.groupId, 'auditLogs', logId), {
      id: logId,
      groupId: params.groupId,
      actorId: params.actorId,
      actorName: params.actorName,
      action: 'TRANSACTION_DATE_EDITED',
      targetType: colName,
      targetId: params.docId,
      summary: `Edited date on #${params.transactionId} from ${params.oldDate} to ${params.newDate} (original createdAt preserved)`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    throwIfPermissionError(error, OperationType.UPDATE, `groups/${params.groupId}/${colName}/${params.docId}`);
    throw error;
  }
}

export async function cancelTransaction(params: {
  groupId: string;
  txType: 'milk_sale' | 'payment' | 'adjustment';
  docId: string;
  transactionId: string;
  reason?: string;
  actorId: string;
  actorName: string;
}): Promise<void> {
  const colName =
    params.txType === 'milk_sale'
      ? 'milkTransactions'
      : params.txType === 'payment'
        ? 'paymentTransactions'
        : 'adjustmentTransactions';
  const txRef = doc(db, 'groups', params.groupId, colName, params.docId);
  const logId = newDocId('log');
  const noteSuffix = params.reason ? `Cancelled: ${params.reason}` : 'Cancelled by authorized user';

  try {
    const batch = writeBatch(db);
    batch.update(txRef, {
      status: 'cancelled',
      notes: noteSuffix.slice(0, SCHEMA_LIMITS.NOTES_MAX),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'groups', params.groupId, 'auditLogs', logId), {
      id: logId,
      groupId: params.groupId,
      actorId: params.actorId,
      actorName: params.actorName,
      action: 'TRANSACTION_CANCELLED',
      targetType: colName,
      targetId: params.docId,
      summary: `Cancelled #${params.transactionId} (ID permanently retired and never reused). ${noteSuffix}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    throwIfPermissionError(error, OperationType.UPDATE, `groups/${params.groupId}/${colName}/${params.docId}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 7. Holiday Calendar Management
// ---------------------------------------------------------------------------
export async function saveHolidayEntry(params: {
  groupId: string;
  actorId: string;
  actorName: string;
  existingId?: string;
  date: string;
  title: string;
  category: 'government' | 'custom';
  notes?: string;
}): Promise<string> {
  const holidayId = params.existingId ?? newDocId('hol');
  const ref = doc(db, 'groups', params.groupId, 'holidayCalendar', holidayId);
  const logId = newDocId('log');
  const cleanTitle = params.title.trim().slice(0, SCHEMA_LIMITS.HOLIDAY_TITLE_MAX);
  const cleanNotes = (params.notes || '').trim().slice(0, 240);
  if (!cleanTitle) throw new Error('Holiday title is required.');

  try {
    const batch = writeBatch(db);
    if (params.existingId) {
      batch.update(ref, {
        date: params.date,
        title: cleanTitle,
        category: params.category,
        notes: cleanNotes,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        id: holidayId,
        groupId: params.groupId,
        date: params.date,
        title: cleanTitle,
        category: params.category,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        createdBy: params.actorId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'groups', params.groupId, 'auditLogs', logId), {
      id: logId,
      groupId: params.groupId,
      actorId: params.actorId,
      actorName: params.actorName,
      action: params.existingId ? 'HOLIDAY_UPDATED' : 'HOLIDAY_ADDED',
      targetType: 'holidayCalendar',
      targetId: holidayId,
      summary: `${params.existingId ? 'Updated' : 'Added'} holiday ${params.date}: ${cleanTitle}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return holidayId;
  } catch (error) {
    throwIfPermissionError(error, OperationType.WRITE, `groups/${params.groupId}/holidayCalendar/${holidayId}`);
    throw error;
  }
}

export async function deleteHolidayEntry(
  groupId: string,
  holidayId: string,
  actorId: string,
  actorName: string
): Promise<void> {
  const logId = newDocId('log');
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupId, 'holidayCalendar', holidayId));
    batch.set(doc(db, 'groups', groupId, 'auditLogs', logId), {
      id: logId,
      groupId,
      actorId,
      actorName,
      action: 'HOLIDAY_DELETED',
      targetType: 'holidayCalendar',
      targetId: holidayId,
      summary: `Removed custom holiday ${holidayId}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    throwIfPermissionError(error, OperationType.DELETE, `groups/${groupId}/holidayCalendar/${holidayId}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 8. Offline Queue Synchronization
// ---------------------------------------------------------------------------
export async function syncSingleOfflinePayload(
  item: OfflineQueuePayload
): Promise<{ docId: string; transactionId: string }> {
  if (item.kind === 'milk_sale') {
    return executeAtomicMilkSale({
      groupId: item.groupId,
      creatorId: item.creatorId,
      creatorName: item.creatorName,
      customerId: item.customerId,
      customerName: item.customerName,
      quantity: item.quantity,
      unit: item.unit,
      unitPrice: item.unitPrice,
      transactionDate: item.transactionDate,
      notes: item.notes,
      idempotencyKey: item.idempotencyKey,
      localCreatedAt: item.localCreatedAt,
    });
  }
  if (item.kind === 'payment') {
    return executeAtomicPayment({
      groupId: item.groupId,
      creatorId: item.creatorId,
      creatorName: item.creatorName,
      customerId: item.customerId,
      customerName: item.customerName,
      paymentMethod: item.paymentMethod,
      amount: item.amount,
      transactionDate: item.transactionDate,
      notes: item.notes,
      idempotencyKey: item.idempotencyKey,
      localCreatedAt: item.localCreatedAt,
    });
  }
  return executeAtomicAdjustment({
    groupId: item.groupId,
    creatorId: item.creatorId,
    creatorName: item.creatorName,
    customerId: item.customerId,
    customerName: item.customerName,
    direction: item.direction,
    amount: item.amount,
    transactionDate: item.transactionDate,
    notes: item.notes,
    idempotencyKey: item.idempotencyKey,
    localCreatedAt: item.localCreatedAt,
  });
}

// ---------------------------------------------------------------------------
// 9. One-time Global Data Loader across user's active groups
// ---------------------------------------------------------------------------
export async function loadGroupSnapshotOnce(groupId: string): Promise<{
  group: Group | null;
  customers: Customer[];
  milkTransactions: MilkTransaction[];
  paymentTransactions: PaymentTransaction[];
  adjustmentTransactions: AdjustmentTransaction[];
}> {
  try {
    const [grpSnap, custSnap, milkSnap, paySnap, adjSnap] = await Promise.all([
      getDoc(doc(db, 'groups', groupId)),
      getDocs(query(collection(db, 'groups', groupId, 'customers'), limit(500))),
      getDocs(query(collection(db, 'groups', groupId, 'milkTransactions'), orderBy('transactionDate', 'desc'), limit(500))),
      getDocs(query(collection(db, 'groups', groupId, 'paymentTransactions'), orderBy('transactionDate', 'desc'), limit(500))),
      getDocs(query(collection(db, 'groups', groupId, 'adjustmentTransactions'), orderBy('transactionDate', 'desc'), limit(200))),
    ]);

    return {
      group: grpSnap.exists() ? (grpSnap.data() as Group) : null,
      customers: custSnap.docs.map((d) => d.data() as Customer),
      milkTransactions: milkSnap.docs.map((d) => d.data() as MilkTransaction),
      paymentTransactions: paySnap.docs.map((d) => d.data() as PaymentTransaction),
      adjustmentTransactions: adjSnap.docs.map((d) => d.data() as AdjustmentTransaction),
    };
  } catch (error) {
    throwIfPermissionError(error, OperationType.LIST, `groups/${groupId}`);
    throw error;
  }
}

export async function loadPriceAndAuditLogs(groupId: string): Promise<{
  priceHistory: PriceHistoryEntry[];
  auditLogs: AuditLog[];
  holidays: HolidayEntry[];
}> {
  try {
    const [priceSnap, auditSnap, holidaySnap] = await Promise.all([
      getDocs(query(collection(db, 'groups', groupId, 'priceHistory'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'groups', groupId, 'auditLogs'), orderBy('createdAt', 'desc'), limit(200))),
      getDocs(query(collection(db, 'groups', groupId, 'holidayCalendar'), orderBy('date', 'asc'), limit(200))),
    ]);
    return {
      priceHistory: priceSnap.docs.map((d) => d.data() as PriceHistoryEntry),
      auditLogs: auditSnap.docs.map((d) => d.data() as AuditLog),
      holidays: holidaySnap.docs.map((d) => d.data() as HolidayEntry),
    };
  } catch (error) {
    throwIfPermissionError(error, OperationType.LIST, `groups/${groupId}`);
    throw error;
  }
}
