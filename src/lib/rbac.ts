import type {
  AppUserProfile,
  RbacRoleDefinition,
  RolePermissionSet,
  StaffRole,
} from '../types/guild';

export const EMPTY_PERMISSIONS: RolePermissionSet = {
  accessPanel: false,
  reviewApplications: false,
  decideApplications: false,
  managePlayers: false,
  manageLeaderboard: false,
  manageGuildInfo: false,
  manageWebsite: false,
  useOwnerAi: false,
  viewHealth: false,
  manageUsers: false,
  manageRoles: false,
  manageReports: false,
  moderateChat: false,
};

export const OWNER_PERMISSIONS: RolePermissionSet = {
  accessPanel: true,
  reviewApplications: true,
  decideApplications: true,
  managePlayers: true,
  manageLeaderboard: true,
  manageGuildInfo: true,
  manageWebsite: true,
  useOwnerAi: true,
  viewHealth: true,
  manageUsers: true,
  manageRoles: true,
  manageReports: true,
  moderateChat: true,
};

export const BUILT_IN_ROLE_DEFAULTS: Record<
  'owner' | 'admin' | 'moderator' | 'staff',
  Omit<RbacRoleDefinition, 'createdAt' | 'updatedAt' | 'updatedByUid'>
> = {
  owner: {
    id: 'owner',
    name: 'Owner',
    description: 'Full unrestricted control over PRIME FLICK, RBAC roles, users, Groq AI, reports, chat, and live site.',
    baseRole: 'owner',
    isSystem: true,
    priority: 100,
    permissions: { ...OWNER_PERMISSIONS },
  },
  admin: {
    id: 'admin',
    name: 'Admin',
    description: 'Manages applications, reports, chat moderation, roster, leaderboard, guild info, website, and non-admin staff.',
    baseRole: 'admin',
    isSystem: true,
    priority: 80,
    permissions: {
      accessPanel: true,
      reviewApplications: true,
      decideApplications: true,
      managePlayers: true,
      manageLeaderboard: true,
      manageGuildInfo: true,
      manageWebsite: true,
      useOwnerAi: false,
      viewHealth: true,
      manageUsers: true,
      manageRoles: false,
      manageReports: true,
      moderateChat: true,
    },
  },
  moderator: {
    id: 'moderator',
    name: 'Moderator',
    description: 'Reviews applications, handles reports/feedback, moderates group chat, and manages player status.',
    baseRole: 'moderator',
    isSystem: true,
    priority: 50,
    permissions: {
      accessPanel: true,
      reviewApplications: true,
      decideApplications: true,
      managePlayers: true,
      manageLeaderboard: false,
      manageGuildInfo: false,
      manageWebsite: false,
      useOwnerAi: false,
      viewHealth: true,
      manageUsers: false,
      manageRoles: false,
      manageReports: true,
      moderateChat: true,
    },
  },
  staff: {
    id: 'staff',
    name: 'Staff',
    description: 'Triage-only access: inspects applications, marks seen, moves to Under Review, and saves notes.',
    baseRole: 'staff',
    isSystem: true,
    priority: 30,
    permissions: {
      accessPanel: true,
      reviewApplications: true,
      decideApplications: false,
      managePlayers: false,
      manageLeaderboard: false,
      manageGuildInfo: false,
      manageWebsite: false,
      useOwnerAi: false,
      viewHealth: true,
      manageUsers: false,
      manageRoles: false,
      manageReports: false,
      moderateChat: false,
    },
  },
};

