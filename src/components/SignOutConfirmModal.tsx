import React from 'react';
import { LogOut, X } from 'lucide-react';
import { useGuild } from '../context/GuildContext';

export function SignOutConfirmModal() {
  const { signOutConfirmOpen, cancelSignOut, confirmSignOut, user } = useGuild();

  if (!signOutConfirmOpen || !user) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={cancelSignOut}
      role="dialog"
      aria-modal="true"
      aria-labelledby="signout-dialog-title"
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-[#1C1C1F] border border-[#3A3A3A] p-6 shadow-2xl text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C] shrink-0">
              <LogOut className="w-5 h-5" />
            </div>
            <div>
              <h2 id="signout-dialog-title" className="text-lg font-bold text-white">
                Sign Out?
              </h2>
              <p className="text-xs text-[#A1A1AA] truncate max-w-[200px]">
                {user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={cancelSignOut}
            aria-label="Close sign-out dialog"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#A1A1AA] hover:text-white hover:bg-[#303030] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-4 text-sm text-[#D4D4D8] leading-relaxed">
          Are you sure you want to sign out of your PRIME FLICK account?
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={cancelSignOut}
            className="min-h-[44px] px-4 rounded-xl bg-[#27272A] border border-[#3A3A3A] hover:bg-[#323236] text-xs font-semibold tracking-wider text-white uppercase cursor-pointer transition-colors"
          >
            CANCEL
          </button>
          <button
            type="button"
            onClick={() => void confirmSignOut()}
            className="min-h-[44px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold tracking-wider text-white uppercase cursor-pointer transition-colors shadow-lg shadow-[#DC143C]/25"
          >
            SIGN OUT
          </button>
        </div>
      </div>
    </div>
  );
}
