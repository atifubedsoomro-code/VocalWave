import {
  concatAudioBlobsToWav,
  mixBackgroundSoundIntoClientBlob,
  mixCustomAudioIntoClientBlob,
} from '../lib/clientAudioMixer';
import type {
  BackgroundSound,
  DeliveryStyle,
  DialogueTurn,
  EmotionTag,
  LanguageCode,
} from '../types/briefing';

export interface ProviderAudioResult {
  blob: Blob;
  bgMixed: boolean;
}

export interface TTSProvider {
  id: string;
  name: string;
  maxChars: number;
  timeoutMs: number;
  supportsLanguage: (language: LanguageCode) => boolean;
  generate: (
    text: string,
    voiceId: string,
    signal: AbortSignal,
    requestBgSound: BackgroundSound
  ) => Promise<ProviderAudioResult>;
}

export interface RouterOptions {
  text: string;
  voiceId: string;
  language?: LanguageCode;
  deliveryStyle?: DeliveryStyle;
  emotion?: EmotionTag;
  stability?: number;
  speed?: number;
  pitch?: number;
  backgroundSound?: BackgroundSound;
  backgroundVolume?: number;
  customBgBlob?: Blob | null;
  globalTimeoutMs?: number;
  skipBrowserFallback?: boolean;
  partLabelPrefix?: string;
  onStatusUpdate?: (stepMessage: string, providerName?: string) => void;
}

export interface DialogueRouterOptions {
  turns: DialogueTurn[];
  voiceId: string;
  secondaryVoiceId: string;
  language?: LanguageCode;
  deliveryStyle?: DeliveryStyle;
  emotion?: EmotionTag;
  speed?: number;
  pitch?: number;
  backgroundSound?: BackgroundSound;
  backgroundVolume?: number;
  customBgBlob?: Blob | null;
  onStatusUpdate?: (stepMessage: string, providerName?: string) => void;
}

export interface RouterResult {
  audioUrl: string | null;
  blob: Blob | null;
  providerUsed: string;
  usedBrowserFallback: boolean;
  durationSec: number;
  failureReason?: string;
  lineBlobs?: Blob[];
}

const activeObjectUrls = new Set<string>();

export function registerManagedAudioUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob);
  activeObjectUrls.add(url);
  return url;
}

export function revokeManagedAudioUrl(url: string | null | undefined): void {
  if (!url) return;
  try {
    URL.revokeObjectURL(url);
    activeObjectUrls.delete(url);
  } catch {
    // ignore already revoked URLs
  }
}

export function isBackupProviderUsed(
  providerUsed?: string,
  usedBrowserFallback?: boolean
): boolean {
  if (usedBrowserFallback) return true;
  if (!providerUsed) return false;
  const lower = providerUsed.toLowerCase();
  return !lower.includes('primary');
}

