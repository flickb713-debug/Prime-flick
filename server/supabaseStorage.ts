import crypto from 'node:crypto';
import { getFirestoreDoc } from './firestoreRest.ts';
import { verifyCallerPermission } from './moderationAi.ts';

export type StorageFolder =
  | 'avatars'
  | 'banners'
  | 'chat-media'
  | 'report-evidence'
  | 'feedback-media'
  | 'verification-screenshots'
  | 'site-assets';

export type StorageHealthStatus =
  | 'connected'
  | 'not_activated'
  | 'permission_error'
  | 'network_error';

export interface SupabaseStorageStatusReport {
  provider: 'supabase';
  configured: boolean;
  available: boolean;
  status: StorageHealthStatus;
  bucket: string;
  statusCode: number | null;
  reason: string | null;
  hasSupabaseUrl: boolean;
  hasServiceRoleKey: boolean;
  checkedAt: number;
}

export class StorageBackendError extends Error {
  statusCode: number;
  code: string;
  constructor(message: string, statusCode = 400, code = 'STORAGE_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const OWNER_EMAIL = 'flickblaze7@gmail.com';
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

const IMAGE_EXT_MAP: Record<string, string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

const VIDEO_EXT_MAP: Record<string, string[]> = {
  'video/mp4': ['.mp4', '.m4v'],
  'video/webm': ['.webm'],
  'video/quicktime': ['.mov', '.qt'],
};

const FOLDER_RULES: Record<
  StorageFolder,
  { allowVideo: boolean; maxImageBytes: number; maxVideoBytes: number; requireManageWebsite?: boolean }
> = {
  avatars: { allowVideo: false, maxImageBytes: 5 * 1024 * 1024, maxVideoBytes: 0 },
  banners: { allowVideo: false, maxImageBytes: 5 * 1024 * 1024, maxVideoBytes: 0 },
  'verification-screenshots': { allowVideo: false, maxImageBytes: 8 * 1024 * 1024, maxVideoBytes: 0 },
  'site-assets': {
    allowVideo: false,
    maxImageBytes: 8 * 1024 * 1024,
    maxVideoBytes: 0,
    requireManageWebsite: true,
  },
  'report-evidence': {
    allowVideo: true,
    maxImageBytes: 4 * 1024 * 1024,
    maxVideoBytes: 15 * 1024 * 1024,
  },
  'feedback-media': {
    allowVideo: true,
    maxImageBytes: 4 * 1024 * 1024,
    maxVideoBytes: 15 * 1024 * 1024,
  },
  'chat-media': {
    allowVideo: true,
    maxImageBytes: 4 * 1024 * 1024,
    maxVideoBytes: 15 * 1024 * 1024,
  },
};

export interface SupabaseEnvConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket: string;
}

function stripSurroundingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function validateServiceRoleKeyShape(
  rawKey: string
): { valid: true; kind: 'sb_secret' | 'service_role_jwt' | 'other' } | { valid: false; reason: string } {
  const key = stripSurroundingQuotes(rawKey);
  if (!key) {
    return { valid: false, reason: 'SUPABASE_SERVICE_ROLE_KEY is empty.' };
  }
  if (key.startsWith('sb_publishable_')) {
    return {
      valid: false,
      reason:
        'Wrong Supabase key in SUPABASE_SERVICE_ROLE_KEY: you entered a Publishable/public key (sb_publishable_...). Replace it in EthioDeploy with your Secret key (sb_secret_...) or Legacy service_role key from Supabase Dashboard -> Project Settings -> API Keys.',
    };
  }
  if (key.startsWith('sb_secret_')) {
    return { valid: true, kind: 'sb_secret' };
  }
  const parts = key.split('.');
  if (parts.length === 3 && key.startsWith('eyJ')) {
    try {
      const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
      const payload = JSON.parse(Buffer.from(normalized + pad, 'base64').toString('utf-8')) as {
        role?: string;
      };
      if (payload.role && payload.role !== 'service_role') {
        return {
          valid: false,
          reason: `Wrong Supabase key in SUPABASE_SERVICE_ROLE_KEY: JWT role is "${payload.role}" (public/anon key) instead of "service_role". Replace it in EthioDeploy with your Secret key (sb_secret_...) or Legacy service_role key.`,
        };
      }
      if (payload.role === 'service_role') {
        return { valid: true, kind: 'service_role_jwt' };
      }
    } catch {
      // fall through if custom token
    }
  }
  return { valid: true, kind: 'other' };
}

function buildSupabaseAdminHeaders(
  serviceRoleKey: string,
  extraHeaders?: Record<string, string>,
  includeBearerForSecret = false
): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: serviceRoleKey,
    ...(extraHeaders || {}),
  };
  if (!serviceRoleKey.startsWith('sb_secret_') || includeBearerForSecret) {
    headers.Authorization = `Bearer ${serviceRoleKey}`;
  }
  return headers;
}

