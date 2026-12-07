import React, { useEffect } from 'react';
import { Bell, MessageSquare, X } from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { PRIME_FLICK_WHATSAPP_URL } from '../lib/guildService';

export function DiscordComingSoonModal() {
  const { discordModalOpen, closeDiscordModal } = useGuild();

  useEffect(() => {
    if (!discordModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDiscordModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [discordModalOpen, closeDiscordModal]);

  if (!discordModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm pf-fade-enter"
      onClick={closeDiscordModal}
      role="dialog"
      aria-modal="true"
      aria-labelledby="discord-coming-soon-title"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.1] p-6 shadow-2xl pf-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#DC143C]/12 border border-[#DC143C]/30 flex items-center justify-center text-[#DC143C] shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-mono font-semibold tracking-[0.16em] uppercase text-[#DC143C]">
                Community Update
              </p>
              <h2
                id="discord-coming-soon-title"
                className="text-xl font-display font-bold tracking-tight text-zinc-900 dark:text-white mt-0.5"
              >
                COMING SOON
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={closeDiscordModal}
            aria-label="Close notification"
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
          <p>
            The official <strong className="text-zinc-900 dark:text-white">PRIME FLICK</strong>{' '}
            Discord server is not open yet. No invite link is published until moderation, guild
            channels, and verification roles are ready.
          </p>
          <p>
            In the meantime, join our active Pakistan guild squad on WhatsApp for scrims, guild
            wars, and recruitment updates.
          </p>
        </div>

        <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={closeDiscordModal}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-zinc-200 dark:border-white/[0.08] text-sm font-medium text-zinc-700 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
          >
            Close
          </button>
          <a
            href={PRIME_FLICK_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={closeDiscordModal}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shadow-lg shadow-[#DC143C]/20"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Join WhatsApp Instead</span>
          </a>
        </div>
      </div>
    </div>
  );
}