function combineSignals(signals: AbortSignal[]): AbortSignal {
  if (
    typeof AbortSignal !== 'undefined' &&
    'any' in AbortSignal &&
    typeof AbortSignal.any === 'function'
  ) {
    return AbortSignal.any(signals);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  for (const sig of signals) {
    if (sig.aborted) {
      controller.abort();
      return controller.signal;
    }
    sig.addEventListener('abort', onAbort, { once: true });
  }
  return controller.signal;
}

function formatTextWithPauses(raw: string): string {
  return raw
    .replace(/\[0\.5s\]/gi, ', ')
    .replace(/\[1s\]/gi, '... ')
    .replace(/\[(\d+(?:\.\d+)?)s\]/gi, '... ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits long scripts at sentence boundaries (including Urdu ۔ and ؟) so each
 * part fits strictly inside the target voice engine's character limit.
 * Never drops trailing text.
 */
export function splitTextForEngine(raw: string, maxChars: number): string[] {
  const cleaned = formatTextWithPauses(raw);
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const sentences = cleaned.split(/(?<=[.!?。！？۔؟\n])\s+/);
  const chunks: string[] = [];
  let current = '';

  const pushOversized = (segment: string) => {
    const clauses = segment.split(/(?<=[,;،؛:])\s+/);
    let piece = '';
    for (const clause of clauses) {
      if (clause.length <= maxChars) {
        if ((piece + ' ' + clause).trim().length > maxChars) {
          if (piece) chunks.push(piece);
          piece = clause;
        } else {
          piece = (piece + ' ' + clause).trim();
        }
        continue;
      }

      if (piece) {
        chunks.push(piece);
        piece = '';
      }
      const words = clause.split(/\s+/);
      for (const word of words) {
        if (word.length > maxChars) {
          if (piece) {
            chunks.push(piece);
            piece = '';
          }
          for (let i = 0; i < word.length; i += maxChars) {
            chunks.push(word.slice(i, i + maxChars));
          }
        } else if ((piece + ' ' + word).trim().length > maxChars) {
          if (piece) chunks.push(piece);
          piece = word;
        } else {
          piece = (piece + ' ' + word).trim();
        }
      }
    }
    if (piece) chunks.push(piece);
  };

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    if (trimmed.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushOversized(trimmed);
      continue;
    }
    if ((current + ' ' + trimmed).trim().length > maxChars) {
      if (current) chunks.push(current);
      current = trimmed;
    } else {
      current = (current + ' ' + trimmed).trim();
    }
  }

  if (current) chunks.push(current);
  return chunks.filter((c) => c.trim().length > 0);
}

function normalizeAudioBlob(rawBlob: Blob, fallbackMime = 'audio/mpeg'): Blob {
  if (!rawBlob || rawBlob.size === 0) {
    throw new Error('Provider returned an empty audio payload.');
  }
  if (
    rawBlob.type &&
    (rawBlob.type.startsWith('audio/') || rawBlob.type === 'application/octet-stream')
  ) {
    return rawBlob.type === 'application/octet-stream'
      ? new Blob([rawBlob], { type: fallbackMime })
      : rawBlob;
  }
  return new Blob([rawBlob], { type: fallbackMime });
}

export async function measureBlobDurationSec(blob: Blob): Promise<number> {
  try {
    const arr = await blob.slice(0, 64).arrayBuffer();
    const view = new DataView(arr);
    if (
      arr.byteLength >= 44 &&
      view.getUint32(0, false) === 0x52494646 &&
      view.getUint32(8, false) === 0x57415645
    ) {
      const byteRate = view.getUint32(28, true);
      if (byteRate > 0) {
        return Math.max(1, Math.round(((blob.size - 44) / byteRate) * 10) / 10);
      }
    }
  } catch {
    // fallback to HTMLAudioElement probe
  }

  return new Promise((resolve) => {
    const probeUrl = URL.createObjectURL(blob);
    const audio = new Audio();
    const cleanup = () => {
      audio.src = '';
      URL.revokeObjectURL(probeUrl);
    };
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 1;
      cleanup();
      resolve(Math.round(dur * 10) / 10);
    };
    audio.onerror = () => {
      cleanup();
      resolve(Math.max(1, Math.round(blob.size / 16000)));
    };
    audio.src = probeUrl;
  });
}

function pickBestBrowserVoice(language: string): SpeechSynthesisVoice | null {
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;
    const langPrefix = language.split('-')[0].toLowerCase();
    const preferredNames = [
      'natural',
      'neural',
      'aria',
      'jenny',
      'samantha',
      'daniel',
      'serena',
      'karen',
      'google us english',
      'google uk english',
      'enhanced',
      'premium',
    ];

    const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
    // Never substitute an English voice when the user requested a non-English language like Urdu
    if (matching.length === 0) {
      return langPrefix === 'en' ? voices[0] : null;
    }

    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -1;
    for (const v of matching) {
      let score = 0;
      const lower = v.name.toLowerCase();
      if (v.lang.toLowerCase() === language.toLowerCase()) score += 4;
      for (const kw of preferredNames) {
        if (lower.includes(kw)) score += 6;
      }
      if (!v.localService) score += 2;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  } catch {
    return null;
  }
}

function speakWithBrowserFallback(
  text: string,
  language = 'en-US',
  speed = 1.0,
  pitch = 0
): Promise<number> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      reject(new Error('Voice engines are unavailable right now. Please try again.'));
      return;
    }

    const bestVoice = pickBestBrowserVoice(language);
    if (!bestVoice && !language.toLowerCase().startsWith('en')) {
      reject(
        new Error(
          `No ${language === 'ur-PK' ? 'Urdu' : language} voice is available right now. Please try again later.`
        )
      );
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const spoken = formatTextWithPauses(text);
      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.lang = language;
      if (bestVoice) utterance.voice = bestVoice;
      utterance.rate = Math.min(2, Math.max(0.5, speed));
      utterance.pitch = Math.min(2, Math.max(0.5, 1 + pitch * 0.08));
      const estimatedDuration = Math.max(
        1.5,
        Math.round((spoken.split(/\s+/).length / 2.4) * 10) / 10
      );
      window.speechSynthesis.speak(utterance);
      resolve(estimatedDuration);
    } catch {
      reject(new Error('Could not play browser speech fallback.'));
    }
  });
}

