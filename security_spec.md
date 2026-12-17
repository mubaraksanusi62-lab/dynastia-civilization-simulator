# DYNASTIA Firestore Security Specification

## Data Invariants
1. A saved world (`/worlds/{worldId}`) can only be read, created, updated, or deleted by its authenticated `ownerId` (`request.auth.uid == resource.data.ownerId`) with `email_verified == true`.
2. Subcollection documents (`/worlds/{worldId}/kingdoms/{kingdomId}` and `/worlds/{worldId}/shards/{shardId}`) must match the parent world's `ownerId` via `get(/databases/$(database)/documents/worlds/$(worldId))` and must carry matching `worldId` and `ownerId`.
3. Every document ID must satisfy `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
4. `ownerId` and `createdAt` are immutable once created; timestamps (`createdAt`, `updatedAt`) are strictly bound to `request.time`.
5. No blanket `allow list` or `allow read` is permitted; all queries must filter by `ownerId == request.auth.uid`.

## The Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write on `/worlds/world_1` -> PERMISSION_DENIED
2. Unverified email (`email_verified: false`) creating `/worlds/world_2` -> PERMISSION_DENIED
3. Spoofed `ownerId` (`ownerId: "victim_uid"`) on `/worlds/world_3` -> PERMISSION_DENIED
4. Shadow/ghost field injection (`isAdmin: true`) on `/worlds/world_1` -> PERMISSION_DENIED
5. Oversized `name` (> 120 chars) on `/worlds/world_1` -> PERMISSION_DENIED
6. Invalid document ID (`world/../admin`) -> PERMISSION_DENIED
7. Reassigning `ownerId` on update -> PERMISSION_DENIED
8. Client-forged `createdAt` timestamp (`createdAt != request.time`) -> PERMISSION_DENIED
9. Writing a kingdom under another user's world (`/worlds/victim_world/kingdoms/k1`) -> PERMISSION_DENIED
10. Mismatched `worldId` inside `/worlds/w1/kingdoms/k1` (`worldId: "w2"`) -> PERMISSION_DENIED
11. Unbounded `list` query without `ownerId == request.auth.uid` -> PERMISSION_DENIED
12. Invalid `status` enum on kingdom (`status: "god"`) -> PERMISSION_DENIED
