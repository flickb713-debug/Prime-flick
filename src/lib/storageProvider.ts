import { buildApiUrl, ensureBackendAvailable, getApiBaseUrl } from './apiConfig';
import { auth } from './firebase';

export type StorageProviderId = 'supabase' | 'firebase';

export type StorageFolder =
  | 'avatars'
  | 'banners'
  | 'chat-media'
  | 'report-evidence'
  | 'feedback-media'
  | 'verification-screenshots'
  | 'site-assets';

export type StorageConnectionStatus =
  | 'connected'
  | 'not_activated'
  | 'permission_error'
  | 'network_error';

export interface StorageBucketHealth {
  provider: StorageProviderId;
  configured?: boolean;
  available: boolean;
  status: StorageConnectionStatus;
  bucket: string;
  statusCode: number | null;
  reason: string | null;
  hasSupabaseUrl?: boolean;
  hasServiceRoleKey?: boolean;
  checkedAt: number;
}

export interface StorageUploadRequest {
  file: Blob;
  fileName: string;
  mimeType: string;
  folder: StorageFolder;
  contextId: string;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
  dedupeKey?: string;
  timeoutMs?: number;
}

export interface StorageUploadResult {
  provider: StorageProviderId;
  bucket: string;
  path: string;
  url: string;
  kind: 'image' | 'video';
  mimeType: string;
  safeFileName: string;
  byteSize: number;
}

export interface StorageProvider {
  readonly id: StorageProviderId;
  checkStatus(forceRefresh?: boolean): Promise<StorageBucketHealth>;
  uploadFile(request: StorageUploadRequest): Promise<StorageUploadResult>;
  deleteObject(objectPath: string): Promise<void>;
  clearCache(): void;
}

const STATUS_CACHE_TTL_MS = 30_000;
let cachedStatus: StorageBucketHealth | null = null;
const inFlightUploadFingerprints = new Set<string>();

function buildUploadFingerprint(uid: string, req: StorageUploadRequest): string {
  const key = req.dedupeKey || `${req.fileName}:${req.file.size}:${req.mimeType}`;
  return `${uid}:${req.folder}:${key}`;
}

export class SupabaseBackendStorageProvider implements StorageProvider {
  readonly id: StorageProviderId = 'supabase';

  clearCache(): void {
    cachedStatus = null;
  }

  async checkStatus(forceRefresh = false): Promise<StorageBucketHealth> {
    if (!forceRefresh && cachedStatus && Date.now() - cachedStatus.checkedAt < STATUS_CACHE_TTL_MS) {
      return cachedStatus;
    }

    const apiBase = getApiBaseUrl();
    if (!apiBase && typeof window !== 'undefined' && window.location.protocol === 'capacitor:') {
      return {
        provider: 'supabase',
        configured: false,
        available: false,
        status: 'network_error',
        bucket: 'prime-flick-media',
        statusCode: null,
        reason: 'Backend API base URL is not configured for Android runtime.',
        checkedAt: Date.now(),
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const resp = await fetch(buildApiUrl('/api/storage/status'), {
        method: 'GET',
        signal: controller.signal,
      });

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          provider: 'supabase',
          configured: false,
          available: false,
          status: 'network_error',
          bucket: 'prime-flick-media',
          statusCode: resp.status,
          reason: `Storage status endpoint returned HTTP ${resp.status} without JSON. Deploy latest EthioDeploy backend.`,
          checkedAt: Date.now(),
        };
      }

      const data = (await resp.json()) as Partial<StorageBucketHealth>;
      const health: StorageBucketHealth = {
        provider: 'supabase',
        configured: Boolean(data.configured),
        available: Boolean(data.available),
        status: data.status || (resp.ok ? 'not_activated' : 'network_error'),
        bucket: data.bucket || 'prime-flick-media',
        statusCode: typeof data.statusCode === 'number' ? data.statusCode : resp.status,
        reason: data.reason ?? null,
        hasSupabaseUrl: Boolean(data.hasSupabaseUrl),
        hasServiceRoleKey: Boolean(data.hasServiceRoleKey),
        checkedAt: Date.now(),
      };
      cachedStatus = health;
      return health;
    } catch (err) {
      return {
        provider: 'supabase',
        configured: false,
        available: false,
        status: 'network_error',
        bucket: 'prime-flick-media',
        statusCode: null,
        reason:
          err instanceof Error && err.name === 'AbortError'
            ? 'Supabase Storage health check timed out contacting backend.'
            : `Network error checking storage status: ${err instanceof Error ? err.message : 'network error'}.`,
        checkedAt: Date.now(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async uploadFile(request: StorageUploadRequest): Promise<StorageUploadResult> {
    const user = auth?.currentUser ?? null;
    if (!user || !user.emailVerified) {
      throw new Error('Sign in with a verified Google account before uploading files.');
    }
    if (request.signal?.aborted) {
      throw new Error('Upload cancelled by user.');
    }

    ensureBackendAvailable('Supabase media upload');

    const fingerprint = buildUploadFingerprint(user.uid, request);
    if (inFlightUploadFingerprints.has(fingerprint)) {
      throw new Error('An identical upload is already in progress. Please wait.');
    }

    inFlightUploadFingerprints.add(fingerprint);
    try {
      const idToken = await user.getIdToken();
      const timeoutMs = request.timeoutMs ?? 45_000;
      const uploadUrl = buildApiUrl('/api/storage/upload');

      return await new Promise<StorageUploadResult>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        let settled = false;

        const cleanup = () => {
          clearTimeout(timer);
          if (request.signal) {
            request.signal.removeEventListener('abort', handleAbort);
          }
        };

        const handleAbort = () => {
          if (settled) return;
          settled = true;
          try {
            xhr.abort();
          } catch {
            // ignore abort errors
          }
          cleanup();
          reject(new Error('Upload cancelled by user.'));
        };

        if (request.signal) {
          request.signal.addEventListener('abort', handleAbort, { once: true });
        }

        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try {
            xhr.abort();
          } catch {
            // ignore timeout abort error
          }
          cleanup();
          reject(
            new Error(
              `Upload timed out after ${Math.round(timeoutMs / 1000)}s. Check your network connection and retry.`
            )
          );
        }, timeoutMs);

        xhr.open('POST', uploadUrl, true);
        xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
        xhr.setRequestHeader('Content-Type', request.mimeType || 'application/octet-stream');
        xhr.setRequestHeader('X-PF-Folder', request.folder);
        xhr.setRequestHeader('X-PF-File-Name', encodeURIComponent(request.fileName));
        xhr.setRequestHeader('X-PF-Mime-Type', request.mimeType || 'application/octet-stream');
        xhr.setRequestHeader('X-PF-Context-Id', request.contextId || 'media');

        xhr.upload.onprogress = (evt) => {
          if (request.onProgress && evt.lengthComputable && evt.total > 0) {
            const pct = Math.min(95, Math.max(1, Math.round((evt.loaded / evt.total) * 95)));
            request.onProgress(pct);
          }
        };

        xhr.onerror = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(
            new Error(
              'Network error while uploading file to PRIME FLICK backend. Check your internet connection and retry.'
            )
          );
        };

        xhr.onabort = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('Upload cancelled by user.'));
        };

