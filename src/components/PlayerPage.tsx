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
        className="aspect-square rounded-xl object-contain object-center border border-zinc-200 dark:border-[#3A3A3A] bg-[#111114] p-0.5 shrink-0"
      />
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className="aspect-square rounded-xl border border-zinc-200 dark:border-[#3A3A3A] bg-zinc-200/70 dark:bg-[#212121] flex items-center justify-center p-1.5 shrink-0"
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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
            {pageCfg.title}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-[#A1A1AA]">{pageCfg.subtitle}</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-xs font-mono-tabular text-zinc-500 dark:text-[#A1A1AA]">
            {loadingData ? 'Loading...' : `${activeMembers.length} registered players`}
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
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl hover:opacity-90 text-white text-xs font-semibold cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>My Verified Profile</span>
              </button>
            ) : user ? (
              <button
                type="button"
                onClick={() => setOnboardingModalOpen(true)}
                style={{ backgroundColor: accent }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl hover:opacity-90 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Verify / Submit Profile
              </button>
            ) : (
              <button
                type="button"
                onClick={signInGoogle}
                className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-zinc-900 dark:bg-[#212121] border border-zinc-300 dark:border-[#3A3A3A] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Sign In to Verify
              </button>
            ))}
        </div>
      </div>

      {/* Signed-in Player's Own Extracted Free Fire Profile Card */}
      {!editorActive && (verifiedMember || myFfProfile) && (
        <section
          aria-label="My Free Fire Profile"
          className="rounded-2xl border border-zinc-200 dark:border-[#3A3A3A] bg-zinc-900 dark:bg-[#171717] overflow-hidden shadow-lg"
        >
          <div className="relative w-full aspect-[3/1] min-h-[88px] max-h-36 bg-gradient-to-r from-[#18070B] via-[#2A0912] to-[#111114] overflow-hidden">
            {myBannerUrl && !myBannerFailed ? (
              <img
                src={myBannerUrl}
                alt="My Free Fire profile banner"
                referrerPolicy="no-referrer"
                onError={() => setMyBannerFailed(true)}
                className="w-full h-full object-cover object-center"
              />
            ) : (
              <div className="absolute top-2.5 left-3 px-2 py-0.5 rounded bg-black/55 border border-zinc-800 text-[10px] font-mono text-zinc-400">
                Banner: Not detected
              </div>
            )}
            <div
              className="absolute inset-0 bg-gradient-to-t from-[#171717] via-[#171717]/35 to-transparent"
              aria-hidden="true"
            />
            <div className="absolute top-2.5 right-3">
              {verifiedMember ? (
                <span className="px-2.5 py-1 rounded-lg bg-black/75 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verified</span>
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-black/75 border border-amber-500/45 text-[11px] font-semibold text-amber-300 inline-flex items-center gap-1.5">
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
                <h2 className="text-lg sm:text-xl font-display font-bold text-white truncate">
                  {verifiedMember?.ign || myFfProfile?.ign || 'Not detected'}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                  <span className="font-mono-tabular text-zinc-300">
                    UID: {verifiedMember?.uid || myFfProfile?.uid || 'Not detected'}
                  </span>
                  <span className="font-mono-tabular">
                    Level:{' '}
                    {(verifiedMember?.level ?? myFfProfile?.level) !== null &&
                    (verifiedMember?.level ?? myFfProfile?.level) !== undefined
                      ? verifiedMember?.level ?? myFfProfile?.level
                      : 'Not detected'}
                  </span>
                  {myFfProfile?.otherDetails?.rank && (
                    <span className="text-amber-300 font-medium">
                      {myFfProfile.otherDetails.rank}
                    </span>
                  )}
                  {myFfProfile?.otherDetails?.guildName && (
                    <span className="text-zinc-300">
                      Guild: {myFfProfile.otherDetails.guildName}
                    </span>
                  )}
                </div>
                {reprocessError && (
                  <p className="mt-1.5 text-[11px] text-red-300">{reprocessError}</p>
                )}
                {reprocessSuccessMsg && (
                  <p className="mt-1.5 text-[11px] text-emerald-300">{reprocessSuccessMsg}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {myFfProfile?.screenshotUrl && (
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

              <button
                type="button"
                onClick={() => setOnboardingModalOpen(true)}
                className="min-h-[44px] px-4 rounded-xl bg-[#27272A] hover:bg-[#323236] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white cursor-pointer shrink-0 transition-colors"
              >
                {verifiedMember ? 'Update Verification' : 'View Verification Status'}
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
            placeholder="Search player by Name or UID..."
            className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#DC143C]"
          />
        </div>

        {pageCfg.showRoleFilter && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#171717] border border-zinc-200 dark:border-[#3A3A3A] overflow-x-auto">
            {ROLE_FILTERS.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setRoleFilter(role)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  roleFilter === role
                    ? 'bg-white dark:bg-[#303030] text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-600 dark:text-[#A1A1AA] hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {role}
              </button>
            ))}
          </div>
        )}
      </div>

      {loadingData && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-40 rounded-2xl bg-zinc-100 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] animate-pulse"
            />
          ))}
        </div>
      )}

      {!loadingData && activeMembers.length === 0 && (
        <div className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-8 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-center text-zinc-500 dark:text-[#A1A1AA]">
            <Users className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-white">
              No Registered Guild Players Yet
            </h2>
            <p className="text-sm text-zinc-600 dark:text-[#A1A1AA] leading-relaxed">
              Verified PRIME FLICK members will appear here automatically after verifying their Free
              Fire MAX profile screenshot.
            </p>
          </div>
        </div>
      )}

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
              className="group rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] hover:border-zinc-400 dark:hover:border-zinc-500 p-5 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC143C]"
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
                      <h2 className="text-base font-bold text-zinc-900 dark:text-white truncate">
                        {member.ign}
                      </h2>
                      {member.verified && (
                        <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: accent }} />
                      )}
                    </div>
                    {pageCfg.showLevel && (
                      <div className="mt-1 font-mono-tabular text-xs text-zinc-600 dark:text-[#D4D4D8]">
                        Level: {member.level !== null ? member.level : 'Unavailable'}
                      </div>
                    )}
                    <div className="mt-0.5 font-mono-tabular text-xs text-zinc-500 dark:text-[#A1A1AA] truncate">
                      UID: {member.uid}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => copyUid(member.uid, e)}
                  aria-label={`Copy UID ${member.uid}`}
                  className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-[#212121] transition-colors shrink-0 cursor-pointer"
                >
                  {copiedUid === member.uid ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <div className="mt-4 pt-3 border-t border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-between text-xs">
                <span className="px-2 py-0.5 rounded bg-zinc-200/70 dark:bg-[#212121] text-zinc-700 dark:text-zinc-300 font-medium">
                  {member.role}
                </span>
                {pageCfg.showGlory && (
                  <span className="font-mono-tabular font-semibold text-zinc-900 dark:text-white">
                    Glory: {member.totalGlory !== null ? member.totalGlory.toLocaleString() : '0'}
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
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[2px]"
          onClick={() => setSelectedMember(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {selectedMember.bannerUrl && !modalBannerFailed && (
              <div className="aspect-[3/1] max-h-40 w-full bg-[#171717] overflow-hidden">
                <img
                  src={resolvePublicAssetUrl(selectedMember.bannerUrl) || selectedMember.bannerUrl}
                  alt={`${selectedMember.ign} banner`}
                  referrerPolicy="no-referrer"
                  onError={() => setModalBannerFailed(true)}
                  className="w-full h-full object-cover object-center"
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
                    <h2 className="text-xl font-bold text-zinc-900 dark:text-white truncate">
                      {selectedMember.ign}
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-[#A1A1AA] mt-1">
                      {selectedMember.role} · UID:{' '}
                      <span className="font-mono-tabular">{selectedMember.uid}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMember(null)}
                  aria-label="Close"
                  className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-500 dark:text-[#A1A1AA] hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-[#212121] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-zinc-50 dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] p-3">
                <div className="text-[11px] text-zinc-500 dark:text-[#A1A1AA]">Level</div>
                <div className="mt-1 font-mono-tabular text-sm font-semibold text-zinc-900 dark:text-white">
                  {selectedMember.level !== null ? selectedMember.level : 'Unavailable'}
                </div>
              </div>
              <div className="rounded-xl bg-zinc-50 dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] p-3">
                <div className="text-[11px] text-zinc-500 dark:text-[#A1A1AA]">Total Glory</div>
                <div className="mt-1 font-mono-tabular text-sm font-semibold text-zinc-900 dark:text-white">
                  {selectedMember.totalGlory !== null
                    ? selectedMember.totalGlory.toLocaleString()
                    : '0'}
                </div>
              </div>
            </div>

              <div className="mt-6 pt-4 border-t border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-between text-xs text-zinc-500 dark:text-[#A1A1AA]">
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verified Guild Member</span>
                </span>
                <span className="inline-flex items-center gap-1">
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
