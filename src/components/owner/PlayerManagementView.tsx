import React, { useMemo, useState } from 'react';
import { Edit3, ImagePlus, Loader2, Plus, Search, Trash2, Users } from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import {
  deleteGuildMemberOwner,
  uploadImageAsset,
  upsertGuildMemberOwner,
} from '../../lib/guildService';
import type { GuildMember, GuildRole } from '../../types/guild';
import { ChangeReviewConfirmModal, type DiffFieldItem } from './ChangeReviewConfirmModal';

const ROLES: GuildRole[] = ['Leader', 'Acting Leader', 'Officer', 'Elder', 'Member'];

async function compressPlayerImage(file: File, maxSide: number): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported image format.'));
    el.src = rawUrl;
  });
  const w0 = img.naturalWidth || img.width || 1;
  const h0 = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  ctx.drawImage(img, 0, 0, w, h);
  for (const q of [0.84, 0.72, 0.55]) {
    const out = canvas.toDataURL('image/jpeg', q);
    if (out.length <= 320000) return out;
  }
  return canvas.toDataURL('image/jpeg', 0.42);
}

interface PlayerManagementViewProps {
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

export function PlayerManagementView({ onFeedback }: PlayerManagementViewProps) {
  const { members } = useGuild();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'All' | GuildRole>('All');

  // Form state (Add or Edit)
  const [formOpen, setFormOpen] = useState(false);
  const [editingOriginal, setEditingOriginal] = useState<GuildMember | null>(null);
  const [uidInput, setUidInput] = useState('');
  const [ignInput, setIgnInput] = useState('');
  const [levelInput, setLevelInput] = useState('');
  const [gloryInput, setGloryInput] = useState('');
  const [roleInput, setRoleInput] = useState<GuildRole>('Member');
  const [statusInput, setStatusInput] = useState<'active' | 'departed'>('active');
  const [avatarUrlInput, setAvatarUrlInput] = useState('');
  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [uploadingField, setUploadingField] = useState<'avatar' | 'banner' | null>(null);

  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [confirmDeleteMember, setConfirmDeleteMember] = useState<GuildMember | null>(null);
  const [busy, setBusy] = useState(false);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members
      .filter((m) => (roleFilter === 'All' ? true : m.role === roleFilter))
      .filter((m) => {
        if (!q) return true;
        return m.ign.toLowerCase().includes(q) || m.uid.toLowerCase().includes(q);
      })
      .sort((a, b) => (b.totalGlory ?? 0) - (a.totalGlory ?? 0));
  }, [members, roleFilter, search]);

  const openAddForm = () => {
    setEditingOriginal(null);
    setUidInput('');
    setIgnInput('');
    setLevelInput('');
    setGloryInput('0');
    setRoleInput('Member');
    setStatusInput('active');
    setAvatarUrlInput('');
    setBannerUrlInput('');
    setFormOpen(true);
    onFeedback(null);
  };

  const openEditForm = (m: GuildMember) => {
    setEditingOriginal(m);
    setUidInput(m.uid);
    setIgnInput(m.ign);
    setLevelInput(m.level !== null ? String(m.level) : '');
    setGloryInput(m.totalGlory !== null ? String(m.totalGlory) : '0');
    setRoleInput(m.role);
    setStatusInput(m.status);
    setAvatarUrlInput(m.avatarUrl || '');
    setBannerUrlInput(m.bannerUrl || '');
    setFormOpen(true);
    onFeedback(null);
  };

  const cancelForm = () => {
    setFormOpen(false);
    setEditingOriginal(null);
  };

  const saveDiffItems: DiffFieldItem[] = useMemo(() => {
    if (!editingOriginal) {
      return [
        { label: 'New Player UID', before: 'None', after: uidInput.trim() || '(Empty)' },
        { label: 'Player IGN', before: 'None', after: ignInput.trim() || '(Empty)' },
        { label: 'Role & Status', before: 'None', after: `${roleInput} · ${statusInput}` },
        {
          label: 'Level & Glory',
          before: 'None',
          after: `Level ${levelInput || 'N/A'} · Glory ${Number(gloryInput || 0).toLocaleString()}`,
        },
      ];
    }

    const diffs: DiffFieldItem[] = [];
    if (ignInput.trim() !== editingOriginal.ign) {
      diffs.push({ label: 'Player Name (IGN)', before: editingOriginal.ign, after: ignInput.trim() });
    }
    const origLvl = editingOriginal.level !== null ? String(editingOriginal.level) : '';
    if (levelInput.trim() !== origLvl) {
      diffs.push({
        label: 'Level',
        before: origLvl || 'Unset',
        after: levelInput.trim() || 'Unset',
      });
    }
    const origGlory = editingOriginal.totalGlory !== null ? String(editingOriginal.totalGlory) : '0';
    if ((gloryInput.trim() || '0') !== origGlory) {
      diffs.push({
        label: 'Glory',
        before: Number(origGlory).toLocaleString(),
        after: Number(gloryInput.trim() || '0').toLocaleString(),
      });
    }
    if (roleInput !== editingOriginal.role) {
      diffs.push({ label: 'Role', before: editingOriginal.role, after: roleInput });
    }
    if (statusInput !== editingOriginal.status) {
      diffs.push({ label: 'Status', before: editingOriginal.status, after: statusInput });
    }
    if ((avatarUrlInput.trim() || '') !== (editingOriginal.avatarUrl || '')) {
      diffs.push({
        label: 'Player Avatar',
        before: editingOriginal.avatarUrl ? 'Set' : 'Unset',
        after: avatarUrlInput.trim() ? 'Updated' : 'Cleared',
      });
    }
    if ((bannerUrlInput.trim() || '') !== (editingOriginal.bannerUrl || '')) {
      diffs.push({
        label: 'Profile Banner',
        before: editingOriginal.bannerUrl ? 'Set' : 'Unset',
        after: bannerUrlInput.trim() ? 'Updated' : 'Cleared',
      });
    }
    return diffs;
  }, [
    editingOriginal,
    uidInput,
    ignInput,
    levelInput,
    gloryInput,
    roleInput,
    statusInput,
    avatarUrlInput,
    bannerUrlInput,
  ]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onFeedback(null);
    if (!uidInput.trim() || !ignInput.trim()) {
      onFeedback({ type: 'err', text: 'Player UID and IGN are required.' });
      return;
    }
    if (!editingOriginal && members.some((m) => m.uid === uidInput.trim())) {
      onFeedback({
        type: 'err',
        text: `Duplicate UID ${uidInput.trim()} already exists. Edit the existing record instead.`,
      });
      return;
    }
    if (editingOriginal && saveDiffItems.length === 0) {
      onFeedback({ type: 'ok', text: 'No changes detected on player record.' });
      return;
    }
    setConfirmSaveOpen(true);
  };

  const handleUploadMedia = async (kind: 'avatar' | 'banner', file: File) => {
    setUploadingField(kind);
    onFeedback(null);
    try {
      const dataUrl = await compressPlayerImage(file, kind === 'avatar' ? 420 : 1200);
      const uploaded = await uploadImageAsset(
        dataUrl,
        kind === 'avatar' ? 'avatars' : 'banners',
        uidInput.trim() || 'member'
      );
      if (!uploaded) throw new Error('Could not process selected image.');
      if (kind === 'avatar') setAvatarUrlInput(uploaded);
      else setBannerUrlInput(uploaded);
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to upload image.',
      });
    } finally {
      setUploadingField(null);
    }
  };

  const handleConfirmSave = async () => {
    setBusy(true);
    onFeedback(null);
    try {
      await upsertGuildMemberOwner({
        uid: uidInput.trim(),
        ign: ignInput.trim(),
        level: levelInput.trim() ? Number(levelInput.trim()) : null,
        totalGlory: gloryInput.trim() ? Number(gloryInput.trim()) : 0,
        role: roleInput,
        status: statusInput,
        avatarUrl: avatarUrlInput.trim() || null,
        bannerUrl: bannerUrlInput.trim() || null,
      });
      setConfirmSaveOpen(false);
      setFormOpen(false);
      setEditingOriginal(null);
      onFeedback({
        type: 'ok',
        text: `Saved player ${ignInput.trim()} (UID: ${uidInput.trim()}) to Firestore.`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save player record.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!confirmDeleteMember) return;
    setBusy(true);
    onFeedback(null);
    try {
      await deleteGuildMemberOwner(confirmDeleteMember.uid);
      onFeedback({
        type: 'ok',
        text: `Removed ${confirmDeleteMember.ign} (UID: ${confirmDeleteMember.uid}) from guild roster.`,
      });
      setConfirmDeleteMember(null);
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to remove player.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/35 flex items-center justify-center text-[#DC143C]">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">Player Management</h3>
            <p className="text-xs text-[#A1A1AA] mt-0.5">
              Add, edit, or remove approved PRIME FLICK members ({members.length} total).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openAddForm}
          className="min-h-[40px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Player</span>
        </button>
      </div>

      {/* Add / Edit Player Drawer Card */}
      {formOpen && (
        <form
          onSubmit={handleFormSubmit}
          className="rounded-2xl bg-[#303030] border border-[#DC143C]/50 p-5 space-y-4 shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-[#3A3A3A] pb-3">
            <h4 className="text-sm font-bold text-white">
              {editingOriginal ? `Edit Player: ${editingOriginal.ign}` : 'Add Approved Player'}
            </h4>
            <span className="text-[11px] font-mono text-[#A1A1AA]">
              {editingOriginal ? `UID: ${editingOriginal.uid}` : 'New Record'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs text-[#A1A1AA]">
              Player UID *
              <input
                type="text"
                value={uidInput}
                disabled={Boolean(editingOriginal)}
                onChange={(e) => setUidInput(e.target.value)}
                required
                placeholder="e.g. 18505328513"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs font-mono text-white disabled:opacity-60"
              />
            </label>
            <label className="block text-xs text-[#A1A1AA]">
              Player IGN *
              <input
                type="text"
                value={ignInput}
                onChange={(e) => setIgnInput(e.target.value)}
                required
                placeholder="e.g. flick × BLAZE"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
              />
            </label>
            <label className="block text-xs text-[#A1A1AA]">
              Level
              <input
                type="number"
                value={levelInput}
                onChange={(e) => setLevelInput(e.target.value)}
                placeholder="e.g. 72"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
              />
            </label>
            <label className="block text-xs text-[#A1A1AA]">
              Glory Points
              <input
                type="number"
                value={gloryInput}
                onChange={(e) => setGloryInput(e.target.value)}
                placeholder="0"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
              />
            </label>
            <label className="block text-xs text-[#A1A1AA]">
              Guild Role
              <select
                value={roleInput}
                onChange={(e) => setRoleInput(e.target.value as GuildRole)}
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-[#A1A1AA]">
              Member Status
              <select
                value={statusInput}
                onChange={(e) => setStatusInput(e.target.value as 'active' | 'departed')}
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
              >
                <option value="active">Active</option>
                <option value="departed">Departed</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="text-xs text-[#A1A1AA] space-y-1">
              <span>Player Avatar URL / Upload</span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={avatarUrlInput}
                  onChange={(e) => setAvatarUrlInput(e.target.value)}
                  placeholder="https://... or upload avatar"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                />
                <label className="min-h-[34px] px-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer shrink-0">
                  {uploadingField === 'avatar' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC143C]" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-[#DC143C]" />
                  )}
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={Boolean(uploadingField)}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleUploadMedia('avatar', f);
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="text-xs text-[#A1A1AA] space-y-1">
              <span>Profile Banner URL / Upload</span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={bannerUrlInput}
                  onChange={(e) => setBannerUrlInput(e.target.value)}
                  placeholder="https://... or upload banner"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                />
                <label className="min-h-[34px] px-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer shrink-0">
                  {uploadingField === 'banner' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC143C]" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-[#DC143C]" />
                  )}
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={Boolean(uploadingField)}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleUploadMedia('banner', f);
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#3A3A3A]">
            <button
              type="button"
              onClick={cancelForm}
              className="min-h-[38px] px-4 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
            >
              CANCEL
            </button>
            <button
              type="submit"
              className="min-h-[38px] px-5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
            >
              SAVE
            </button>
          </div>
        </form>
      )}

      {/* Search & Role Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#A1A1AA] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by IGN or UID..."
            className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-[#303030] border border-[#3A3A3A] text-xs sm:text-sm text-white placeholder-[#A1A1AA] focus:outline-none focus:border-[#DC143C]"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'All' | GuildRole)}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#303030] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
        >
          <option value="All">All Roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>

      {/* Players Table */}
      <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#171717] border-b border-[#3A3A3A] text-[#A1A1AA] uppercase tracking-wider text-[11px]">
              <tr>
                <th className="p-3.5">Player</th>
                <th className="p-3.5">UID</th>
                <th className="p-3.5">Level</th>
                <th className="p-3.5">Glory</th>
                <th className="p-3.5">Role</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#3A3A3A]">
              {filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-[#A1A1AA]">
                    No players found.
                  </td>
                </tr>
              ) : (
                filteredMembers.map((m) => (
                  <tr key={m.uid} className="hover:bg-[#212121]/60 transition-colors">
                    <td className="p-3.5">
                      <div className="flex items-center gap-2.5">
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt={m.ign}
                            className="w-8 h-8 aspect-square rounded-lg object-contain object-center bg-[#171717] border border-[#3A3A3A] shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-[#212121] border border-[#3A3A3A] flex items-center justify-center text-[10px] font-bold text-white shrink-0">
                            {m.ign.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <span className="font-semibold text-white">{m.ign}</span>
                      </div>
                    </td>
                    <td className="p-3.5 font-mono-tabular text-[#A1A1AA]">{m.uid}</td>
                    <td className="p-3.5 font-mono-tabular text-white">{m.level ?? '—'}</td>
                    <td className="p-3.5 font-mono-tabular font-semibold text-emerald-400">
                      {(m.totalGlory ?? 0).toLocaleString()}
                    </td>
                    <td className="p-3.5">
                      <span className="px-2 py-0.5 rounded bg-[#212121] border border-[#3A3A3A] text-[#D4D4D8]">
                        {m.role}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          m.status === 'active'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-zinc-600/30 text-zinc-400'
                        }`}
                      >
                        {m.status}
                      </span>
                    </td>
                    <td className="p-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditForm(m)}
                          className="p-1.5 rounded-lg bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-zinc-200 cursor-pointer"
                          title="Edit player"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteMember(m)}
                          className="p-1.5 rounded-lg bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-red-400 cursor-pointer"
                          title="Remove player"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirm Save Modal */}
      <ChangeReviewConfirmModal
        open={confirmSaveOpen}
        title={editingOriginal ? 'Save Player Edits?' : 'Add New Player?'}
        subtitle="Review player changes before updating Firestore."
        changes={saveDiffItems}
        confirmLabel="SAVE PLAYER"
        cancelLabel="CANCEL"
        loading={busy}
        onCancel={() => setConfirmSaveOpen(false)}
        onConfirm={handleConfirmSave}
      />

      {/* Confirm Remove Modal */}
      <ChangeReviewConfirmModal
        open={Boolean(confirmDeleteMember)}
        title="Remove Player from Roster?"
        subtitle="This permanently removes the player record from PRIME FLICK Firestore."
        changes={
          confirmDeleteMember
            ? [
                {
                  label: 'Player Record',
                  before: `${confirmDeleteMember.ign} (UID: ${confirmDeleteMember.uid})`,
                  after: 'Removed',
                },
              ]
            : []
        }
        variant="danger"
        confirmLabel="REMOVE PLAYER"
        cancelLabel="CANCEL"
        loading={busy}
        onCancel={() => setConfirmDeleteMember(null)}
        onConfirm={handleConfirmRemove}
      />
    </div>
  );
}