        xhr.onload = () => {
          if (settled) return;
          settled = true;
          cleanup();

          let parsed: Partial<StorageUploadResult> & {
            success?: boolean;
            error?: string;
            code?: string;
          } = {};
          try {
            parsed = JSON.parse(xhr.responseText || '{}');
          } catch {
            parsed = {};
          }

          if (xhr.status >= 200 && xhr.status < 300 && parsed.success && parsed.url && parsed.path) {
            request.onProgress?.(100);
            resolve({
              provider: 'supabase',
              bucket: parsed.bucket || 'prime-flick-media',
              path: parsed.path,
              url: parsed.url,
              kind: parsed.kind || (request.mimeType.startsWith('video/') ? 'video' : 'image'),
              mimeType: parsed.mimeType || request.mimeType,
              safeFileName: parsed.safeFileName || request.fileName,
              byteSize: parsed.byteSize ?? request.file.size,
            });
            return;
          }

          const message =
            parsed.error ||
            (xhr.status === 401
              ? 'Google authentication expired. Sign in again and retry.'
              : xhr.status === 403
                ? 'Permission denied for this upload.'
                : xhr.status === 413
                  ? 'Uploaded file exceeds the allowed size limit.'
                  : xhr.status === 503
                    ? 'Supabase Storage is not configured on backend yet (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing).'
                    : `Storage upload failed (HTTP ${xhr.status}).`);
          reject(new Error(message));
        };

        xhr.send(request.file);
      });
    } finally {
      inFlightUploadFingerprints.delete(fingerprint);
    }
  }

  async deleteObject(objectPath: string): Promise<void> {
    const user = auth?.currentUser ?? null;
    if (!user || !user.emailVerified) {
      throw new Error('Verified Google Sign-In required to delete uploaded files.');
    }
    ensureBackendAvailable('Storage delete');
    const idToken = await user.getIdToken();
    const resp = await fetch(
      `${buildApiUrl('/api/storage/object')}?path=${encodeURIComponent(objectPath)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      }
    );
    if (!resp.ok) {
      const body = await resp.json().catch(() => ({ error: 'Delete failed.' }));
      throw new Error((body as { error?: string }).error || `Delete failed (HTTP ${resp.status}).`);
    }
  }
}

const activeProvider: StorageProvider = new SupabaseBackendStorageProvider();

export function getActiveStorageProvider(): StorageProvider {
  return activeProvider;
}
