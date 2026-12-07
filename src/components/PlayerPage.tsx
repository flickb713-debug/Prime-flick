import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  RotateCcw,
  Search,
  ShieldCheck,
  User,
  Users,
  X,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import type { GuildMember, GuildRole, SiteConfig } from '../types/guild';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

const ROLE_FILTERS: Array<'All' | GuildRole> = [
  'All',
  'Leader',
  'Acting Leader',
  'Officer',
  'Elder',
  'Member',
];

function PlayerAvatar({
  member,
  fallbackAvatarUrl,
  logoUrl,
  size = 56,
}: {
  member: Pick<GuildMember, 'ign' | 'avatarUrl'>;
  fallbackAvatarUrl?: string | null;
  logoUrl?: string | null;
  size?: number;
}) {
  const resolvedSrc = resolvePublicAssetUrl(member.avatarUrl || fallbackAvatarUrl || null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  if (resolvedSrc && !failed) {
    return (
      <img
        src={resolvedSrc}
        alt={`${member.ign} avatar`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        style={{ width: size, height: size }}
        className="aspect-square rounded-xl object-contain object-center border border-zinc-200 dark:border-white/[0.1] bg-black p-0.5 shrink-0"
      />
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className="aspect-square rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-slate-100 dark:bg-[#171720] flex items-center justify-center p-1.5 shrink-0"
    >
      <PrimeFlickEmblem size={Math.max(22, Math.round(size * 0.68))} customUrl={logoUrl || null} />
    </div>
  );
}

interface PlayerPageProps {
  previewConfig?: SiteConfig;
  editorActive?: boolean;
  selectedTargetId?: string | null;
  onSelectEditorTarget?: (targetId: string) => void;
}

export function PlayerPage({
  previewConfig,
  editorActive = false,
  selectedTargetId = null,
  onSelectEditorTarget,
}: PlayerPageProps) {
  const {
    activeMembers,
    loadingData,
    setOnboardingModalOpen,
    user,
    verifiedMember,
    userProfile,
    reprocessingProfile,
    reprocessError,
    reprocessSuccessMsg,
    reprocessSavedProfileNow,
    signInGoogle,
    siteConfig: liveConfig,
  } = useGuild();

  const config = previewConfig || liveConfig;
  const pageCfg = config.playersPage;
  const accent = config.theme.accentColor || '#DC143C';
  const myFfProfile = userProfile?.freeFireProfile ?? null;
  const myAvatarUrl = verifiedMember?.avatarUrl || myFfProfile?.avatarUrl || null;
  const myBannerUrl = resolvePublicAssetUrl(
    verifiedMember?.bannerUrl || myFfProfile?.bannerUrl || null
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'All' | GuildRole>('All');
  const [selectedMember, setSelectedMember] = useState<GuildMember | null>(null);
  const [modalBannerFailed, setModalBannerFailed] = useState(false);
  const [myBannerFailed, setMyBannerFailed] = useState(false);
  const [copiedUid, setCopiedUid] = useState<string | null>(null);

  useEffect(() => {
    setMyBannerFailed(false);
  }, [myBannerUrl]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeMembers
      .filter((m) => (roleFilter === 'All' ? true : m.role === roleFilter))
      .filter((m) => {
        if (!q) return true;
        return m.ign.toLowerCase().includes(q) || m.uid.toLowerCase().includes(q);
      })
      .sort((a, b) => (b.totalGlory ?? 0) - (a.totalGlory ?? 0));
  }, [activeMembers, roleFilter, searchQuery]);

  const copyUid = async (uid: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedUid(uid);
      setTimeout(() => setCopiedUid(null), 1600);
    } catch {
      // ignore
    }
  };

  const gridClass =
    pageCfg.layout === 'list'
      ? 'grid grid-cols-1 gap-3'
      : pageCfg.layout === 'grid-2'
        ? 'grid grid-cols-1 sm:grid-cols-2 gap-4'
        : 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4';

  const isSelected = editorActive && selectedTargetId === 'players_page';

  return (
    <div
      onClick={
        editorActive
          ? (e) => {
              e.stopPropagation();
              onSelectEditorTarget?.('players_page');
            }
          : undefined
      }
      className={`space-y-6 rounded-2xl transition-all ${
        editorActive ? 'p-3 cursor-pointer hover:ring-2 hover:ring-[#DC143C]/60' : ''
      } ${isSelected ? 'ring-2 ring-[#DC143C]' : ''}`}
    >
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
            {pageCfg.title}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{pageCfg.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs font-mono-tabular text-zinc-500 dark:text-zinc-400">
            {loadingData
              ? 'Loading roster...'
              : `${filteredMembers.length} of ${activeMembers.length} registered`}
          </div>
          {!editorActive &&
            (verifiedMember ? (
              <button
                type="button"
                onClick={() => {
                  setModalBannerFailed(false);
                  setSelectedMember(verifiedMember);
                }}
                style={{ backgroundColor: accent }}
                className="min-h-[42px] px-4 py-2 rounded-xl hover:opacity-95 text-white text-xs font-semibold cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 shadow-sm"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>My Verified Profile</span>
              </button>
            ) : user ? (
              <button
                type="button"
                onClick={() => setOnboardingModalOpen(true)}
                style={{ backgroundColor: accent }}
                className="min-h-[42px] px-4 py-2 rounded-xl hover:opacity-95 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shadow-sm"
              >
                Verify / Submit Profile
              </button>
            ) : (
              <button
                type="button"
                onClick={signInGoogle}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-zinc-900 dark:bg-white/[0.08] border border-zinc-300 dark:border-white/[0.12] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Sign In to Verify
              </button>
            ))}
        </div>
      </div>

      {/* Signed-in Player's Own Extracted Profile Card */}
      {!editorActive && (verifiedMember || myFfProfile) && (
        <section
          aria-label="My Free Fire Profile"
          className="rounded-2xl border border-zinc-200/90 dark:border-white/[0.1] bg-white dark:bg-[#121218] overflow-hidden shadow-md"
        >
          <div className="relative w-full aspect-[3/1] min-h-[88px] max-h-36 bg-gradient-to-r from-[#140509] via-[#260911] to-[#0D0D12] overflow-hidden">
            {myBannerUrl && !myBannerFailed ? (
              <img
                src={myBannerUrl}
                alt="My Free Fire profile banner"
                referrerPolicy="no-referrer"
                onError={() => setMyBannerFailed(true)}
                className="w-full h-full object-cover object-center"
              />
            ) : (
              <div className="absolute top-2.5 left-3 text-[11px] font-mono-tabular text-zinc-400">
                Custom banner available in Account
              </div>
            )}
            <div
              className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent"
              aria-hidden="true"
            />
            <div className="absolute top-2.5 right-3">
              {verifiedMember ? (
                <span className="px-2.5 py-1 rounded-lg bg-black/75 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5 backdrop-blur-sm">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verified</span>
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-black/75 border border-amber-500/45 text-[11px] font-semibold text-amber-300 inline-flex items-center gap-1.5 backdrop-blur-sm">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Pending Verification</span>
                </span>
              )}
            </div>
          </div>

          <div className="relative px-4 pb-4 sm:px-6 sm:pb-5 -mt-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-end gap-3.5 min-w-0">
              <PlayerAvatar
                member={{
                  ign: verifiedMember?.ign || myFfProfile?.ign || 'Player',
                  avatarUrl: myAvatarUrl,
                }}
                logoUrl={config.branding.logoUrl || null}
                size={68}
              />
              <div className="min-w-0 pt-1">
                <h2 className="text-lg sm:text-xl font-display font-bold text-zinc-950 dark:text-white truncate">
                  {verifiedMember?.ign || myFfProfile?.ign || 'Not detected'}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                  <span className="font-mono-tabular text-zinc-800 dark:text-zinc-200">
                    UID {verifiedMember?.uid || myFfProfile?.uid || 'Not detected'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    Lvl{' '}
                    {(verifiedMember?.level ?? myFfProfile?.level) !== null &&
                    (verifiedMember?.level ?? myFfProfile?.level) !== undefined
                      ? verifiedMember?.level ?? myFfProfile?.level
                      : 'N/A'}
                  </span>
                  {myFfProfile?.otherDetails?.rank && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-600 dark:text-amber-300 font-medium">
                        {myFfProfile.otherDetails.rank}
                      </span>
                    </>
                  )}
                  {myFfProfile?.otherDetails?.guildName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{myFfProfile.otherDetails.guildName}</span>
                    </>
                  )}
                </div>
                {reprocessError && (
                  <p className="mt-1.5 text-[11px] text-[#DC143C] dark:text-red-300">
                    {reprocessError}
                  </p>
                )}
                {reprocessSuccessMsg && (
                  <p className="mt-1.5 text-[11px] text-emerald-600 dark:text-emerald-300">
                    {reprocessSuccessMsg}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {myFfProfile?.screenshotUrl && (
                <button
                  type="button"
                  disabled={reprocessingProfile}
                  onClick={() => void reprocessSavedProfileNow()}
                  className="min-h-[42px] px-3.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.1] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C]/60 text-xs font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 transition-colors whitespace-nowrap"
                >
                  <RotateCcw
                    className={`w-3.5 h-3.5 text-[#DC143C] ${reprocessingProfile ? 'animate-spin' : ''}`}
                  />
                  <span>{reprocessingProfile ? 'Fixing...' : 'Fix Avatar & Banner'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setOnboardingModalOpen(true)}
                className="min-h-[42px] px-4 rounded-xl bg-zinc-900 dark:bg-white/[0.08] hover:bg-zinc-800 dark:hover:bg-white/[0.14] border border-zinc-300 dark:border-white/[0.12] text-xs font-semibold text-white cursor-pointer shrink-0 transition-colors whitespace-nowrap"
              >
                {verifiedMember ? 'Update Verification' : 'Verification Status'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Search & Role Filter */}
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search player by IGN or Free Fire UID..."
            className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.09] text-sm text-zinc-950 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#DC143C]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {pageCfg.showRoleFilter && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.08] overflow-x-auto pf-no-scrollbar">
            {ROLE_FILTERS.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setRoleFilter(role)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  roleFilter === role
                    ? 'bg-[#DC143C] text-white shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                {role}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Loading Skeleton */}
      {loadingData && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="h-36 rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.07] animate-pulse p-5 flex flex-col justify-between"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-xl bg-zinc-200 dark:bg-white/[0.06]" />
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-28 rounded bg-zinc-200 dark:bg-white/[0.06]" />
                  <div className="h-3 w-20 rounded bg-zinc-200 dark:bg-white/[0.05]" />
                </div>
              </div>
              <div className="h-3 w-full rounded bg-zinc-200 dark:bg-white/[0.05]" />
            </div>
          ))}
        </div>
      )}

      {/* True Empty Roster */}
      {!loadingData && activeMembers.length === 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.08] p-10 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-white/[0.04] border border-zinc-200 dark:border-white/[0.08] flex items-center justify-center text-zinc-500 dark:text-zinc-400">
            <Users className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
              No Registered Guild Players Yet
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Verified PRIME FLICK members will appear here automatically after verifying their Free
              Fire MAX profile screenshot.
            </p>
          </div>
        </div>
      )}

      {/* Filtered Empty State */}
      {!loadingData && activeMembers.length > 0 && filteredMembers.length === 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.08] p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-zinc-950 dark:text-white">
            No matching players found
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Try clearing your search query or switching back to All roles.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setRoleFilter('All');
            }}
            className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:border-[#DC143C] cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      )}

      {/* Player Cards Grid */}
      {!loadingData && filteredMembers.length > 0 && (
        <div className={gridClass}>
          {filteredMembers.map((member) => (
            <div
              key={member.uid}
              role="button"
              tabIndex={0}
              style={{ backgroundColor: pageCfg.cardBgColor || undefined }}
              onClick={(e) => {
                if (editorActive) return;
                e.stopPropagation();
                setModalBannerFailed(false);
                setSelectedMember(member);
              }}
              onKeyDown={(e) => {
                if (editorActive) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setModalBannerFailed(false);
                  setSelectedMember(member);
                }
              }}
              className="group rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] hover:border-[#DC143C]/45 p-5 transition-all duration-150 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC143C] shadow-sm hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <PlayerAvatar
                    member={member}
                    fallbackAvatarUrl={
                      (user && member.userUid === user.uid) ||
                      (verifiedMember && member.uid === verifiedMember.uid)
                        ? myAvatarUrl
                        : null
                    }
                    logoUrl={config.branding.logoUrl || null}
                    size={56}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white truncate">
                        {member.ign}
                      </h2>
                      {member.verified && (
                        <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: accent }} />
                      )}
                    </div>
                    {pageCfg.showLevel && (
                      <div className="mt-0.5 font-mono-tabular text-xs text-zinc-600 dark:text-zinc-300">
                        Lvl {member.level !== null ? member.level : 'Unavailable'}
                      </div>
                    )}
                    <div className="mt-0.5 font-mono-tabular text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      UID {member.uid}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => copyUid(member.uid, e)}
                  aria-label={`Copy UID ${member.uid}`}
                  className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
                >
                  {copiedUid === member.uid ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <div className="mt-4 pt-3 border-t border-zinc-200/80 dark:border-white/[0.07] flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {member.role}
                </span>
                {pageCfg.showGlory && (
                  <span className="font-mono-tabular font-semibold text-zinc-950 dark:text-white">
                    {member.totalGlory !== null ? member.totalGlory.toLocaleString() : '0'}{' '}
                    <span className="text-zinc-500 dark:text-zinc-400 font-normal">Glory</span>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Individual Player Profile Modal */}
      {selectedMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm pf-fade-enter"
          onClick={() => setSelectedMember(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.1] overflow-hidden shadow-2xl pf-modal-enter"
            onClick={(e) => e.stopPropagation()}
          >
            {selectedMember.bannerUrl && !modalBannerFailed && (
              <div className="relative aspect-[3/1] max-h-40 w-full bg-[#09090D] overflow-hidden">
                <img
                  src={resolvePublicAssetUrl(selectedMember.bannerUrl) || selectedMember.bannerUrl}
                  alt={`${selectedMember.ign} banner`}
                  referrerPolicy="no-referrer"
                  onError={() => setModalBannerFailed(true)}
                  className="w-full h-full object-cover object-center"
                />
                <div
                  className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent"
                  aria-hidden="true"
                />
              </div>
            )}
            <div className="p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <PlayerAvatar
                    member={selectedMember}
                    fallbackAvatarUrl={
                      (user && selectedMember.userUid === user.uid) ||
                      (verifiedMember && selectedMember.uid === verifiedMember.uid)
                        ? myAvatarUrl
                        : null
                    }
                    logoUrl={config.branding.logoUrl || null}
                    size={64}
                  />
                  <div className="min-w-0">
                    <h2 className="font-display text-xl font-bold text-zinc-950 dark:text-white truncate">
                      {selectedMember.ign}
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      {selectedMember.role} · UID{' '}
                      <span className="font-mono-tabular text-zinc-800 dark:text-zinc-200">
                        {selectedMember.uid}
                      </span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMember(null)}
                  aria-label="Close"
                  className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-zinc-200/80 dark:border-white/[0.07] p-3.5">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Level</div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-zinc-950 dark:text-white">
                    {selectedMember.level !== null ? selectedMember.level : 'Unavailable'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-zinc-200/80 dark:border-white/[0.07] p-3.5">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Total Glory</div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-zinc-950 dark:text-white">
                    {selectedMember.totalGlory !== null
                      ? selectedMember.totalGlory.toLocaleString()
                      : '0'}
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-zinc-200/80 dark:border-white/[0.08] flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verified Guild Member</span>
                </span>
                <span className="inline-flex items-center gap-1 font-mono-tabular">
                  <User className="w-3.5 h-3.5" />
                  <span>PRIME FLICK</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
