import React, { useEffect, useMemo, useState } from 'react';
import { Plus, RotateCcw, Search, Trash2, Trophy } from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import { isValidPlayerUid, sanitizeUid, saveLeaderboardChangesOwner } from '../../lib/guildService';
import type { GuildRole } from '../../types/guild';
import { ChangeReviewConfirmModal, type DiffFieldItem } from './ChangeReviewConfirmModal';

interface StagedAddition {
  uid: string;
  ign: string;
  level: number | null;
  totalGlory: number;
  role: GuildRole;
}

interface LeaderboardEditViewProps {
  onDirtyChange: (dirty: boolean) => void;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

export function LeaderboardEditView({ onDirtyChange, onFeedback }: LeaderboardEditViewProps) {
  const { activeMembers } = useGuild();

  const [search, setSearch] = useState('');
  const [gloryEdits, setGloryEdits] = useState<Record<string, number>>({});
  const [additions, setAdditions] = useState<StagedAddition[]>([]);
  const [removals, setRemovals] = useState<string[]>([]);

  // New entry form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUid, setNewUid] = useState('');
  const [newIgn, setNewIgn] = useState('');
  const [newLevel, setNewLevel] = useState('');
  const [newGlory, setNewGlory] = useState('');

  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const combinedRows = useMemo(() => {
    const existing = activeMembers.map((m) => ({
      uid: m.uid,
      ign: m.ign,
      avatarUrl: m.avatarUrl,
      level: m.level,
      originalGlory: m.totalGlory ?? 0,
      currentGlory: gloryEdits[m.uid] !== undefined ? gloryEdits[m.uid] : (m.totalGlory ?? 0),
      isAdded: false,
      isRemoved: removals.includes(m.uid),
    }));

    const staged = additions.map((a) => ({
      uid: a.uid,
      ign: a.ign,
      avatarUrl: null as string | null,
      level: a.level,
      originalGlory: 0,
      currentGlory: gloryEdits[a.uid] !== undefined ? gloryEdits[a.uid] : a.totalGlory,
      isAdded: true,
      isRemoved: false,
    }));

    return [...existing, ...staged].sort((a, b) => {
      if (a.isRemoved !== b.isRemoved) return a.isRemoved ? 1 : -1;
      return b.currentGlory - a.currentGlory;
    });
  }, [activeMembers, gloryEdits, additions, removals]);

  const diffItems: DiffFieldItem[] = useMemo(() => {
    const items: DiffFieldItem[] = [];

    for (const m of activeMembers) {
      if (removals.includes(m.uid)) {
        items.push({
          label: `Remove Player: ${m.ign} (${m.uid})`,
          before: `${(m.totalGlory ?? 0).toLocaleString()} Glory`,
          after: 'Removed from Guild Roster & Leaderboard',
        });
        continue;
      }
      const orig = m.totalGlory ?? 0;
      const edited = gloryEdits[m.uid];
      if (edited !== undefined && edited !== orig) {
        items.push({
          label: `Update Glory: ${m.ign} (${m.uid})`,
          before: orig.toLocaleString(),
          after: edited.toLocaleString(),
        });
      }
    }

    for (const a of additions) {
      const val = gloryEdits[a.uid] !== undefined ? gloryEdits[a.uid] : a.totalGlory;
      items.push({
        label: `Add Entry: ${a.ign} (${a.uid})`,
        before: 'Not on Leaderboard',
        after: `${val.toLocaleString()} Glory`,
      });
    }

    return items;
  }, [activeMembers, gloryEdits, additions, removals]);

  const isDirty = diffItems.length > 0;

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return combinedRows;
    return combinedRows.filter(
      (r) => r.ign.toLowerCase().includes(q) || r.uid.toLowerCase().includes(q)
    );
  }, [combinedRows, search]);

  const handleStageAddition = (e: React.FormEvent) => {
    e.preventDefault();
    onFeedback(null);
    const uid = sanitizeUid(newUid);
    const ign = newIgn.trim().slice(0, 64);
    const glory = Number(newGlory || 0);
    const lvl = newLevel.trim() ? Number(newLevel.trim()) : null;

    if (!isValidPlayerUid(uid)) {
      onFeedback({ type: 'err', text: 'Enter a valid Player UID (5-32 alphanumeric chars).' });
      return;
    }
    if (!ign) {
      onFeedback({ type: 'err', text: 'Player Name (IGN) is required.' });
      return;
    }
    if (
      activeMembers.some((m) => m.uid === uid) ||
      additions.some((a) => a.uid === uid)
    ) {
      onFeedback({
        type: 'err',
        text: `Duplicate UID ${uid} already exists on the leaderboard.`,
      });
      return;
    }

    setAdditions((prev) => [
      ...prev,
      { uid, ign, level: lvl, totalGlory: Number.isFinite(glory) ? glory : 0, role: 'Member' },
    ]);
    setNewUid('');
    setNewIgn('');
    setNewLevel('');
    setNewGlory('');
    setShowAddForm(false);
  };

  const handleCancelAll = () => {
    setGloryEdits({});
    setAdditions([]);
    setRemovals([]);
    setShowAddForm(false);
    onFeedback({ type: 'ok', text: 'Leaderboard edits cancelled and original values restored.' });
  };

  const handleConfirmSave = async () => {
    setSaving(true);
    onFeedback(null);
    try {
      const updates: Array<{ uid: string; totalGlory: number }> = [];
      for (const m of activeMembers) {
        if (removals.includes(m.uid)) continue;
        const orig = m.totalGlory ?? 0;
        const next = gloryEdits[m.uid];
        if (next !== undefined && next !== orig) {
          updates.push({ uid: m.uid, totalGlory: next });
        }
      }

      const finalAdditions = additions.map((a) => ({
        uid: a.uid,
        ign: a.ign,
        level: a.level,
        totalGlory: gloryEdits[a.uid] !== undefined ? gloryEdits[a.uid] : a.totalGlory,
        role: a.role,
      }));

      await saveLeaderboardChangesOwner({
        updates,
        additions: finalAdditions,
        removals,
      });

      setGloryEdits({});
      setAdditions([]);
      setRemovals([]);
      setConfirmSaveOpen(false);
      onFeedback({
        type: 'ok',
        text: 'Monday Weekly Leaderboard saved live to Firestore!',
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save leaderboard edits.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">Leaderboard Edit</h3>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Ranks sort automatically from highest Glory to lowest Glory. Highlighted rows contain
            pending unsaved changes.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((s) => !s)}
          className="min-h-[38px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Entry</span>
        </button>
      </div>

      {/* Stage New Leaderboard Player */}
      {showAddForm && (
        <form
          onSubmit={handleStageAddition}
          className="rounded-2xl bg-[#303030] border border-[#DC143C]/45 p-4 grid grid-cols-1 sm:grid-cols-5 gap-3"
        >
          <input
            type="text"
            value={newUid}
            onChange={(e) => setNewUid(e.target.value)}
            placeholder="Player UID *"
            required
            className="px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs font-mono text-white"
          />
          <input
            type="text"
            value={newIgn}
            onChange={(e) => setNewIgn(e.target.value)}
            placeholder="Player Name (IGN) *"
            required
            className="px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
          />
          <input
            type="number"
            value={newLevel}
            onChange={(e) => setNewLevel(e.target.value)}
            placeholder="Level"
            className="px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
          />
          <input
            type="number"
            value={newGlory}
            onChange={(e) => setNewGlory(e.target.value)}
            placeholder="Glory Score"
            className="px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 py-2 rounded-xl bg-[#DC143C] text-xs font-semibold text-white cursor-pointer"
            >
              Stage
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        </form>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#A1A1AA] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search player by Name or UID..."
          className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-[#303030] border border-[#3A3A3A] text-xs sm:text-sm text-white placeholder-[#A1A1AA] focus:outline-none focus:border-[#DC143C]"
        />
      </div>

      {/* Leaderboard Table */}
      <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#171717] border-b border-[#3A3A3A] text-[#A1A1AA] uppercase tracking-wider text-[11px]">
              <tr>
                <th className="p-3.5 w-16">Rank</th>
                <th className="p-3.5">Player</th>
                <th className="p-3.5">UID</th>
                <th className="p-3.5 w-44">Glory (Editable)</th>
                <th className="p-3.5 w-28 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#3A3A3A]">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-[#A1A1AA]">
                    <Trophy className="w-6 h-6 mx-auto mb-2 text-[#DC143C]" />
                    No players match your search.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row, idx) => {
                  const isChanged =
                    row.isAdded || row.isRemoved || row.currentGlory !== row.originalGlory;
                  const rankStr = row.isRemoved ? '—' : String(idx + 1).padStart(2, '0');

                  return (
                    <tr
                      key={row.uid}
                      className={`transition-colors ${
                        row.isRemoved
                          ? 'bg-red-950/25 opacity-60'
                          : isChanged
                            ? 'bg-[#DC143C]/10'
                            : 'hover:bg-[#212121]/50'
                      }`}
                    >
                      <td className="p-3.5 font-mono-tabular font-bold text-white">
                        <span className={idx === 0 && !row.isRemoved ? 'text-[#DC143C]' : ''}>
                          {rankStr}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2.5">
                          {row.avatarUrl ? (
                            <img
                              src={row.avatarUrl}
                              alt={row.ign}
                              className="w-8 h-8 aspect-square rounded-lg object-contain object-center bg-[#171717] border border-[#3A3A3A] shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-[#212121] border border-[#3A3A3A] flex items-center justify-center text-[10px] font-bold text-white">
                              {row.ign.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-white flex items-center gap-1.5">
                              <span>{row.ign}</span>
                              {row.isAdded && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">
                                  Added
                                </span>
                              )}
                              {!row.isAdded && !row.isRemoved && isChanged && (
                                <span className="px-1.5 py-0.5 rounded bg-[#DC143C]/25 text-[#DC143C] text-[10px]">
                                  Changed
                                </span>
                              )}
                              {row.isRemoved && (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/25 text-red-300 text-[10px]">
                                  Pending Removal
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5 font-mono-tabular text-[#A1A1AA]">{row.uid}</td>
                      <td className="p-3.5">
                        <input
                          type="number"
                          min={0}
                          disabled={row.isRemoved}
                          value={row.currentGlory}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value || 0));
                            setGloryEdits((prev) => ({ ...prev, [row.uid]: val }));
                          }}
                          className={`w-full px-3 py-1.5 rounded-lg bg-[#212121] border font-mono-tabular text-xs text-white focus:outline-none ${
                            isChanged ? 'border-[#DC143C]' : 'border-[#3A3A3A]'
                          }`}
                        />
                      </td>
                      <td className="p-3.5 text-right">
                        {row.isAdded ? (
                          <button
                            type="button"
                            onClick={() =>
                              setAdditions((prev) => prev.filter((a) => a.uid !== row.uid))
                            }
                            className="p-1.5 rounded-lg bg-[#212121] text-zinc-300 hover:text-white cursor-pointer"
                            title="Undo add"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        ) : row.isRemoved ? (
                          <button
                            type="button"
                            onClick={() =>
                              setRemovals((prev) => prev.filter((id) => id !== row.uid))
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#212121] text-xs text-white cursor-pointer"
                          >
                            Restore
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setRemovals((prev) => [...prev, row.uid])}
                            className="p-1.5 rounded-lg bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-red-400 cursor-pointer"
                            title="Remove player"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pending Diff Review & Global [ CANCEL ] [ SAVE ] */}
      {isDirty && (
        <div className="rounded-2xl bg-[#171717] border border-[#DC143C]/45 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#DC143C]">
                Pending Leaderboard Changes ({diffItems.length})
              </h4>
              <p className="text-[11px] text-[#A1A1AA] mt-0.5">
                Review changes below before saving live.
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleCancelAll}
                className="min-h-[40px] px-5 rounded-xl bg-[#27272A] border border-[#3A3A3A] hover:bg-[#323236] text-xs font-bold tracking-wider uppercase text-white cursor-pointer"
              >
                CANCEL
              </button>
              <button
                type="button"
                onClick={() => setConfirmSaveOpen(true)}
                className="min-h-[40px] px-5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-bold tracking-wider uppercase text-white cursor-pointer"
              >
                SAVE
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {diffItems.map((d, idx) => (
              <div
                key={`${d.label}-${idx}`}
                className="p-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A] text-[11px] flex items-center justify-between gap-2"
              >
                <span className="font-medium text-white truncate">{d.label}</span>
                <span className="font-mono-tabular text-[#DC143C] shrink-0">
                  {d.before} → {d.after}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <ChangeReviewConfirmModal
        open={confirmSaveOpen}
        title="Confirm Leaderboard Save"
        subtitle="Review every leaderboard update before publishing live to Firestore."
        changes={diffItems}
        confirmLabel="SAVE LEADERBOARD"
        cancelLabel="CANCEL"
        loading={saving}
        onCancel={() => setConfirmSaveOpen(false)}
        onConfirm={handleConfirmSave}
      />
    </div>
  );
}
