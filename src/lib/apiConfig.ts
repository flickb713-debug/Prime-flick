import { isNativeApp } from './nativePlatform';

const LOCAL_DEV_ORIGIN_REGEX = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
const DEFAULT_NATIVE_BACKEND_URL = 'https://prime-flick.ethiodeploy.app';

export function getApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';
  if (!raw) {
    return isNativeApp() ? DEFAULT_NATIVE_BACKEND_URL : '';
  }
  const clean = raw.replace(/\/+$/, '');
  if (clean.startsWith('https://')) {
    return clean;
  }
  if (import.meta.env.DEV && LOCAL_DEV_ORIGIN_REGEX.test(clean)) {
    return clean;
  }
  return isNativeApp() ? DEFAULT_NATIVE_BACKEND_URL : '';
}

export function isStaticGithubPagesWithoutBackend(): boolean {
  if (getApiBaseUrl()) return false;
  if (typeof window === 'undefined') return false;
  return window.location.hostname.toLowerCase().endsWith('.github.io');
}

export function ensureBackendAvailable(featureLabel = 'This server feature'): void {
  if (isStaticGithubPagesWithoutBackend()) {
    throw new Error(
      `${featureLabel} requires the separately deployed PRIME FLICK Node.js backend. GitHub Pages hosts only the static frontend; set VITE_API_BASE_URL to your deployed backend URL.`
    );
  }
}

export function buildApiUrl(endpointPath: string): string {
  const normalizedPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  const baseUrl = getApiBaseUrl();
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

export async function parseApiJsonResponse<T>(resp: Response): Promise<T> {
  const contentType = resp.headers.get('content-type') || '';
  const rawText = await resp.text();
  if (!rawText) {
    return {} as T;
  }
  if (!contentType.includes('application/json')) {
    if (resp.status === 404 || rawText.trim().startsWith('<')) {
      throw new Error(
        'Backend API endpoint is unavailable on this host. Verify your deployed Node.js backend URL (VITE_API_BASE_URL).'
      );
    }
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new Error(`Unexpected non-JSON response from backend server (HTTP ${resp.status}).`);
  }
}

export function resolvePublicAssetUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/logos/')) {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
    return `${base}${trimmed}`;
  }
  return trimmed;
}
