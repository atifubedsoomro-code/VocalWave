import type {
  BackgroundSound,
  BriefingCategory,
  BriefingMode,
  BriefingTrack,
  CookiePreferences,
  DeliveryStyle,
  EmotionTag,
  GeminiVoice,
  LanguageCode,
  OnboardingState,
  SavedOfflinePlaylist,
} from '../types/briefing';

const DB_NAME = 'cadence_offline_v1';
const DB_VERSION = 1;
const STORE_AUDIO = 'audioBlobs';
const STORE_PLAYLISTS = 'playlists';

const QUEUE_STORAGE_KEY = 'cadence_active_queue_v1';
const PREFS_STORAGE_KEY = 'cadence_prefs_v1';
const COOKIES_STORAGE_KEY = 'cadence_cookies_v1';
const ONBOARDING_STORAGE_KEY = 'cadence_onboarding_v1';

const memoryBlobCache = new Map<string, Blob>();

export type PlayerLayout = 'center' | 'corner';

export interface UserPrefs {
  theme: 'dark';
  speed: number;
  pitch: number;
  stability: number;
  voice: GeminiVoice;
  secondaryVoice: GeminiVoice;
  mode: BriefingMode;
  language: LanguageCode;
  category: BriefingCategory;
  deliveryStyle: DeliveryStyle;
  emotion: EmotionTag;
  backgroundSound: BackgroundSound;
  backgroundVolume: number;
  targetMinutes: number;
  playerLayout: PlayerLayout;
}

export const DEFAULT_PREFS: UserPrefs = {
  theme: 'dark',
  speed: 1.0,
  pitch: 0,
  stability: 60,
  voice: 'Kore',
  secondaryVoice: 'Puck',
  mode: 'briefing',
  language: 'en-US',
  category: 'YouTube',
  deliveryStyle: 'storytelling',
  emotion: 'energetic',
  backgroundSound: 'none',
  backgroundVolume: 18,
  targetMinutes: 1,
  playerLayout: 'center',
};

const DEFAULT_COOKIES: CookiePreferences = {
  essential: true,
  preferences: true,
  analytics: false,
  consentTimestamp: null,
};

