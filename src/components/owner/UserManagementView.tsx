import React, { useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Loader2,
  Lock,
  Save,
  Search,
  ShieldAlert,
  UserCog,
} from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import { OWNER_EMAIL, updateUserRoleAndStatus } from '../../lib/guildService';
import type { AppUserProfile, StaffRole } from '../../types/guild';

interface UserManagementViewProps {
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

const ROLE_BADGE: Record<StaffRole, string> = {
  owner: 'bg-[#DC143C]/20 text-red-200 border-[#DC143C]/40',
  admin: 'bg-purple-500/20 text-purple-200 border-purple-500/40',
  moderator: 'bg-sky-500/20 text-sky-200 border-sky-500/40',
  staff: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
  member: 'bg-[#212121] text-[#A1A1AA] border-[#3A3A3A]',
};

export function UserManagementView({ onFeedback }: UserManagementViewProps) {
  const { isOwner, permissions, allUsers, rbacRoles, user: currentUser } = useGuild();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRole | 'disabled'>('all');
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<
    Record<string, { staffRole: StaffRole; customRoleId: string | null; disabled: boolean }>
  >({});

  const customRoles = useMemo(
    () => rbacRoles.filter((r) => !r.isSystem && r.baseRole !== 'owner'),
    [rbacRoles]
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...allUsers]
      .sort((a, b) => {
        const order: Record<StaffRole, number> = {
          owner: 5,
          admin: 4,
          moderator: 3,
          staff: 2,
          member: 1,
        };
        return (order[b.staffRole] || 0) - (order[a.staffRole] || 0);
      })
      .filter((u) => {
        if (roleFilter === 'disabled' && !u.disabled) return false;
        if (roleFilter !== 'all' && roleFilter !== 'disabled' && u.staffRole !== roleFilter) {
          return false;
        }
        if (!q) return true;
        return (
          u.email.toLowerCase().includes(q) ||
          (u.displayName || '').toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q)
        );
      });
  }, [allUsers, search, roleFilter]);

  if (!isOwner && !permissions.manageUsers) {
    return (
      <div className="rounded-2xl bg-[#303030] border border-[#DC143C]/40 p-8 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-[#DC143C] mx-auto" />
        <h3 className="text-base font-bold text-white">User Management Restricted</h3>
        <p className="text-xs text-[#A1A1AA]">
          Your current role does not have permission to manage staff and user accounts.
        </p>
      </div>
    );
  }

  const getDraft = (u: AppUserProfile) =>
    drafts[u.uid] || {
      staffRole: u.staffRole,
      customRoleId: u.customRoleId || null,
      disabled: u.disabled,
    };

  const setDraft = (
    u: AppUserProfile,
    patch: Partial<{ staffRole: StaffRole; customRoleId: string | null; disabled: boolean }>
  ) => {
    const base = getDraft(u);
    setDrafts((prev) => ({
      ...prev,
      [u.uid]: {
        ...base,
        ...patch,
      },
    }));
  };

  const handleSaveUser = async (u: AppUserProfile) => {
    const form = getDraft(u);
    setSavingUid(u.uid);
    onFeedback(null);
    try {
      await updateUserRoleAndStatus({
        targetUid: u.uid,
        staffRole: form.staffRole,
        customRoleId: form.staffRole === 'member' ? null : form.customRoleId,
        disabled: form.disabled,
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[u.uid];
        return next;
      });
      onFeedback({
        type: 'ok',
        text: `Updated access for ${u.email} (${form.staffRole}${form.disabled ? ', Disabled' : ''}).`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update user access.',
      });
    } finally {
      setSavingUid(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">User &amp; Staff Access Management</h3>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Assign Moderator, Staff, or Admin roles to signed-in Google users or disable access.
            Owner protection prevents non-owners from modifying Owner or Admin accounts.
          </p>
        </div>

        <div className="px-3 py-1.5 rounded-xl bg-[#171717] border border-[#3A3A3A] text-xs font-mono-tabular text-[#A1A1AA]">
          {allUsers.length} Registered Account{allUsers.length === 1 ? '' : 's'}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Google email, display name, or UID..."
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#171717] border border-[#3A3A3A] text-xs text-white placeholder-[#A1A1AA] focus:outline-none focus:border-[#DC143C]"
          />
        </div>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'all' | StaffRole | 'disabled')}
          className="px-3 py-2.5 rounded-xl bg-[#171717] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
        >
          <option value="all">All Roles</option>
          <option value="owner">Owner</option>
          <option value="admin">Admin</option>
          <option value="moderator">Moderator</option>
          <option value="staff">Staff</option>
          <option value="member">Member</option>
          <option value="disabled">Disabled</option>
        </select>
      </div>

      {filteredUsers.length === 0 ? (
        <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-10 text-center space-y-2">
          <UserCog className="w-7 h-7 text-[#DC143C] mx-auto" />
          <p className="text-sm font-semibold text-white">No Matching User Accounts</p>
          <p className="text-xs text-[#A1A1AA]">
            Users appear here automatically as soon as they sign in with Google Sign-In.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredUsers.map((u) => {
            const isTargetOwner =
              u.staffRole === 'owner' || u.email.toLowerCase() === OWNER_EMAIL;
            const isTargetAdmin = u.staffRole === 'admin';
            const hasCustomRole = Boolean(u.customRoleId);
            const isSelf = currentUser?.uid === u.uid;
            const canEditTarget =
              !isTargetOwner &&
              !isSelf &&
              (isOwner || (permissions.manageUsers && !isTargetAdmin && !hasCustomRole));
            const form = getDraft(u);
            const dirty = Boolean(drafts[u.uid]);
            const saving = savingUid === u.uid;

            return (
              <div
                key={u.uid}
                className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {u.photoURL ? (
                    <img
                      src={u.photoURL}
                      alt={u.displayName || u.email}
                      className="w-11 h-11 rounded-xl object-cover border border-[#3A3A3A] shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-xl bg-[#212121] border border-[#3A3A3A] flex items-center justify-center text-xs font-bold text-white shrink-0">
                      {(u.displayName || u.email || 'U').slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white truncate">
                        {u.displayName || 'Unnamed User'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${
                          ROLE_BADGE[u.staffRole] || ROLE_BADGE.member
                        }`}
                      >
                        {u.staffRole}
                      </span>
                      {u.customRoleId && (
                        <span className="px-2 py-0.5 rounded bg-[#212121] border border-[#3A3A3A] text-[10px] font-mono text-[#D4D4D8]">
                          {u.customRoleId}
                        </span>
                      )}
                      {u.disabled && (
                        <span className="px-2 py-0.5 rounded bg-red-500/20 text-red-300 text-[10px] font-bold uppercase">
                          Disabled
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#D4D4D8] truncate">{u.email}</div>
                    <div className="text-[10px] font-mono text-[#A1A1AA] truncate">UID: {u.uid}</div>
                  </div>
                </div>

                {!canEditTarget ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-[#A1A1AA] shrink-0">
                    <Lock className="w-3.5 h-3.5 text-[#DC143C]" />
                    <span>
                      {isTargetOwner
                        ? 'Primary Owner Protected'
                        : isSelf
                          ? 'Current Session (Self)'
                          : isTargetAdmin
                            ? 'Owner Required to Edit Admin'
                            : 'Owner Required (Custom Role)'}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <select
                      aria-label={`Staff role for ${u.email}`}
                      value={form.staffRole}
                      onChange={(e) => {
                        const nextRole = e.target.value as StaffRole;
                        setDraft(u, {
                          staffRole: nextRole,
                          customRoleId: nextRole === 'member' ? null : form.customRoleId,
                        });
                      }}
                      className="px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                    >
                      <option value="member">Member (No Panel Access)</option>
                      <option value="staff">Staff (Triage Only)</option>
                      <option value="moderator">Moderator</option>
                      {isOwner && <option value="admin">Admin</option>}
                    </select>

                    {isOwner && customRoles.length > 0 && form.staffRole !== 'member' && (
                      <select
                        aria-label={`Custom role for ${u.email}`}
                        value={form.customRoleId || ''}
                        onChange={(e) =>
                          setDraft(u, { customRoleId: e.target.value || null })
                        }
                        className="px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                      >
                        <option value="">Default Role Permissions</option>
                        {customRoles.map((cr) => (
                          <option key={cr.id} value={cr.id}>
                            Custom: {cr.name}
                          </option>
                        ))}
                      </select>
                    )}

                    <button
                      type="button"
                      onClick={() => setDraft(u, { disabled: !form.disabled })}
                      className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        form.disabled
                          ? 'bg-red-500/20 border-red-500/40 text-red-200'
                          : 'bg-[#212121] border-[#3A3A3A] text-[#D4D4D8] hover:border-[#DC143C]'
                      }`}
                    >
                      {form.disabled ? (
                        <>
                          <Ban className="w-3.5 h-3.5 text-red-400" />
                          <span>Disabled</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Active</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveUser(u)}
                      className={`min-h-[36px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                        dirty
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : 'bg-[#DC143C] hover:bg-[#b91032]'
                      }`}
                    >
                      {saving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>Save Access</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
