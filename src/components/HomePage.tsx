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
  compact: 'space-y-4',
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
      // ignore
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
              ? 'ring-2 ring-[#DC143C] ring-offset-2 ring-offset-[#171717]'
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
      const overlayAlpha = Math.max(0.2, Math.min(0.95, (hero.overlayOpacity ?? 75) / 100));

      return (
        <div key={section.id} {...wrapProps}>
          {editorActive && (
            <div className="absolute top-2 right-2 z-20 px-2 py-0.5 rounded bg-black/80 border border-[#3A3A3A] text-[10px] font-mono text-white pointer-events-none">
              {section.label} {!section.visible ? '(Hidden)' : ''}
            </div>
          )}

          <section
            aria-label="PRIME FLICK Guild Showcase"
            className={`relative overflow-hidden ${radiusCls} border border-zinc-200 dark:border-[#3A3A3A] bg-zinc-900 dark:bg-[#171717]`}
          >
            {!backdropFailed && bannerSrc && (
              <img
                src={bannerSrc}
                alt="PRIME FLICK Guild Backdrop"
                referrerPolicy="no-referrer"
                onError={() => setBackdropFailed(true)}
                className="absolute inset-0 w-full h-full object-cover opacity-65"
              />
            )}
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(to bottom, rgba(0,0,0,${overlayAlpha}), rgba(0,0,0,${overlayAlpha * 0.92}), rgba(23,23,23,0.96))`,
              }}
              aria-hidden="true"
            />

            <div
              className="pointer-events-none absolute top-3 left-3 w-5 h-5 border-t-2 border-l-2"
              style={{ borderColor: accent }}
            />
            <div className="pointer-events-none absolute top-3 right-3 w-5 h-5 border-t-2 border-r-2 border-white/25" />
            <div className="pointer-events-none absolute bottom-3 left-3 w-5 h-5 border-b-2 border-l-2 border-white/25" />
            <div
              className="pointer-events-none absolute bottom-3 right-3 w-5 h-5 border-b-2 border-r-2"
              style={{ borderColor: accent }}
            />

            <div className="relative z-10 px-5 py-8 sm:px-8 sm:py-10 lg:px-10 lg:py-12">
              <div className="flex flex-col md:flex-row items-center md:items-start gap-6 lg:gap-8">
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
                  <div className="p-2 rounded-2xl bg-[#212121]/90 border border-[#3A3A3A] shadow-lg">
                    <PrimeFlickEmblem
                      variant="artwork"
                      size={112}
                      customUrl={config.branding.emblemUrl || null}
                      className="rounded-xl"
                    />
                  </div>
                  <span className="font-mono-tabular text-[11px] tracking-[0.2em] text-[#A1A1AA] uppercase">
                    {hero.gameTag}
                  </span>
                </div>

                <div className="flex-1 min-w-0 text-center md:text-left">
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs text-[#A1A1AA] mb-2">
                    <span>{hero.kickerText}</span>
                  </div>

                  <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white">
                    {hero.title}
                  </h1>

                  <p className="mt-2.5 text-sm sm:text-base text-[#A1A1AA] max-w-2xl leading-relaxed">
                    {hero.description}
                  </p>

                  {hero.showStatsGrid && (
                    <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="rounded-xl bg-[#212121]/90 border border-[#3A3A3A] px-4 py-3.5 text-left">
                        <div className="text-xs text-[#A1A1AA]">Guild Level</div>
                        <div className="mt-1 font-mono-tabular text-base sm:text-lg font-semibold text-white">
                          {levelDisplay}
                        </div>
                      </div>

                      <div className="rounded-xl bg-[#212121]/90 border border-[#3A3A3A] px-4 py-3.5 text-left">
                        <div className="text-xs text-[#A1A1AA]">Guild ID</div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="font-mono-tabular text-base sm:text-lg font-semibold text-white truncate">
                            {displayGuildId}
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyGuildId}
                            aria-label="Copy Guild ID"
                            className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-[#A1A1AA] hover:text-white hover:bg-[#303030] transition-colors cursor-pointer shrink-0"
                          >
                            {copiedId ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="rounded-xl bg-[#212121]/90 border border-[#3A3A3A] px-4 py-3.5 text-left">
                        <div className="text-xs text-[#A1A1AA]">Guild Glory</div>
                        <div className="mt-1 font-mono-tabular text-base sm:text-lg font-semibold text-white">
                          {guildSettings.guildGlory !== null && guildSettings.guildGlory !== undefined
                            ? guildSettings.guildGlory.toLocaleString()
                            : 'Weekly Update'}
                        </div>
                      </div>

                      <div className="rounded-xl bg-[#212121]/90 border border-[#3A3A3A] px-4 py-3.5 text-left">
                        <div className="text-xs text-[#A1A1AA]">Region</div>
                        <div className="mt-1 flex items-center gap-1.5 text-base sm:text-lg font-semibold text-white">
                          <MapPin className="w-4 h-4 shrink-0" style={{ color: accent }} />
                          <span className="truncate">{hero.regionLabel}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="mt-5 flex flex-wrap items-center justify-center md:justify-start gap-2.5">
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
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-white text-[#171717] text-sm font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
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
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-[#303030] border border-[#3A3A3A] text-white text-sm font-medium hover:bg-[#3A3A3A] transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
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
              <span className="px-2 py-0.5 rounded bg-black/80 border border-[#3A3A3A] text-[10px] font-mono text-white">
                {section.label} {!section.visible ? '(Hidden)' : ''}
              </span>
            </div>
          )}

          <section aria-label="Guild Community Channels" className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div
              className={`${radiusCls} bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-6 sm:p-7 flex flex-col justify-between gap-6`}
            >
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div
                    className="w-11 h-11 rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-center"
                    style={{ color: accent }}
                  >
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <span className="font-mono-tabular text-xs text-zinc-500 dark:text-[#A1A1AA]">
                    {c.whatsappStatus}
                  </span>
                </div>

                <h2 className="mt-5 text-xl font-bold text-zinc-900 dark:text-white">
                  {c.whatsappTitle}
                </h2>
                <p className="mt-2 text-sm text-zinc-600 dark:text-[#A1A1AA] leading-relaxed">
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
                className="w-full min-h-[46px] px-5 py-3 rounded-xl hover:opacity-90 text-white text-sm font-semibold tracking-wide inline-flex items-center justify-center gap-2 transition-opacity whitespace-nowrap"
              >
                <span>{c.whatsappButtonLabel}</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>

            <div
              className={`${radiusCls} bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-6 sm:p-7 flex flex-col justify-between gap-6`}
            >
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="w-11 h-11 rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-center text-zinc-700 dark:text-zinc-200">
                    <Disc className="w-5 h-5" />
                  </div>
                  <span className="font-mono-tabular text-xs text-zinc-500 dark:text-[#A1A1AA]">
                    {c.discordStatus}
                  </span>
                </div>

                <h2 className="mt-5 text-xl font-bold text-zinc-900 dark:text-white">
                  {c.discordTitle}
                </h2>
                <p className="mt-2 text-sm text-zinc-600 dark:text-[#A1A1AA] leading-relaxed">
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
                className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-zinc-900 dark:bg-[#212121] border border-zinc-300 dark:border-[#3A3A3A] hover:bg-zinc-800 dark:hover:bg-[#171717] text-white text-sm font-semibold tracking-wide inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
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
              <span className="px-2 py-0.5 rounded bg-black/80 border border-[#3A3A3A] text-[10px] font-mono text-white">
                {section.label} {!section.visible ? '(Hidden)' : ''}
              </span>
            </div>
          )}

          <section
            style={{ backgroundColor: cu.backgroundColor || undefined }}
            className={`${radiusCls} border border-zinc-200 dark:border-[#3A3A3A] bg-zinc-50 dark:bg-[#303030] p-6 sm:p-8 ${
              isCentered ? 'text-center' : 'grid grid-cols-1 md:grid-cols-2 gap-6 items-center'
            }`}
          >
            {cu.imageUrl && (isCentered || imageFirst) && (
              <div className={isCentered ? 'mb-5 max-w-2xl mx-auto' : ''}>
                <img
                  src={resolvePublicAssetUrl(cu.imageUrl) || ''}
                  alt={cu.heading}
                  className="w-full max-h-72 object-cover rounded-xl border border-[#3A3A3A]"
                />
              </div>
            )}

            <div className={isCentered ? 'max-w-2xl mx-auto space-y-3' : 'space-y-3'}>
              {cu.kicker && (
                <div
                  className="text-xs font-mono uppercase tracking-widest font-semibold"
                  style={{ color: accent }}
                >
                  {cu.kicker}
                </div>
              )}
              <h2 className="text-2xl font-bold text-zinc-900 dark:text-white">{cu.heading}</h2>
              <p className="text-sm text-zinc-600 dark:text-[#A1A1AA] leading-relaxed whitespace-pre-line">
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
                    className="min-h-[42px] px-5 py-2 rounded-xl text-white text-xs font-semibold tracking-wider uppercase inline-flex items-center gap-2 hover:opacity-90 cursor-pointer"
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
                  className="w-full max-h-72 object-cover rounded-xl border border-[#3A3A3A]"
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
          className={`relative overflow-hidden ${radiusCls} border border-zinc-200 dark:border-[#3A3A3A] bg-zinc-900 dark:bg-[#171717] shadow-xl`}
        >
          {/* Profile Banner Area (Real extracted wide banner in 3:1 responsive container — never stretched) */}
          <div className="relative w-full aspect-[3/1] min-h-[104px] max-h-44 bg-gradient-to-r from-[#18070B] via-[#2A0912] to-[#111114] overflow-hidden">
            {resolvedProfileBanner && !profileBannerFailed ? (
              <img
                src={resolvedProfileBanner}
                alt={`${displayProfile.ign} profile banner`}
                referrerPolicy="no-referrer"
                onError={() => setProfileBannerFailed(true)}
                className="w-full h-full object-cover object-center"
              />
            ) : (
              <div className="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/55 border border-zinc-800 text-[10px] font-mono text-zinc-400">
                Banner: Not detected
              </div>
            )}
            <div
              className="absolute inset-0 bg-gradient-to-t from-[#171717] via-[#171717]/35 to-transparent"
              aria-hidden="true"
            />
            {displayProfile.verified ? (
              <div className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-black/75 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5 backdrop-blur-sm">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Verified Free Fire Profile</span>
              </div>
            ) : (
              <div className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-black/75 border border-amber-500/45 text-[11px] font-semibold text-amber-300 inline-flex items-center gap-1.5 backdrop-blur-sm">
                <Clock className="w-3.5 h-3.5" />
                <span>Pending Verification</span>
              </div>
            )}
          </div>

          <div className="relative px-4 pb-5 sm:px-7 sm:pb-6 -mt-10 sm:-mt-12 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-end gap-3.5 sm:gap-4 min-w-0">
              {resolvedProfileAvatar && !profileAvatarFailed ? (
                <img
                  src={resolvedProfileAvatar}
                  alt={`${displayProfile.ign} avatar`}
                  referrerPolicy="no-referrer"
                  onError={() => setProfileAvatarFailed(true)}
                  className="w-20 h-20 sm:w-24 sm:h-24 aspect-square rounded-2xl object-contain object-center border-2 border-[#171717] ring-2 ring-[#DC143C]/65 bg-[#111114] p-0.5 shrink-0 shadow-lg"
                />
              ) : (
                <div className="w-20 h-20 sm:w-24 sm:h-24 aspect-square rounded-2xl border-2 border-[#171717] ring-2 ring-[#DC143C]/50 bg-[#111114] flex items-center justify-center shrink-0 shadow-lg p-2">
                  <PrimeFlickEmblem
                    size={58}
                    customUrl={config.branding.logoUrl || null}
                  />
                </div>
              )}

              <div className="min-w-0 pt-2">
                <h2 className="text-xl sm:text-2xl font-display font-bold text-white truncate">
                  {displayProfile.ign}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                  <span className="font-mono-tabular text-zinc-300">
                    ID: {displayProfile.uid}
                  </span>
                  {displayProfile.role && (
                    <span className="px-2 py-0.5 rounded bg-[#27272A] border border-[#3A3A3A] text-zinc-200 font-medium">
                      {displayProfile.role}
                    </span>
                  )}
                  <span className="font-mono-tabular">
                    {displayProfile.level !== null ? `Lvl ${displayProfile.level}` : 'Level: Not detected'}
                  </span>
                  {displayProfile.totalGlory !== null && (
                    <span className="font-mono-tabular text-emerald-400 font-semibold">
                      Glory: {displayProfile.totalGlory.toLocaleString()}
                    </span>
                  )}
                  {displayProfile.otherDetails?.guildName && (
                    <span className="text-zinc-300">
                      Guild: {displayProfile.otherDetails.guildName}
                    </span>
                  )}
                  {displayProfile.otherDetails?.likes !== null &&
                    displayProfile.otherDetails?.likes !== undefined && (
                      <span className="inline-flex items-center gap-1 font-mono-tabular text-zinc-300">
                        <Heart className="w-3 h-3 text-[#DC143C]" />
                        {displayProfile.otherDetails.likes.toLocaleString()}
                      </span>
                    )}
                  {displayProfile.otherDetails?.rank && (
                    <span className="text-amber-300 font-medium">
                      {displayProfile.otherDetails.rank}
                    </span>
                  )}
                  {displayProfile.otherDetails?.extraInfo && (
                    <span className="text-zinc-400">
                      {displayProfile.otherDetails.extraInfo}
                    </span>
                  )}
                </div>
                {!displayProfile.verified && (
                  <p className="mt-1.5 text-[11px] text-amber-300/90">
                    Pending Verification — UID &amp; profile authenticity check is in progress.
                  </p>
                )}
                {reprocessingProfile && (
                  <p className="mt-1.5 text-[11px] text-zinc-300">
                    Reprocessing saved Free Fire screenshot to extract verified square avatar &amp; banner...
                  </p>
                )}
                {reprocessError && (
                  <p className="mt-1.5 text-[11px] text-red-300">{reprocessError}</p>
                )}
                {reprocessSuccessMsg && (
                  <p className="mt-1.5 text-[11px] text-emerald-300">{reprocessSuccessMsg}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {ffProfile?.screenshotUrl && (
                <button
                  type="button"
                  disabled={reprocessingProfile}
                  onClick={() => void reprocessSavedProfileNow()}
                  className="min-h-[44px] px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-zinc-200 hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 transition-colors"
                >
                  <RotateCcw className={`w-3.5 h-3.5 text-[#DC143C] ${reprocessingProfile ? 'animate-spin' : ''}`} />
                  <span>{reprocessingProfile ? 'Fixing...' : 'Fix Avatar & Banner'}</span>
                </button>
              )}

              {displayProfile.verified ? (
                <button
                  type="button"
                  onClick={() => goPage('player')}
                  className="min-h-[44px] px-4 rounded-xl bg-[#27272A] hover:bg-[#323236] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  <span>View Players Roster</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#DC143C]" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setOnboardingModalOpen(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#27272A] hover:bg-[#323236] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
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
