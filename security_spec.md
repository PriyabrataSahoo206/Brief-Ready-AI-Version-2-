# BriefReady Firestore Security Specification (Phase 0)

## Data Invariants
1. **Owner-Only Profile & PII Isolation**: A `/users/{userId}` document may only be read, created, or updated by the authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Strict Project Ownership**: A `/projects/{projectId}` document belongs to exactly one `userId == request.auth.uid`. Cross-user `get`, `list`, `create`, `update`, or `delete` is forbidden.
3. **Immutable Ownership & Timestamps**: `userId`, `projectId`, and `createdAt` may never be altered after document creation; `createdAt` and `updatedAt` must equal `request.time`.
4. **Master Gate on Version Subcollections**: `/projects/{projectId}/versions/{versionId}` requires verifying via `get()` that the parent `/projects/{projectId}` document exists and has `userId == request.auth.uid`.
5. **Bounded Payloads & Strict Allowlists**: Every document creation and update enforces exact allowed keys (`hasAll` + `hasOnly` / `affectedKeys().hasOnly`), ID regex guards (`^[a-zA-Z0-9_\\-]+$`), and string size caps.

## Dirty Dozen Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read**: `get(/projects/proj-1)` with `auth = null`.
2. **Cross-user project read**: `get(/projects/proj-1)` where `resource.data.userId == "user-a"` and `auth.uid == "user-b"`.
3. **Blanket list query**: `list(/projects)` without a `where('userId', '==', auth.uid)` filter.
4. **Identity spoofing on create**: `create(/projects/proj-2)` with `userId: "victim-uid"` when `auth.uid == "attacker-uid"`.
5. **Unverified email write**: `create(/projects/proj-3)` with `auth.token.email_verified == false`.
6. **Shadow/ghost field injection**: `create(/users/user-a)` with an extra unallowed key `isAdmin: true` or `role: "admin"`.
7. **Ownership transfer on update**: `update(/projects/proj-1)` attempting to change `userId` to another UID.
8. **Immutable timestamp tampering**: `update(/projects/proj-1)` attempting to change `createdAt` or set `updatedAt` to a past client timestamp instead of `request.time`.
9. **ID poisoning attack**: `create(/projects/..%2Fadmin)` or a 500-character document ID violating `isValidId()`.
10. **Oversized string / Denial-of-Wallet**: `create(/projects/proj-4)` with `projectName` > 200 chars or `originalClientRequest` > 20,000 chars.
11. **PII leak on another user's profile**: `get(/users/user-a)` when `auth.uid == "user-b"`.
12. **Orphaned or hijacked version subcollection write**: `create(/projects/proj-of-user-a/versions/v2)` when `auth.uid == "user-b"`.
