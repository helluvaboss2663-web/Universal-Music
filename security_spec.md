# Security Specification & TDD Plan

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read (`get`), created, or updated by the verified owning user (`request.auth.uid == userId && request.auth.token.email_verified == true`) or an admin, and never listed by non-admins.
2. `UserProfile.uid` and `UserProfile.createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
3. `AdminGrant` documents at `/admins/{adminUid}` can only be created, updated, or deleted by a verified admin (`isAdmin()`), preventing self-promotion.
4. Non-admin users can only `get` their own `/admins/{request.auth.uid}` document to verify role membership; `list` on `/admins` is restricted to admins.
5. Unauthenticated callers or users with `email_verified == false` are denied all reads and writes.

## 2. Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated `get` on `/users/u1`
2. Authenticated non-owner `get` on `/users/u2` (PII isolation)
3. Authenticated non-admin `list` on `/users`
4. `create` `/users/u1` with `uid: "u2"` (identity spoofing)
5. `create` `/users/u1` with extra field `isAdmin: true` (shadow field)
6. `create` `/users/u1` with `email_verified: false` (unverified token spoofing)
7. `create` `/users/u1` with client-forged `createdAt` != `request.time`
8. `update` `/users/u1` mutating `uid` or `createdAt` (immortal field tampering)
9. `create` `/users/very_long_id_over_128_chars...` or non-alphanumeric ID (ID poisoning)
10. Non-admin `create` `/admins/u1` attempting self-promotion
11. Unverified admin email (`email_verified: false`, `email: "helluvaboss2663@gmail.com"`) accessing `/admins`
12. Non-admin `list` on `/admins`
