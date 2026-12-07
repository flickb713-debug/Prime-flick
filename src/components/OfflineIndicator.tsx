import React from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const { isOnline, justReconnected } = useOnlineStatus();

  if (isOnline && !justReconnected) {
    return null;
  }

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md rounded-2xl bg-[#121218]/95 backdrop-blur-md border border-[#DC143C]/50 px-4 py-3 text-white shadow-[0_16px_44px_rgba(0,0,0,0.8)] flex items-center justify-between gap-3 pf-modal-enter"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#DC143C]/15 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C] shrink-0">
            <WifiOff className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold tracking-wide text-white">You are offline</p>
            <p className="text-[11px] text-zinc-400 truncate">
              Live chat, AI verification &amp; sync resume when reconnected.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-[36px] px-3 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-[#121218]/95 backdrop-blur-md border border-emerald-500/45 px-4 py-2.5 text-emerald-200 text-xs font-semibold shadow-2xl flex items-center gap-2 pf-modal-enter"
    >
      <Wifi className="w-3.5 h-3.5 text-emerald-400" />
      <span>Connection restored</span>
    </div>
  );
}
