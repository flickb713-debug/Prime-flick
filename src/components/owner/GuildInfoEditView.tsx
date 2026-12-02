import React, { useEffect, useMemo, useState } from 'react';
import { Shield } from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import { isValidPlayerUid, PRIME_FLICK_GUILD_ID, sanitizeUid, saveGuildSettingsOwner } from '../../lib/guildService';
import { ChangeReviewConfirmModal, type DiffFieldItem } from './ChangeReviewConfirmModal';

interface GuildInfoEditViewProps {
  onDirtyChange: (dirty: boolean) => void;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

export function GuildInfoEditView({ onDirtyChange, onFeedback }: GuildInfoEditViewProps) {
  const { guildSettings } = useGuild();

  const origLevel = guildSettings.guildLevel !== null ? String(guildSettings.guildLevel) : '';
  const origGuildId = guildSettings.guildId || PRIME_FLICK_GUILD_ID;
  const origGlory =
    guildSettings.guildGlory !== null && guildSettings.guildGlory !== undefined
      ? String(guildSettings.guildGlory)
      : '';

  const [levelInput, setLevelInput] = useState(origLevel);
  const [guildIdInput, setGuildIdInput] = useState(origGuildId);
  const [gloryInput, setGloryInput] = useState(origGlory);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLevelInput(origLevel);
    setGuildIdInput(origGuildId);
    setGloryInput(origGlory);
  }, [origLevel, origGuildId, origGlory]);

  const levelChanged = levelInput.trim() !== origLevel;
  const guildIdChanged = guildIdInput.trim() !== origGuildId;
  const gloryChanged = gloryInput.trim() !== origGlory;

  const diffItems: DiffFieldItem[] = useMemo(() => {
    const diffs: DiffFieldItem[] = [];
    if (levelChanged) {
      diffs.push({
        label: 'Guild Level',
        before: origLevel ? `Level ${origLevel}` : 'Not Set',
        after: levelInput.trim() ? `Level ${levelInput.trim()}` : 'Cleared',
      });
    }
    if (guildIdChanged) {
      diffs.push({
        label: 'Guild ID',
        before: origGuildId,
        after: guildIdInput.trim() || '(Empty)',
      });
    }
    if (gloryChanged) {
      diffs.push({
        label: 'Guild Glory',
        before: origGlory ? Number(origGlory).toLocaleString() : 'Not Set',
        after: gloryInput.trim() ? Number(gloryInput.trim()).toLocaleString() : 'Cleared',
      });
    }
    return diffs;
  }, [
    levelChanged,
    guildIdChanged,
    gloryChanged,
    origLevel,
    levelInput,
    origGuildId,
    guildIdInput,
    origGlory,
    gloryInput,
  ]);

  const isDirty = diffItems.length > 0;

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  const handleCancel = () => {
    setLevelInput(origLevel);
    setGuildIdInput(origGuildId);
    setGloryInput(origGlory);
    onFeedback({ type: 'ok', text: 'Guild Info changes cancelled and original values restored.' });
  };

  const handlePreSave = (e: React.FormEvent) => {
    e.preventDefault();
    onFeedback(null);
    if (!isDirty) return;

    const cleanId = sanitizeUid(guildIdInput);
    if (!isValidPlayerUid(cleanId)) {
      onFeedback({
        type: 'err',
        text: 'Guild ID must be 5 to 32 valid alphanumeric characters.',
      });
      return;
    }

    if (levelInput.trim() !== '' && (Number.isNaN(Number(levelInput)) || Number(levelInput) < 0)) {
      onFeedback({ type: 'err', text: 'Guild Level must be a valid positive number.' });
      return;
    }

    if (gloryInput.trim() !== '' && (Number.isNaN(Number(gloryInput)) || Number(gloryInput) < 0)) {
      onFeedback({ type: 'err', text: 'Guild Glory must be a valid positive number.' });
      return;
    }

    setConfirmOpen(true);
  };

  const handleConfirmSave = async () => {
    setSaving(true);
    onFeedback(null);
    try {
      await saveGuildSettingsOwner({
        guildId: sanitizeUid(guildIdInput),
        guildLevel: levelInput.trim() === '' ? null : Number(levelInput.trim()),
        guildGlory: gloryInput.trim() === '' ? null : Number(gloryInput.trim()),
        maxMembers: guildSettings.maxMembers ?? 50,
      });
      setConfirmOpen(false);
      onFeedback({
        type: 'ok',
        text: 'Guild Level, Guild ID, and Guild Glory saved to Firestore.',
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save Guild Info.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/35 flex items-center justify-center text-[#DC143C]">
          <Shield className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-white">Guild Info Edit</h3>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Update verified PRIME FLICK guild stats displayed on the public website.
          </p>
        </div>
      </div>

      <form
        onSubmit={handlePreSave}
        className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-6 space-y-5 shadow-xl"
      >
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="guild-level-input" className="text-xs font-semibold text-white">
              Enter Your New Level
            </label>
            {levelChanged && (
              <span className="px-2 py-0.5 rounded bg-[#DC143C]/20 text-[#DC143C] text-[10px] font-bold uppercase">
                Changed
              </span>
            )}
          </div>
          <input
            id="guild-level-input"
            type="number"
            min={0}
            value={levelInput}
            onChange={(e) => setLevelInput(e.target.value)}
            placeholder="e.g. 6"
            className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#212121] border text-sm font-mono-tabular text-white focus:outline-none ${
              levelChanged ? 'border-[#DC143C]' : 'border-[#3A3A3A] focus:border-[#DC143C]'
            }`}
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="guild-id-input" className="text-xs font-semibold text-white">
              Enter Your Guild ID
            </label>
            {guildIdChanged && (
              <span className="px-2 py-0.5 rounded bg-[#DC143C]/20 text-[#DC143C] text-[10px] font-bold uppercase">
                Changed
              </span>
            )}
          </div>
          <input
            id="guild-id-input"
            type="text"
            value={guildIdInput}
            onChange={(e) => setGuildIdInput(e.target.value)}
            placeholder="e.g. 3107533949"
            required
            className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#212121] border text-sm font-mono-tabular text-white focus:outline-none ${
              guildIdChanged ? 'border-[#DC143C]' : 'border-[#3A3A3A] focus:border-[#DC143C]'
            }`}
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="guild-glory-input" className="text-xs font-semibold text-white">
              Enter Your Glory
            </label>
            {gloryChanged && (
              <span className="px-2 py-0.5 rounded bg-[#DC143C]/20 text-[#DC143C] text-[10px] font-bold uppercase">
                Changed
              </span>
            )}
          </div>
          <input
            id="guild-glory-input"
            type="number"
            min={0}
            value={gloryInput}
            onChange={(e) => setGloryInput(e.target.value)}
            placeholder="e.g. 1250000"
            className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#212121] border text-sm font-mono-tabular text-white focus:outline-none ${
              gloryChanged ? 'border-[#DC143C]' : 'border-[#3A3A3A] focus:border-[#DC143C]'
            }`}
          />
        </div>

        {isDirty && (
          <div className="p-3.5 rounded-xl bg-[#212121] border border-[#DC143C]/40 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#DC143C]">
              Modified Values Pending Confirmation
            </div>
            {diffItems.map((d) => (
              <div key={d.label} className="text-xs text-[#D4D4D8] flex justify-between gap-2">
                <span>{d.label}</span>
                <span className="font-mono-tabular text-white">
                  {d.before} → {d.after}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="pt-2 flex items-center justify-end gap-3 border-t border-[#3A3A3A]">
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={handleCancel}
            className="min-h-[42px] px-5 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:bg-[#27272A] disabled:opacity-45 text-xs font-bold tracking-wider uppercase text-white cursor-pointer"
          >
            CANCEL
          </button>
          <button
            type="submit"
            disabled={!isDirty || saving}
            className="min-h-[42px] px-6 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-45 text-xs font-bold tracking-wider uppercase text-white cursor-pointer"
          >
            SAVE
          </button>
        </div>
      </form>

      <ChangeReviewConfirmModal
        open={confirmOpen}
        title="Save Guild Info Changes?"
        subtitle="Review modified guild values before publishing to the live public website."
        changes={diffItems}
        confirmLabel="SAVE GUILD INFO"
        cancelLabel="CANCEL"
        loading={saving}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmSave}
      />
    </div>
  );
}
