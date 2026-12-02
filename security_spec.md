# PRIME FLICK — Firestore Security Specification

## 1. Data Invariants
1. All writes to `guild_settings`, `guild_members`, `player_stats`, `glory_history`, `sync_history`, and `admins` require an authenticated, email-verified guild admin (`flickblaze7@gmail.com` or an entry in `/admins/{uid}`).
2. Every member record in `/guild_members/{uid}` and `/player_stats/{uid}` enforces document ID === `data.uid`, preventing duplicate UID records.
3. Public visitors can read non-PII guild collections (`guild_settings`, `guild_members`, `player_stats`, `glory_history`), while `sync_history` and `admins` are strictly restricted to admins (protecting admin emails and sync operational logs).
4. All string fields enforce explicit `.size()` bounds; arrays in `sync_history` are bounded to max 50 entries; timestamps (`createdAt`, `updatedAt`) must equal `request.time`.
5. `createdAt` and immutable primary identifiers (`uid`, `guildId`) cannot be altered on update.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated write to `/guild_members/123456789` (no auth token).
2. Signed-in non-admin user creating a member in `/guild_members/123456789`.
3. Unverified email spoof matching admin email (`email_verified: false`).
4. Shadow field injection on `/guild_members/123456789` (`isSuperAdmin: true`).
5. UID mismatch poisoning: writing `/guild_members/111111111` with `{ uid: "222222222" }`.
6. Oversized ID poisoning: writing `/guild_members/` + 200-char ID.
7. Oversized IGN / Denial-of-Wallet payload: `ign` string > 64 chars.
8. Invalid role enum escalation: `role: "SystemRoot"` instead of allowed guild roles.
9. Client-forged timestamp on create: `createdAt` set to past date instead of `request.time`.
10. Non-admin reading `/admins/adminUid` (PII email leak attempt).
11. Non-admin reading `/sync_history/sync1` (operational log scraping).
12. Mutating immutable `uid` or `createdAt` during an update on `/guild_members/123456789`.
