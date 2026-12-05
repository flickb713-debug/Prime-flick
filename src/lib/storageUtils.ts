export interface StorageBucketHealth {
  available: boolean;
  statusCode: number | null;
  reason: string | null;
  checkedAt: number;
}

const BUCKET_PROBE_CACHE_TTL_MS = 60_000;
const bucketProbeCache = new Map<string, StorageBucketHealth>();

export function extractFirebaseStorageErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code || '');
  }
  const msg = error instanceof Error ? error.message : String(error || '');
  const match = msg.match(/\((storage\/[a-z0-9-]+)\)/i);
  return match ? match[1].toLowerCase() : '';
}

export async function checkStorageBucketAvailability(
  bucket: string | undefined | null,
  forceRefresh = false
): Promise<StorageBucketHealth> {
  const cleanBucket = (bucket || '').trim();
  if (!cleanBucket) {
    return {
      available: false,
      statusCode: null,
      reason: 'Firebase Storage bucket is not configured in firebase-applet-config.json.',
      checkedAt: Date.now(),
    };
  }

  const cached = bucketProbeCache.get(cleanBucket);
  if (!forceRefresh && cached && Date.now() - cached.checkedAt < BUCKET_PROBE_CACHE_TTL_MS) {
    return cached;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const resp = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(cleanBucket)}/o?maxResults=1`,
      { method: 'GET', signal: controller.signal }
    );

    let health: StorageBucketHealth;
    if (resp.status === 404) {
      health = {
        available: false,
        statusCode: 404,
        reason: `Firebase Storage bucket "${cleanBucket}" is not provisioned or Storage is not activated in Firebase Console (HTTP 404).`,
        checkedAt: Date.now(),
      };
    } else {
      // 200 (public list) or 401/403 (bucket exists, auth rules enforced) both mean Storage bucket is live
      health = {
        available: true,
        statusCode: resp.status,
        reason: null,
        checkedAt: Date.now(),
      };
    }
    bucketProbeCache.set(cleanBucket, health);
    return health;
  } catch (err) {
    return {
      available: false,
      statusCode: null,
      reason:
        err instanceof Error && err.name === 'AbortError'
          ? `Firebase Storage endpoint timed out reaching bucket "${cleanBucket}".`
          : `Unable to reach Firebase Storage bucket "${cleanBucket}": ${err instanceof Error ? err.message : 'network error'}.`,
      checkedAt: Date.now(),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function diagnoseFirebaseStorageError(
  error: unknown,
  bucket?: string | null,
  bucketHealth?: StorageBucketHealth | null
): string {
  const code = extractFirebaseStorageErrorCode(error);
  const rawMessage = error instanceof Error ? error.message : String(error || '');
  const cleanBucket = (bucket || '').trim() || 'configured bucket';

  if (code === 'storage/bucket-not-found' || code === 'storage/project-not-found') {
    return `Firebase Storage bucket "${cleanBucket}" was not found (${code}). Enable Storage in Firebase Console or verify storageBucket config.`;
  }

  if (code === 'storage/unauthorized') {
    return `Firebase Storage permission denied (${code}) for bucket "${cleanBucket}". Verify you are signed in with a verified Google account and Storage security rules allow this upload.`;
  }

  if (code === 'storage/unauthenticated') {
    return 'Google Sign-In authentication expired before uploading to Firebase Storage (storage/unauthenticated). Please sign in again.';
  }

  if (code === 'storage/quota-exceeded') {
    return `Firebase Storage quota exceeded on bucket "${cleanBucket}" (storage/quota-exceeded).`;
  }

  if (code === 'storage/retry-limit-exceeded') {
    return `Firebase Storage upload timed out after repeated retries on "${cleanBucket}" (storage/retry-limit-exceeded). Check network connectivity and CORS rules.`;
  }

  if (code === 'storage/canceled') {
    return 'Firebase Storage upload was cancelled before completion (storage/canceled).';
  }

  if (code === 'storage/unknown' || rawMessage.includes('storage/unknown')) {
    if (bucketHealth && !bucketHealth.available && bucketHealth.statusCode === 404) {
      return `Firebase Storage bucket "${cleanBucket}" does not exist or is not activated in Firebase Console (HTTP 404 / storage/unknown).`;
    }
    return `Firebase Storage upload failed on bucket "${cleanBucket}" (storage/unknown). Check Storage bucket provisioning, CORS settings, and storage.rules permissions.`;
  }

  return rawMessage || `Firebase Storage upload failed on bucket "${cleanBucket}".`;
}