export function normalizeBucketSlug(rawBucket: string): string {
  const clean = stripSurroundingQuotes(rawBucket)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'prime-flick-media';
}

export function getSupabaseEnvConfig(): {
  config: SupabaseEnvConfig | null;
  hasSupabaseUrl: boolean;
  hasServiceRoleKey: boolean;
  bucket: string;
} {
  const rawUrl = stripSurroundingQuotes(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceRoleKey = stripSurroundingQuotes(process.env.SUPABASE_SERVICE_ROLE_KEY || '');
  const bucket = stripSurroundingQuotes(process.env.SUPABASE_STORAGE_BUCKET || 'prime-flick-media') || 'prime-flick-media';

  let validUrl = '';
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' && parsed.hostname) {
        validUrl = parsed.origin;
      }
    } catch {
      validUrl = '';
    }
  }

  const hasSupabaseUrl = Boolean(validUrl);
  const hasServiceRoleKey = Boolean(serviceRoleKey);

  return {
    config: hasSupabaseUrl && hasServiceRoleKey ? { supabaseUrl: validUrl, serviceRoleKey, bucket } : null,
    hasSupabaseUrl,
    hasServiceRoleKey,
    bucket,
  };
}

export function getConfiguredSupabaseHostname(): string | null {
  const { config } = getSupabaseEnvConfig();
  if (!config) return null;
  try {
    return new URL(config.supabaseUrl).hostname;
  } catch {
    return null;
  }
}

export function normalizeStorageFolder(raw: string): StorageFolder {
  const clean = raw.trim().toLowerCase();
  if (clean in FOLDER_RULES) {
    return clean as StorageFolder;
  }
  throw new StorageBackendError(`Unsupported upload folder "${raw}".`, 400, 'INVALID_FOLDER');
}

function inferMimeFromFilename(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov') || lower.endsWith('.qt')) return 'video/quicktime';
  return '';
}