// Language-gated map for Backup Engine A (Weilnet / TikTok TTS).
// Urdu (ur-PK), Hindi, Arabic, Italian, and Turkish are intentionally omitted so
// Backup A never reads them with an English voice.
const WEILNET_LANGUAGE_VOICES: Partial<Record<LanguageCode, Record<string, string>>> = {
  'en-US': {
    Kore: 'en_us_001',
    Zephyr: 'en_us_002',
    Puck: 'en_us_006',
    Charon: 'en_us_007',
    Fenrir: 'en_us_009',
    Elena: 'en_us_001',
  },
  'en-GB': {
    Kore: 'en_uk_001',
    Zephyr: 'en_uk_001',
    Puck: 'en_uk_003',
    Charon: 'en_uk_003',
    Fenrir: 'en_uk_003',
    Elena: 'en_uk_001',
  },
  'es-ES': {
    Kore: 'es_002',
    Zephyr: 'es_002',
    Puck: 'es_mx_002',
    Charon: 'es_mx_002',
    Fenrir: 'es_mx_002',
    Elena: 'es_002',
  },
  'fr-FR': {
    Kore: 'fr_001',
    Zephyr: 'fr_001',
    Puck: 'fr_002',
    Charon: 'fr_002',
    Fenrir: 'fr_002',
    Elena: 'fr_001',
  },
  'de-DE': {
    Kore: 'de_001',
    Zephyr: 'de_001',
    Puck: 'de_002',
    Charon: 'de_002',
    Fenrir: 'de_002',
    Elena: 'de_001',
  },
  'ja-JP': {
    Kore: 'jp_001',
    Zephyr: 'jp_003',
    Puck: 'jp_006',
    Charon: 'jp_006',
    Fenrir: 'jp_005',
    Elena: 'jp_001',
  },
  'ko-KR': {
    Kore: 'kr_002',
    Zephyr: 'kr_003',
    Puck: 'kr_004',
    Charon: 'kr_004',
    Fenrir: 'kr_004',
    Elena: 'kr_002',
  },
  'pt-BR': {
    Kore: 'br_003',
    Zephyr: 'br_001',
    Puck: 'br_005',
    Charon: 'br_005',
    Fenrir: 'br_005',
    Elena: 'br_003',
  },
};

const BACKUP_B_SUPPORTED_LANGUAGES = new Set<LanguageCode>([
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
  'ur-PK',
]);

