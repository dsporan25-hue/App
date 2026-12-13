/**
 * Cryptographically secure Random Transaction ID system and PIN hashing utilities.
 * Never uses sequential IDs, date-based IDs, or leading zeros.
 */

export interface DigitRange {
  minDigits: number;
  maxDigits: number;
}

/**
 * Default digit-length rules based on group membership order:
 * - Order 0 (Admin): 4 to 5 digits
 * - Order 1 (1st Member): 5 to 6 digits
 * - Order 2 (2nd Member): 6 to 7 digits
 * - Order 3 (3rd Member): 7 to 8 digits
 * - Order N: (4 + N) to (5 + N) digits (capped at 12 for safe precision)
 */
export function getDefaultDigitRange(memberOrder: number): DigitRange {
  const safeOrder = Math.max(0, Math.floor(memberOrder));
  const minDigits = Math.min(11, 4 + safeOrder);
  const maxDigits = Math.min(12, minDigits + 1);
  return { minDigits, maxDigits };
}

/**
 * Generates an unbiased random integer in [0, maxExclusive) using crypto.getRandomValues.
 */
function cryptoRandomInt(maxExclusive: number): number {
  if (maxExclusive <= 0) {
    throw new Error('maxExclusive must be positive');
  }
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Cryptographically secure random generator is required');
  }
  const range = 0x100000000; // 2^32
  const limit = range - (range % maxExclusive);
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    cryptoObj.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % maxExclusive;
}

/**
 * Generates a cryptographically random numeric Transaction ID within [minDigits, maxDigits].
 * - First digit is strictly 1-9 (never 0).
 * - Remaining digits are 0-9.
 */
export function generateRandomTxId(minDigits: number, maxDigits: number): string {
  if (!Number.isInteger(minDigits) || !Number.isInteger(maxDigits) || minDigits < 4 || maxDigits > 12 || minDigits > maxDigits) {
    throw new Error(`Invalid digit range: ${minDigits}-${maxDigits}`);
  }

  // Weight length selection proportionally or uniformly across allowed lengths
  const span = maxDigits - minDigits + 1;
  const chosenLength = minDigits + cryptoRandomInt(span);

  let result = String(1 + cryptoRandomInt(9)); // First digit strictly 1..9
  for (let i = 1; i < chosenLength; i++) {
    result += String(cryptoRandomInt(10));
  }
  return result;
}

/**
 * Computes total unique numeric Transaction ID capacity for a given digit range.
 * For d digits without leading zeros: 9 * 10^(d-1).
 */
export function calculateIdCapacity(minDigits: number, maxDigits: number): number {
  if (minDigits < 1 || maxDigits < minDigits || maxDigits > 12) return 0;
  let total = 0;
  for (let d = minDigits; d <= maxDigits; d++) {
    total += 9 * Math.pow(10, d - 1);
  }
  return total;
}

/**
 * Validates that a Transaction ID matches strict numeric & non-zero-leading rules.
 */
export function isValidTransactionId(txId: string, minDigits = 4, maxDigits = 12): boolean {
  if (typeof txId !== 'string') return false;
  if (txId.length < minDigits || txId.length > maxDigits) return false;
  return /^[1-9][0-9]{3,11}$/.test(txId);
}

/**
 * Allocates a unique Transaction ID against an existing set (used both in tests and as collision checker).
 */
export function allocateUniqueTxIdWithCheck(
  minDigits: number,
  maxDigits: number,
  existsCheck: (candidate: string) => boolean,
  maxAttempts = 50
): string {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = generateRandomTxId(minDigits, maxDigits);
    if (!existsCheck(candidate)) {
      return candidate;
    }
  }
  throw new Error('Unable to allocate a unique Transaction ID after maximum attempts. Expand member digit range.');
}

/**
 * Computes SHA-256 hex digest of a normalized group PIN.
 * Normalized uppercase alphanumeric trimming avoids whitespace typos.
 */
export async function hashPin(rawPin: string): Promise<string> {
  const normalized = rawPin.trim().toUpperCase();
  if (!normalized) {
    throw new Error('PIN cannot be empty');
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(`milk-khata-pin-v1:${normalized}`);

  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  // Fallback for Node Vitest environments without subtle on globalThis.crypto
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Generates a random 6-digit numeric or 8-char alphanumeric joining PIN.
 */
export function generateRandomJoinPin(length = 6): string {
  let pin = String(1 + cryptoRandomInt(9));
  for (let i = 1; i < length; i++) {
    pin += String(cryptoRandomInt(10));
  }
  return pin;
}
