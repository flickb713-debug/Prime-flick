/**
 * PRIME FLICK — Firestore Security Rules Adversarial Specification ("Dirty Dozen")
 * Documents the 12 security test assertions verified against firestore.rules.
 */

export interface SecurityTestPayload {
  id: number;
  name: string;
  collection: string;
  docId: string;
  auth: { uid?: string; email?: string; email_verified?: boolean } | null;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedBy: string;
}

export const DIRTY_DOZEN_PAYLOADS: SecurityTestPayload[] = [
  {
    id: 1,
    name: 'Unauthenticated member write',
    collection: 'guild_members',
    docId: '1029384756',
    auth: null,
    operation: 'create',
    payload: { uid: '1029384756', ign: 'Attacker', role: 'Member' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isVerifiedUser() -> request.auth != null',
  },
  {
    id: 2,
    name: 'Member self-escalation to owner/admin on /users',
    collection: 'users',
    docId: 'randomUser1',
    auth: { uid: 'randomUser1', email: 'visitor@example.com', email_verified: true },
    operation: 'create',
    payload: { uid: 'randomUser1', email: 'visitor@example.com', staffRole: 'owner', disabled: false },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: "incoming().staffRole == 'member' for self-registration",
  },
  {
    id: 3,
    name: 'Unverified owner email spoof',
    collection: 'guild_settings',
    docId: '3107533949',
    auth: { uid: 'spoof1', email: 'flickblaze7@gmail.com', email_verified: false },
    operation: 'update',
    payload: { guildLevel: 99 },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isVerifiedUser() -> request.auth.token.email_verified == true',
  },
  {
    id: 4,
    name: 'Shadow field injection on member creation',
    collection: 'guild_members',
    docId: '1029384756',
    auth: { uid: 'adminUid', email: 'flickblaze7@gmail.com', email_verified: true },
    operation: 'create',
    payload: { uid: '1029384756', ign: 'PlayerOne', role: 'Member', isSuperAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidMemberOwnerWrite() data.keys().hasOnly(...)',
  },
  {
    id: 5,
    name: 'UID mismatch poisoning',
    collection: 'guild_members',
    docId: '111111111',
    auth: { uid: 'adminUid', email: 'flickblaze7@gmail.com', email_verified: true },
    operation: 'create',
    payload: { uid: '222222222', ign: 'Mismatch', role: 'Member' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'data.uid == memberUid',
  },
  {
    id: 6,
    name: 'Oversized path ID poisoning',
    collection: 'guild_members',
    docId: 'a'.repeat(200),
    auth: { uid: 'adminUid', email: 'flickblaze7@gmail.com', email_verified: true },
    operation: 'create',
    payload: { uid: 'a'.repeat(200), ign: 'LongId' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidId(uid) -> id.size() <= 128',
  },
  {
    id: 7,
    name: 'Denial-of-Wallet oversized IGN string',
    collection: 'guild_members',
    docId: '1029384756',
    auth: { uid: 'adminUid', email: 'flickblaze7@gmail.com', email_verified: true },
    operation: 'create',
    payload: { uid: '1029384756', ign: 'X'.repeat(500), role: 'Member' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'data.ign.size() <= 64',
  },
  {
    id: 8,
    name: 'XSS javascript: scheme in avatarUrl',
    collection: 'guild_members',
    docId: '1029384756',
    auth: { uid: 'adminUid', email: 'flickblaze7@gmail.com', email_verified: true },
    operation: 'create',
    payload: { uid: '1029384756', ign: 'XSS', avatarUrl: 'javascript:alert(1)' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: "data.avatarUrl.matches('^(https://|data:image/|/src/assets/|/logos/).*')",
  },
  {
    id: 9,
    name: 'Client-forged createdAt timestamp',
    collection: 'guild_members',
    docId: '1029384756',
    auth: { uid: 'adminUid', email: 'flickblaze7@gmail.com', email_verified: true },
    operation: 'create',
    payload: { uid: '1029384756', ign: 'Backdated', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == request.time',
  },
  {
    id: 10,
    name: 'Non-owner Admin attempting to modify /rbac_roles',
    collection: 'rbac_roles',
    docId: 'admin',
    auth: { uid: 'adminStaff1', email: 'admin@example.com', email_verified: true },
    operation: 'update',
    payload: { permissions: { manageRoles: true, useOwnerAi: true } },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'match /rbac_roles/{roleId} write: if isOwner()',
  },
  {
    id: 11,
    name: 'Staff without decideApplications attempting to approve application',
    collection: 'guild_member_requests',
    docId: 'req_1',
    auth: { uid: 'staffUser1', email: 'staff@example.com', email_verified: true },
    operation: 'update',
    payload: { status: 'approved' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: "reviewApplications branch restricts status to ['pending', 'under_review']",
  },
  {
    id: 12,
    name: 'Immutable createdAt mutation on update',
    collection: 'guild_members',
    docId: '1029384756',
    auth: { uid: 'adminUid', email: 'flickblaze7@gmail.com', email_verified: true },
    operation: 'update',
    payload: { createdAt: 'request.time' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == existing().createdAt',
  },
];