export function validateRealFileBuffer(params: {
  folder: StorageFolder;
  fileName: string;
  declaredMime: string;
  buffer: Buffer;
}): {
  kind: 'image' | 'video';
  normalizedMime: string;
  extension: string;
  safeFileName: string;
  byteSize: number;
} {
  const rule = FOLDER_RULES[params.folder];
  const rawName = (params.fileName || '').trim();
  if (!rawName || rawName.length > 180) {
    throw new StorageBackendError('Invalid file name.', 400, 'INVALID_FILENAME');
  }

  const lowerName = rawName.toLowerCase();
  if (/\.(svg|html|htm|js|mjs|ts|tsx|exe|bat|cmd|sh|apk|msi|php|py)$/i.test(lowerName)) {
    throw new StorageBackendError(
      'Executable, script, or SVG files are blocked for security.',
      400,
      'BLOCKED_EXTENSION'
    );
  }

  let normalizedMime = (params.declaredMime || '').trim().toLowerCase();
  if (normalizedMime === 'image/jpg') normalizedMime = 'image/jpeg';
  if (!normalizedMime || normalizedMime === 'application/octet-stream') {
    normalizedMime = inferMimeFromFilename(rawName);
  }

  const isImage = ALLOWED_IMAGE_MIMES.has(normalizedMime);
  const isVideo = ALLOWED_VIDEO_MIMES.has(normalizedMime);

  if (!isImage && (!rule.allowVideo || !isVideo)) {
    throw new StorageBackendError(
      rule.allowVideo
        ? 'Unsupported file type. Allowed: JPG, PNG, WEBP images or MP4, WEBM, MOV videos.'
        : 'Unsupported image type. Allowed: JPG, PNG, WEBP images only.',
      400,
      'UNSUPPORTED_MIME'
    );
  }

  const byteSize = params.buffer.byteLength;
  if (byteSize < 16) {
    throw new StorageBackendError('Uploaded file is empty or corrupted.', 400, 'EMPTY_FILE');
  }

  if (isImage && byteSize > rule.maxImageBytes) {
    const limitMb = (rule.maxImageBytes / (1024 * 1024)).toFixed(0);
    throw new StorageBackendError(
      `Image size (${(byteSize / (1024 * 1024)).toFixed(2)} MB) exceeds the ${limitMb} MB limit.`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  if (isVideo && byteSize > rule.maxVideoBytes) {
    const limitMb = (rule.maxVideoBytes / (1024 * 1024)).toFixed(0);
    throw new StorageBackendError(
      `Video size (${(byteSize / (1024 * 1024)).toFixed(2)} MB) exceeds the ${limitMb} MB limit.`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  // Verify actual binary magic header bytes (never rely solely on MIME header)
  const buf = params.buffer;
  if (isImage) {
    const validExts = IMAGE_EXT_MAP[normalizedMime] || [];
    const extMatches = validExts.some((ext) => lowerName.endsWith(ext));
    if (!extMatches && lowerName.includes('.')) {
      throw new StorageBackendError(
        `File extension does not match declared image type (${normalizedMime}).`,
        400,
        'MIME_MISMATCH'
      );
    }

    const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng =
      buf.length >= 4 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47;
    const isWebp =
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP';

    if (
      (normalizedMime === 'image/jpeg' && !isJpeg) ||
      (normalizedMime === 'image/png' && !isPng) ||
      (normalizedMime === 'image/webp' && !isWebp)
    ) {
      throw new StorageBackendError(
        'Uploaded photo bytes do not match a valid JPG, PNG, or WEBP signature.',
        400,
        'MAGIC_BYTE_MISMATCH'
      );
    }
  } else if (isVideo) {
    const validExts = VIDEO_EXT_MAP[normalizedMime] || [];
    const extMatches = validExts.some((ext) => lowerName.endsWith(ext));
    if (!extMatches && lowerName.includes('.')) {
      throw new StorageBackendError(
        `File extension does not match declared video type (${normalizedMime}).`,
        400,
        'MIME_MISMATCH'
      );
    }

    const isFtyp = buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
    const isWebm =
      buf.length >= 4 &&
      buf[0] === 0x1a &&
      buf[1] === 0x45 &&
      buf[2] === 0xdf &&
      buf[3] === 0xa3;

    if (
      ((normalizedMime === 'video/mp4' || normalizedMime === 'video/quicktime') && !isFtyp) ||
      (normalizedMime === 'video/webm' && !isWebm)
    ) {
      throw new StorageBackendError(
        'Uploaded video bytes do not match a valid MP4, MOV, or WEBM container.',
        400,
        'MAGIC_BYTE_MISMATCH'
      );
    }
  }

  const extension =
    normalizedMime === 'image/png'
      ? 'png'
      : normalizedMime === 'image/webp'
        ? 'webp'
        : normalizedMime === 'video/mp4'
          ? 'mp4'
          : normalizedMime === 'video/webm'
            ? 'webm'
            : normalizedMime === 'video/quicktime'
              ? 'mov'
              : 'jpg';

  const safeFileName =
    rawName
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 120) || `media.${extension}`;

  return {
    kind: isImage ? 'image' : 'video',
    normalizedMime,
    extension,
    safeFileName,
    byteSize,
  };
}

export async function authorizeUserUpload(params: {
  bearerToken: string;
  uid: string;
  email?: string;
  folder: StorageFolder;
}): Promise<void> {
  const isOwner = Boolean(params.email && params.email.trim().toLowerCase() === OWNER_EMAIL);

  // Check Firestore user profile directly (never trust client-supplied role values)
  const userDoc = await getFirestoreDoc(params.bearerToken, `users/${params.uid}`);
  if (userDoc.exists && userDoc.data?.disabled === true && !isOwner) {
    throw new StorageBackendError('Disabled accounts are not permitted to upload media.', 403, 'USER_DISABLED');
  }

  const rule = FOLDER_RULES[params.folder];
  if (rule.requireManageWebsite) {
    const canManageSite = await verifyCallerPermission({
      bearerToken: params.bearerToken,
      uid: params.uid,
      email: params.email,
      requiredPerm: 'manageWebsite' as never,
    });
    if (!canManageSite) {
      throw new StorageBackendError(
        'Only Owner or Website Managers can upload site assets.',
        403,
        'FORBIDDEN_SITE_ASSET'
      );
    }
  }

  if (params.folder === 'chat-media' && !isOwner) {
    const [globalChatDoc, userChatDoc] = await Promise.all([
      getFirestoreDoc(params.bearerToken, 'chat_settings/global'),
      getFirestoreDoc(params.bearerToken, `chat_user_settings/${params.uid}`),
    ]);

    if (globalChatDoc.exists && globalChatDoc.data?.chatEnabled === false) {
      throw new StorageBackendError('Group chat is currently disabled.', 403, 'CHAT_DISABLED');
    }
    if (globalChatDoc.exists && globalChatDoc.data?.attachmentsEnabled === false) {
      throw new StorageBackendError(
        'Chat attachments are currently disabled by leadership.',
        403,
        'CHAT_ATTACHMENTS_DISABLED'
      );
    }
    if (userChatDoc.exists) {
      if (userChatDoc.data?.chatBanned === true) {
        throw new StorageBackendError(
          'You are banned from PRIME FLICK Chat and cannot upload chat media.',
          403,
          'CHAT_BANNED'
        );
      }
      if (userChatDoc.data?.muted === true) {
        const until = Number(userChatDoc.data?.mutedUntilMs || 0);
        if (!until || until > Date.now()) {
          throw new StorageBackendError(
            'You are currently muted in chat and cannot upload chat media.',
            403,
            'CHAT_MUTED'
          );
        }
      }
    }
  }
}

async function findMatchingSupabaseBucket(
  config: SupabaseEnvConfig,
  signal?: AbortSignal
): Promise<{
  foundBucket: string | null;
  authStatus: number | null;
  listCount: number | null;
}> {
  const probeOne = async (bucketName: string, includeBearerForSecret: boolean) =>
    fetch(`${config.supabaseUrl}/storage/v1/bucket/${encodeURIComponent(bucketName)}`, {
      method: 'GET',
      headers: buildSupabaseAdminHeaders(config.serviceRoleKey, undefined, includeBearerForSecret),
      signal,
    });

  let directResp = await probeOne(config.bucket, false);
  if ((directResp.status === 401 || directResp.status === 403) && config.serviceRoleKey.startsWith('sb_secret_')) {
    directResp = await probeOne(config.bucket, true);
  }
  if (directResp.ok) {
    return { foundBucket: config.bucket, authStatus: directResp.status, listCount: null };
  }
  if (directResp.status === 401 || directResp.status === 403) {
    return { foundBucket: null, authStatus: directResp.status, listCount: null };
  }

  // Try normalized slug if configured bucket name had spaces or uppercase (e.g. "Prime flick" -> "prime-flick")
  const slugCandidate = normalizeBucketSlug(config.bucket);
  if (slugCandidate !== config.bucket) {
    const slugResp = await probeOne(slugCandidate, false);
    if (slugResp.ok) {
      return { foundBucket: slugCandidate, authStatus: slugResp.status, listCount: null };
    }
  }

  // List all buckets to find case-insensitive / underscore / hyphen matches
  let listResp = await fetch(`${config.supabaseUrl}/storage/v1/bucket`, {
    method: 'GET',
    headers: buildSupabaseAdminHeaders(config.serviceRoleKey, undefined, false),
    signal,
  });
  if ((listResp.status === 401 || listResp.status === 403) && config.serviceRoleKey.startsWith('sb_secret_')) {
    listResp = await fetch(`${config.supabaseUrl}/storage/v1/bucket`, {
      method: 'GET',
      headers: buildSupabaseAdminHeaders(config.serviceRoleKey, undefined, true),
      signal,
    });
  }
  if (listResp.status === 401 || listResp.status === 403) {
    return { foundBucket: null, authStatus: listResp.status, listCount: null };
  }
  if (listResp.ok) {
    const buckets = (await listResp.json().catch(() => [])) as Array<{ id?: string; name?: string }>;
    if (Array.isArray(buckets)) {
      const targetLower = config.bucket.trim().toLowerCase();
      const targetSlug = normalizeBucketSlug(config.bucket);
      const match = buckets.find((b) => {
        const bid = String(b.id || b.name || '').trim();
        if (!bid) return false;
        const lower = bid.toLowerCase();
        return (
          lower === targetLower ||
          lower === targetSlug ||
          normalizeBucketSlug(bid) === targetSlug
        );
      });
      if (match) {
        return {
          foundBucket: String(match.id || match.name),
          authStatus: listResp.status,
          listCount: buckets.length,
        };
      }
      return { foundBucket: null, authStatus: directResp.status, listCount: buckets.length };
    }
  }

  return { foundBucket: null, authStatus: directResp.status, listCount: null };
}

export async function probeSupabaseStorageStatus(): Promise<SupabaseStorageStatusReport> {
  const checkedAt = Date.now();
  const { config, hasSupabaseUrl, hasServiceRoleKey, bucket } = getSupabaseEnvConfig();

  if (!config) {
    const missing: string[] = [];
    if (!hasSupabaseUrl) missing.push('SUPABASE_URL');
    if (!hasServiceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
    return {
      provider: 'supabase',
      configured: false,
      available: false,
      status: 'not_activated',
      bucket,
      statusCode: null,
      reason: `Supabase Storage is not configured on backend (${missing.join(', ')} missing in EthioDeploy environment variables).`,
      hasSupabaseUrl,
      hasServiceRoleKey,
      checkedAt,
    };
  }

  const keyCheck = validateServiceRoleKeyShape(config.serviceRoleKey);
  if (!keyCheck.valid) {
    return {
      provider: 'supabase',
      configured: true,
      available: false,
      status: 'permission_error',
      bucket,
      statusCode: 403,
      reason: keyCheck.reason,
      hasSupabaseUrl,
      hasServiceRoleKey,
      checkedAt,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const lookup = await findMatchingSupabaseBucket(config, controller.signal);

    if (lookup.foundBucket) {
      return {
        provider: 'supabase',
        configured: true,
        available: true,
        status: 'connected',
        bucket: lookup.foundBucket,
        statusCode: 200,
        reason: null,
        hasSupabaseUrl,
        hasServiceRoleKey,
        checkedAt: Date.now(),
      };
    }

    if (lookup.authStatus === 401 || lookup.authStatus === 403) {
      return {
        provider: 'supabase',
        configured: true,
        available: false,
        status: 'permission_error',
        bucket,
        statusCode: lookup.authStatus,
        reason: `Supabase Storage rejected SUPABASE_SERVICE_ROLE_KEY (HTTP ${lookup.authStatus}). Use your Supabase Secret key (sb_secret_...) or Legacy service_role key in EthioDeploy.`,
        hasSupabaseUrl,
        hasServiceRoleKey,
        checkedAt: Date.now(),
      };
    }

    const slugHint = normalizeBucketSlug(bucket);
    const renameHint =
      slugHint !== bucket
        ? ` Note: "${bucket}" contains spaces/uppercase; create lowercase bucket "${slugHint}" in Supabase Dashboard -> Storage and set SUPABASE_STORAGE_BUCKET=${slugHint}.`
        : '';

    return {
      provider: 'supabase',
      configured: true,
      available: false,
      status: 'not_activated',
      bucket,
      statusCode: lookup.authStatus ?? 404,
      reason: `Supabase Storage bucket "${bucket}" was not found.${renameHint} Ensure a public bucket exists in Supabase Dashboard -> Storage and SUPABASE_SERVICE_ROLE_KEY is your Secret / service_role key.`,
      hasSupabaseUrl,
      hasServiceRoleKey,
      checkedAt: Date.now(),
    };
  } catch (err) {
    return {
      provider: 'supabase',
      configured: true,
      available: false,
      status: 'network_error',
      bucket,
      statusCode: null,
      reason:
        err instanceof Error && err.name === 'AbortError'
          ? 'Supabase Storage health check timed out after 5s.'
          : `Network error contacting Supabase Storage: ${err instanceof Error ? err.message : 'network error'}.`,
      hasSupabaseUrl,
      hasServiceRoleKey,
      checkedAt: Date.now(),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function ensureSupabaseBucketExists(config: SupabaseEnvConfig): Promise<string> {
  const keyCheck = validateServiceRoleKeyShape(config.serviceRoleKey);
  if (!keyCheck.valid) {
    throw new StorageBackendError(keyCheck.reason, 403, 'SUPABASE_INVALID_KEY_ROLE');
  }

  const lookup = await findMatchingSupabaseBucket(config);
  if (lookup.foundBucket) {
    return lookup.foundBucket;
  }
  if (lookup.authStatus === 401 || lookup.authStatus === 403) {
    throw new StorageBackendError(
      'Supabase Storage service-role authentication failed. Set SUPABASE_SERVICE_ROLE_KEY to your Secret key (sb_secret_...) or Legacy service_role key.',
      403,
      'SUPABASE_AUTH_ERROR'
    );
  }

  const targetBucketId = /^[a-z0-9._-]+$/.test(config.bucket)
    ? config.bucket
    : normalizeBucketSlug(config.bucket);

  const attemptCreate = (includeBearerForSecret: boolean) =>
    fetch(`${config.supabaseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: buildSupabaseAdminHeaders(
        config.serviceRoleKey,
        { 'Content-Type': 'application/json' },
        includeBearerForSecret
      ),
      body: JSON.stringify({
        id: targetBucketId,
        name: targetBucketId,
        public: true,
        file_size_limit: 16 * 1024 * 1024,
        allowed_mime_types: [
          'image/jpeg',
          'image/png',
          'image/webp',
          'video/mp4',
          'video/webm',
          'video/quicktime',
        ],
      }),
    });

  let createResp = await attemptCreate(false);
  let errText = createResp.ok ? '' : await createResp.text().catch(() => '');

  if (
    !createResp.ok &&
    createResp.status !== 409 &&
    config.serviceRoleKey.startsWith('sb_secret_') &&
    (createResp.status === 401 || createResp.status === 403 || errText.includes('row-level security'))
  ) {
    createResp = await attemptCreate(true);
    errText = createResp.ok ? '' : await createResp.text().catch(() => '');
  }

  if (createResp.ok || createResp.status === 409) {
    return targetBucketId;
  }

  const lowerErr = errText.toLowerCase();
  if (lowerErr.includes('row-level security') || lowerErr.includes('accessdenied') || lowerErr.includes('unauthorized')) {
    throw new StorageBackendError(
      `Supabase rejected creating bucket "${targetBucketId}" (Row-Level Security AccessDenied). Verify: (1) EthioDeploy SUPABASE_SERVICE_ROLE_KEY must be your Supabase Secret key (sb_secret_...) or Legacy service_role key — NOT the Publishable/anon key. (2) Or create a public bucket named "${targetBucketId}" manually in Supabase Dashboard -> Storage and set SUPABASE_STORAGE_BUCKET=${targetBucketId}.`,
      403,
      'SUPABASE_RLS_ACCESS_DENIED'
    );
  }

  throw new StorageBackendError(
    `Unable to provision Supabase bucket "${targetBucketId}" (HTTP ${createResp.status})${errText ? `: ${errText.slice(0, 180)}` : ''}.`,
    createResp.status >= 500 ? 502 : createResp.status,
    'BUCKET_PROVISION_FAILED'
  );
}

export async function uploadValidatedBufferToSupabase(params: {
  uid: string;
  folder: StorageFolder;
  contextId?: string;
  fileName: string;
  declaredMime: string;
  buffer: Buffer;
}): Promise<{
  provider: 'supabase';
  bucket: string;
  path: string;
  url: string;
  kind: 'image' | 'video';
  mimeType: string;
  safeFileName: string;
  byteSize: number;
}> {
  const { config } = getSupabaseEnvConfig();
  if (!config) {
    throw new StorageBackendError(
      'Supabase Storage is not configured on backend. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in EthioDeploy environment variables.',
      503,
      'SUPABASE_NOT_CONFIGURED'
    );
  }

  const validated = validateRealFileBuffer({
    folder: params.folder,
    fileName: params.fileName,
    declaredMime: params.declaredMime,
    buffer: params.buffer,
  });

  const resolvedBucket = await ensureSupabaseBucketExists(config);

  const cleanUid = params.uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const cleanContext = (params.contextId || 'item')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
  const uniqueSuffix = crypto.randomBytes(4).toString('hex');
  const objectPath = `${params.folder}/${cleanUid}/${cleanContext}_${Date.now()}_${uniqueSuffix}.${validated.extension}`;

  const encodedPath = objectPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');

  const uploadUrl = `${config.supabaseUrl}/storage/v1/object/${encodeURIComponent(resolvedBucket)}/${encodedPath}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);

  try {
    const attemptUpload = (includeBearerForSecret: boolean) =>
      fetch(uploadUrl, {
        method: 'POST',
        headers: buildSupabaseAdminHeaders(
          config.serviceRoleKey,
          {
            'Content-Type': validated.normalizedMime,
            'x-upsert': 'false',
            'cache-control': '3600',
          },
          includeBearerForSecret
        ),
        body: new Uint8Array(params.buffer),
        signal: controller.signal,
      });

    let resp = await attemptUpload(false);
    if (!resp.ok && config.serviceRoleKey.startsWith('sb_secret_') && (resp.status === 401 || resp.status === 403 || resp.status === 400)) {
      const peek = await resp.clone().text().catch(() => '');
      if (peek.toLowerCase().includes('row-level security') || peek.toLowerCase().includes('unauthorized') || resp.status === 401 || resp.status === 403) {
        resp = await attemptUpload(true);
      }
    }

    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      const status = resp.status === 401 || resp.status === 403 ? 403 : resp.status >= 500 ? 502 : resp.status;
      throw new StorageBackendError(
        `Supabase Storage upload failed (HTTP ${resp.status})${text ? `: ${text.slice(0, 180)}` : ''}.`,
        status,
        'SUPABASE_UPLOAD_FAILED'
      );
    }

    const publicUrl = `${config.supabaseUrl}/storage/v1/object/public/${encodeURIComponent(resolvedBucket)}/${encodedPath}`;
    return {
      provider: 'supabase',
      bucket: resolvedBucket,
      path: objectPath,
      url: publicUrl,
      kind: validated.kind,
      mimeType: validated.normalizedMime,
      safeFileName: validated.safeFileName,
      byteSize: validated.byteSize,
    };
  } catch (err) {
    if (err instanceof StorageBackendError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new StorageBackendError('Supabase Storage upload timed out after 45s.', 504, 'UPLOAD_TIMEOUT');
    }
    throw new StorageBackendError(
      `Network error uploading to Supabase Storage: ${err instanceof Error ? err.message : 'unknown error'}`,
      502,
      'SUPABASE_NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function deleteSupabaseObjectOwnedByUser(params: {
  uid: string;
  email?: string;
  objectPath: string;
}): Promise<void> {
  const { config } = getSupabaseEnvConfig();
  if (!config) {
    throw new StorageBackendError('Supabase Storage is not configured on backend.', 503, 'SUPABASE_NOT_CONFIGURED');
  }

  const cleanPath = params.objectPath.replace(/^\/+/, '');
  if (!cleanPath || cleanPath.includes('..')) {
    throw new StorageBackendError('Invalid storage object path.', 400, 'INVALID_PATH');
  }

  const parts = cleanPath.split('/');
  const folder = parts[0];
  const ownerUid = parts[1];
  const isOwner = Boolean(params.email && params.email.trim().toLowerCase() === OWNER_EMAIL);

  if (parts.length < 3 || !(folder in FOLDER_RULES)) {
    throw new StorageBackendError('Invalid storage folder path.', 400, 'INVALID_PATH');
  }

  const cleanCallerUid = params.uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (ownerUid !== params.uid && ownerUid !== cleanCallerUid && !isOwner) {
    throw new StorageBackendError('You can only delete files owned by your account.', 403, 'FORBIDDEN_DELETE');
  }

  const lookup = await findMatchingSupabaseBucket(config);
  const resolvedBucket = lookup.foundBucket || config.bucket;
  const encodedPath = parts.map((seg) => encodeURIComponent(seg)).join('/');
  const resp = await fetch(
    `${config.supabaseUrl}/storage/v1/object/${encodeURIComponent(resolvedBucket)}/${encodedPath}`,
    {
      method: 'DELETE',
      headers: buildSupabaseAdminHeaders(config.serviceRoleKey),
    }
  );

  if (!resp.ok && resp.status !== 404) {
    throw new StorageBackendError(`Failed to delete object (HTTP ${resp.status}).`, 502, 'DELETE_FAILED');
  }
}
