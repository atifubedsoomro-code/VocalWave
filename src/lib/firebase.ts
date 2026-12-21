import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { UserPrefs } from './offlineDb';
import type {
  BriefingCategory,
  BriefingTrack,
  CookiePreferences,
  DeveloperApiKeyRecord,
  GeminiVoice,
  LanguageCode,
  OnboardingState,
  SavedOfflinePlaylist,
} from '../types/briefing';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration — Firestore client appears offline.');
      return false;
    }
    return true;
  }
}

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  onboardingCompleted: boolean;
  referralSource: string;
  referralDetail: string;
  preferredCategory: BriefingCategory;
  cookies: CookiePreferences;
  prefs: UserPrefs;
  createdAt: number;
  updatedAt: number;
}

const VALID_CATEGORIES: BriefingCategory[] = [
  'Tech & AI',
  'Research',
  'Business',
  'Culture',
  'Notes',
];

const VALID_VOICES: GeminiVoice[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
const VALID_LANGUAGES: LanguageCode[] = [
  'en-US',
  'en-GB',
  'es-ES',
  'fr-FR',
  'de-DE',
  'ja-JP',
  'ko-KR',
  'pt-BR',
  'it-IT',
  'hi-IN',
  'ar-XA',
  'tr-TR',
];

function sanitizeCategory(val: unknown): BriefingCategory {
  return VALID_CATEGORIES.includes(val as BriefingCategory)
    ? (val as BriefingCategory)
    : 'Tech & AI';
}

function sanitizeVoice(val: unknown, fallback: GeminiVoice): GeminiVoice {
  return VALID_VOICES.includes(val as GeminiVoice) ? (val as GeminiVoice) : fallback;
}

function sanitizeLanguage(val: unknown): LanguageCode {
  return VALID_LANGUAGES.includes(val as LanguageCode) ? (val as LanguageCode) : 'en-US';
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.slice(0, maxLen);
}

export function subscribeAuthState(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

export async function fetchCloudUserProfile(uid: string): Promise<CloudUserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as CloudUserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncCloudUserProfile(
  user: User,
  onboarding: OnboardingState,
  cookies: CookiePreferences,
  prefs: UserPrefs
): Promise<void> {
  const path = `users/${user.uid}`;
  const docRef = doc(db, 'users', user.uid);
  const now = Date.now();

  try {
    const existing = await getDoc(docRef);
    const existingCreatedAt =
      existing.exists() && typeof existing.data()?.createdAt === 'number'
        ? (existing.data().createdAt as number)
        : now;

    const payload: CloudUserProfile = {
      uid: user.uid,
      displayName: clampString(user.displayName || '', 120),
      email: clampString(user.email || '', 200),
      photoURL: clampString(user.photoURL || '', 500),
      onboardingCompleted: Boolean(onboarding.completed),
      referralSource: clampString(onboarding.referralSource || '', 80),
      referralDetail: clampString(onboarding.referralDetail || '', 240),
      preferredCategory: sanitizeCategory(onboarding.preferredCategory || prefs.category),
      cookies: {
        essential: true,
        preferences: Boolean(cookies.preferences),
        analytics: Boolean(cookies.analytics),
        consentTimestamp:
          typeof cookies.consentTimestamp === 'number' ? cookies.consentTimestamp : null,
      },
      prefs: {
        theme: 'dark',
        speed: Math.min(3.0, Math.max(0.5, Number(prefs.speed) || 1.0)),
        voice: sanitizeVoice(prefs.voice, 'Kore'),
        secondaryVoice: sanitizeVoice(prefs.secondaryVoice, 'Puck'),
        mode: ['briefing', 'verbatim', 'dialogue'].includes(prefs.mode)
          ? prefs.mode
          : 'briefing',
        language: sanitizeLanguage(prefs.language),
        category: sanitizeCategory(prefs.category),
        targetMinutes: Math.min(15, Math.max(1, Math.round(Number(prefs.targetMinutes) || 1))),
      },
      createdAt: existingCreatedAt,
      updatedAt: now,
    };

    await setDoc(docRef, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      path
    );
  }
}

function compactTrackForCloud(track: BriefingTrack): BriefingTrack {
  return {
    id: clampString(track.id, 80),
    title: clampString(track.title, 160),
    summary: clampString(track.summary, 600),
    keyTakeaways: (track.keyTakeaways || []).slice(0, 6).map((t) => clampString(t, 240)),
    scriptText: clampString(track.scriptText, 6000),
    turns: (track.turns || []).slice(0, 40).map((turn) => ({
      speaker: clampString(turn.speaker, 40),
      line: clampString(turn.line, 500),
    })),
    mode: track.mode,
    voice: track.voice,
    secondaryVoice: track.secondaryVoice,
    language: track.language,
    category: sanitizeCategory(track.category),
    durationSec: Math.max(0, Number(track.durationSec) || 0),
    byteLength: Math.max(0, Number(track.byteLength) || 0),
    coverUrl: '',
    createdAt: Math.max(0, Number(track.createdAt) || Date.now()),
    hasOfflineAudio: false,
  };
}

export async function syncCloudPlaylist(
  uid: string,
  playlist: SavedOfflinePlaylist
): Promise<void> {
  const safeId = clampString(playlist.id, 80);
  const path = `users/${uid}/playlists/${safeId}`;
  try {
    const docRef = doc(db, 'users', uid, 'playlists', safeId);
    const existing = await getDoc(docRef);
    const createdAt =
      existing.exists() && typeof existing.data()?.createdAt === 'number'
        ? (existing.data().createdAt as number)
        : Math.max(0, playlist.createdAt || Date.now());

    await setDoc(docRef, {
      id: safeId,
      ownerId: uid,
      name: clampString(playlist.name || 'Commute Mix', 120) || 'Commute Mix',
      tracks: playlist.tracks.slice(0, 25).map(compactTrackForCloud),
      totalDurationSec: Math.max(0, Number(playlist.totalDurationSec) || 0),
      totalBytes: Math.max(0, Number(playlist.totalBytes) || 0),
      createdAt,
      updatedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudPlaylists(uid: string): Promise<SavedOfflinePlaylist[]> {
  const path = `users/${uid}/playlists`;
  try {
    const q = query(
      collection(db, 'users', uid, 'playlists'),
      orderBy('updatedAt', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SavedOfflinePlaylist);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCloudPlaylist(uid: string, playlistId: string): Promise<void> {
  const safeId = clampString(playlistId, 80);
  const path = `users/${uid}/playlists/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'playlists', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getFirebaseIdToken(): Promise<string | null> {
  const current = auth.currentUser;
  if (!current) return null;
  return current.getIdToken();
}

export async function saveCloudApiKey(
  uid: string,
  record: DeveloperApiKeyRecord
): Promise<void> {
  const safeId = clampString(record.id, 80).replace(/[^a-zA-Z0-9_-]/g, '_');
  const path = `users/${uid}/apiKeys/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'apiKeys', safeId), {
      id: safeId,
      ownerId: uid,
      name: clampString(record.name || 'API Key', 80) || 'API Key',
      keyPrefix: clampString(record.keyPrefix, 24),
      keyHash: clampString(record.keyHash, 128),
      revoked: false,
      createdAt: Math.max(0, Number(record.createdAt) || Date.now()),
      updatedAt: Math.max(0, Number(record.updatedAt) || Date.now()),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudApiKeys(uid: string): Promise<DeveloperApiKeyRecord[]> {
  const path = `users/${uid}/apiKeys`;
  try {
    const q = query(
      collection(db, 'users', uid, 'apiKeys'),
      orderBy('createdAt', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DeveloperApiKeyRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function revokeCloudApiKey(uid: string, keyId: string): Promise<void> {
  const safeId = clampString(keyId, 80).replace(/[^a-zA-Z0-9_-]/g, '_');
  const path = `users/${uid}/apiKeys/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'apiKeys', safeId), {
      revoked: true,
      updatedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudApiKey(uid: string, keyId: string): Promise<void> {
  const safeId = clampString(keyId, 80).replace(/[^a-zA-Z0-9_-]/g, '_');
  const path = `users/${uid}/apiKeys/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'apiKeys', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
