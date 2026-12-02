import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import { deleteRbacRoleOwner, saveRbacRoleOwner } from '../../lib/guildService';
import {
  BUILT_IN_ROLE_DEFAULTS,
  EMPTY_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
} from '../../lib/rbac';
import type { RbacRoleDefinition, RolePermissionSet } from '../../types/guild';

interface RoleManagementViewProps {
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

export function RoleManagementView({ onFeedback }: RoleManagementViewProps) {
  const { isOwner, permissions, rbacRoles } = useGuild();
  const [selectedRoleId, setSelectedRoleId] = useState<string>('admin');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  // Editable draft state for existing role or new role
  const [draftId, setDraftId] = useState('');
  const [draftName, setDraftName] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftBaseRole, setDraftBaseRole] = useState<'admin' | 'moderator' | 'staff'>('moderator');
  const [draftPriority, setDraftPriority] = useState<number>(40);
  const [draftPerms, setDraftPerms] = useState<RolePermissionSet>({
    ...BUILT_IN_ROLE_DEFAULTS.moderator.permissions,
  });

  const [editForms, setEditForms] = useState<Record<string, RbacRoleDefinition>>({});

  const mergedRoles = useMemo(() => {
    const map = new Map<string, RbacRoleDefinition>();
    for (const key of ['owner', 'admin', 'moderator', 'staff'] as const) {
      map.set(key, { ...BUILT_IN_ROLE_DEFAULTS[key] });
    }
    for (const role of rbacRoles) {
      map.set(role.id, role);
    }
    return [...map.values()].sort((a, b) => b.priority - a.priority);
  }, [rbacRoles]);

  const activeRole = useMemo(() => {
    const base = mergedRoles.find((r) => r.id === selectedRoleId) || mergedRoles[0];
    if (!base) return null;
    return editForms[base.id] || base;
  }, [mergedRoles, selectedRoleId, editForms]);

  if (!isOwner || !permissions.manageRoles) {
    return (
      <div className="rounded-2xl bg-[#303030] border border-[#DC143C]/40 p-8 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-[#DC143C] mx-auto" />
        <h3 className="text-base font-bold text-white">Owner Permission Required</h3>
        <p className="text-xs text-[#A1A1AA]">
          Only the verified Guild Owner (flickblaze7@gmail.com) can create, modify, or delete RBAC
          roles and permissions.
        </p>
      </div>
    );
  }

  const updateActiveField = (patch: Partial<RbacRoleDefinition>) => {
    if (!activeRole || activeRole.id === 'owner') return;
    setEditForms((prev) => ({
      ...prev,
      [activeRole.id]: {
        ...activeRole,
        ...patch,
      },
    }));
  };

  const toggleActivePermission = (key: keyof RolePermissionSet) => {
    if (!activeRole || activeRole.id === 'owner') return;
    if (key === 'useOwnerAi' || key === 'manageRoles') return;
    setEditForms((prev) => ({
      ...prev,
      [activeRole.id]: {
        ...activeRole,
        permissions: {
          ...activeRole.permissions,
          [key]: !activeRole.permissions[key],
        },
      },
    }));
  };

