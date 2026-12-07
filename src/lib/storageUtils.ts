import {
  getActiveStorageProvider,
  type StorageBucketHealth,
  type StorageConnectionStatus,
  type StorageFolder,
  type StorageUploadRequest,
  type StorageUploadResult,
} from './storageProvider';

export type {
  StorageBucketHealth,
  StorageConnectionStatus,
  StorageFolder,
  StorageUploadRequest,
  StorageUploadResult,
};

export async function checkStorageConnectionDetailed(
  forceRefresh = true
): Promise<StorageBucketHealth> {
  return getActiveStorageProvider().checkStatus(forceRefresh);
}

export async function checkStorageBucketAvailability(
  _bucket?: string | null,
  forceRefresh = false
): Promise<StorageBucketHealth> {
  return getActiveStorageProvider().checkStatus(forceRefresh);
}

export function clearStorageHealthCache(): void {
  getActiveStorageProvider().clearCache();
}

export async function uploadMediaToActiveStorage(
  request: StorageUploadRequest
): Promise<StorageUploadResult> {
  return getActiveStorageProvider().uploadFile(request);
}

export async function deleteMediaFromActiveStorage(objectPath: string): Promise<void> {
  return getActiveStorageProvider().deleteObject(objectPath);
}

export function diagnoseStorageError(
  error: unknown,
  _bucket?: string | null,
  health?: StorageBucketHealth | null
): string {
  const errObj =
    error && typeof error === 'object'
      ? (error as { code?: unknown; message?: unknown })
      : null;
  const rawCode = typeof errObj?.code === 'string' ? errObj.code.toLowerCase() : '';
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : String(error || '');
  const lower = `${rawCode} ${rawMessage}`.toLowerCase();

  if (lower.includes('cancelled') || lower.includes('canceled')) {
    return 'Upload cancelled before completion.';
  }

  if (
    health?.status === 'not_activated' ||
    lower.includes('supabase_url') ||
    lower.includes('not configured') ||
    lower.includes('not activated') ||
    lower.includes('not provisioned') ||
    lower.includes('404')
  ) {
    return (
      health?.reason ||
      rawMessage ||
      'Supabase Storage is not configured or bucket is not activated on backend.'
    );
  }

  if (
    health?.status === 'permission_error' ||
    lower.includes('permission denied') ||
    lower.includes('forbidden') ||
    lower.includes('unauthorized') ||
    lower.includes('403')
  ) {
    return health?.reason || rawMessage || 'Permission denied for this storage upload.';
  }

  if (lower.includes('expired') || lower.includes('401') || lower.includes('sign in')) {
    return 'Google Sign-In authentication expired. Please sign in again and retry.';
  }

  if (lower.includes('network') || lower.includes('timed out') || lower.includes('failed to fetch')) {
    return rawMessage || 'Network error while uploading media. Check your connection and retry.';
  }

  return rawMessage || 'Media upload failed.';
}

// Legacy compatibility export for existing diagnostics/tests
export function diagnoseFirebaseStorageError(
  error: unknown,
  bucket?: string | null,
  bucketHealth?: StorageBucketHealth | null
): string {
  return diagnoseStorageError(error, bucket, bucketHealth);
}