async function fetchDirectWeilnetChunks(
  text: string,
  language: LanguageCode,
  voiceId: string,
  signal: AbortSignal
): Promise<ProviderAudioResult> {
  const bucket = WEILNET_LANGUAGE_VOICES[language];
  if (!bucket) {
    throw new Error(`Backup A does not support ${language}`);
  }
  const directVoice = bucket[voiceId] || bucket.Kore;
  if (!directVoice) {
    throw new Error(`Backup A has no voice for ${language}`);
  }

  const subParts = splitTextForEngine(text, 260);
  if (subParts.length === 0) {
    throw new Error('Empty script text.');
  }

  const blobs: Blob[] = [];
  for (const part of subParts) {
    const directRes = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: part,
        voice: directVoice,
      }),
      signal,
    });
    if (!directRes.ok) {
      throw new Error(`Backup A HTTP ${directRes.status}`);
    }
    const payload = (await directRes.json()) as { success?: boolean; data?: string };
    if (!payload.success || !payload.data) {
      throw new Error('Backup A returned empty payload');
    }
    const bin = atob(payload.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    blobs.push(normalizeAudioBlob(new Blob([bytes], { type: 'audio/mpeg' }), 'audio/mpeg'));
  }

  const joined = blobs.length === 1 ? blobs[0] : await concatAudioBlobsToWav(blobs, 0);
  return { blob: joined, bgMixed: false };
}

function createOrderedProviders(
  options: RouterOptions,
  onReason: (r: string) => void
): TTSProvider[] {
  const language = options.language || 'en-US';
  const deliveryStyle = options.deliveryStyle || 'natural';
  const emotion = options.emotion || 'professional';
  const stability = options.stability ?? 60;
  const backgroundVolume = options.backgroundVolume ?? 18;

  const primaryVoiceEngine: TTSProvider = {
    id: 'primary-voice-engine',
    name: 'Primary Voice Engine',
    maxChars: 3200,
    timeoutMs: 36000,
    supportsLanguage: () => true,
    generate: async (text, voiceId, signal, requestBgSound) => {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: formatTextWithPauses(text),
          voice: voiceId === 'Elena' ? 'Kore' : voiceId,
          language,
          deliveryStyle,
          emotion,
          stability,
          backgroundSound: requestBgSound,
          backgroundVolume,
          strictPrimary: true,
        }),
        signal,
      });

      if (!res.ok) {
        const reason = res.headers.get('x-vocalwave-reason') || `http-${res.status}`;
        onReason(reason);
        throw new Error(`HTTP ${res.status} (${reason})`);
      }
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/html') || contentType.includes('application/json')) {
        onReason('invalid-response-type');
        throw new Error('Unexpected non-audio payload from Primary Engine.');
      }
      const bgMixed = res.headers.get('x-vocalwave-bgmixed') === '1';
      const blob = await res.blob();
      return { blob: normalizeAudioBlob(blob, 'audio/wav'), bgMixed };
    },
  };

  const backupEngineA: TTSProvider = {
    id: 'backup-engine-a',
    name: 'Backup Engine A',
    maxChars: 2000,
    timeoutMs: 30000,
    supportsLanguage: (lang) => Boolean(WEILNET_LANGUAGE_VOICES[lang]),
    generate: async (text, voiceId, signal, requestBgSound) => {
      try {
        const proxyRes = await fetch('/api/tts/backup-a', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: formatTextWithPauses(text),
            voice: voiceId,
            language,
            backgroundSound: requestBgSound,
            backgroundVolume,
          }),
          signal,
        });
        const ct = proxyRes.headers.get('content-type') || '';
        if (proxyRes.ok && !ct.includes('text/html') && !ct.includes('application/json')) {
          const bgMixed = proxyRes.headers.get('x-vocalwave-bgmixed') === '1';
          const fallbackMime = ct.includes('mpeg') ? 'audio/mpeg' : 'audio/wav';
          return {
            blob: normalizeAudioBlob(await proxyRes.blob(), fallbackMime),
            bgMixed,
          };
        }
      } catch (err) {
        if (signal.aborted) throw err;
      }

      return fetchDirectWeilnetChunks(text, language, voiceId, signal);
    },
  };

  const backupEngineB: TTSProvider = {
    id: 'backup-engine-b',
    name: 'Backup Engine B',
    maxChars: 2000,
    timeoutMs: 35000,
    supportsLanguage: (lang) => BACKUP_B_SUPPORTED_LANGUAGES.has(lang),
    generate: async (text, voiceId, signal, requestBgSound) => {
      const res = await fetch('/api/tts/backup-b', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: formatTextWithPauses(text),
          voice: voiceId,
          language,
          backgroundSound: requestBgSound,
          backgroundVolume,
        }),
        signal,
      });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || ct.includes('text/html') || ct.includes('application/json')) {
        throw new Error(`Backup B HTTP ${res.status}`);
      }
      const bgMixed = res.headers.get('x-vocalwave-bgmixed') === '1';
      const fallbackMime = ct.includes('mpeg') ? 'audio/mpeg' : 'audio/wav';
      return {
        blob: normalizeAudioBlob(await res.blob(), fallbackMime),
        bgMixed,
      };
    },
  };

  return [primaryVoiceEngine, backupEngineA, backupEngineB].filter((p) =>
    p.supportsLanguage(language)
  );
}

