import {
  setDoc,
  updateDoc,
  type DocumentData,
  type DocumentReference,
  type SetOptions,
  type UpdateData,
  type WithFieldValue,
  type WriteBatch,
} from 'firebase/firestore';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (value instanceof Date) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively strips `undefined` properties and `undefined` array items
 * from objects before sending them to Firestore.
 * Preserves `null`, `false`, `0`, `""`, `Date`, `Timestamp`, and Firestore `FieldValue` sentinels.
 * Also converts non-finite numbers (`NaN`, `Infinity`) to `null`.
 */
export function cleanUndefined<T>(value: T): T {
  if (value === undefined) {
    return undefined as T;
  }
  if (value === null) {
    return value;
  }
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : null) as unknown as T;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value;
  }
  if (Array.isArray(value)) {
    const cleanedArr: unknown[] = [];
    for (const item of value) {
      if (item === undefined) continue;
      const cleanedItem = cleanUndefined(item);
      if (cleanedItem !== undefined) {
        cleanedArr.push(cleanedItem);
      }
    }
    return cleanedArr as unknown as T;
  }
  if (!isPlainObject(value)) {
    // Firestore Timestamp, serverTimestamp(), increment(), deleteField(), etc.
    return value;
  }

  const out: Record<string, unknown> = {};
  for (const [key, rawVal] of Object.entries(value)) {
    if (rawVal === undefined) continue;
    const cleanedVal = cleanUndefined(rawVal);
    if (cleanedVal !== undefined) {
      out[key] = cleanedVal;
    }
  }
  return out as T;
}

export async function safeSetDoc<T extends DocumentData>(
  ref: DocumentReference<T>,
  data: WithFieldValue<T> | Partial<T>,
  options?: SetOptions
): Promise<void> {
  const cleaned = cleanUndefined(data) as WithFieldValue<T>;
  if (options) {
    await setDoc(ref, cleaned, options);
  } else {
    await setDoc(ref, cleaned as WithFieldValue<T>);
  }
}

export async function safeUpdateDoc<T extends DocumentData>(
  ref: DocumentReference<T>,
  data: UpdateData<T> | Record<string, unknown>
): Promise<void> {
  const cleaned = cleanUndefined(data) as UpdateData<T>;
  await updateDoc(ref, cleaned);
}

export function cleanBatchSet<T extends DocumentData>(
  batch: WriteBatch,
  ref: DocumentReference<T>,
  data: WithFieldValue<T> | Partial<T>,
  options?: SetOptions
): void {
  const cleaned = cleanUndefined(data) as WithFieldValue<T>;
  if (options) {
    batch.set(ref, cleaned, options);
  } else {
    batch.set(ref, cleaned as WithFieldValue<T>);
  }
}

export function cleanBatchUpdate<T extends DocumentData>(
  batch: WriteBatch,
  ref: DocumentReference<T>,
  data: UpdateData<T> | Record<string, unknown>
): void {
  const cleaned = cleanUndefined(data) as UpdateData<T>;
  batch.update(ref, cleaned);
}

/**
 * Extracts a clean, user-friendly Firebase error message even when
 * `handleFirestoreError` serialized `{ error, operationType, path }`.
 */
export function formatFirestoreErrorMessage(
  err: unknown,
  fallback = 'Firebase operation failed. Please check your connection and permissions.'
): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return fallback;

  if (raw.startsWith('{') && raw.includes('"error"')) {
    try {
      const parsed = JSON.parse(raw) as {
        error?: string;
        operationType?: string;
        path?: string | null;
      };
      if (parsed.error) {
        const ctx = parsed.path ? ` (${parsed.operationType || 'write'} ${parsed.path})` : '';
        return `${parsed.error}${ctx}`;
      }
    } catch {
      // fall through
    }
  }
  return raw;
}
