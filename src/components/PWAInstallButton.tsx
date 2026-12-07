import React from 'react';
import { Download, Loader2, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'welcome';
  onActionTaken?: () => void;
}

export function PWAInstallButton({
  variant = 'sidebar',
  onActionTaken,
}: PWAInstallButtonProps) {
  const {
    canShowInstallUi,
    hasNativePrompt,
    isIOS,
    installing,
    showInstructions,
    triggerInstall,
    dismissInstructions,
  } = usePWAInstall();

  if (!canShowInstallUi) {
    return null;
  }

  const handleClick = async () => {
    onActionTaken?.();
    await triggerInstall();
  };

  return (
    <>
      {variant === 'welcome' ? (
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleClick()}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#141418] hover:bg-[#1D1D23] border border-[#DC143C]/45 text-zinc-100 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
        >
          {installing ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#DC143C] shrink-0" />
          ) : (
            <Smartphone className="w-4 h-4 text-[#DC143C] shrink-0" />
          )}
          <span>
            {hasNativePrompt ? 'Install PRIME FLICK Android App' : 'Get PRIME FLICK Mobile App'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleClick()}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 bg-[#DC143C]/10 hover:bg-[#DC143C]/20 border border-[#DC143C]/35 transition-colors cursor-pointer text-left"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {installing ? (
              <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[#DC143C]" />
            ) : (
              <Download className="w-4 h-4 shrink-0 text-[#DC143C]" />
            )}
            <span className="truncate">Install Mobile App</span>
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#DC143C] shrink-0">
            App
          </span>
        </button>
      )}

      {showInstructions && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install PRIME FLICK App"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 pf-fade-enter"
          onClick={dismissInstructions}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.1] p-5 text-zinc-900 dark:text-white shadow-2xl space-y-4 pf-modal-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#DC143C]/12 border border-[#DC143C]/35 flex items-center justify-center text-[#DC143C] shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-display font-bold tracking-wide text-zinc-900 dark:text-white">
                    Install PRIME FLICK
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Full-screen Android &amp; Mobile App</p>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissInstructions}
                aria-label="Close install instructions"
                className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed list-decimal pl-4">
                <li>
                  Tap the <span className="inline-flex items-center gap-1 font-semibold text-zinc-900 dark:text-white"><Share className="w-3.5 h-3.5 text-[#DC143C]" /> Share</span> button in Safari.
                </li>
                <li>Scroll down and tap <strong className="text-zinc-900 dark:text-white">Add to Home Screen</strong>.</li>
                <li>Tap <strong className="text-zinc-900 dark:text-white">Add</strong> to launch PRIME FLICK full-screen.</li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed list-decimal pl-4">
                <li>Open Chrome&apos;s browser menu (three dots at top-right).</li>
                <li>Tap <strong className="text-zinc-900 dark:text-white">Add to Home screen</strong> or <strong className="text-zinc-900 dark:text-white">Install app</strong>.</li>
                <li>Confirm to add the <strong className="text-zinc-900 dark:text-white">PRIME FLICK</strong> app icon to your Android home screen.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={dismissInstructions}
              className="w-full min-h-[44px] rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-xs font-semibold tracking-wider uppercase cursor-pointer transition-colors"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}
