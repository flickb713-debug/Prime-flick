import React, { useEffect, useMemo, useState } from 'react';
import { Award, Clock, Crown, Medal, Search, ShieldCheck, Trophy, X } from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import type { GuildMember, SiteConfig } from '../types/guild';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

function LeaderboardAvatar({
  member,
  fallbackAvatarUrl,
  logoUrl,
  sizeClass = 'w-9 h-9',
  emblemSize = 22,
}: {
  member: Pick<GuildMember, 'ign' | 'avatarUrl'>;
  fallbackAvatarUrl?: string | null;
  logoUrl?: string | null;
  sizeClass?: string;
  emblemSize?: number;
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
        className={`${sizeClass} aspect-square rounded-xl object-contain object-center border border-zinc-200 dark:border-white/[0.12] bg-black p-0.5 shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} aspect-square rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-slate-100 dark:bg-[#171720] flex items-center justify-center p-1 shrink-0`}
    >
      <PrimeFlickEmblem size={emblemSize} customUrl={logoUrl || null} />
    </div>
  );
}

interface LeaderboardPageProps {
  previewConfig?: SiteConfig;
  editorActive?: boolean;
  selectedTargetId?: string | null;
  onSelectEditorTarget?: (targetId: string) => void;
}

export function LeaderboardPage({
  previewConfig,
  editorActive = false,
  selectedTargetId = null,
  onSelectEditorTarget,
}: LeaderboardPageProps) {
  const {
    activeMembers,
    guildSettings,
    loadingData,
    user,
    verifiedMember,
    userProfile,
    siteConfig: liveConfig,
  } = useGuild();
  const [searchQuery, setSearchQuery] = useState('');

  const config = previewConfig || liveConfig;
  const pageCfg = config.leaderboardPage;
  const accent = config.theme.accentColor || '#DC143C';
  const myFfProfile = userProfile?.freeFireProfile ?? null;
  const myAvatarUrl = verifiedMember?.avatarUrl || myFfProfile?.avatarUrl || null;

  const rankedMembers = useMemo(() => {
    return [...activeMembers].sort((a, b) => (b.totalGlory ?? 0) - (a.totalGlory ?? 0));
  }, [activeMembers]);

  const myRankIndex = useMemo(() => {
    if (!verifiedMember) return -1;
    return rankedMembers.findIndex((m) => m.uid === verifiedMember.uid);
  }, [rankedMembers, verifiedMember]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return rankedMembers.map((member, index) => ({ member, rank: index + 1 }));
    }
    return rankedMembers
      .map((member, index) => ({ member, rank: index + 1 }))
      .filter(
        ({ member }) =>
          member.ign.toLowerCase().includes(q) || member.uid.toLowerCase().includes(q)
      );
  }, [rankedMembers, searchQuery]);

  const topThree = useMemo(() => rankedMembers.slice(0, 3), [rankedMembers]);
  const showPodium = !loadingData && !searchQuery.trim() && topThree.length >= 2;

  const lastUpdatedText = guildSettings.leaderboardLastUpdated || 'Monday Weekly Update Pending';
  const isSelected = editorActive && selectedTargetId === 'leaderboard_page';

  const getFallbackForMember = (member: GuildMember) =>
    (user && member.userUid === user.uid) || (verifiedMember && member.uid === verifiedMember.uid)
      ? myAvatarUrl
      : null;

  // Desktop podium visual order: Rank #2 (left), Rank #1 (center elevated), Rank #3 (right)
  const podiumSlots = useMemo(() => {
    if (topThree.length === 2) {
      return [
        { member: topThree[0], rank: 1, orderCls: 'md:order-2' },
        { member: topThree[1], rank: 2, orderCls: 'md:order-1' },
      ];
    }
    if (topThree.length >= 3) {
      return [
        { member: topThree[0], rank: 1, orderCls: 'md:order-2' },
        { member: topThree[1], rank: 2, orderCls: 'md:order-1' },
        { member: topThree[2], rank: 3, orderCls: 'md:order-3' },
      ];
    }
    return [];
  }, [topThree]);

  return (
    <div
      onClick={
        editorActive
          ? (e) => {
              e.stopPropagation();
              onSelectEditorTarget?.('leaderboard_page');
            }
          : undefined
      }
      className={`space-y-6 rounded-2xl transition-all ${
        editorActive ? 'p-3 cursor-pointer hover:ring-2 hover:ring-[#DC143C]/60' : ''
      } ${isSelected ? 'ring-2 ring-[#DC143C]' : ''}`}
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
            {pageCfg.title}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{pageCfg.subtitle}</p>
        </div>
        <div className="inline-flex items-center gap-2 text-xs font-mono-tabular text-zinc-600 dark:text-zinc-300 bg-white dark:bg-[#121218] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] shadow-sm self-start sm:self-auto">
          <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
          <span>Updated: {lastUpdatedText} (PKT)</span>
        </div>
      </div>

      {/* Personal Rank Highlight Card */}
      {!editorActive && (verifiedMember || myFfProfile) && (
        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.1] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-3 min-w-0">
            <LeaderboardAvatar
              member={{
                ign: verifiedMember?.ign || myFfProfile?.ign || 'Player',
                avatarUrl: myAvatarUrl,
              }}
              logoUrl={config.branding.logoUrl || null}
              sizeClass="w-10 h-10"
              emblemSize={24}
            />
            <div className="min-w-0">
              <div className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                {verifiedMember?.ign || myFfProfile?.ign || 'Not detected'}
              </div>
              <div className="text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400 truncate">
                UID {verifiedMember?.uid || myFfProfile?.uid || 'Not detected'}
              </div>
            </div>
          </div>

          <div className="shrink-0 text-right">
            {verifiedMember ? (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span className="font-mono-tabular">
                  {myRankIndex >= 0
                    ? `Rank #${String(myRankIndex + 1).padStart(2, '0')} · ${(verifiedMember.totalGlory ?? 0).toLocaleString()} Glory`
                    : 'Verified Member'}
                </span>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-300">
                <Clock className="w-3.5 h-3.5" />
                <span>Pending Verification</span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Top-Three Podium Showcase */}
      {showPodium && (
        <section aria-label="Top Three Glory Podium" className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          {podiumSlots.map(({ member, rank, orderCls }) => {
            const isFirst = rank === 1;
            const isSecond = rank === 2;
            const rankBadgeText = `#${String(rank).padStart(2, '0')}`;

            return (
              <div
                key={member.uid}
                className={`${orderCls} relative rounded-2xl p-5 flex flex-col items-center text-center transition-all ${
                  isFirst
                    ? 'bg-gradient-to-b from-[#1A090F] via-[#121218] to-[#0D0D12] text-white border border-[#DC143C]/50 shadow-[0_14px_40px_-14px_rgba(220,20,60,0.42)] md:py-7'
                    : 'bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.09] shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between w-full mb-3">
                  <span
                    className={`font-mono-tabular text-xs font-bold tracking-wider uppercase ${
                      isFirst
                        ? 'text-[#ff6b86]'
                        : isSecond
                          ? 'text-zinc-500 dark:text-zinc-300'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {rankBadgeText}
                  </span>
                  {isFirst ? (
                    <Crown className="w-5 h-5" style={{ color: accent }} />
                  ) : isSecond ? (
                    <Medal className="w-4 h-4 text-zinc-400" />
                  ) : (
                    <Award className="w-4 h-4 text-amber-500" />
                  )}
                </div>

                <LeaderboardAvatar
                  member={member}
                  fallbackAvatarUrl={getFallbackForMember(member)}
                  logoUrl={config.branding.logoUrl || null}
                  sizeClass={isFirst ? 'w-16 h-16' : 'w-14 h-14'}
                  emblemSize={isFirst ? 36 : 30}
                />

                <h2
                  className={`mt-3 font-display font-bold truncate max-w-full ${
                    isFirst ? 'text-lg text-white' : 'text-base text-zinc-950 dark:text-white'
                  }`}
                >
                  {member.ign}
                </h2>

                {(pageCfg.showRole || pageCfg.showUid) && (
                  <p
                    className={`mt-0.5 text-xs truncate max-w-full ${
                      isFirst ? 'text-zinc-400' : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {pageCfg.showRole && <span>{member.role}</span>}
                    {pageCfg.showRole && pageCfg.showUid && <span aria-hidden="true"> · </span>}
                    {pageCfg.showUid && <span className="font-mono-tabular">{member.uid}</span>}
                  </p>
                )}

                <div
                  className={`mt-4 pt-3 w-full border-t ${
                    isFirst
                      ? 'border-white/[0.1]'
                      : 'border-zinc-200/80 dark:border-white/[0.07]'
                  }`}
                >
                  <div
                    className={`text-[10px] uppercase tracking-wider font-mono-tabular ${
                      isFirst ? 'text-zinc-400' : 'text-zinc-500 dark:text-zinc-500'
                    }`}
                  >
                    Total Glory
                  </div>
                  <div
                    className={`mt-0.5 font-mono-tabular font-extrabold ${
                      isFirst
                        ? 'text-2xl text-white'
                        : 'text-xl text-zinc-950 dark:text-white'
                    }`}
                  >
                    {typeof member.totalGlory === 'number'
                      ? member.totalGlory.toLocaleString()
                      : '0'}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Search Input */}
      <div className="relative">
        <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search standings by player IGN or UID..."
          className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.09] text-sm text-zinc-950 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#DC143C]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear leaderboard search"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Loading Skeleton */}
      {loadingData && (
        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.08] p-4 space-y-2.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-14 rounded-xl bg-slate-100 dark:bg-white/[0.04] animate-pulse"
            />
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loadingData && activeMembers.length === 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.08] p-10 text-center space-y-4">
          <div
            className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-white/[0.04] border border-zinc-200 dark:border-white/[0.08] flex items-center justify-center"
            style={{ color: accent }}
          >
            <Trophy className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
              Leaderboard Awaiting Weekly Update
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              No approved player Glory records are published yet for this week.
            </p>
          </div>
        </div>
      )}

      {/* Standings List */}
      {!loadingData && activeMembers.length > 0 && (
        <div
          style={{ backgroundColor: pageCfg.tableBgColor || undefined }}
          className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] overflow-hidden shadow-sm"
        >
          <div className="grid grid-cols-[44px_1fr_92px] sm:grid-cols-[64px_1fr_140px] items-center gap-3 sm:gap-4 px-4 sm:px-6 py-3 border-b border-zinc-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] text-[11px] font-mono-tabular font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            <div>Rank</div>
            <div>Player</div>
            <div className="text-right">Glory</div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-2">
              <p className="text-sm font-medium text-zinc-900 dark:text-white">
                No players match &ldquo;{searchQuery}&rdquo;
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs font-semibold text-[#DC143C] hover:underline cursor-pointer"
              >
                Clear search
              </button>
            </div>
          ) : (
            <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
              {filteredRows.map(({ member, rank }) => {
                const formattedRank = `#${String(rank).padStart(2, '0')}`;
                const isSelf =
                  (user && member.userUid === user.uid) ||
                  (verifiedMember && member.uid === verifiedMember.uid);

                return (
                  <div
                    key={member.uid}
                    className={`grid grid-cols-[44px_1fr_92px] sm:grid-cols-[64px_1fr_140px] items-center gap-3 sm:gap-4 px-4 sm:px-6 py-3.5 transition-colors ${
                      isSelf
                        ? 'bg-[#DC143C]/[0.06] dark:bg-[#DC143C]/[0.09]'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center">
                      <span
                        style={rank === 1 && pageCfg.highlightTopRank ? { color: accent } : undefined}
                        className={`font-mono-tabular text-sm font-bold ${
                          rank === 1 && pageCfg.highlightTopRank
                            ? ''
                            : rank <= 3
                              ? 'text-zinc-950 dark:text-white'
                              : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {formattedRank}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 min-w-0">
                      <LeaderboardAvatar
                        member={member}
                        fallbackAvatarUrl={getFallbackForMember(member)}
                        logoUrl={config.branding.logoUrl || null}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                            {member.ign}
                          </span>
                          {isSelf && (
                            <span className="text-[10px] font-mono-tabular uppercase font-semibold text-[#DC143C]">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          {pageCfg.showRole && <span>{member.role}</span>}
                          {pageCfg.showRole && pageCfg.showUid && <span aria-hidden="true"> · </span>}
                          {pageCfg.showUid && (
                            <span className="font-mono-tabular">{member.uid}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono-tabular text-sm font-bold text-zinc-950 dark:text-white">
                      {typeof member.totalGlory === 'number'
                        ? member.totalGlory.toLocaleString()
                        : '0'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
