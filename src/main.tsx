import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import './index.css';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderFatalStartupScreen(message: string): void {
  const rootEl = document.getElementById('root') || document.body;
  if (!rootEl) return;
  const safeMsg = escapeHtml(
    message || 'PRIME FLICK encountered a startup issue in this browser session.'
  );
  rootEl.innerHTML = `
    <div style="min-height:100vh;background:#212121;color:#ffffff;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,sans-serif;">
      <div style="max-width:480px;width:100%;background:#303030;border:1px solid #3A3A3A;border-radius:16px;padding:24px;box-sizing:border-box;">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
          <span style="width:10px;height:10px;border-radius:9999px;background:#DC143C;display:inline-block;"></span>
          <h1 style="margin:0;font-size:18px;font-weight:700;letter-spacing:0.04em;">PRIME FLICK Startup Notice</h1>
        </div>
        <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">${safeMsg}</p>
        <button type="button" onclick="window.location.reload()" style="padding:10px 16px;border:none;border-radius:10px;background:#DC143C;color:#ffffff;font-size:13px;font-weight:600;cursor:pointer;">
          Reload PRIME FLICK
        </button>
      </div>
    </div>
  `;
}

let mounted = false;

window.addEventListener('error', (event) => {
  if (!mounted) {
    renderFatalStartupScreen(
      event.error instanceof Error
        ? event.error.message
        : 'Unable to start PRIME FLICK. Please refresh the page.'
    );
  }
});

window.addEventListener('unhandledrejection', (event) => {
  if (!mounted) {
    const reason =
      event.reason instanceof Error
        ? event.reason.message
        : 'Unexpected startup error occurred. Please refresh the page.';
    renderFatalStartupScreen(reason);
  }
});

async function registerPwaServiceWorker(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    if (Capacitor.isNativePlatform()) return;
  } catch {
    // ignore
  }
  if (!window.location.protocol.startsWith('http')) return;
  const isLocalhost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  if (window.location.protocol !== 'https:' && !isLocalhost) return;

  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  const swUrl = `${base}sw.js`;
  try {
    await navigator.serviceWorker.register(swUrl, { scope: base });
  } catch (err) {
    console.warn('Service worker registration notice:', err);
  }
}

async function bootstrap(): Promise<void> {
  try {
    const rootElement = document.getElementById('root');
    if (!rootElement) {
      renderFatalStartupScreen('Application mount container (#root) is missing.');
      return;
    }
    const { default: App } = await import('./App.tsx');
    createRoot(rootElement).render(<App />);
    mounted = true;
    void registerPwaServiceWorker();
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Failed to load PRIME FLICK application modules. Please refresh.';
    console.error('PRIME FLICK startup failure:', err);
    renderFatalStartupScreen(msg);
  }
}

void bootstrap();

