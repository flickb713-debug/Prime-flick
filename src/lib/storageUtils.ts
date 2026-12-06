import { getMetadata, ref as storageRef } from 'firebase/storage';
import { auth, firebaseConfig, storage } from './firebase';

export type StorageConnectionStatus =
  | 'connected'
  | 'not_activated'
  | 'permission_error'
  | 'network_error';

export interface StorageBucketHealth {
  available: boolean;
  status: StorageConnectionStatus;
  bucket: string;
  statusCode: number | null;
  reason: string | null;
  checkedAt: number;
}

const BUCKET_PROBE_CACHE_TTL_MS = 45_000;
const bucketProbeCache = new Map<string, StorageBucketHealth>();

export function extractFirebaseStorageErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code || '').toLowerCase();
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
      status: 'not_activated',
      bucket: '',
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
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const resp = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(cleanBucket)}/o?maxResults=1`,
      { method: 'GET', signal: controller.signal }
    );

    if (resp.status === 404) {
      const health: StorageBucketHealth = {
        available: false,
        status: 'not_activated',
        bucket: cleanBucket,
        statusCode: 404,
        reason: `Firebase Storage bucket "${cleanBucket}" is not provisioned or Storage is not activated in Firebase Console (HTTP 404).`,
        checkedAt: Date.now(),
      };
      bucketProbeCache.set(cleanBucket, health);
      return health;
    }

    // Bucket exists! If user is signed in and Storage SDK is initialized, run a real authenticated SDK probe
    const currentUser = auth?.currentUser ?? null;
    if (storage && currentUser && currentUser.emailVerified) {
      try {
        await getMetadata(storageRef(storage, `avatars/${currentUser.uid}/_health_probe.png`));
        const health: StorageBucketHealth = {
          available: true,
          status: 'connected',
          bucket: cleanBucket,
          statusCode: 200,
          reason: null,
          checkedAt: Date.now(),
        };
        bucketProbeCache.set(cleanBucket, health);
        return health;
      } catch (sdkErr) {
        const code = extractFirebaseStorageErrorCode(sdkErr);
        if (code === 'storage/object-not-found') {
          // Object-not-found after auth proves bucket is live AND Firebase Storage read rules/token work
          const health: StorageBucketHealth = {
            available: true,
            status: 'connected',
            bucket: cleanBucket,
            statusCode: resp.status,
            reason: null,
            checkedAt: Date.now(),
          };
          bucketProbeCache.set(cleanBucket, health);
          return health;
        }
        if (code === 'storage/bucket-not-found' || code === 'storage/project-not-found') {
          const health: StorageBucketHealth = {
            available: false,
            status: 'not_activated',
            bucket: cleanBucket,
            statusCode: 404,
            reason: `Firebase Storage bucket "${cleanBucket}" is not provisioned or Storage is not activated in Firebase Console (HTTP 404).`,
            checkedAt: Date.now(),
          };
          bucketProbeCache.set(cleanBucket, health);
          return health;
        }
        if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
          const health: StorageBucketHealth = {
            available: false,
            status: 'permission_error',
            bucket: cleanBucket,
            statusCode: 403,
            reason: `Firebase Storage permission denied (${code}) on bucket "${cleanBucket}". Deploy storage.rules and verify Google authentication.`,
            checkedAt: Date.now(),
          };
          bucketProbeCache.set(cleanBucket, health);
          return health;
        }
      }
    }

    // Unauthenticated or unverified session, but bucket responded non-404
    const health: StorageBucketHealth = {
      available: resp.status === 200 || resp.status === 401 || resp.status === 403,
      status: resp.status === 403 && Boolean(currentUser) ? 'permission_error' : 'connected',
      bucket: cleanBucket,
      statusCode: resp.status,
      reason:
        resp.status === 403 && Boolean(currentUser)
          ? `Firebase Storage returned HTTP ${resp.status}. Sign in with a verified Google account or deploy storage.rules.`
          : null,
      checkedAt: Date.now(),
    };
    bucketProbeCache.set(cleanBucket, health);
    return health;
  } catch (err) {
    return {
      available: false,
      status: 'network_error',
      bucket: cleanBucket,
      statusCode: null,
      reason:
        err instanceof Error && err.name === 'AbortError'
          ? `Firebase Storage endpoint timed out reaching bucket "${cleanBucket}". Check your internet connection.`
          : `Network error reaching Firebase Storage bucket "${cleanBucket}": ${err instanceof Error ? err.message : 'network error'}.`,
      checkedAt: Date.now(),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkStorageConnectionDetailed(
  forceRefresh = true
): Promise<StorageBucketHealth> {
  return checkStorageBucketAvailability(firebaseConfig.storageBucket, forceRefresh);
}

export function clearStorageHealthCache(): void {
  bucketProbeCache.clear();
}

export function diagnoseFirebaseStorageError(
  error: unknown,
  bucket?: string | null,
  bucketHealth?: StorageBucketHealth | null
): string {
  const code = extractFirebaseStorageErrorCode(error);
  const rawMessage = error instanceof Error ? error.message : String(error || '');
  const cleanBucket = (bucket || '').trim() || 'prime-flick-47b80.firebasestorage.app';

  if (
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    rawMessage.includes('HTTP 404')
  ) {
    return `Firebase Storage bucket "${cleanBucket}" is not provisioned or Storage is not activated in Firebase Console (HTTP 404). Open Firebase Console -> Build -> Storage -> Get Started to activate it, then deploy storage.rules.`;
  }

  if (code === 'storage/unauthorized') {
    return `Firebase Storage permission denied (${code}) for bucket "${cleanBucket}". Ensure your Google email is verified and storage.rules are deployed for this bucket.`;
  }

  if (code === 'storage/unauthenticated') {
    return 'Google Sign-In authentication expired before uploading to Firebase Storage (storage/unauthenticated). Sign in again and retry.';
  }

  if (code === 'storage/quota-exceeded') {
    return `Firebase Storage quota exceeded on bucket "${cleanBucket}" (storage/quota-exceeded). Upgrade Firebase Storage plan or clear unused files.`;
  }

  if (
    code === 'storage/retry-limit-exceeded' ||
    rawMessage.toLowerCase().includes('network') ||
    rawMessage.toLowerCase().includes('failed to fetch')
  ) {
    return `Network error while uploading to Firebase Storage bucket "${cleanBucket}". Check your internet connection and retry.`;
  }

  if (code === 'storage/canceled') {
    return 'Firebase Storage upload was cancelled before completion (storage/canceled).';
  }

  if (code === 'storage/unknown' || rawMessage.includes('storage/unknown')) {
    if (bucketHealth && !bucketHealth.available && bucketHealth.statusCode === 404) {
      return `Firebase Storage bucket "${cleanBucket}" is not provisioned or Storage is not activated in Firebase Console (HTTP 404). Open Firebase Console -> Build -> Storage -> Get Started to enable it.`;
    }
    return `Firebase Storage upload failed on bucket "${cleanBucket}" (storage/unknown). Verify Firebase Storage is activated in Firebase Console and storage.rules are deployed.`;
  }

  return rawMessage || `Firebase Storage upload failed on bucket "${cleanBucket}".`;
}
