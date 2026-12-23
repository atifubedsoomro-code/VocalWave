import {
  doc,
  increment,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebaseClient';

const STATS_DOC_PATH = 'public_stats/global';
// Keep this key stable across code updates so returning browsers are never double-counted
const USER_COUNTED_KEY = 'vw_global_user_counted_v1';
const STATS_CACHE_KEY = 'vw_global_stats_cache_v1';

export interface GlobalVocalWaveStats {
  totalUsers: number;
  totalVoices: number;
  loading: boolean;
  error: boolean;
}

const statsDocRef = () => doc(db, 'public_stats', 'global');

let registerUserInFlight: Promise<void> | null = null;
let lastKnownTotals: { totalUsers: number; totalVoices: number } | null = null;

function readCachedTotals(): { totalUsers: number; totalVoices: number } | null {
  if (lastKnownTotals) return lastKnownTotals;
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STATS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { totalUsers?: unknown; totalVoices?: unknown };
    const totalUsers = typeof parsed.totalUsers === 'number' && parsed.totalUsers >= 0 ? parsed.totalUsers : 0;
    const totalVoices = typeof parsed.totalVoices === 'number' && parsed.totalVoices >= 0 ? parsed.totalVoices : 0;
    if (totalUsers === 0 && totalVoices === 0) return null;
    lastKnownTotals = { totalUsers, totalVoices };
    return lastKnownTotals;
  } catch {
    return null;
  }
}

function writeCachedTotals(totalUsers: number, totalVoices: number): void {
  lastKnownTotals = { totalUsers, totalVoices };
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STATS_CACHE_KEY, JSON.stringify(lastKnownTotals));
  } catch {
    // ignore storage errors
  }
}

/**
 * Returns the last fetched real server counts (read-only fallback) so UI never flashes 0 on reload.
 */
export function getInitialGlobalStats(): GlobalVocalWaveStats {
  const cached = readCachedTotals();
  return {
    totalUsers: cached?.totalUsers ?? 0,
    totalVoices: cached?.totalVoices ?? 0,
    loading: !cached,
    error: false,
  };
}

/**
 * Subscribe to the single non-PII aggregate stats document for live real-time counts.
 * Firestore rules lock /public_stats/global to strict +1 increments and forbid deletion,
 * so code updates and redeploys never reset the stored totals.
 */
export function subscribeToGlobalStats(
  onUpdate: (stats: GlobalVocalWaveStats) => void
): Unsubscribe {
  return onSnapshot(
    statsDocRef(),
    (snapshot) => {
      if (!snapshot.exists()) {
        const cached = readCachedTotals();
        onUpdate({
          totalUsers: cached?.totalUsers ?? 0,
          totalVoices: cached?.totalVoices ?? 0,
          loading: false,
          error: false,
        });
        return;
      }
      const data = snapshot.data();
      const totalUsers = typeof data.totalUsers === 'number' ? data.totalUsers : 0;
      const totalVoices = typeof data.totalVoices === 'number' ? data.totalVoices : 0;
      writeCachedTotals(totalUsers, totalVoices);
      onUpdate({
        totalUsers,
        totalVoices,
        loading: false,
        error: false,
      });
    },
    (error) => {
      const cached = readCachedTotals();
      onUpdate({
        totalUsers: cached?.totalUsers ?? 0,
        totalVoices: cached?.totalVoices ?? 0,
        loading: false,
        error: !cached,
      });
      try {
        handleFirestoreError(error, OperationType.GET, STATS_DOC_PATH);
      } catch {
        // Error already logged in structured JSON format; UI falls back gracefully
      }
    }
  );
}

/**
 * Atomically increment a single allowed counter (+1) on /public_stats/global.
 */
async function incrementCounter(field: 'totalUsers' | 'totalVoices'): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const ref = statsDocRef();
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        tx.set(ref, {
          totalUsers: field === 'totalUsers' ? 1 : 0,
          totalVoices: field === 'totalVoices' ? 1 : 0,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(ref, {
          [field]: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, STATS_DOC_PATH);
    } catch {
      // Keep audio generation & onboarding UX non-blocking while logging full context
    }
  }
}

/**
 * Counts a real browser/user entering VocalWave exactly once.
 */
export function recordUniqueUserEntry(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  try {
    if (localStorage.getItem(USER_COUNTED_KEY) === '1') {
      return Promise.resolve();
    }
  } catch {
    return Promise.resolve();
  }

  if (registerUserInFlight) return registerUserInFlight;

  registerUserInFlight = (async () => {
    try {
      await runTransaction(db, async (tx) => {
        const ref = statsDocRef();
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          tx.set(ref, {
            totalUsers: 1,
            totalVoices: 0,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(ref, {
            totalUsers: increment(1),
            updatedAt: serverTimestamp(),
          });
        }
      });
      try {
        localStorage.setItem(USER_COUNTED_KEY, '1');
      } catch {
        // ignore storage errors
      }
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, STATS_DOC_PATH);
      } catch {
        // Non-blocking
      }
    } finally {
      registerUserInFlight = null;
    }
  })();

  return registerUserInFlight;
}

/**
 * Counts a real generated studio voiceover across VocalWave.
 */
export function recordVoiceGenerated(): Promise<void> {
  return incrementCounter('totalVoices');
}
