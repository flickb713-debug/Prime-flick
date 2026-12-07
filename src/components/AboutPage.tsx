import React, { useState } from 'react';
import {
  ArrowUpRight,
  Award,
  Check,
  ChevronDown,
  Copy,
  Disc,
  FileWarning,
  Globe,
  HelpCircle,
  MessageCircle,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { OWNER_EMAIL, PRIME_FLICK_GUILD_ID, PRIME_FLICK_WHATSAPP_URL } from '../lib/guildService';
import type { SiteConfig } from '../types/guild';
import { PrimeFlickEmblem, PrimeFlickWideLogo } from './PrimeFlickLogo';

interface AboutPageProps {
  previewConfig?: SiteConfig;
  editorActive?: boolean;
  selectedTargetId?: string | null;
  onSelectEditorTarget?: (targetId: string) => void;
}

const FAQ_ITEMS = [
  {
    q: 'How do I join PRIME FLICK?',
    a: 'Sign in with Google, upload your Free Fire MAX profile screenshot in the Player Verification modal, confirm your UID and IGN, and wait for Guild Leadership approval.',
  },
  {
    q: 'Why does Guild Level show "Unavailable" sometimes?',
    a: 'PRIME FLICK strictly displays verified live guild data updated by the Owner. Placeholder or fabricated numbers are never shown if a value has not been set yet.',
  },
  {
    q: 'How do I report a player, hacker, bug, or staff issue?',
    a: 'Open Report / Feedback from the sidebar, choose the matching report category, attach private photo or video evidence if needed, and track responses inside My Reports.',
  },
  {
    q: 'Who can see my submitted report evidence?',
    a: 'Report details and attached screenshots or videos are private and accessible only to your account and authorized PRIME FLICK Owners/Moderators.',
  },
  {
    q: 'How do PRIME FLICK Chat and mentions work?',
    a: 'Signed-in members can chat in real time, share verified photos or clips, and type @ to mention teammates. Mentioned members receive instant in-app notifications.',
  },
];

export function AboutPage({
  previewConfig,
  editorActive = false,
  selectedTargetId = null,
  onSelectEditorTarget,
}: AboutPageProps) {
  const { guildSettings, openDiscordModal, siteConfig: liveConfig, setActivePage } = useGuild();
  const config = previewConfig || liveConfig;
  const aboutCfg = config.aboutPage;
  const accent = config.theme.accentColor || '#DC143C';
  const communitySection = config.sections.find((s) => s.type === 'community')?.community;
  const whatsappUrl = communitySection?.whatsappUrl || PRIME_FLICK_WHATSAPP_URL;
  const displayGuildId = guildSettings.guildId || PRIME_FLICK_GUILD_ID;

  const [copiedGuildId, setCopiedGuildId] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const isSelected = editorActive && selectedTargetId === 'about_page';

  const handleCopyGuildId = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(displayGuildId);
      setCopiedGuildId(true);
      setTimeout(() => setCopiedGuildId(false), 1800);
    } catch {
      // ignore
    }
  };

  // STRICT TRUTH RULE: Display live guildLevel if present, otherwise strictly "Unavailable"
  const liveGuildLevelText =
    guildSettings.guildLevel !== null && guildSettings.guildLevel !== undefined
      ? `Level ${guildSettings.guildLevel}`
      : 'Unavailable';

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
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
          {aboutCfg.title}
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{aboutCfg.subtitle}</p>
      </div>

      {/* Guild Intro & Live Identity Card */}
      <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-6 sm:p-8 space-y-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-6 border-b border-zinc-200/80 dark:border-white/[0.08]">
          <div className="space-y-2.5">
            <PrimeFlickWideLogo branding={config.branding} accentColor={accent} />
            <p className="text-sm text-zinc-600 dark:text-zinc-300 max-w-2xl leading-relaxed">
              PRIME FLICK is a competitive Free Fire MAX guild based in Pakistan focused on disciplined squad play, verified player rosters, weekly Monday Glory tracking, and transparent community moderation.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <PrimeFlickEmblem size={48} customUrl={config.branding.logoUrl || null} />
            <PrimeFlickEmblem
              variant="artwork"
              size={48}
              customUrl={config.branding.emblemUrl || null}
              className="rounded-xl"
            />
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-4">
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">Guild ID</dt>
            <dd className="mt-1 flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-base font-bold text-zinc-950 dark:text-white">
                {displayGuildId}
              </span>
              <button
                type="button"
                onClick={handleCopyGuildId}
                aria-label="Copy Guild ID"
                className="min-w-[36px] min-h-[36px] rounded-lg bg-white dark:bg-white/[0.06] border border-zinc-200 dark:border-white/[0.09] flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:border-[#DC143C] cursor-pointer"
              >
                {copiedGuildId ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </dd>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-4">
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">Region &amp; Game</dt>
            <dd className="mt-1 inline-flex items-center gap-1.5 text-base font-semibold text-zinc-950 dark:text-white">
              <Globe className="w-4 h-4 shrink-0" style={{ color: accent }} />
              <span>Pakistan · Free Fire MAX</span>
            </dd>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-4">
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">Live Guild Level</dt>
            <dd className="mt-1 inline-flex items-center gap-1.5 font-mono-tabular text-base font-bold text-zinc-950 dark:text-white">
              <Award className="w-4 h-4 shrink-0" style={{ color: accent }} />
              <span>{liveGuildLevelText}</span>
            </dd>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-4">
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">Guild Leadership</dt>
            <dd className="mt-1 text-sm font-semibold text-zinc-950 dark:text-white truncate">
              {OWNER_EMAIL}
            </dd>
          </div>
        </dl>
      </div>

      {/* Guild Rules & How to Join */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-6 space-y-3 shadow-sm">
          <div className="flex items-center gap-2 font-display text-base font-bold text-zinc-950 dark:text-white">
            <ShieldCheck className="w-5 h-5 shrink-0" style={{ color: accent }} />
            <span>Guild Rules &amp; Behavior Guidelines</span>
          </div>
          <ul className="space-y-2 text-sm text-zinc-600 dark:text-zinc-300 list-disc pl-5 leading-relaxed">
            <li>Zero tolerance for hacks, scripts, third-party injectors, or unfair gameplay.</li>
            <li>Respect all guild members, moderators, and opponents in voice and text chat.</li>
            <li>No impersonation, fake UIDs, spam links, or sharing unauthorized accounts.</li>
            <li>Active participation in Guild Wars, Glory events, and squad coordination is encouraged.</li>
            <li>Use Report Center to submit private evidence for any rule violations.</li>
          </ul>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-6 space-y-3 shadow-sm">
          <div className="flex items-center gap-2 font-display text-base font-bold text-zinc-950 dark:text-white">
            <UserPlus className="w-5 h-5 shrink-0" style={{ color: accent }} />
            <span>How to Join PRIME FLICK</span>
          </div>
          <ol className="space-y-2 text-sm text-zinc-600 dark:text-zinc-300 list-decimal pl-5 leading-relaxed">
            <li>Sign in using your verified Google account.</li>
            <li>Upload a clear Free Fire MAX profile screenshot showing your UID, IGN, and avatar.</li>
            <li>Confirm your extracted player profile and submit your guild request.</li>
            <li>Connect with leadership via WhatsApp while your application is reviewed.</li>
          </ol>
        </div>
      </div>

      {/* Platform Systems & Features Overview */}
      <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-6 space-y-4 shadow-sm">
        <div className="flex items-center gap-2 font-display text-base font-bold text-zinc-950 dark:text-white">
          <Sparkles className="w-5 h-5 shrink-0" style={{ color: accent }} />
          <span>Platform Systems &amp; Features</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => !editorActive && setActivePage('player')}
            className="text-left p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] hover:border-[#DC143C] transition-colors cursor-pointer space-y-1.5"
          >
            <Users className="w-4 h-4" style={{ color: accent }} />
            <div className="text-sm font-bold text-zinc-950 dark:text-white">Verified Roster</div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Live verified player directory with avatars, IGNs, and UIDs.
            </p>
          </button>

          <button
            type="button"
            onClick={() => !editorActive && setActivePage('leaderboard')}
            className="text-left p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] hover:border-[#DC143C] transition-colors cursor-pointer space-y-1.5"
          >
            <Trophy className="w-4 h-4" style={{ color: accent }} />
            <div className="text-sm font-bold text-zinc-950 dark:text-white">Monday Leaderboard</div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Weekly Glory standings sorted highest to lowest.
            </p>
          </button>

          <button
            type="button"
            onClick={() => !editorActive && setActivePage('chat')}
            className="text-left p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] hover:border-[#DC143C] transition-colors cursor-pointer space-y-1.5"
          >
            <MessageSquare className="w-4 h-4" style={{ color: accent }} />
            <div className="text-sm font-bold text-zinc-950 dark:text-white">PRIME FLICK Chat</div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Real-time squad chat with @mentions, media clips, and pinned updates.
            </p>
          </button>

          <button
            type="button"
            onClick={() => !editorActive && setActivePage('report')}
            className="text-left p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] hover:border-[#DC143C] transition-colors cursor-pointer space-y-1.5"
          >
            <FileWarning className="w-4 h-4" style={{ color: accent }} />
            <div className="text-sm font-bold text-zinc-950 dark:text-white">Report Center</div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Private evidence uploads, category triage, and My Reports tracking.
            </p>
          </button>
        </div>
      </div>

      {/* Community Links */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div className="min-w-0">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">WhatsApp Community</div>
            <div className="mt-1 text-sm font-semibold text-zinc-950 dark:text-white">
              Official PRIME FLICK Group
            </div>
          </div>
          <a
            href={whatsappUrl}
            target={editorActive ? undefined : '_blank'}
            rel="noopener noreferrer"
            onClick={(e) => {
              if (editorActive) e.preventDefault();
            }}
            style={{ backgroundColor: accent }}
            className="min-h-[42px] px-4 py-2 rounded-xl hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Join WhatsApp</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div className="min-w-0">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Discord Server</div>
            <div className="mt-1 text-sm font-semibold text-zinc-950 dark:text-white">
              Join Discord (Coming Soon)
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!editorActive) openDiscordModal();
            }}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-zinc-900 dark:bg-white/[0.07] border border-zinc-300 dark:border-white/[0.1] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Disc className="w-4 h-4" style={{ color: accent }} />
            <span>Coming Soon</span>
          </button>
        </div>
      </div>

      {/* FAQ Accordion */}
      <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-6 space-y-3 shadow-sm">
        <div className="flex items-center gap-2 font-display text-base font-bold text-zinc-950 dark:text-white pb-1">
          <HelpCircle className="w-5 h-5 shrink-0" style={{ color: accent }} />
          <span>Frequently Asked Questions</span>
        </div>
        <div className="space-y-2">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div
                key={idx}
                className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  className="w-full min-h-[44px] px-4 py-3 text-left flex items-center justify-between gap-3 text-sm font-semibold text-zinc-950 dark:text-white cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-zinc-400 transition-transform duration-150 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 pb-3.5 text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed border-t border-zinc-200/70 dark:border-white/[0.06] pt-2.5">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Policy & Support Contact */}
      <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-950 dark:text-white">
            <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: accent }} />
            <span>{aboutCfg.policyTitle}</span>
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {aboutCfg.policyBody}
          </p>
        </div>
        <button
          type="button"
          onClick={() => !editorActive && setActivePage('report')}
          style={{ backgroundColor: accent }}
          className="min-h-[44px] px-4 py-2 rounded-xl text-white text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
        >
          Contact / Report Support
        </button>
      </div>
    </div>
  );
}