async function applyBackgroundOnce(
  voiceBlob: Blob,
  backgroundSound: BackgroundSound | undefined,
  backgroundVolume: number | undefined,
  customBgBlob: Blob | null | undefined,
  onStatusUpdate?: (msg: string, provider?: string) => void,
  providerName?: string
): Promise<Blob> {
  if (customBgBlob && customBgBlob.size > 0) {
    onStatusUpdate?.('Mixing uploaded background music...', providerName);
    return mixCustomAudioIntoClientBlob(voiceBlob, customBgBlob, backgroundVolume ?? 18);
  }
  if (backgroundSound && backgroundSound !== 'none') {
    onStatusUpdate?.('Mixing studio background soundscape...', providerName);
    return mixBackgroundSoundIntoClientBlob(voiceBlob, backgroundSound, backgroundVolume ?? 18);
  }
  return voiceBlob;
}

export async function generateSpeechWithRouter(options: RouterOptions): Promise<RouterResult> {
  const language = options.language || 'en-US';
  const cleanedFullText = formatTextWithPauses(options.text);
  if (!cleanedFullText) {
    throw new Error('Please enter a script before generating.');
  }

  const globalTimeoutMs = Math.min(240000, Math.max(20000, options.globalTimeoutMs ?? 160000));
  const masterController = new AbortController();
  const masterTimer = setTimeout(() => masterController.abort(), globalTimeoutMs);

  let lastReason = '';
  let hadMultiPartFailure = false;
  const providers = createOrderedProviders(options, (r) => {
    lastReason = r;
  });

  const hasCustomBg = Boolean(options.customBgBlob && options.customBgBlob.size > 0);
  const desiredBg = options.backgroundSound || 'none';

  try {
    options.onStatusUpdate?.('Analyzing script, pauses, and tone...');

    for (let i = 0; i < providers.length; i++) {
      if (masterController.signal.aborted) break;

      const provider = providers[i];
      const parts = splitTextForEngine(cleanedFullText, provider.maxChars);
      if (parts.length === 0) {
        throw new Error('Please enter a script before generating.');
      }

      if (i === 0) {
        options.onStatusUpdate?.(
          parts.length > 1
            ? `Part 1 of ${parts.length} · Connecting to ${provider.name}...`
            : `Connecting to ${provider.name}...`,
          provider.name
        );
      } else {
        options.onStatusUpdate?.(
          `${providers[i - 1].name} busy — switching to ${provider.name}...`,
          provider.name
        );
      }

      const partBlobs: Blob[] = [];
      let bgAlreadyMixed = false;
      let providerFailed = false;

      // Always request dry speech when joining multiple parts or mixing custom music
      const perPartBg: BackgroundSound = parts.length > 1 || hasCustomBg ? 'none' : desiredBg;

      for (let pIdx = 0; pIdx < parts.length; pIdx++) {
        if (masterController.signal.aborted) {
          providerFailed = true;
          break;
        }

        if (parts.length > 1) {
          options.onStatusUpdate?.(
            options.partLabelPrefix
              ? `${options.partLabelPrefix} · Part ${pIdx + 1} of ${parts.length}`
              : `Part ${pIdx + 1} of ${parts.length}`,
            provider.name
          );
        }

        const attemptController = new AbortController();
        const attemptTimer = setTimeout(() => attemptController.abort(), provider.timeoutMs);
        const mergedSignal = combineSignals([masterController.signal, attemptController.signal]);

        try {
          const result = await provider.generate(
            parts[pIdx],
            options.voiceId,
            mergedSignal,
            perPartBg
          );
          clearTimeout(attemptTimer);
          if (!result?.blob || result.blob.size === 0) {
            throw new Error(`Part ${pIdx + 1} returned empty audio.`);
          }
          partBlobs.push(result.blob);
          if (parts.length === 1 && result.bgMixed) {
            bgAlreadyMixed = true;
          }
        } catch (err) {
          clearTimeout(attemptTimer);
          providerFailed = true;
          if (parts.length > 1) {
            hadMultiPartFailure = true;
          }
          lastReason =
            err instanceof Error && err.message ? err.message : lastReason || 'engine-error';
          break;
        }
      }

      if (providerFailed || partBlobs.length !== parts.length) {
        continue;
      }

      let finalBlob: Blob;
      if (partBlobs.length > 1) {
        options.onStatusUpdate?.(`Joining ${partBlobs.length} parts into one file...`, provider.name);
        finalBlob = await concatAudioBlobsToWav(partBlobs, 0.08);
      } else {
        finalBlob = partBlobs[0];
      }

      if (!bgAlreadyMixed) {
        finalBlob = await applyBackgroundOnce(
          finalBlob,
          desiredBg,
          options.backgroundVolume,
          options.customBgBlob,
          options.onStatusUpdate,
          provider.name
        );
      }

      options.onStatusUpdate?.('Mastering audio output...', provider.name);
      const durationSec = await measureBlobDurationSec(finalBlob);
      const audioUrl = registerManagedAudioUrl(finalBlob);
      return {
        audioUrl,
        blob: finalBlob,
        providerUsed: provider.name,
        usedBrowserFallback: false,
        durationSec,
        failureReason: undefined,
      };
    }

    if (options.skipBrowserFallback || hadMultiPartFailure || language === 'ur-PK' || hasCustomBg) {
      const langLabel = language === 'ur-PK' ? 'Urdu ' : '';
      throw new Error(
        hadMultiPartFailure
          ? 'A part of your long script failed to generate. No incomplete audio was saved — please try again.'
          : `Could not generate ${langLabel}audio right now because all available voice engines failed. Please try again.`
      );
    }

    options.onStatusUpdate?.(
      'Remote engines busy — playing via Browser Fallback...',
      'Browser Speech'
    );
    const durationSec = await speakWithBrowserFallback(
      cleanedFullText,
      language,
      options.speed,
      options.pitch
    );

    return {
      audioUrl: null,
      blob: null,
      providerUsed: 'Browser Fallback',
      usedBrowserFallback: true,
      durationSec,
      failureReason: lastReason || undefined,
    };
  } finally {
    clearTimeout(masterTimer);
  }
}

