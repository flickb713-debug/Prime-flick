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
    enforcedBy: 'isAdmin() -> isSignedIn()',
  },
  {
    id: 2,
    name: 'Non-admin authenticated member write',
    collection: 'guild_members',
    docId: '1029384756',
    auth: { uid: 'randomUser1', email: 'visitor@example.com', email_verified: true },
    operation: 'create',
    payload: { uid: '1029384756', ign: 'Unauthorized', role: 'Leader' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isAdmin() email / admins/{uid} gate',
  },
  {
    id: 3,
    name: 'Unverified admin email spoof',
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
    enforcedBy: 'isValidGuildMember() data.keys().hasOnly(...)',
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
    enforcedBy: "data.avatarUrl.matches('^(https://|/src/assets/|/logos/).*')",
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
    name: 'Non-admin PII read on /admins',
    collection: 'admins',
    docId: 'adminUid',
    auth: { uid: 'randomUser1', email: 'visitor@example.com', email_verified: true },
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'allow get: if isAdmin()',
  },
  {
    id: 11,
    name: 'Non-admin operational log scrape on /sync_history',
    collection: 'sync_history',
    docId: 'sync1',
    auth: { uid: 'randomUser1', email: 'visitor@example.com', email_verified: true },
    operation: 'list',
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'allow list: if isAdmin()',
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
