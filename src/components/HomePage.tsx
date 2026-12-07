import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  Disc,
  Heart,
  MapPin,
  MessageCircle,
  RotateCcw,
  Shield,
  ShieldCheck,
  Trophy,
  Users,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import { PRIME_FLICK_GUILD_ID, PRIME_FLICK_WHATSAPP_URL } from '../lib/guildService';
import type { HomeSection, NavPage, SiteConfig } from '../types/guild';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

interface HomePageProps {
  previewConfig?: SiteConfig;
  editorActive?: boolean;
  selectedTargetId?: string | null;
  onSelectEditorTarget?: (targetId: string) => void;
  onNavigatePreview?: (page: NavPage) => void;
}

const SPACING_CLASS: Record<'compact' | 'normal' | 'relaxed', string> = {
  compact: 'space-y-5',
  normal: 'space-y-8',
  relaxed: 'space-y-12',
};

const RADIUS_CLASS: Record<'md' | 'lg' | 'xl' | '2xl', string> = {
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
};

export function HomePage({
  previewConfig,
  editorActive = false,
  selectedTargetId = null,
  onSelectEditorTarget,
  onNavigatePreview,
}: HomePageProps) {
  const {
    guildSettings,
    activeMembers,
    loadingData,
    openDiscordModal,
    setActivePage,
    verifiedMember,
    userProfile,
    setOnboardingModalOpen,
    reprocessingProfile,
    reprocessError,
    reprocessSuccessMsg,
    reprocessSavedProfileNow,
    siteConfig: liveConfig,
  } = useGuild();

  const config = previewConfig || liveConfig;
  const [copiedId, setCopiedId] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [profileBannerFailed, setProfileBannerFailed] = useState(false);
  const [profileAvatarFailed, setProfileAvatarFailed] = useState(false);

  const ffProfile = userProfile?.freeFireProfile ?? null;
  const pendingFfProfile = !verifiedMember ? ffProfile : null;
  const activeProfileBannerRaw = verifiedMember?.bannerUrl || ffProfile?.bannerUrl || null;
  const activeProfileAvatarRaw = verifiedMember?.avatarUrl || ffProfile?.avatarUrl || null;

  useEffect(() => {
    setProfileBannerFailed(false);
  }, [activeProfileBannerRaw]);

  useEffect(() => {
    setProfileAvatarFailed(false);
  }, [activeProfileAvatarRaw]);

  const accent = config.theme.accentColor || '#DC143C';
  const radiusCls = RADIUS_CLASS[config.theme.cardRadius || '2xl'];
  const spacingCls = SPACING_CLASS[config.theme.sectionSpacing || 'normal'];

  const goPage = (link: string) => {
    const clean = link.replace(/^#/, '') as NavPage;
    if (
      clean === 'home' ||
      clean === 'player' ||
      clean === 'leaderboard' ||
      clean === 'chat' ||
      clean === 'report' ||
      clean === 'my_reports' ||
      clean === 'about'
    ) {
      if (onNavigatePreview) {
        onNavigatePreview(clean);
      } else {
        setActivePage(clean);
      }
      return;
    }
    if (link.startsWith('https://') || link.startsWith('http://')) {
      window.location.href = link;
    }
  };

  const displayGuildId = guildSettings.guildId || PRIME_FLICK_GUILD_ID;

  const handleCopyGuildId = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(displayGuildId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const levelDisplay = loadingData
    ? 'Loading...'
    : guildSettings.guildLevel !== null
      ? `LVL ${guildSettings.guildLevel}`
      : 'Updated Weekly';

  const rosterCountDisplay = loadingData
    ? '—'
    : guildSettings.memberCount !== null
      ? `${guildSettings.memberCount}${guildSettings.maxMembers ? ` / ${guildSettings.maxMembers}` : ''}`
      : activeMembers.length > 0
        ? String(activeMembers.length)
        : 'Active Roster';

  const renderSection = (section: HomeSection) => {
    if (!section.visible && !editorActive) return null;

    const targetId = `section:${section.id}`;
    const isSelected = editorActive && selectedTargetId === targetId;

    const wrapProps = editorActive
      ? {
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            onSelectEditorTarget?.(targetId);
          },
          className: `relative transition-all cursor-pointer ${radiusCls} ${
            isSelected
              ? 'ring-2 ring-[#DC143C] ring-offset-2 ring-offset-[#09090D]'
              : 'hover:ring-2 hover:ring-[#DC143C]/60'
          } ${!section.visible ? 'opacity-45' : ''}`,
        }
      : {};

    if (section.type === 'hero' && section.hero) {
      const hero = section.hero;
      const bannerSrc = resolvePublicAssetUrl(
        config.branding.heroBannerUrl ||
          '/src/assets/images/guild_frame_backdrop_1795790121481.jpg'
      );
      const overlayAlpha = Math.max(0.32, Math.min(0.94, (hero.overlayOpacity ?? 75) / 100));

      return (
        <div key={section.id} {...wrapProps}>
          {editorActive && (
            <div className="absolute top-2 right-2 z-20 px-2 py-0.5 rounded bg-black/80 border border-white/15 text-[10px] font-mono text-white pointer-events-none">
              {section.label} {!section.visible ? '(Hidden)' : ''}
            </div>
          )}

          <section
            aria-label="PRIME FLICK Guild Showcase"
            className={`relative overflow-hidden ${radiusCls} border border-zinc-200/80 dark:border-white/[0.1] bg-[#0B0B10] shadow-xl`}
          >
            {!backdropFailed && bannerSrc && (
              <img
                src={bannerSrc}
                alt="PRIME FLICK Guild Backdrop"
                referrerPolicy="no-referrer"
                onError={() => setBackdropFailed(true)}
                className="absolute inset-0 w-full h-full object-cover opacity-60"
              />
            )}
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(135deg, rgba(8,8,12,${overlayAlpha}) 0%, rgba(12,12,18,${overlayAlpha * 0.88}) 52%, rgba(9,9,13,0.97) 100%)`,
              }}
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-35 blur-3xl"
              style={{ backgroundColor: accent }}
              aria-hidden="true"
            />

            {/* Precision Tactical Corner Brackets */}
            <div
              className="pointer-events-none absolute top-3.5 left-3.5 w-5 h-5 border-t-2 border-l-2"
              style={{ borderColor: accent }}
            />
            <div className="pointer-events-none absolute top-3.5 right-3.5 w-5 h-5 border-t-2 border-r-2 border-white/20" />
            <div className="pointer-events-none absolute bottom-3.5 left-3.5 w-5 h-5 border-b-2 border-l-2 border-white/20" />
            <div
              className="pointer-events-none absolute bottom-3.5 right-3.5 w-5 h-5 border-b-2 border-r-2"
              style={{ borderColor: accent }}
            />

            <div className="relative z-10 px-5 py-8 sm:px-8 sm:py-10 lg:px-11 lg:py-12">
              <div className="flex flex-col md:flex-row items-center md:items-start gap-7 lg:gap-9">
                <div
                  onClick={
                    editorActive
                      ? (e) => {
                          e.stopPropagation();
                          onSelectEditorTarget?.('branding');
                        }
                      : undefined
                  }
                  className="flex flex-col items-center gap-3 shrink-0"
                >
                  <div className="p-2 rounded-2xl bg-[#0D0D13]/95 border border-white/[0.12] shadow-[0_12px_32px_rgba(0,0,0,0.6)]">
                    <PrimeFlickEmblem
                      variant="artwork"
                      size={112}
                      customUrl={config.branding.emblemUrl || null}
                      className="rounded-xl"
                    />
                  </div>
                  <span className="font-mono-tabular text-[11px] tracking-[0.2em] text-zinc-400 uppercase">
                    {hero.gameTag}
                  </span>
                </div>

                <div className="flex-1 min-w-0 text-center md:text-left">
                  <div className="inline-flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-zinc-300/90 mb-2">
                    <span className="w-4 h-[2px] inline-block" style={{ backgroundColor: accent }} />
                    <span>{hero.kickerText}</span>
                  </div>

                  <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold tracking-tight text-white text-balance leading-[1.12]">
                    {hero.title}
                  </h1>

                  <p className="mt-3 text-sm sm:text-base text-zinc-300 max-w-2xl leading-relaxed">
                    {hero.description}
                  </p>

                  {hero.showStatsGrid && (
                    <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="rounded-xl bg-white/[0.04] backdrop-blur-sm border border-white/[0.09] px-4 py-3.5 text-left">
                        <div className="text-[11px] font-medium text-zinc-400">Guild Level</div>
                        <div className="mt-1 font-mono-tabular text-base sm:text-lg font-bold text-white">
                          {levelDisplay}
                        </div>
                      </div>

                      <div className="rounded-xl bg-white/[0.04] backdrop-blur-sm border border-white/[0.09] px-4 py-3.5 text-left">
                        <div className="text-[11px] font-medium text-zinc-400">Guild ID</div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="font-mono-tabular text-base sm:text-lg font-bold text-white truncate">
                            {displayGuildId}
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyGuildId}
                            aria-label="Copy Guild ID"
                            className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                          >
                            {copiedId ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="rounded-xl bg-white/[0.04] backdrop-blur-sm border border-white/[0.09] px-4 py-3.5 text-left">
                        <div className="text-[11px] font-medium text-zinc-400">Guild Glory</div>
                        <div className="mt-1 font-mono-tabular text-base sm:text-lg font-bold text-white">
                          {guildSettings.guildGlory !== null && guildSettings.guildGlory !== undefined
                            ? guildSettings.guildGlory.toLocaleString()
                            : 'Weekly Update'}
                        </div>
                      </div>

                      <div className="rounded-xl bg-white/[0.04] backdrop-blur-sm border border-white/[0.09] px-4 py-3.5 text-left">
                        <div className="text-[11px] font-medium text-zinc-400">Region</div>
                        <div className="mt-1 flex items-center gap-1.5 text-base sm:text-lg font-bold text-white">
                          <MapPin className="w-4 h-4 shrink-0" style={{ color: accent }} />
                          <span className="truncate">{hero.regionLabel}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="mt-6 flex flex-wrap items-center justify-center md:justify-start gap-3">
                    {hero.primaryButtonLabel && (
                      <button
                        type="button"
                        onClick={(e) => {
                          if (editorActive) {
                            e.stopPropagation();
                            onSelectEditorTarget?.(targetId);
                            return;
                          }
                          goPage(hero.primaryButtonLink);
                        }}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white text-zinc-950 text-sm font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 shadow-lg"
                      >
                        <Users className="w-4 h-4" />
                        <span>{hero.primaryButtonLabel}</span>
                        <span className="font-mono-tabular text-xs text-zinc-600">
                          ({rosterCountDisplay})
                        </span>
                      </button>
                    )}

                    {hero.secondaryButtonLabel && (
                      <button
                        type="button"
                        onClick={(e) => {
                          if (editorActive) {
                            e.stopPropagation();
                            onSelectEditorTarget?.(targetId);
                            return;
                          }
                          goPage(hero.secondaryButtonLink);
                        }}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white/[0.08] border border-white/[0.14] text-white text-sm font-medium hover:bg-white/[0.14] transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Trophy className="w-4 h-4" style={{ color: accent }} />
                        <span>{hero.secondaryButtonLabel}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      );
    }

    if (section.type === 'community' && section.community) {
      const c = section.community;
      return (
        <div key={section.id} {...wrapProps}>
          {editorActive && (
            <div className="mb-1.5 flex justify-end">
              <span className="px-2 py-0.5 rounded bg-black/80 border border-white/15 text-[10px] font-mono text-white">
                {section.label} {!section.visible ? '(Hidden)' : ''}
              </span>
            </div>
          )}

          <section aria-label="Guild Community Channels" className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div
              className={`${radiusCls} bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-6 sm:p-7 flex flex-col justify-between gap-6 shadow-sm`}
            >
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div
                    className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.08] flex items-center justify-center"
                    style={{ color: accent }}
                  >
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <span className="font-mono-tabular text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    {c.whatsappStatus}
                  </span>
                </div>

                <h2 className="mt-5 font-display text-xl font-bold text-zinc-950 dark:text-white">
                  {c.whatsappTitle}
                </h2>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {c.whatsappDescription}
                </p>
              </div>

              <a
                href={c.whatsappUrl || PRIME_FLICK_WHATSAPP_URL}
                target={editorActive ? undefined : '_blank'}
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (editorActive) {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectEditorTarget?.(targetId);
                  }
                }}
                style={{ backgroundColor: accent }}
                className="w-full min-h-[46px] px-5 py-3 rounded-xl hover:opacity-95 text-white text-sm font-semibold tracking-wide inline-flex items-center justify-center gap-2 transition-opacity whitespace-nowrap"
              >
                <span>{c.whatsappButtonLabel}</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>

            <div
              className={`${radiusCls} bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-6 sm:p-7 flex flex-col justify-between gap-6 shadow-sm`}
            >
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.08] flex items-center justify-center text-zinc-700 dark:text-zinc-200">
                    <Disc className="w-5 h-5" />
                  </div>
                  <span className="font-mono-tabular text-xs text-zinc-500 dark:text-zinc-400">
                    {c.discordStatus}
                  </span>
                </div>

                <h2 className="mt-5 font-display text-xl font-bold text-zinc-950 dark:text-white">
                  {c.discordTitle}
                </h2>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {c.discordDescription}
                </p>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  if (editorActive) {
                    e.stopPropagation();
                    onSelectEditorTarget?.(targetId);
                    return;
                  }
                  openDiscordModal();
                }}
                className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-zinc-900 dark:bg-white/[0.06] border border-zinc-300 dark:border-white/[0.1] hover:bg-zinc-800 dark:hover:bg-white/[0.1] text-white text-sm font-semibold tracking-wide inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Shield className="w-4 h-4" style={{ color: accent }} />
                <span>{c.discordButtonLabel}</span>
              </button>
            </div>
          </section>
        </div>
      );
    }

    if (section.type === 'custom' && section.custom) {
      const cu = section.custom;
      const isCentered = cu.layout === 'centered' || cu.layout === 'banner';
      const imageFirst = cu.layout === 'split-left';

      return (
        <div key={section.id} {...wrapProps}>
          {editorActive && (
            <div className="mb-1.5 flex justify-end">
              <span className="px-2 py-0.5 rounded bg-black/80 border border-white/15 text-[10px] font-mono text-white">
                {section.label} {!section.visible ? '(Hidden)' : ''}
              </span>
            </div>
          )}

          <section
            style={{ backgroundColor: cu.backgroundColor || undefined }}
            className={`${radiusCls} border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-6 sm:p-8 shadow-sm ${
              isCentered ? 'text-center' : 'grid grid-cols-1 md:grid-cols-2 gap-6 items-center'
            }`}
          >
            {cu.imageUrl && (isCentered || imageFirst) && (
              <div className={isCentered ? 'mb-5 max-w-2xl mx-auto' : ''}>
                <img
                  src={resolvePublicAssetUrl(cu.imageUrl) || ''}
                  alt={cu.heading}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-72 object-cover rounded-xl border border-zinc-200 dark:border-white/[0.1]"
                />
              </div>
            )}

            <div className={isCentered ? 'max-w-2xl mx-auto space-y-3' : 'space-y-3'}>
              {cu.kicker && (
                <div
                  className="text-xs font-mono-tabular uppercase tracking-widest font-semibold"
                  style={{ color: accent }}
                >
                  {cu.kicker}
                </div>
              )}
              <h2 className="font-display text-2xl font-bold text-zinc-950 dark:text-white">
                {cu.heading}
              </h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed whitespace-pre-line">
                {cu.body}
              </p>
              {cu.buttonLabel && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      if (editorActive) {
                        e.stopPropagation();
                        onSelectEditorTarget?.(targetId);
                        return;
                      }
                      goPage(cu.buttonLink || 'player');
                    }}
                    style={{ backgroundColor: accent }}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl text-white text-xs font-semibold tracking-wider uppercase inline-flex items-center gap-2 hover:opacity-95 cursor-pointer whitespace-nowrap"
                  >
                    <span>{cu.buttonLabel}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {cu.imageUrl && !isCentered && !imageFirst && (
              <div>
                <img
                  src={resolvePublicAssetUrl(cu.imageUrl) || ''}
                  alt={cu.heading}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-72 object-cover rounded-xl border border-zinc-200 dark:border-white/[0.1]"
                />
              </div>
            )}
          </section>
        </div>
      );
    }

    return null;
  };

  const resolvedProfileBanner = activeProfileBannerRaw
    ? resolvePublicAssetUrl(activeProfileBannerRaw)
    : null;
  const resolvedProfileAvatar = activeProfileAvatarRaw
    ? resolvePublicAssetUrl(activeProfileAvatarRaw)
    : null;

  const displayProfile = verifiedMember
    ? {
        ign: verifiedMember.ign,
        uid: verifiedMember.uid,
        level: verifiedMember.level,
        role: verifiedMember.role,
        totalGlory: verifiedMember.totalGlory,
        otherDetails: ffProfile?.otherDetails ?? null,
        verified: true,
      }
    : pendingFfProfile
      ? {
          ign: pendingFfProfile.ign,
          uid: pendingFfProfile.uid,
          level: pendingFfProfile.level,
          role: null,
          totalGlory: null,
          otherDetails: pendingFfProfile.otherDetails ?? null,
          verified: false,
        }
      : null;

  return (
    <div className={spacingCls}>
      {displayProfile && !editorActive && (
        <section
          aria-label={
            displayProfile.verified
              ? 'Verified Free Fire Player Profile'
              : 'Free Fire Player Profile (Pending Verification)'
          }
          className={`relative overflow-hidden ${radiusCls} border border-zinc-200/90 dark:border-white/[0.1] bg-white dark:bg-[#121218] shadow-lg`}
        >
          <div className="relative w-full aspect-[3/1] min-h-[104px] max-h-44 bg-gradient-to-r from-[#140509] via-[#260911] to-[#0D0D12] overflow-hidden">
            {resolvedProfileBanner && !profileBannerFailed ? (
              <img
                src={resolvedProfileBanner}
                alt={`${displayProfile.ign} profile banner`}
                referrerPolicy="no-referrer"
                onError={() => setProfileBannerFailed(true)}
                className="w-full h-full object-cover object-center"
              />
            ) : (
              <div className="absolute top-3 left-3 text-[11px] font-mono-tabular text-zinc-400">
                Custom banner available in Account
              </div>
            )}
            <div
              className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent"
              aria-hidden="true"
            />
            <div className="absolute top-3 right-3">
              {displayProfile.verified ? (
                <div className="px-2.5 py-1 rounded-lg bg-black/75 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5 backdrop-blur-sm">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verified Profile</span>
                </div>
              ) : (
                <div className="px-2.5 py-1 rounded-lg bg-black/75 border border-amber-500/45 text-[11px] font-semibold text-amber-300 inline-flex items-center gap-1.5 backdrop-blur-sm">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Pending Verification</span>
                </div>
              )}
            </div>
          </div>

          <div className="relative px-4 pb-5 sm:px-7 sm:pb-6 -mt-10 sm:-mt-12 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-end gap-3.5 sm:gap-4 min-w-0">
              {resolvedProfileAvatar && !profileAvatarFailed ? (
                <img
                  src={resolvedProfileAvatar}
                  alt={`${displayProfile.ign} avatar`}
                  referrerPolicy="no-referrer"
                  onError={() => setProfileAvatarFailed(true)}
                  className="w-20 h-20 sm:w-24 sm:h-24 aspect-square rounded-2xl object-contain object-center border-2 border-white dark:border-[#121218] ring-2 ring-[#DC143C]/70 bg-black p-0.5 shrink-0 shadow-lg"
                />
              ) : (
                <div className="w-20 h-20 sm:w-24 sm:h-24 aspect-square rounded-2xl border-2 border-white dark:border-[#121218] ring-2 ring-[#DC143C]/55 bg-[#101015] flex items-center justify-center shrink-0 shadow-lg p-2">
                  <PrimeFlickEmblem
                    size={58}
                    customUrl={config.branding.logoUrl || null}
                  />
                </div>
              )}

              <div className="min-w-0 pt-2">
                <h2 className="text-xl sm:text-2xl font-display font-bold text-zinc-950 dark:text-white truncate">
                  {displayProfile.ign}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                  <span className="font-mono-tabular font-medium text-zinc-800 dark:text-zinc-200">
                    UID {displayProfile.uid}
                  </span>
                  {displayProfile.role && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-200">
                        {displayProfile.role}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {displayProfile.level !== null ? `Lvl ${displayProfile.level}` : 'Level N/A'}
                  </span>
                  {displayProfile.totalGlory !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular text-emerald-600 dark:text-emerald-400 font-semibold">
                        {displayProfile.totalGlory.toLocaleString()} Glory
                      </span>
                    </>
                  )}
                  {displayProfile.otherDetails?.guildName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{displayProfile.otherDetails.guildName}</span>
                    </>
                  )}
                  {displayProfile.otherDetails?.likes !== null &&
                    displayProfile.otherDetails?.likes !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono-tabular">
                          <Heart className="w-3 h-3 text-[#DC143C]" />
                          {displayProfile.otherDetails.likes.toLocaleString()}
                        </span>
                      </>
                    )}
                  {displayProfile.otherDetails?.rank && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-600 dark:text-amber-300 font-medium">
                        {displayProfile.otherDetails.rank}
                      </span>
                    </>
                  )}
                </div>
                {!displayProfile.verified && (
                  <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-300/90">
                    Pending Verification — UID &amp; profile authenticity check is in progress.
                  </p>
                )}
                {reprocessingProfile && (
                  <p className="mt-1.5 text-[11px] text-zinc-600 dark:text-zinc-300">
                    Reprocessing saved Free Fire screenshot to extract verified avatar &amp; banner...
                  </p>
                )}
                {reprocessError && (
                  <p className="mt-1.5 text-[11px] text-[#DC143C] dark:text-red-300">{reprocessError}</p>
                )}
                {reprocessSuccessMsg && (
                  <p className="mt-1.5 text-[11px] text-emerald-600 dark:text-emerald-300">
                    {reprocessSuccessMsg}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {ffProfile?.screenshotUrl && (
                <button
                  type="button"
                  disabled={reprocessingProfile}
                  onClick={() => void reprocessSavedProfileNow()}
                  className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.1] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C]/60 text-xs font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 transition-colors whitespace-nowrap"
                >
                  <RotateCcw
                    className={`w-3.5 h-3.5 text-[#DC143C] ${reprocessingProfile ? 'animate-spin' : ''}`}
                  />
                  <span>{reprocessingProfile ? 'Fixing...' : 'Fix Avatar & Banner'}</span>
                </button>
              )}

              {displayProfile.verified ? (
                <button
                  type="button"
                  onClick={() => goPage('player')}
                  className="min-h-[44px] px-4 rounded-xl bg-zinc-900 dark:bg-white/[0.08] hover:bg-zinc-800 dark:hover:bg-white/[0.14] border border-zinc-300 dark:border-white/[0.12] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors whitespace-nowrap"
                >
                  <span>Players Roster</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#DC143C]" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setOnboardingModalOpen(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-zinc-900 dark:bg-white/[0.08] hover:bg-zinc-800 dark:hover:bg-white/[0.14] border border-zinc-300 dark:border-white/[0.12] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors whitespace-nowrap"
                >
                  <span>Verification Status</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#DC143C]" />
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {config.sections.map((section) => renderSection(section))}
    </div>
  );
}
