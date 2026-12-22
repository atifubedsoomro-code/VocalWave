import { mixBackgroundSoundIntoClientBlob } from '../lib/clientAudioMixer';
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
  timeoutMs: number;
  generate: (text: string, voiceId: string, signal: AbortSignal) => Promise<ProviderAudioResult>;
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
  globalTimeoutMs?: number;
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
  onStatusUpdate?: (stepMessage: string, providerName?: string) => void;
}

export interface RouterResult {
  audioUrl: string | null;
  blob: Blob | null;
  providerUsed: string;
  usedBrowserFallback: boolean;
  durationSec: number;
  failureReason?: string;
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

function combineSignals(signals: AbortSignal[]): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && 'any' in AbortSignal && typeof AbortSignal.any === 'function') {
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

function normalizeAudioBlob(rawBlob: Blob, fallbackMime = 'audio/mpeg'): Blob {
  if (!rawBlob || rawBlob.size === 0) {
    throw new Error('Provider returned an empty audio payload.');
  }
  if (rawBlob.type && (rawBlob.type.startsWith('audio/') || rawBlob.type === 'application/octet-stream')) {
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
    const pool = matching.length > 0 ? matching : voices;

    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -1;
    for (const v of pool) {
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
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve(Math.max(2, Math.round(text.split(/\s+/).length / 2.5)));
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const spoken = formatTextWithPauses(text);
      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.lang = language;
      const bestVoice = pickBestBrowserVoice(language);
      if (bestVoice) utterance.voice = bestVoice;
      utterance.rate = Math.min(2, Math.max(0.5, speed));
      utterance.pitch = Math.min(2, Math.max(0.5, 1 + pitch * 0.08));
      const estimatedDuration = Math.max(1.5, Math.round((spoken.split(/\s+/).length / 2.4) * 10) / 10);
      window.speechSynthesis.speak(utterance);
      resolve(estimatedDuration);
    } catch {
      resolve(2);
    }
  });
}

const WEILNET_DIRECT_VOICES: Record<string, string> = {
  Kore: 'en_us_001',
  Zephyr: 'en_us_002',
  Puck: 'en_us_006',
  Charon: 'en_uk_003',
  Fenrir: 'en_us_009',
  Elena: 'es_002',
};

