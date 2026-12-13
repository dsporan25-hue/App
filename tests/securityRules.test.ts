import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf8'));

describe('Firestore Security Rules & Blueprint Schema Enforcement', () => {
  it('enforces global default-deny safety net and verified authentication', () => {
    expect(rules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
    expect(rules).toContain("request.auth.token.email_verified == true");
    // No wildcards granting blanket access
    expect(rules).not.toContain('allow read, write: if true');
    expect(rules).not.toContain('allow write: if request.auth != null');
  });

  it('prevents PIN harvesting (forbids list on pinDirectory) and validates expiry & usage limits on join', () => {
    expect(rules).toMatch(/match \/pinDirectory\/\{pinHash\}[\s\S]*allow list: if false;/);
    expect(rules).toContain('existing().active == true');
    expect(rules).toContain('request.time < existing().expiresAt');
    expect(rules).toContain('existing().usedCount < existing().maxUses');
    // Joining members always get least-privilege defaults (no admin elevation via self-join)
    expect(rules).toContain("incoming().role == 'member'");
    expect(rules).toContain('incoming().permissions.canCancelTransactions == false');
  });

  it('isolates PII private user info and enforces strict collection isolation per group', () => {
    expect(rules).toMatch(/match \/users\/\{userId\}[\s\S]*allow list: if false;/);
    expect(rules).toMatch(/match \/private\/info[\s\S]*allow get: if isValidId\(userId\) && \(isOwner\(userId\) \|\| isBootstrappedAdmin\(\)\);/);
    expect(rules).toMatch(/match \/groups\/\{groupId\}[\s\S]*allow get: if isValidId\(groupId\) && isActiveMember\(groupId\);\s*allow list: if false;/);
  });

  it('enforces write-once Transaction ID registry, digit bounds, and immutable historical amounts/timestamps', () => {
    expect(rules).toMatch(/match \/transactionIdRegistry\/\{txId\}[\s\S]*allow update, delete: if false;/);
    expect(rules).toContain('txId.size() >= memberData(groupId).minDigits');
    expect(rules).toContain('txId.size() <= memberData(groupId).maxDigits');
    expect(rules).toContain("txId.matches('^[1-9][0-9]{3,11}$')");

    // Immutable creation timestamp, quantity, unitPrice, and amount on updates
    expect(rules).toContain('incoming().createdAt == existing().createdAt');
    expect(rules).toContain('incoming().localCreatedAt == existing().localCreatedAt');
    expect(rules).toContain('incoming().unitPrice == existing().unitPrice');
    expect(rules).toContain('incoming().amount == existing().amount');
  });

  it('enforces granular member RBAC permissions on milk sales, payments, customers, date edits, and cancellations', () => {
    expect(rules).toContain("hasGroupPermission(groupId, 'canManageCustomers')");
    expect(rules).toContain("hasGroupPermission(groupId, 'canAddMilk')");
    expect(rules).toContain("hasGroupPermission(groupId, 'canRecordPayment')");
    expect(rules).toContain("hasGroupPermission(groupId, 'canEditDates')");
    expect(rules).toContain("hasGroupPermission(groupId, 'canCancelTransactions')");
  });

  it('keeps firebase-blueprint.json synchronized with every core Firestore entity', () => {
    const entityKeys = Object.keys(blueprint.entities || {});
    for (const expected of [
      'UserPublic',
      'UserPrivate',
      'UserGroupMembership',
      'Group',
      'GroupMember',
      'PinDirectoryEntry',
      'AdminPinMeta',
      'Customer',
      'MilkTransaction',
      'PaymentTransaction',
      'AdjustmentTransaction',
      'TransactionIdRegistry',
      'PriceHistoryEntry',
      'HolidayEntry',
      'AuditLog',
      'IdempotencyRecord',
    ]) {
      expect(entityKeys).toContain(expected);
    }
  });
});
