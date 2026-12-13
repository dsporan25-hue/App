# Milk Khata Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Group Data Isolation**: No user can read, list, create, or update customers, milk sales, payments, adjustments, price history, holidays, or audit logs for a group unless `groups/{groupId}/members/{request.auth.uid}` exists with `status == 'active'`.
2. **PII Isolation**: User email and phone number reside in `/users/{userId}/private/info` and are strictly readable/writable only by `request.auth.uid == userId`.
3. **PIN Security**: Joining PINs are stored keyed by `SHA-256` hash in `/pinDirectory/{pinHash}`. `list` is permanently denied (`allow list: if false`). Joining via PIN requires `active == true`, `request.time < expiresAt`, `usedCount < maxUses`, and atomic increment of `usedCount` by `1`, while forcing `role == 'member'` and computed `minDigits`/`maxDigits`.
4. **Random Transaction ID Integrity**:
   - Every transaction ID must match `^[1-9][0-9]{3,11}$` (no leading zero, numeric).
   - Digit length must satisfy the creator's assigned `minDigits` and `maxDigits` in `groups/{groupId}/members/{uid}`.
   - Registry entries in `transactionIdRegistry/{txId}` are write-once (`allow update, delete: if false`) and atomically coupled via `existsAfter` to the transaction document.
5. **Immutable Financial History**:
   - `createdAt`, `transactionId`, `creatorId`, `unitPrice`, `quantity`, `amount` cannot be mutated after creation.
   - Financial documents can never be deleted (`allow delete: if false`); cancellation transitions `status` from `'valid'` to `'cancelled'` and locks the document from further updates.
6. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unverified Email Spoof**: Write to `/users/u1` with `request.auth.token.email_verified == false`.
2. **PII Cross-User Read**: User `u2` calls `get(/users/u1/private/info)`.
3. **PIN Enumeration**: User `u2` calls `list(/pinDirectory)` to scrape active PINs.
4. **Expired PIN Join**: User `u2` creates `/groups/g1/members/u2` referencing an expired `pinHash`.
5. **Admin Self-Escalation on Join**: User `u2` creates `/groups/g1/members/u2` with `role: 'admin'`.
6. **Shadow Ghost Field**: Create a customer with extra ghost field `isVerified: true` not in allowed schema keys.
7. **Leading-Zero Transaction ID**: Create `milkTransactions/m1` with `transactionId: "01234"`.
8. **Out-of-Range Digit Length**: Member 1 (`minDigits: 5, maxDigits: 6`) tries to register a 4-digit `transactionId: "5837"`.
9. **Transaction ID Reuse / Deletion**: Admin or member tries to `delete` or `update` `groups/g1/transactionIdRegistry/5837`.
10. **Retroactive Price/Amount Tampering**: Member tries to update `unitPrice` or `amount` on an existing `milkTransactions` document.
11. **Terminal State Bypass**: Member tries to revert a `'cancelled'` transaction back to `'valid'`.
12. **Client Timestamp Forgery**: Create transaction with client-supplied past `createdAt` instead of `request.time`.