function createOrderedProviders(options: RouterOptions, onReason: (r: string) => void): TTSProvider[] {
  const cleanText = formatTextWithPauses(options.text);
  const language = options.language || 'en-US';
  const deliveryStyle = options.deliveryStyle || 'natural';
  const emotion = options.emotion || 'professional';
  const stability = options.stability ?? 60;
  const backgroundSound = options.backgroundSound || 'none';
  const backgroundVolume = options.backgroundVolume ?? 18;

  const primaryVoiceEngine: TTSProvider = {
    id: 'primary-voice-engine',
    name: 'Primary Voice Engine',
    timeoutMs: 32000,
    generate: async (text, voiceId, signal) => {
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
          backgroundSound,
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
    timeoutMs: 22000,
    generate: async (text, voiceId, signal) => {
      try {
        const proxyRes = await fetch('/api/tts/backup-a', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: formatTextWithPauses(text),
            voice: voiceId,
            language,
            backgroundSound,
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

      const directVoice = WEILNET_DIRECT_VOICES[voiceId] || 'en_us_001';
      const directRes = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleanText.slice(0, 280),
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
      return {
        blob: normalizeAudioBlob(new Blob([bytes], { type: 'audio/mpeg' }), 'audio/mpeg'),
        bgMixed: false,
      };
    },
  };

  const backupEngineB: TTSProvider = {
    id: 'backup-engine-b',
    name: 'Backup Engine B',
    timeoutMs: 25000,
    generate: async (text, voiceId, signal) => {
      const res = await fetch('/api/tts/backup-b', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: formatTextWithPauses(text),
          voice: voiceId,
          language,
          backgroundSound,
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

  return [primaryVoiceEngine, backupEngineA, backupEngineB];
}

export async function generateSpeechWithRouter(options: RouterOptions): Promise<RouterResult> {
  const globalTimeoutMs = Math.min(120000, Math.max(10000, options.globalTimeoutMs ?? 90000));
  const masterController = new AbortController();
  const masterTimer = setTimeout(() => masterController.abort(), globalTimeoutMs);

  let lastReason = '';
  const providers = createOrderedProviders(options, (r) => {
    lastReason = r;
  });

  try {
    options.onStatusUpdate?.('Analyzing script, pauses, and tone...');

    for (let i = 0; i < providers.length; i++) {
      if (masterController.signal.aborted) break;

      const provider = providers[i];
      if (i === 0) {
        options.onStatusUpdate?.(`Connecting to ${provider.name}...`, provider.name);
      } else {
        const suffix = i === 1 && lastReason ? ` (${lastReason})` : '';
        options.onStatusUpdate?.(
          `${providers[i - 1].name} busy${suffix} — switching to ${provider.name}...`,
          provider.name
        );
      }

      const attemptController = new AbortController();
      const attemptTimer = setTimeout(() => attemptController.abort(), provider.timeoutMs);
      const mergedSignal = combineSignals([masterController.signal, attemptController.signal]);

      try {
        const result = await provider.generate(options.text, options.voiceId, mergedSignal);
        clearTimeout(attemptTimer);

        if (result?.blob && result.blob.size > 0) {
          let finalBlob = result.blob;
          if (options.backgroundSound && options.backgroundSound !== 'none' && !result.bgMixed) {
            options.onStatusUpdate?.('Mixing studio background soundscape...', provider.name);
            finalBlob = await mixBackgroundSoundIntoClientBlob(
              result.blob,
              options.backgroundSound,
              options.backgroundVolume ?? 18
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
            failureReason: lastReason || undefined,
          };
        }
      } catch {
        clearTimeout(attemptTimer);
      }
    }

    options.onStatusUpdate?.(
      'Remote engines busy — playing via Browser Fallback...',
      'Browser Speech'
    );
    const durationSec = await speakWithBrowserFallback(
      options.text,
      options.language,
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

  options.onStatusUpdate?.(
    `Recording two-host dialogue (${options.voiceId} & ${options.secondaryVoiceId})...`,
    'Primary Dialogue Engine'
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55000);

  try {
    const res = await fetch('/api/dialogue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        turns: cleanedTurns,
        voice: options.voiceId,
        secondaryVoice: options.secondaryVoiceId,
        language: options.language || 'en-US',
        deliveryStyle: options.deliveryStyle || 'natural',
        emotion: options.emotion || 'calm',
        backgroundSound: options.backgroundSound || 'none',
        backgroundVolume: options.backgroundVolume ?? 18,
      }),
      signal: controller.signal,
    });

    const ct = res.headers.get('content-type') || '';
    if (res.ok && !ct.includes('text/html') && !ct.includes('application/json')) {
      const providerUsed = res.headers.get('x-vocalwave-provider') || 'Primary Dialogue Engine';
      const bgMixed = res.headers.get('x-vocalwave-bgmixed') === '1';
      let blob = normalizeAudioBlob(
        await res.blob(),
        ct.includes('mpeg') ? 'audio/mpeg' : 'audio/wav'
      );

      if (options.backgroundSound && options.backgroundSound !== 'none' && !bgMixed) {
        options.onStatusUpdate?.('Mixing studio background soundscape...', providerUsed);
        blob = await mixBackgroundSoundIntoClientBlob(
          blob,
          options.backgroundSound,
          options.backgroundVolume ?? 18
        );
      }

      options.onStatusUpdate?.('Mastering podcast dialogue...', providerUsed);
      const durationSec = await measureBlobDurationSec(blob);
      const audioUrl = registerManagedAudioUrl(blob);
      return {
        audioUrl,
        blob,
        providerUsed,
        usedBrowserFallback: false,
        durationSec,
      };
    }

    const reason = res.headers.get('x-vocalwave-reason') || `http-${res.status}`;
    options.onStatusUpdate?.(
      `Dialogue engine busy (${reason}) — using backup narrator...`,
      'Backup Engine'
    );
  } catch {
    options.onStatusUpdate?.('Dialogue engine unreachable — using backup narrator...', 'Backup Engine');
  } finally {
    clearTimeout(timer);
  }

  // Graceful fallback to solo router reading the dialogue transcript
  const joinedScript = cleanedTurns.map((t) => `${t.speaker}: ${t.line}`).join('. ');
  return generateSpeechWithRouter({
    text: joinedScript,
    voiceId: options.voiceId,
    language: options.language,
    deliveryStyle: options.deliveryStyle,
    emotion: options.emotion,
    speed: options.speed,
    pitch: options.pitch,
    backgroundSound: options.backgroundSound,
    backgroundVolume: options.backgroundVolume,
    onStatusUpdate: options.onStatusUpdate,
  });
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