  const handleSaveRole = async () => {
    if (!activeRole || activeRole.id === 'owner') return;
    setBusy(true);
    onFeedback(null);
    try {
      await saveRbacRoleOwner({
        id: activeRole.id,
        name: activeRole.name,
        description: activeRole.description,
        baseRole: activeRole.baseRole === 'owner' ? 'admin' : activeRole.baseRole,
        isSystem: activeRole.isSystem,
        priority: activeRole.priority,
        permissions: activeRole.permissions,
      });
      setEditForms((prev) => {
        const next = { ...prev };
        delete next[activeRole.id];
        return next;
      });
      onFeedback({
        type: 'ok',
        text: `Saved role "${activeRole.name}" permissions to Firestore.`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save role changes.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = draftId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_');
    if (!cleanId || !draftName.trim()) {
      onFeedback({ type: 'err', text: 'Role ID and Role Name are required.' });
      return;
    }
    if (['owner', 'admin', 'moderator', 'staff'].includes(cleanId)) {
      onFeedback({ type: 'err', text: 'System role IDs are reserved. Pick a custom Role ID.' });
      return;
    }

    setBusy(true);
    onFeedback(null);
    try {
      await saveRbacRoleOwner({
        id: cleanId,
        name: draftName.trim(),
        description: draftDescription.trim() || `Custom ${draftBaseRole} role`,
        baseRole: draftBaseRole,
        isSystem: false,
        priority: draftPriority,
        permissions: {
          ...draftPerms,
          manageRoles: false,
          useOwnerAi: false,
        },
      });
      setCreating(false);
      setSelectedRoleId(cleanId);
      setDraftId('');
      setDraftName('');
      setDraftDescription('');
      onFeedback({
        type: 'ok',
        text: `Created custom role "${draftName.trim()}" (${cleanId}).`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to create role.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRole = async (role: RbacRoleDefinition) => {
    if (role.isSystem) return;
    setBusy(true);
    onFeedback(null);
    try {
      await deleteRbacRoleOwner(role.id);
      if (selectedRoleId === role.id) {
        setSelectedRoleId('admin');
      }
      onFeedback({
        type: 'ok',
        text: `Deleted custom role "${role.name}".`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete role.',
      });
    } finally {
      setBusy(false);
    }
  };

  const isDirty = activeRole ? Boolean(editForms[activeRole.id]) : false;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">Roles &amp; Permissions (Owner RBAC)</h3>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Configure built-in Admin, Moderator, and Staff permissions or create custom roles.
            Owner-exclusive controls stay locked to {`flickblaze7@gmail.com`}.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreating((c) => !c);
            setDraftPerms({ ...EMPTY_PERMISSIONS, accessPanel: true, reviewApplications: true });
          }}
          className="min-h-[40px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{creating ? 'Cancel New Role' : 'Create Role'}</span>
        </button>
      </div>

      {creating && (
        <form
          onSubmit={(e) => void handleCreateRole(e)}
          className="rounded-2xl bg-[#171717] border border-[#DC143C]/50 p-5 space-y-4"
        >
          <div className="text-sm font-bold text-white">Create Custom Staff Role</div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label className="block text-[11px] text-[#A1A1AA]">
              Role ID (slug)
              <input
                type="text"
                required
                value={draftId}
                onChange={(e) => setDraftId(e.target.value)}
                placeholder="e.g. tournament_mod"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs font-mono text-white focus:outline-none focus:border-[#DC143C]"
              />
            </label>
            <label className="block text-[11px] text-[#A1A1AA]">
              Display Name
              <input
                type="text"
                required
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Tournament Moderator"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
              />
            </label>
            <label className="block text-[11px] text-[#A1A1AA]">
              Base Security Tier
              <select
                value={draftBaseRole}
                onChange={(e) =>
                  setDraftBaseRole(e.target.value as 'admin' | 'moderator' | 'staff')
                }
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
              >
                <option value="staff">Staff Tier</option>
                <option value="moderator">Moderator Tier</option>
                <option value="admin">Admin Tier</option>
              </select>
            </label>
            <label className="block text-[11px] text-[#A1A1AA]">
              Priority (1–95)
              <input
                type="number"
                min={1}
                max={95}
                value={draftPriority}
                onChange={(e) => setDraftPriority(Number(e.target.value) || 30)}
                className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
              />
            </label>
          </div>

          <label className="block text-[11px] text-[#A1A1AA]">
            Description
            <input
              type="text"
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              placeholder="Summary of responsibilities..."
              className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
            />
          </label>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {PERMISSION_DESCRIPTIONS.filter((p) => !p.ownerOnly).map((perm) => (
              <label
                key={perm.key}
                className="flex items-start gap-2.5 p-3 rounded-xl bg-[#212121] border border-[#3A3A3A] cursor-pointer hover:border-[#DC143C]/60"
              >
                <input
                  type="checkbox"
                  checked={Boolean(draftPerms[perm.key])}
                  onChange={() =>
                    setDraftPerms((prev) => ({
                      ...prev,
                      [perm.key]: !prev[perm.key],
                    }))
                  }
                  className="mt-0.5 accent-[#DC143C]"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">{perm.label}</div>
                  <div className="text-[11px] text-[#A1A1AA]">{perm.description}</div>
                </div>
              </label>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setCreating(false)}
              className="min-h-[38px] px-4 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs font-semibold text-[#D4D4D8] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[38px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              <span>Save New Role</span>
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Role List */}
        <div className="lg:col-span-4 space-y-2">
          {mergedRoles.map((role) => {
            const selected = activeRole?.id === role.id;
            const roleEdited = Boolean(editForms[role.id]);
            return (
              <button
                key={role.id}
                type="button"
                onClick={() => setSelectedRoleId(role.id)}
                className={`w-full p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                  selected
                    ? 'bg-[#303030] border-[#DC143C] shadow-lg'
                    : 'bg-[#171717] border-[#3A3A3A] hover:border-zinc-500'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <KeyRound
                      className={`w-4 h-4 shrink-0 ${
                        role.id === 'owner' ? 'text-[#DC143C]' : 'text-[#A1A1AA]'
                      }`}
                    />
                    <span className="text-sm font-bold text-white truncate">{role.name}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {roleEdited && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-semibold">
                        Unsaved
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-[#212121] border border-[#3A3A3A] text-[10px] font-mono text-[#A1A1AA]">
                      {role.isSystem ? 'System' : 'Custom'}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-[#A1A1AA] mt-1 line-clamp-2">{role.description}</p>
              </button>
            );
          })}
        </div>

        {/* Active Role Permission Matrix */}
        {activeRole && (
          <div className="lg:col-span-8 rounded-2xl bg-[#303030] border border-[#3A3A3A] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#3A3A3A]">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h4 className="text-base font-bold text-white">{activeRole.name}</h4>
                  <span className="px-2 py-0.5 rounded bg-[#212121] text-[10px] font-mono text-[#A1A1AA]">
                    id: {activeRole.id} · tier: {activeRole.baseRole}
                  </span>
                </div>
                <p className="text-xs text-[#A1A1AA]">{activeRole.description}</p>
              </div>

              <div className="flex items-center gap-2">
                {!activeRole.isSystem && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteRole(activeRole)}
                    className="min-h-[38px] px-3 rounded-xl bg-[#212121] border border-[#DC143C]/40 hover:bg-[#DC143C]/20 text-xs font-semibold text-red-300 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}

                {activeRole.id !== 'owner' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveRole()}
                    className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      isDirty
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-[#DC143C] hover:bg-[#b91032]'
                    }`}
                  >
                    {busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>Save Role</span>
                  </button>
                )}
              </div>
            </div>

            {activeRole.id === 'owner' ? (
              <div className="p-3.5 rounded-xl bg-[#DC143C]/10 border border-[#DC143C]/35 text-xs text-red-200 flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-[#DC143C] shrink-0" />
                <span>
                  The primary Owner role permanently retains all permissions and cannot be
                  downgraded or assigned to other accounts.
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-[11px] text-[#A1A1AA]">
                  Role Label
                  <input
                    type="text"
                    value={activeRole.name}
                    onChange={(e) => updateActiveField({ name: e.target.value })}
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                  />
                </label>
                <label className="block text-[11px] text-[#A1A1AA]">
                  Role Description
                  <input
                    type="text"
                    value={activeRole.description}
                    onChange={(e) => updateActiveField({ description: e.target.value })}
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {PERMISSION_DESCRIPTIONS.map((perm) => {
                const locked = activeRole.id === 'owner' || Boolean(perm.ownerOnly);
                const enabled =
                  activeRole.id === 'owner' ? true : Boolean(activeRole.permissions[perm.key]);
                return (
                  <label
                    key={perm.key}
                    className={`flex items-start gap-3 p-3 rounded-xl border transition-colors ${
                      locked
                        ? 'bg-[#212121]/60 border-[#3A3A3A]/70 opacity-75 cursor-not-allowed'
                        : enabled
                          ? 'bg-[#212121] border-emerald-500/40 cursor-pointer'
                          : 'bg-[#212121] border-[#3A3A3A] cursor-pointer hover:border-[#DC143C]/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={locked}
                      checked={enabled}
                      onChange={() => toggleActivePermission(perm.key)}
                      className="mt-0.5 accent-[#DC143C]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">{perm.label}</span>
                        {enabled ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : perm.ownerOnly ? (
                          <Lock className="w-3.5 h-3.5 text-[#DC143C] shrink-0" />
                        ) : null}
                      </div>
                      <p className="text-[11px] text-[#A1A1AA] mt-0.5">{perm.description}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
