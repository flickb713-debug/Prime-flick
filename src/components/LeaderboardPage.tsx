import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Search, ShieldCheck, Trophy } from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import type { GuildMember, SiteConfig } from '../types/guild';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

function LeaderboardAvatar({
  member,
  fallbackAvatarUrl,
  logoUrl,
}: {
  member: Pick<GuildMember, 'ign' | 'avatarUrl'>;
  fallbackAvatarUrl?: string | null;
  logoUrl?: string | null;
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
        className="w-9 h-9 aspect-square rounded-lg object-contain object-center border border-zinc-200 dark:border-[#3A3A3A] bg-[#111114] p-0.5 shrink-0"
      />
    );
  }

  return (
    <div className="w-9 h-9 aspect-square rounded-lg border border-zinc-200 dark:border-[#3A3A3A] bg-zinc-200/80 dark:bg-[#212121] flex items-center justify-center p-1 shrink-0">
      <PrimeFlickEmblem size={22} customUrl={logoUrl || null} />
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
    if (!q) return rankedMembers;
    return rankedMembers.filter(
      (m) => m.ign.toLowerCase().includes(q) || m.uid.toLowerCase().includes(q)
    );
  }, [rankedMembers, searchQuery]);

  const lastUpdatedText = guildSettings.leaderboardLastUpdated || 'Monday Weekly Update Pending';
  const isSelected = editorActive && selectedTargetId === 'leaderboard_page';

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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
            {pageCfg.title}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-[#A1A1AA]">{pageCfg.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular text-zinc-500 dark:text-[#A1A1AA] bg-zinc-100 dark:bg-[#303030] px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-[#3A3A3A]">
          <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
          <span>Last Updated: {lastUpdatedText} (PKT)</span>
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search leaderboard by player IGN or UID..."
          className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#DC143C]"
        />
      </div>

      {!editorActive && (verifiedMember || myFfProfile) && (
        <div className="rounded-2xl bg-zinc-900 dark:bg-[#171717] border border-zinc-200 dark:border-[#3A3A3A] px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <LeaderboardAvatar
              member={{
                ign: verifiedMember?.ign || myFfProfile?.ign || 'Player',
                avatarUrl: myAvatarUrl,
              }}
              logoUrl={config.branding.logoUrl || null}
            />
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                {verifiedMember?.ign || myFfProfile?.ign || 'Not detected'}
              </div>
              <div className="text-[11px] font-mono-tabular text-zinc-400 truncate">
                UID: {verifiedMember?.uid || myFfProfile?.uid || 'Not detected'}
              </div>
            </div>
          </div>

          <div className="shrink-0 text-right">
            {verifiedMember ? (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {myRankIndex >= 0
                    ? `Rank #${String(myRankIndex + 1).padStart(2, '0')} · ${(verifiedMember.totalGlory ?? 0).toLocaleString()} Glory`
                    : 'Verified Member'}
                </span>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                <Clock className="w-3.5 h-3.5" />
                <span>Pending Verification</span>
              </span>
            )}
          </div>
        </div>
      )}

      {loadingData && (
        <div className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-4 space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-12 rounded-xl bg-zinc-200/70 dark:bg-[#212121] animate-pulse"
            />
          ))}
        </div>
      )}

      {!loadingData && activeMembers.length === 0 && (
        <div className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-8 text-center space-y-4">
          <div
            className="w-12 h-12 mx-auto rounded-2xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-center"
            style={{ color: accent }}
          >
            <Trophy className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-white">
              Leaderboard Awaiting Weekly Update
            </h2>
            <p className="text-sm text-zinc-600 dark:text-[#A1A1AA] leading-relaxed">
              No approved player Glory records are published yet for this week.
            </p>
          </div>
        </div>
      )}

      {!loadingData && activeMembers.length > 0 && (
        <div
          style={{ backgroundColor: pageCfg.tableBgColor || undefined }}
          className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] overflow-hidden"
        >
          <div className="grid grid-cols-[42px_36px_1fr_84px] sm:grid-cols-[64px_48px_1fr_140px] items-center gap-2.5 sm:gap-4 px-3.5 sm:px-6 py-3 border-b border-zinc-200 dark:border-[#3A3A3A] text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-[#A1A1AA]">
            <div>Rank</div>
            <div>Avatar</div>
            <div>Player IGN</div>
            <div className="text-right">Glory</div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="px-6 py-8 text-center text-sm text-zinc-500 dark:text-[#A1A1AA]">
              No players match &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-[#3A3A3A]">
              {filteredRows.map((member, index) => {
                const rank = index + 1;
                const formattedRank = String(rank).padStart(2, '0');

                return (
                  <div
                    key={member.uid}
                    className="grid grid-cols-[42px_36px_1fr_84px] sm:grid-cols-[64px_48px_1fr_140px] items-center gap-2.5 sm:gap-4 px-3.5 sm:px-6 py-3.5 hover:bg-zinc-100/80 dark:hover:bg-[#212121]/60 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        style={rank === 1 && pageCfg.highlightTopRank ? { color: accent } : undefined}
                        className={`font-mono-tabular text-sm font-bold ${
                          rank === 1 && pageCfg.highlightTopRank
                            ? ''
                            : rank <= 3
                              ? 'text-zinc-900 dark:text-white'
                              : 'text-zinc-500 dark:text-[#A1A1AA]'
                        }`}
                      >
                        {formattedRank}
                      </span>
                    </div>

                    <div>
                      <LeaderboardAvatar
                        member={member}
                        fallbackAvatarUrl={
                          (user && member.userUid === user.uid) ||
                          (verifiedMember && member.uid === verifiedMember.uid)
                            ? myAvatarUrl
                            : null
                        }
                        logoUrl={config.branding.logoUrl || null}
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                        {member.ign}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-[#A1A1AA] truncate">
                        {pageCfg.showRole && <span>{member.role}</span>}
                        {pageCfg.showRole && pageCfg.showUid && <span aria-hidden="true"> · </span>}
                        {pageCfg.showUid && <span className="font-mono-tabular">{member.uid}</span>}
                      </div>
                    </div>

                    <div className="text-right font-mono-tabular text-sm font-semibold text-zinc-900 dark:text-white">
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
