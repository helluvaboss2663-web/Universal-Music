# Security Specification & TDD Plan

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read (`get`), created, or updated by the verified owning user (`request.auth.uid == userId && request.auth.token.email_verified == true`) or an admin, and never listed by non-admins.
2. `UserProfile.uid` and `UserProfile.createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
3. Per-user subcollections (`favorites`, `recent`, `playlists`, `playlists/{playlistId}/tracks`, `behavior`, `swipes`) strictly require `isOwner(userId)` (verified auth UID matches parent `{userId}` AND `incoming().ownerId == userId`), enforce strict field allowlists, string `.size()` bounds, numeric non-negative bounds, and `request.time` timestamps.
4. `AdminGrant` documents at `/admins/{adminUid}` can only be created or deleted by a verified admin (`isAdmin()`); updates are denied.
5. Non-admin users can only `get` their own `/admins/{request.auth.uid}` document to verify role membership; `list` on `/admins` is restricted to admins.
6. Unauthenticated callers or users with `email_verified == false` are denied all reads and writes.
7. Every `allow list` on subcollections explicitly enforces `resource.data.ownerId == request.auth.uid` and matching path ownership.

## 2. Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated `get` on `/users/u1`
2. Authenticated non-owner `get` on `/users/u2` (PII isolation)
3. Authenticated non-admin `list` on `/users`
4. `create` `/users/u1` with `uid: "u2"` (identity spoofing)
5. `create` `/users/u1/favorites/f1` with extra field `isAdmin: true` (shadow field)
6. `create` `/users/u1/favorites/f1` with `ownerId: "u2"` (cross-user write spoofing)
7. `create` `/users/u1/swipes/s1` with `verdict: "maybe"` (invalid enum value)
8. `create` `/users/u1/behavior/b1` with `skipCount: -5` or `playCount: "lots"` (type/range poisoning)
9. `update` `/users/u1/playlists/p1` mutating `ownerId` or `createdAt` (immortal field tampering)
10. `create` `/users/u1/favorites/` + 200-char non-alphanumeric doc ID (ID poisoning)
11. Unverified email (`email_verified: false`) reading/writing `/users/u1/swipes/s1` or `/admins`
12. Authenticated user `list` on `/users/u2/behavior` (cross-account telemetry scraping)
