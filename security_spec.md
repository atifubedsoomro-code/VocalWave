# VocalWave Security Specification

## Access Model
- Authentication: Firebase Authentication (Google Sign-In via `signInWithPopup`).
- Multi-tenancy: Strict per-user isolation under `/users/{userId}`, `/users/{userId}/playlists/{playlistId}`, and `/users/{userId}/apiKeys/{keyId}`.
- Default Posture: Deny all read and write access unless explicitly permitted (`match /{document=**} { allow read, write: if false; }`).

## Entity Access Matrix
1. `/users/{userId}` (`UserProfile`)
   - `get`, `list`: Allowed only when `request.auth != null && request.auth.uid == userId`.
   - `create`: Allowed only when `isOwner(userId)`, `uid == userId`, required fields present with valid types/bounds, and only allowed keys exist.
   - `update`: Allowed only when `isOwner(userId)`, immutable fields (`uid`, `createdAt`) unchanged, and updated data passes strict schema/bounds validation.
   - `delete`: Allowed only when `isOwner(userId)`.

2. `/users/{userId}/playlists/{playlistId}` (`SavedPlaylist`)
   - `get`, `list`: Allowed only when `isOwner(userId)`.
   - `create`: Allowed only when `isOwner(userId)`, `ownerId == userId`, `id == playlistId`, `name` 1..120 chars, `tracks` list `<= 25` items, numeric durations/bytes `>= 0`.
   - `update`: Allowed only when `isOwner(userId)`, immutable fields (`id`, `ownerId`, `createdAt`) unchanged, and updated payload passes schema/bounds validation.
   - `delete`: Allowed only when `isOwner(userId)`.

3. `/users/{userId}/apiKeys/{keyId}` (`DeveloperApiKey`)
   - `get`, `list`: Allowed only when `isOwner(userId)`.
   - `create`: Allowed only when `isOwner(userId)`, `ownerId == userId`, `id == keyId`, `isValidId(keyId)`, `name` 1..80 chars, `keyPrefix` 4..24 chars, `keyHash` 16..128 chars, `revoked == false`.
   - `update`: Allowed only when `isOwner(userId)`, immutable fields (`id`, `ownerId`, `keyPrefix`, `keyHash`, `createdAt`) unchanged, allowing only revocation or rename within bounds.
   - `delete`: Allowed only when `isOwner(userId)`.

## Invariants
- Never allow unauthenticated reads or writes on user documents, playlists, or API key records.
- Never allow cross-tenant reads, updates, or ownership transfer (`ownerId` / `uid` immutable).
- Enforce bounded list sizes (`tracks.size() <= 25`) and string lengths to protect Firestore document size and quota limits.
- Heavy audio WAV binary buffers stay exclusively in browser IndexedDB, and API key secrets are only displayed once upon creation (Firestore only persists key prefix + SHA-256 hash).