/**
 * Rebuilds a complete podcast episode from individually stored dry line audio
 * blobs and mixes the built-in or uploaded background sound once over the whole file.
 */
export async function rebuildDialogueTrack(params: {
  lineBlobs: Blob[];
  backgroundSound?: BackgroundSound;
  backgroundVolume?: number;
  customBgBlob?: Blob | null;
  onStatusUpdate?: (stepMessage: string, providerName?: string) => void;
}): Promise<{ blob: Blob; audioUrl: string; durationSec: number }> {
  if (!params.lineBlobs || params.lineBlobs.length === 0) {
    throw new Error('No podcast lines found to rebuild.');
  }

  params.onStatusUpdate?.('Joining podcast lines...');
  const dryEpisode = await concatAudioBlobsToWav(params.lineBlobs, 0.22);
  const finalBlob = await applyBackgroundOnce(
    dryEpisode,
    params.backgroundSound,
    params.backgroundVolume,
    params.customBgBlob,
    params.onStatusUpdate
  );
  const durationSec = await measureBlobDurationSec(finalBlob);
  const audioUrl = registerManagedAudioUrl(finalBlob);
  return { blob: finalBlob, audioUrl, durationSec };
}

/**
 * Generates each podcast line separately (keeping dry audio per line so users
 * can redo any single line later without regenerating the whole episode), then
 * joins all lines into one file and mixes background sound once.
 */