export const PERMISSION_DESCRIPTIONS: Array<{
  key: keyof RolePermissionSet;
  label: string;
  description: string;
  ownerOnly?: boolean;
}> = [
  {
    key: 'accessPanel',
    label: 'Access Staff / Management Panel',
    description: 'Required to open the management panel workspace.',
  },
  {
    key: 'reviewApplications',
    label: 'Review & Save Applications',
    description: 'View queue, mark as seen, move to Under Review, and save edits/notes.',
  },
  {
    key: 'decideApplications',
    label: 'Accept / Reject / Cancel Applications',
    description: 'Approve new members into roster, reject, or cancel applications.',
  },
  {
    key: 'managePlayers',
    label: 'Manage Guild Players',
    description: 'Add, edit, or remove approved guild roster members.',
  },
  {
    key: 'manageLeaderboard',
    label: 'Edit Leaderboard Glory',
    description: 'Update weekly Glory points and leaderboard entries.',
  },
  {
    key: 'manageGuildInfo',
    label: 'Edit Guild Info',
    description: 'Modify Guild ID, Guild Level, and Guild Glory settings.',
  },
  {
    key: 'manageWebsite',
    label: 'Edit Website & Appearance',
    description: 'Modify Visual Site Editor drafts, themes, and publish live changes.',
  },
  {
    key: 'manageReports',
    label: 'Manage Reports & Feedback',
    description: 'Review user reports & feedback, inspect private evidence, reply, and change status.',
  },
  {
    key: 'moderateChat',
    label: 'Moderate Group Chat',
    description: 'Delete/pin chat messages, mute users, review reported messages and moderation logs.',
  },
  {
    key: 'viewHealth',
    label: 'View System Health & Audit Logs',
    description: 'Inspect Firebase status and staff/owner audit activity logs.',
  },
  {
    key: 'manageUsers',
    label: 'Manage Staff & Members',
    description: 'Assign Moderator/Staff/Member roles and disable/enable non-owner accounts.',
  },
  {
    key: 'useOwnerAi',
    label: 'Owner Groq AI Control Center',
    description: 'Restricted to the verified Guild Owner (flickblaze7@gmail.com).',
    ownerOnly: true,
  },
  {
    key: 'manageRoles',
    label: 'Manage RBAC Roles & Permissions',
    description: 'Restricted to the verified Guild Owner (flickblaze7@gmail.com).',
    ownerOnly: true,
  },
];

export function resolveEffectiveAccess(params: {
  isVerifiedOwner: boolean;
  userVerified: boolean;
  profile: AppUserProfile | null;
  roles: RbacRoleDefinition[];
}): {
  staffRole: StaffRole;
  roleLabel: string;
  permissions: RolePermissionSet;
  disabled: boolean;
} {
  const { isVerifiedOwner, userVerified, profile, roles } = params;

  if (isVerifiedOwner) {
    return {
      staffRole: 'owner',
      roleLabel: 'Owner',
      permissions: { ...OWNER_PERMISSIONS },
      disabled: false,
    };
  }

  if (!userVerified || !profile || profile.disabled) {
    return {
      staffRole: 'member',
      roleLabel: profile?.disabled ? 'Disabled Account' : 'Member',
      permissions: { ...EMPTY_PERMISSIONS },
      disabled: Boolean(profile?.disabled),
    };
  }

  // Never trust an unverified profile claiming 'owner'
  const effectiveRole: StaffRole =
    profile.staffRole === 'owner' ? 'member' : profile.staffRole || 'member';

  if (effectiveRole === 'member') {
    return {
      staffRole: 'member',
      roleLabel: 'Member',
      permissions: { ...EMPTY_PERMISSIONS },
      disabled: false,
    };
  }

  const targetRoleId = profile.customRoleId || effectiveRole;
  const matchedCustom = roles.find((r) => r.id === targetRoleId);
  const baseDefault = BUILT_IN_ROLE_DEFAULTS[effectiveRole];

  const rawPerms = matchedCustom ? matchedCustom.permissions : baseDefault.permissions;

  // Enforce strict Owner-only lock on Owner AI & Role Management
  const permissions: RolePermissionSet = {
    ...EMPTY_PERMISSIONS,
    ...rawPerms,
    manageRoles: false,
    useOwnerAi: false,
  };

  return {
    staffRole: effectiveRole,
    roleLabel: matchedCustom?.name || baseDefault.name,
    permissions,
    disabled: false,
  };
}
