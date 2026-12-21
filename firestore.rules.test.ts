/**
 * Security Rules Verification Cases (Documentation & Emulator Reference)
 * Maps directly to /security_spec.md and /firestore.rules.
 */
export const FIRESTORE_SECURITY_TEST_CASES = [
  {
    name: 'Unauthenticated user cannot read or write /users/{uid}',
    path: '/users/alice',
    auth: null,
    operations: ['get', 'create', 'update', 'delete'],
    expected: 'DENY',
  },
  {
    name: 'Cross-user access blocked on /users/{otherUid}',
    path: '/users/alice',
    auth: { uid: 'bob' },
    operations: ['get', 'create', 'update', 'delete'],
    expected: 'DENY',
  },
  {
    name: 'Owner can create & update own UserProfile with valid bounded fields',
    path: '/users/alice',
    auth: { uid: 'alice' },
    operations: ['get', 'create', 'update', 'delete'],
    expected: 'ALLOW',
  },
  {
    name: 'Owner cannot tamper with immutable uid or createdAt on update',
    path: '/users/alice',
    auth: { uid: 'alice' },
    mutation: { uid: 'bob', createdAt: 0 },
    operations: ['update'],
    expected: 'DENY',
  },
  {
    name: 'Owner cannot upload oversized playlist (> 25 tracks) or hijack ownerId',
    path: '/users/alice/playlists/pl_1',
    auth: { uid: 'alice' },
    mutation: { ownerId: 'bob', tracksCount: 30 },
    operations: ['create', 'update'],
    expected: 'DENY',
  },
  {
    name: 'Owner can CRUD own SavedPlaylist within bounds',
    path: '/users/alice/playlists/pl_1',
    auth: { uid: 'alice' },
    operations: ['get', 'list', 'create', 'update', 'delete'],
    expected: 'ALLOW',
  },
  {
    name: 'Cross-user access blocked on /users/{uid}/apiKeys/{keyId}',
    path: '/users/alice/apiKeys/key_1',
    auth: { uid: 'bob' },
    operations: ['get', 'list', 'create', 'update', 'delete'],
    expected: 'DENY',
  },
  {
    name: 'Owner cannot create pre-revoked key or modify keyHash/ownerId on update',
    path: '/users/alice/apiKeys/key_1',
    auth: { uid: 'alice' },
    mutation: { keyHash: 'tampered_hash', ownerId: 'bob' },
    operations: ['update'],
    expected: 'DENY',
  },
  {
    name: 'Owner can create, revoke, list, and delete own DeveloperApiKey metadata',
    path: '/users/alice/apiKeys/key_1',
    auth: { uid: 'alice' },
    operations: ['get', 'list', 'create', 'update', 'delete'],
    expected: 'ALLOW',
  },
] as const;