export async function generateDialogueWithRouter(
  options: DialogueRouterOptions
): Promise<RouterResult> {
  const cleanedTurns = options.turns
    .map((t) => ({
      speaker: t.speaker === 'Marcus' ? 'Marcus' : 'Elena',
      line: t.line.trim(),
    }))
    .filter((t) => t.line.length > 0);

  if (cleanedTurns.length === 0) {
    throw new Error('Add at least one line of dialogue before generating.');
  }

  const lineBlobs: Blob[] = [];
  let usedBackup = false;
  let lastProvider = 'Primary Voice Engine';

  for (let i = 0; i < cleanedTurns.length; i++) {
    const turn = cleanedTurns[i];
    const voiceId = turn.speaker === 'Marcus' ? options.secondaryVoiceId : options.voiceId;
    const hostLabel = turn.speaker === 'Marcus' ? 'Host B' : 'Host A';
    options.onStatusUpdate?.(
      `Part ${i + 1} of ${cleanedTurns.length} (${hostLabel})`,
      lastProvider
    );

    const turnResult = await generateSpeechWithRouter({
      text: turn.line,
      voiceId,
      language: options.language || 'en-US',
      deliveryStyle: options.deliveryStyle || 'natural',
      emotion: options.emotion || 'calm',
      speed: options.speed,
      pitch: options.pitch,
      backgroundSound: 'none',
      backgroundVolume: 0,
      customBgBlob: null,
      skipBrowserFallback: true,
      partLabelPrefix: `Line ${i + 1}/${cleanedTurns.length}`,
      onStatusUpdate: options.onStatusUpdate,
    });

    if (!turnResult.blob || turnResult.blob.size === 0) {
      throw new Error(
        `Podcast line ${i + 1} (${hostLabel}) failed to generate. No incomplete episode was saved — please try again.`
      );
    }

    lineBlobs.push(turnResult.blob);
    lastProvider = turnResult.providerUsed;
    if (isBackupProviderUsed(turnResult.providerUsed, turnResult.usedBrowserFallback)) {
      usedBackup = true;
    }
  }

  const rebuilt = await rebuildDialogueTrack({
    lineBlobs,
    backgroundSound: options.backgroundSound,
    backgroundVolume: options.backgroundVolume,
    customBgBlob: options.customBgBlob,
    onStatusUpdate: options.onStatusUpdate,
  });

  return {
    audioUrl: rebuilt.audioUrl,
    blob: rebuilt.blob,
    providerUsed: usedBackup ? 'Backup Voice Engine' : lastProvider,
    usedBrowserFallback: false,
    durationSec: rebuilt.durationSec,
    lineBlobs,
  };
}

export async function polishScriptWithAi(params: {
  text: string;
  mode: 'solo' | 'dialogue';
  language: LanguageCode;
  purpose?: string;
}): Promise<{ polishedText: string; provider: string }> {
  const res = await fetch('/api/script', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || 'Could not polish script right now.');
  }
  const data = (await res.json()) as { polishedText?: string; provider?: string };
  if (!data.polishedText?.trim()) {
    throw new Error('Script polisher returned empty output.');
  }
  return {
    polishedText: data.polishedText.trim(),
    provider: data.provider || 'auto-pacing',
  };
}