const DEFAULT_ONBOARDING: OnboardingState = {
  completed: false,
  userName: '',
  referralSource: '',
  referralDetail: '',
  preferredCategory: 'YouTube',
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_AUDIO)) {
        db.createObjectStore(STORE_AUDIO);
      }
      if (!db.objectStoreNames.contains(STORE_PLAYLISTS)) {
        db.createObjectStore(STORE_PLAYLISTS, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function base64ToWavBlob(base64: string, mimeType = 'audio/wav'): Blob {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const binary = atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function saveTrackAudioBlob(trackId: string, blob: Blob): Promise<Blob> {
  memoryBlobCache.set(trackId, blob);

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO, 'readwrite');
      tx.objectStore(STORE_AUDIO).put(blob, trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('IndexedDB audio save skipped, using memory cache:', err);
  }
  return blob;
}

export async function saveTrackAudio(
  trackId: string,
  base64: string,
  mimeType = 'audio/wav'
): Promise<Blob> {
  const blob = base64ToWavBlob(base64, mimeType);
  return saveTrackAudioBlob(trackId, blob);
}

export async function getTrackAudioBlob(trackId: string): Promise<Blob | null> {
  const mem = memoryBlobCache.get(trackId);
  if (mem) return mem;

  try {
    const db = await openDatabase();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO, 'readonly');
      const req = tx.objectStore(STORE_AUDIO).get(trackId);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    if (blob) {
      const typed = blob.type ? blob : new Blob([blob], { type: 'audio/wav' });
      memoryBlobCache.set(trackId, typed);
      return typed;
    }
  } catch (err) {
    console.warn('IndexedDB read failed:', err);
  }
  return null;
}

export async function getTrackAudioUrl(trackId: string): Promise<string | null> {
  const blob = await getTrackAudioBlob(trackId);
  if (!blob) return null;
  return URL.createObjectURL(blob);
}

export async function listOfflinePlaylists(): Promise<SavedOfflinePlaylist[]> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PLAYLISTS, 'readonly');
      const req = tx.objectStore(STORE_PLAYLISTS).getAll();
      req.onsuccess = () => {
        const items = (req.result as SavedOfflinePlaylist[]) || [];
        items.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveOfflinePlaylist(
  name: string,
  tracks: BriefingTrack[]
): Promise<SavedOfflinePlaylist> {
  const now = Date.now();
  const totalDurationSec = tracks.reduce((sum, t) => sum + (t.durationSec || 0), 0);
  const totalBytes = tracks.reduce((sum, t) => sum + (t.byteLength || 0), 0);

  const playlist: SavedOfflinePlaylist = {
    id: `pl_${now}_${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || `Commute Mix ${new Date(now).toLocaleDateString()}`,
    createdAt: now,
    updatedAt: now,
    tracks: tracks.map((t) => ({ ...t, hasOfflineAudio: true })),
    totalDurationSec,
    totalBytes,
  };

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PLAYLISTS, STORE_AUDIO], 'readwrite');
    tx.objectStore(STORE_PLAYLISTS).put(playlist);
    const audioStore = tx.objectStore(STORE_AUDIO);
    for (const t of tracks) {
      const mem = memoryBlobCache.get(t.id);
      if (mem) {
        audioStore.put(mem, t.id);
      }
    }
    tx.oncomplete = () => resolve(playlist);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteOfflinePlaylist(
  playlistId: string,
  activeQueueIds: Set<string>
): Promise<void> {
  const allPlaylists = await listOfflinePlaylists();
  const remainingReferencedIds = new Set<string>(activeQueueIds);
  let targetTracks: BriefingTrack[] = [];

  for (const pl of allPlaylists) {
    if (pl.id === playlistId) {
      targetTracks = pl.tracks;
    } else {
      for (const t of pl.tracks) remainingReferencedIds.add(t.id);
    }
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_PLAYLISTS, STORE_AUDIO], 'readwrite');
      tx.objectStore(STORE_PLAYLISTS).delete(playlistId);
      const audioStore = tx.objectStore(STORE_AUDIO);
      for (const t of targetTracks) {
        if (!remainingReferencedIds.has(t.id)) {
          audioStore.delete(t.id);
          memoryBlobCache.delete(t.id);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Delete playlist failed:', err);
  }
}

export async function deleteTrackAudioIfUnused(
  trackId: string,
  activeQueueIds: Set<string>
): Promise<void> {
  if (activeQueueIds.has(trackId)) return;
  const playlists = await listOfflinePlaylists();
  for (const pl of playlists) {
    if (pl.tracks.some((t) => t.id === trackId)) return;
  }
  memoryBlobCache.delete(trackId);
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO, 'readwrite');
      tx.objectStore(STORE_AUDIO).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function deleteTrackAudioKey(key: string): Promise<void> {
  memoryBlobCache.delete(key);
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO, 'readwrite');
      tx.objectStore(STORE_AUDIO).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function getTotalOfflineStorageBytes(): Promise<number> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO, 'readonly');
      const req = tx.objectStore(STORE_AUDIO).getAll();
      req.onsuccess = () => {
        const blobs = (req.result as Blob[]) || [];
        const total = blobs.reduce((acc, b) => acc + (b?.size || 0), 0);
        resolve(total);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    let total = 0;
    for (const b of memoryBlobCache.values()) total += b.size;
    return total;
  }
}

export function loadActiveQueue(): BriefingTrack[] {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((t) => ({
      language: 'en-US',
      category: 'Notes',
      ...t,
    }));
  } catch {
    return [];
  }
}

export function persistActiveQueue(tracks: BriefingTrack[]): void {
  try {
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(tracks));
  } catch {
    // ignore
  }
}

export function loadPrefs(): UserPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function persistPrefs(prefs: UserPrefs): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function loadCookies(): CookiePreferences {
  try {
    const raw = localStorage.getItem(COOKIES_STORAGE_KEY);
    if (!raw) return DEFAULT_COOKIES;
    return { ...DEFAULT_COOKIES, ...JSON.parse(raw), essential: true };
  } catch {
    return DEFAULT_COOKIES;
  }
}

export function persistCookies(cookies: CookiePreferences): void {
  try {
    localStorage.setItem(COOKIES_STORAGE_KEY, JSON.stringify({ ...cookies, essential: true }));
  } catch {
    // ignore
  }
}

export function loadOnboarding(): OnboardingState {
  try {
    const raw = localStorage.getItem(ONBOARDING_STORAGE_KEY);
    if (!raw) return DEFAULT_ONBOARDING;
    return { ...DEFAULT_ONBOARDING, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_ONBOARDING;
  }
}

export function persistOnboarding(state: OnboardingState): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export interface LocalLibraryBackup {
  version: 1;
  exportedAt: number;
  onboarding: OnboardingState;
  prefs: UserPrefs;
  tracks: BriefingTrack[];
  playlists: SavedOfflinePlaylist[];
  audioEntries: { id: string; mimeType: string; base64: string }[];
}

export async function exportLocalLibraryBackup(
  tracks: BriefingTrack[],
  prefs: UserPrefs,
  onboarding: OnboardingState
): Promise<LocalLibraryBackup> {
  const playlists = await listOfflinePlaylists();
  const seenIds = new Set<string>();
  const audioEntries: { id: string; mimeType: string; base64: string }[] = [];

  const allTracks = [...tracks, ...playlists.flatMap((p) => p.tracks)];
  for (const track of allTracks) {
    if (seenIds.has(track.id)) continue;
    seenIds.add(track.id);
    const blob = await getTrackAudioBlob(track.id);
    if (blob && blob.size > 0) {
      // Skip huge >15MB individual blobs to keep JSON import snappy
      if (blob.size <= 15 * 1024 * 1024) {
        const base64 = await blobToBase64(blob);
        audioEntries.push({
          id: track.id,
          mimeType: blob.type || 'audio/wav',
          base64,
        });
      }
    }
  }

  return {
    version: 1,
    exportedAt: Date.now(),
    onboarding,
    prefs,
    tracks,
    playlists,
    audioEntries,
  };
}

export async function importLocalLibraryBackup(jsonText: string): Promise<{
  onboarding?: OnboardingState;
  prefs?: UserPrefs;
  tracks: BriefingTrack[];
  importedAudioCount: number;
}> {
  const parsed = JSON.parse(jsonText) as Partial<LocalLibraryBackup>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tracks)) {
    throw new Error('Invalid VocalWave backup JSON file.');
  }

  let importedAudioCount = 0;
  if (Array.isArray(parsed.audioEntries)) {
    for (const entry of parsed.audioEntries) {
      if (entry?.id && entry?.base64) {
        try {
          const blob = base64ToWavBlob(entry.base64, entry.mimeType || 'audio/wav');
          await saveTrackAudioBlob(entry.id, blob);
          importedAudioCount++;
        } catch {
          // ignore malformed single audio entry
        }
      }
    }
  }

  if (Array.isArray(parsed.playlists) && parsed.playlists.length > 0) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_PLAYLISTS, 'readwrite');
        const store = tx.objectStore(STORE_PLAYLISTS);
        for (const pl of parsed.playlists || []) {
          if (pl?.id && Array.isArray(pl.tracks)) store.put(pl);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore playlist restore error
    }
  }

  const mergedPrefs = parsed.prefs ? { ...DEFAULT_PREFS, ...parsed.prefs } : undefined;
  const mergedOnboarding = parsed.onboarding
    ? { ...DEFAULT_ONBOARDING, ...parsed.onboarding }
    : undefined;

  if (mergedPrefs) persistPrefs(mergedPrefs);
  if (mergedOnboarding) persistOnboarding(mergedOnboarding);
  persistActiveQueue(parsed.tracks);

  return {
    onboarding: mergedOnboarding,
    prefs: mergedPrefs,
    tracks: parsed.tracks,
    importedAudioCount,
  };
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
