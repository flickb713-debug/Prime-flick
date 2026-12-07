import React from 'react';
import { LogOut, X } from 'lucide-react';
import { useGuild } from '../context/GuildContext';

export function SignOutConfirmModal() {
  const { signOutConfirmOpen, cancelSignOut, confirmSignOut, user } = useGuild();

  if (!signOutConfirmOpen || !user) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm pf-fade-enter"
      onClick={cancelSignOut}
      role="dialog"
      aria-modal="true"
      aria-labelledby="signout-dialog-title"
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.1] p-6 shadow-2xl text-zinc-900 dark:text-white pf-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#DC143C]/12 border border-[#DC143C]/35 flex items-center justify-center text-[#DC143C] shrink-0">
              <LogOut className="w-5 h-5" />
            </div>
            <div>
              <h2 id="signout-dialog-title" className="text-lg font-display font-bold tracking-tight text-zinc-900 dark:text-white">
                Sign Out?
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate max-w-[200px]">
                {user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={cancelSignOut}
            aria-label="Close sign-out dialog"
            className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
          Are you sure you want to sign out of your PRIME FLICK account?
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={cancelSignOut}
            className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-zinc-200 dark:border-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.08] text-xs font-semibold tracking-wider text-zinc-800 dark:text-white uppercase cursor-pointer transition-colors whitespace-nowrap"
          >
            CANCEL
          </button>
          <button
            type="button"
            onClick={() => void confirmSignOut()}
            className="min-h-[44px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold tracking-wider text-white uppercase cursor-pointer transition-colors shadow-lg shadow-[#DC143C]/25 whitespace-nowrap"
          >
            SIGN OUT
          </button>
        </div>
      </div>
    </div>
  );
}
