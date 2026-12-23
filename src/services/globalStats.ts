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
const USER_COUNTED_KEY = 'vw_global_user_counted_v1';

export interface GlobalVocalWaveStats {
  totalUsers: number;
  totalVoices: number;
  loading: boolean;
  error: boolean;
}

const statsDocRef = () => doc(db, 'public_stats', 'global');

let registerUserInFlight: Promise<void> | null = null;

/**
 * Subscribe to the single non-PII aggregate stats document for live real-time counts.
 */
export function subscribeToGlobalStats(
  onUpdate: (stats: GlobalVocalWaveStats) => void
): Unsubscribe {
  return onSnapshot(
    statsDocRef(),
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate({
          totalUsers: 0,
          totalVoices: 0,
          loading: false,
          error: false,
        });
        return;
      }
      const data = snapshot.data();
      onUpdate({
        totalUsers: typeof data.totalUsers === 'number' ? data.totalUsers : 0,
        totalVoices: typeof data.totalVoices === 'number' ? data.totalVoices : 0,
        loading: false,
        error: false,
      });
    },
    (error) => {
      onUpdate({
        totalUsers: 0,
        totalVoices: 0,
        loading: false,
        error: true,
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
