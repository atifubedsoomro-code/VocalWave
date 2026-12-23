import { concatAudioBlobsToWav } from '../lib/clientAudioMixer';
import type { LanguageCode } from '../types/briefing';

const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

const KOKORO_VOICES: Partial<Record<LanguageCode, Record<string, string>>> = {
  'en-US': {
    Kore: 'af_heart',
    Elena: 'af_bella',
    Zephyr: 'af_sarah',
    Puck: 'am_michael',
    Charon: 'am_fenrir',
    Fenrir: 'am_onyx',
  },
  'en-GB': {
    Kore: 'bf_emma',
    Elena: 'bf_isabella',
    Zephyr: 'bf_alice',
    Puck: 'bm_george',
    Charon: 'bm_daniel',
    Fenrir: 'bm_fable',
  },
  'es-ES': {
    Kore: 'ef_dora',
    Elena: 'ef_dora',
    Zephyr: 'ef_dora',
    Puck: 'em_alex',
    Charon: 'em_santa',
    Fenrir: 'em_alex',
  },
  'fr-FR': {
    Kore: 'ff_siwis',
    Elena: 'ff_siwis',
    Zephyr: 'ff_siwis',
    Puck: 'ff_siwis',
    Charon: 'ff_siwis',
    Fenrir: 'ff_siwis',
  },
  'ja-JP': {
    Kore: 'jf_alpha',
    Elena: 'jf_gongitsune',
    Zephyr: 'jf_nezumi',
    Puck: 'jm_kumo',
    Charon: 'jm_kumo',
    Fenrir: 'jm_kumo',
  },
  'pt-BR': {
    Kore: 'pf_dora',
    Elena: 'pf_dora',
    Zephyr: 'pf_dora',
    Puck: 'pm_alex',
    Charon: 'pm_santa',
    Fenrir: 'pm_alex',
  },
  'it-IT': {
    Kore: 'if_sara',
    Elena: 'if_sara',
    Zephyr: 'if_sara',
    Puck: 'im_nicola',
    Charon: 'im_nicola',
    Fenrir: 'im_nicola',
  },
  'hi-IN': {
    Kore: 'hf_alpha',
    Elena: 'hf_beta',
    Zephyr: 'hf_alpha',
    Puck: 'hm_omega',
    Charon: 'hm_psi',
    Fenrir: 'hm_omega',
  },
};

type KokoroTtsInstance = {
  generate: (text: string, options?: { voice?: string; speed?: number }) => Promise<{
    toBlob: () => Blob;
  }>;
};

let cachedEnginePromise: Promise<KokoroTtsInstance> | null = null;

export function supportsKokoroLanguage(language: LanguageCode): boolean {
  // Never read Urdu (ur-PK) or unsupported languages with an English voice.
  return Boolean(KOKORO_VOICES[language]);
}

async function detectPreferredDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
    if (gpu && typeof gpu.requestAdapter === 'function') {
      const adapter = await gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // Fallback cleanly to WASM when WebGPU adapter is absent or blocked
  }
  return 'wasm';
}

async function loadKokoroEngine(onStatus?: (msg: string) => void): Promise<KokoroTtsInstance> {
  if (cachedEnginePromise) return cachedEnginePromise;

  cachedEnginePromise = (async () => {
    onStatus?.('Downloading Kokoro-82M neural voice (first use only)...');
    const { KokoroTTS } = await import('kokoro-js');
    const device = await detectPreferredDevice();
    try {
      const tts = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
        dtype: device === 'webgpu' ? 'fp32' : 'q8',
        device,
      });
      return tts as unknown as KokoroTtsInstance;
    } catch {
      const wasmTts = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
      });
      return wasmTts as unknown as KokoroTtsInstance;
    }
  })().catch((err) => {
    cachedEnginePromise = null;
    throw err;
  });

  return cachedEnginePromise;
}

function splitKokoroChunks(text: string, maxChars = 190): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const sentences = cleaned.split(/(?<=[.!?。！？])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if (trimmed.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = trimmed.split(/\s+/);
      let piece = '';
      for (const word of words) {
        if ((piece + ' ' + word).trim().length > maxChars) {
          if (piece) chunks.push(piece);
          piece = word.slice(0, maxChars);
        } else {
          piece = (piece + ' ' + word).trim();
        }
      }
      if (piece) chunks.push(piece);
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
  return chunks;
}

export async function synthesizeKokoroBrowserWav(params: {
  text: string;
  language: LanguageCode;
  voiceId: string;
  speed?: number;
  signal?: AbortSignal;
  onStatus?: (msg: string) => void;
}): Promise<Blob> {
  const voiceBucket = KOKORO_VOICES[params.language];
  if (!voiceBucket) {
    throw new Error(`Kokoro-82M does not support ${params.language}`);
  }
  if (params.signal?.aborted) {
    throw new Error('Generation aborted.');
  }

  const kokoroVoice = voiceBucket[params.voiceId] || voiceBucket.Kore;
  const tts = await loadKokoroEngine(params.onStatus);
  const chunks = splitKokoroChunks(params.text, 190);
  if (chunks.length === 0) {
    throw new Error('Empty script text.');
  }

  const speed = Math.min(1.5, Math.max(0.75, Number(params.speed ?? 1.0)));
  const wavBlobs: Blob[] = [];

  for (const chunk of chunks) {
    if (params.signal?.aborted) {
      throw new Error('Generation aborted.');
    }
    const rawAudio = await tts.generate(chunk, {
      voice: kokoroVoice,
      speed,
    });
    wavBlobs.push(rawAudio.toBlob());
  }

  return wavBlobs.length === 1 ? wavBlobs[0] : concatAudioBlobsToWav(wavBlobs, 0.04);
}
