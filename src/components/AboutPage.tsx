import React from 'react';
import { ArrowUpRight, Disc, Globe, MessageCircle, ShieldCheck } from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { PRIME_FLICK_GUILD_ID, PRIME_FLICK_WHATSAPP_URL } from '../lib/guildService';
import type { SiteConfig } from '../types/guild';
import { PrimeFlickEmblem, PrimeFlickWideLogo } from './PrimeFlickLogo';

interface AboutPageProps {
  previewConfig?: SiteConfig;
  editorActive?: boolean;
  selectedTargetId?: string | null;
  onSelectEditorTarget?: (targetId: string) => void;
}

export function AboutPage({
  previewConfig,
  editorActive = false,
  selectedTargetId = null,
  onSelectEditorTarget,
}: AboutPageProps) {
  const { guildSettings, openDiscordModal, siteConfig: liveConfig } = useGuild();
  const config = previewConfig || liveConfig;
  const aboutCfg = config.aboutPage;
  const accent = config.theme.accentColor || '#DC143C';
  const communitySection = config.sections.find((s) => s.type === 'community')?.community;
  const whatsappUrl = communitySection?.whatsappUrl || PRIME_FLICK_WHATSAPP_URL;

  const isSelected = editorActive && selectedTargetId === 'about_page';

  return (
    <div
      onClick={
        editorActive
          ? (e) => {
              e.stopPropagation();
              onSelectEditorTarget?.('about_page');
            }
          : undefined
      }
      className={`space-y-6 rounded-2xl transition-all ${
        editorActive ? 'p-3 cursor-pointer hover:ring-2 hover:ring-[#DC143C]/60' : ''
      } ${isSelected ? 'ring-2 ring-[#DC143C]' : ''}`}
    >
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
          {aboutCfg.title}
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-[#A1A1AA]">{aboutCfg.subtitle}</p>
      </div>

      {/* Brand Identity Card */}
      <div className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-6 border-b border-zinc-200 dark:border-[#3A3A3A]">
          <PrimeFlickWideLogo branding={config.branding} accentColor={accent} />
          <div className="flex items-center gap-3">
            <PrimeFlickEmblem size={48} customUrl={config.branding.logoUrl || null} />
            <PrimeFlickEmblem
              variant="artwork"
              size={48}
              customUrl={config.branding.emblemUrl || null}
              className="rounded-xl"
            />
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] p-4">
            <dt className="text-xs text-zinc-500 dark:text-[#A1A1AA]">Guild Name</dt>
            <dd className="mt-1 text-base font-bold text-zinc-900 dark:text-white">
              {config.branding.brandTitle || guildSettings.guildName}
            </dd>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] p-4">
            <dt className="text-xs text-zinc-500 dark:text-[#A1A1AA]">Guild ID</dt>
            <dd className="mt-1 font-mono-tabular text-base font-bold text-zinc-900 dark:text-white">
              {guildSettings.guildId || PRIME_FLICK_GUILD_ID}
            </dd>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] p-4">
            <dt className="text-xs text-zinc-500 dark:text-[#A1A1AA]">Game</dt>
            <dd className="mt-1 text-base font-semibold text-zinc-900 dark:text-white">
              Free Fire MAX
            </dd>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] p-4">
            <dt className="text-xs text-zinc-500 dark:text-[#A1A1AA]">Region</dt>
            <dd className="mt-1 inline-flex items-center gap-1.5 text-base font-semibold text-zinc-900 dark:text-white">
              <Globe className="w-4 h-4" style={{ color: accent }} />
              <span>Pakistan (PK)</span>
            </dd>
          </div>
        </dl>

        {/* Community Links */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs text-zinc-500 dark:text-[#A1A1AA]">WhatsApp Community</div>
              <div className="mt-1 text-sm font-semibold text-zinc-900 dark:text-white">
                Official PRIME FLICK Group
              </div>
            </div>
            <a
              href={whatsappUrl}
              target={editorActive ? undefined : '_blank'}
              rel="noopener noreferrer"
              onClick={(e) => {
                if (editorActive) {
                  e.preventDefault();
                }
              }}
              style={{ backgroundColor: accent }}
              className="min-h-[40px] px-4 py-2 rounded-xl hover:opacity-90 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-opacity whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Join WhatsApp</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs text-zinc-500 dark:text-[#A1A1AA]">Discord Server</div>
              <div className="mt-1 text-sm font-semibold text-zinc-900 dark:text-white">
                Coming Soon
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!editorActive) openDiscordModal();
              }}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-zinc-900 dark:bg-[#303030] border border-zinc-300 dark:border-[#3A3A3A] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Disc className="w-4 h-4" style={{ color: accent }} />
              <span>Status</span>
            </button>
          </div>
        </div>
      </div>

      {/* Data Integrity Note */}
      <div className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-6 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
          <ShieldCheck className="w-4 h-4" style={{ color: accent }} />
          <span>{aboutCfg.policyTitle}</span>
        </div>
        <p className="text-sm text-zinc-600 dark:text-[#A1A1AA] leading-relaxed">
          {aboutCfg.policyBody}
        </p>
      </div>
    </div>
  );
}
