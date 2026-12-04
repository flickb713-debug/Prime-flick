# PRIME FLICK — Firestore Security Specification

## 1. Data Invariants
1. Owner privileges (`isOwner()`) belong exclusively to authenticated, email-verified `flickblaze7@gmail.com`. No user can create or mutate a profile with `staffRole: "owner"` unless they are that verified Owner.
2. Tiered RBAC roles (`admin`, `moderator`, `staff`, `member`, plus Owner-created custom roles in `/rbac_roles/{roleId}`) are evaluated via `/users/{userUid}` + `/rbac_roles/{roleId}` lookup; non-Owners cannot modify `staffRole`, `customRoleId`, or `/rbac_roles/*`. Admins with `manageUsers` can only assign `moderator`, `staff`, or `member`, never `admin` or `owner`.
3. Every member record in `/guild_members/{uid}` enforces document ID === `data.uid`, preventing duplicate UID records.
4. Application workflow in `/guild_member_requests/{requestId}` supports `pending`, `under_review`, `approved`, `rejected`, and `cancelled` with bounded `history` arrays (`<= 25`), server-enforced `createdAt`/`updatedAt == request.time`, and self-cancel restricted strictly to `userUid == request.auth.uid` on active submissions. An uploaded screenshot creates a `pending` request and can never self-create a verified `/guild_members/{uid}` document; only authorized staff/owner (`decideApplications`/`managePlayers`) can approve members onto `/guild_members`.
5. Public visitors can read non-PII guild showcase collections (`guild_settings`, `site_config`, `guild_members`), while `/users`, `/guild_member_requests`, `/owner_chat`, `/activity_logs`, `/site_config_draft`, and `/admins` are protected against unauthorized access.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated write to `/guild_members/123456789` (no auth token).
2. Signed-in member creating/escalating their own `/users/{uid}` with `staffRole: "owner"` or `staffRole: "admin"`.
3. Unverified email spoof matching owner email (`email_verified: false`).
4. Shadow field injection on `/guild_members/123456789` (`isSuperAdmin: true`).
5. UID mismatch poisoning: writing `/guild_members/111111111` with `{ uid: "222222222" }`.
6. Oversized ID poisoning: writing `/guild_members/` + 200-char ID.
7. Oversized IGN / Denial-of-Wallet payload: `ign` string > 64 chars.
8. XSS `javascript:` URL in `avatarUrl` or `photoURL`.
9. Client-forged timestamp on create: `createdAt` set to past date instead of `request.time`.
10. Non-owner Admin attempting to edit `/rbac_roles/admin` or grant Owner permissions.
11. Staff without `decideApplications` attempting to set `/guild_member_requests/{id}` `status: "approved"`.
12. Mutating immutable `uid` or `createdAt` during an update on `/guild_members/123456789` or `/users/{uid}`.
