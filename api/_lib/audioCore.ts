/**
 * Self-contained pure-Node audio core for Vercel serverless functions.
 * Kept inside /api/_lib/ with zero cross-directory imports so Vercel Node ESM
 * bundling never hits ERR_MODULE_NOT_FOUND.
 */

export type BackgroundSoundId =
  | 'none'
  | 'studio-pad'
  | 'rain'
  | 'cafe'
  | 'lofi-pulse'
  | 'vinyl'
  | 'ocean-waves'
  | 'thunderstorm'
  | 'fireplace'
  | 'forest-breeze'
  | 'night-crickets'
  | 'city-traffic'
  | 'subway-hum'
  | 'office-focus'
  | 'cinematic-drone'
  | 'tension-tick'
  | 'ambient-piano'
  | 'synthwave-arpeggio'
  | 'jazz-lounge'
  | 'acoustic-folk'
  | 'deep-meditation'
  | 'space-nebula'
  | 'cyber-server'
  | 'tape-bloom';

export const VALID_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr', 'Elena']);

export const LANGUAGE_NAMES: Record<string, string> = {
  'en-US': 'American English',
  'en-GB': 'British English',
  'es-ES': 'Spanish',
  'fr-FR': 'French',
  'de-DE': 'German',
  'ja-JP': 'Japanese',
  'ko-KR': 'Korean',
  'pt-BR': 'Brazilian Portuguese',
  'it-IT': 'Italian',
  'hi-IN': 'Hindi',
  'ar-XA': 'Arabic',
  'tr-TR': 'Turkish',
  'ur-PK': 'Urdu',
};

const VALID_BACKGROUND_SOUND_SET = new Set<string>([
  'none',
  'studio-pad',
  'rain',
  'cafe',
  'lofi-pulse',
  'vinyl',
  'ocean-waves',
  'thunderstorm',
  'fireplace',
  'forest-breeze',
  'night-crickets',
  'city-traffic',
  'subway-hum',
  'office-focus',
  'cinematic-drone',
  'tension-tick',
  'ambient-piano',
  'synthwave-arpeggio',
  'jazz-lounge',
  'acoustic-folk',
  'deep-meditation',
  'space-nebula',
  'cyber-server',
  'tape-bloom',
]);

export function sanitizeBackgroundSound(val: unknown): BackgroundSoundId {
  if (typeof val === 'string' && VALID_BACKGROUND_SOUND_SET.has(val)) {
    return val as BackgroundSoundId;
  }
  return 'none';
}

export function normalizeGeminiVoice(val: unknown): string {
  const s = typeof val === 'string' ? val : 'Kore';
  if (s === 'Elena') return 'Kore';
  return VALID_VOICES.has(s) ? s : 'Kore';
}

interface AmbientFilterState {
  lp1: number;
  lp2: number;
  brown: number;
  hpPrevIn: number;
  hpPrevOut: number;
}

function createAmbientFilterState(): AmbientFilterState {
  return { lp1: 0, lp2: 0, brown: 0, hpPrevIn: 0, hpPrevOut: 0 };
}

function hashNoise(index: number, seed: number): number {
  let x = (index + 1) * 374761393 + seed * 668265263;
  x = (x ^ (x >> 13)) * 1274126177;
  x = x ^ (x >> 16);
  return ((x & 0xfffffff) / 0x7ffffff) - 1;
}

const BED_GAIN_MULTIPLIER: Record<Exclude<BackgroundSoundId, 'none'>, number> = {
  'studio-pad': 0.42,
  rain: 0.36,
  cafe: 0.38,
  'lofi-pulse': 0.4,
  vinyl: 0.3,
  'ocean-waves': 0.42,
  thunderstorm: 0.4,
  fireplace: 0.38,
  'forest-breeze': 0.36,
  'night-crickets': 0.34,
  'city-traffic': 0.38,
  'subway-hum': 0.38,
  'office-focus': 0.34,
  'cinematic-drone': 0.4,
  'tension-tick': 0.38,
  'ambient-piano': 0.44,
  'synthwave-arpeggio': 0.38,
  'jazz-lounge': 0.4,
  'acoustic-folk': 0.42,
  'deep-meditation': 0.4,
  'space-nebula': 0.4,
  'cyber-server': 0.34,
  'tape-bloom': 0.4,
};

function computeAmbientSample(
  sound: Exclude<BackgroundSoundId, 'none'>,
  sampleIndex: number,
  sampleRate: number,
  state: AmbientFilterState
): number {
  const t = sampleIndex / sampleRate;
  const twoPi = Math.PI * 2;

  switch (sound) {
    case 'studio-pad': {
      const swell = 0.72 + 0.28 * Math.sin(twoPi * 0.14 * t);
      return (
        (Math.sin(twoPi * 130.81 * t) * 0.42 +
          Math.sin(twoPi * 196.0 * t + 0.4) * 0.26 +
          Math.sin(twoPi * 293.66 * t + 1.1) * 0.18 +
          Math.sin(twoPi * 329.63 * t + 0.2 * Math.sin(twoPi * 0.25 * t)) * 0.12) *
        swell
      );
    }
    case 'rain': {
      const w = hashNoise(sampleIndex, 17);
      state.brown = state.brown * 0.96 + w * 0.04;
      state.lp1 = state.lp1 * 0.86 + w * 0.14;
      return (state.brown * 2.4 + state.lp1 * 0.55) * (0.8 + 0.2 * Math.sin(twoPi * 0.18 * t));
    }
    case 'cafe': {
      const w = hashNoise(sampleIndex, 53);
      state.brown = state.brown * 0.975 + w * 0.025;
      state.lp1 = state.lp1 * 0.92 + state.brown * 0.08;
      const murmur = 0.65 + 0.35 * Math.sin(twoPi * 0.45 * t) * Math.sin(twoPi * 0.19 * t);
      return state.lp1 * 3.0 * murmur + Math.sin(twoPi * 146.83 * t) * 0.12;
    }
    case 'lofi-pulse': {
      const pulseEnv = Math.exp(-((t * 1.1) % 1) * 3.2);
      const w = hashNoise(sampleIndex, 91);
      state.lp2 = state.lp2 * 0.93 + w * 0.07;
      return (
        Math.sin(twoPi * 98.0 * t) * 0.52 * pulseEnv +
        Math.sin(twoPi * 246.94 * t) * 0.2 +
        Math.sin(twoPi * 293.66 * t) * 0.18 +
        state.lp2 * 0.3
      );
    }
    case 'vinyl': {
      const w = hashNoise(sampleIndex, 131);
      state.lp1 = state.lp1 * 0.94 + w * 0.06;
      const crackle = Math.abs(hashNoise(sampleIndex, 997)) > 0.9987 ? hashNoise(sampleIndex, 409) * 0.55 : 0;
      return state.lp1 * 1.5 + crackle + Math.sin(twoPi * 110 * t) * 0.08;
    }
    case 'ocean-waves': {
      const w = hashNoise(sampleIndex, 211);
      state.brown = state.brown * 0.97 + w * 0.03;
      state.lp1 = state.lp1 * 0.88 + w * 0.12;
      const surfPhase = 0.5 - 0.5 * Math.cos(twoPi * 0.16 * t);
      return state.brown * (1.4 + 2.4 * surfPhase) + state.lp1 * 0.9 * Math.pow(surfPhase, 2.2);
    }
    case 'thunderstorm': {
      const w = hashNoise(sampleIndex, 307);
      state.brown = state.brown * 0.968 + w * 0.032;
      state.lp1 = state.lp1 * 0.8 + w * 0.2;
      const stormCycle = (t * 0.31) % 1;
      const rumbleBurst = stormCycle < 0.45 ? Math.sin((stormCycle / 0.45) * Math.PI) : 0;
      const thunder =
        (Math.sin(twoPi * 48 * t + Math.sin(twoPi * 7.2 * t) * 1.4) * 0.45 +
          Math.sin(twoPi * 63 * t) * 0.35 +
          state.brown * 1.8) *
        rumbleBurst;
      return (state.lp1 * 0.72 + state.brown * 1.4) * 0.7 + thunder * 0.85;
    }
    case 'fireplace': {
      const w = hashNoise(sampleIndex, 419);
      state.brown = state.brown * 0.972 + w * 0.028;
      const flameMod = 0.65 + 0.35 * Math.sin(twoPi * 0.62 * t) * Math.cos(twoPi * 0.29 * t);
      const hp = w - state.hpPrevIn + 0.88 * state.hpPrevOut;
      state.hpPrevIn = w;
      state.hpPrevOut = hp;
      const pop = Math.abs(hashNoise(sampleIndex, 773)) > 0.9965 ? hashNoise(sampleIndex, 881) * 0.95 : 0;
      const snap = Math.abs(hashNoise(Math.floor(sampleIndex / 3), 521)) > 0.998 ? hp * 0.65 : 0;
      return state.brown * 2.5 * flameMod + pop + snap;
    }
    case 'forest-breeze': {
      const w = hashNoise(sampleIndex, 503);
      state.lp1 = state.lp1 * 0.92 + w * 0.08;
      const lpFast = state.lp2 * 0.7 + w * 0.3;
      state.lp2 = lpFast;
      const rustle = (lpFast - state.lp1) * (1.2 + 0.9 * Math.sin(twoPi * 0.24 * t));
      const birdCycle = (t * 0.38) % 1;
      let bird = 0;
      if (birdCycle > 0.15 && birdCycle < 0.27) {
        const bp = (birdCycle - 0.15) / 0.12;
        bird = Math.sin(twoPi * (1850 + Math.sin(bp * Math.PI * 3) * 420) * t) * Math.sin(bp * Math.PI) * 0.14;
      }
      return rustle * 1.4 + state.lp1 * 0.8 + bird;
    }
    case 'night-crickets': {
      const w = hashNoise(sampleIndex, 613);
      state.brown = state.brown * 0.98 + w * 0.02;
      const pulse = Math.max(0, Math.sin(twoPi * 16 * t)) * (Math.sin(twoPi * 1.3 * t) > -0.15 ? 1 : 0.15);
      const pulseB = Math.max(0, Math.sin(twoPi * 13 * t + 1.1)) * (Math.cos(twoPi * 0.9 * t) > -0.1 ? 1 : 0.1);
      return state.brown * 1.6 + Math.sin(twoPi * 3680 * t) * 0.14 * pulse + Math.sin(twoPi * 4120 * t) * 0.11 * pulseB;
    }
    case 'city-traffic': {
      const w = hashNoise(sampleIndex, 709);
      state.brown = state.brown * 0.978 + w * 0.022;
      const passPhase = (t * 0.34) % 1;
      const whoosh = Math.pow(Math.sin(passPhase * Math.PI), 3) * 0.65;
      state.lp1 = state.lp1 * 0.89 + w * 0.11;
      return state.brown * 2.2 + Math.sin(twoPi * 82 * t) * 0.14 + Math.sin(twoPi * 124 * t) * 0.1 + state.lp1 * whoosh;
    }
    case 'subway-hum': {
      const railBeat = (t * 2.4) % 1;
      const clack =
        (railBeat < 0.06 ? Math.exp(-railBeat * 65) : 0) +
        (railBeat > 0.18 && railBeat < 0.24 ? Math.exp(-(railBeat - 0.18) * 65) * 0.7 : 0);
      const w = hashNoise(sampleIndex, 823);
      state.brown = state.brown * 0.96 + w * 0.04;
      const drone = Math.sin(twoPi * 58 * t) * 0.38 + Math.sin(twoPi * 87 * t) * 0.24 + Math.sin(twoPi * 116 * t) * 0.12;
      return drone * 0.65 + state.brown * 1.6 + clack * w * 0.45;
    }
    case 'office-focus': {
      const w = hashNoise(sampleIndex, 911);
      state.brown = state.brown * 0.975 + w * 0.025;
      const typingWindow = Math.sin(twoPi * 0.55 * t) > 0.15 ? 1 : 0;
      const keyPhase = (t * 7.5) % 1;
      const keyClick = typingWindow && keyPhase < 0.035 ? Math.exp(-keyPhase * 120) * hashNoise(sampleIndex, 31) * 0.38 : 0;
      return state.brown * 1.8 + Math.sin(twoPi * 120 * t) * 0.06 + keyClick;
    }
    case 'cinematic-drone': {
      const lfo = 0.75 + 0.25 * Math.sin(twoPi * 0.12 * t);
      return (
        (Math.sin(twoPi * 73.42 * t) * 0.46 +
          Math.sin(twoPi * 110.0 * t + 0.3) * 0.3 +
          Math.sin(twoPi * 146.83 * t + Math.sin(twoPi * 0.2 * t) * 0.6) * 0.22 +
          Math.sin(twoPi * 220.0 * t) * 0.1 * Math.sin(twoPi * 0.35 * t)) *
        lfo
      );
    }
    case 'tension-tick': {
      const tickPhase = (t * 2.0) % 1;
      const isStrong = Math.floor(t * 2.0) % 2 === 0;
      const tickTone = Math.sin(twoPi * (isStrong ? 1420 : 1140) * t) * Math.exp(-tickPhase * 85) * (isStrong ? 0.48 : 0.34);
      return tickTone + (Math.sin(twoPi * 92.5 * t) * 0.24 + Math.sin(twoPi * 98.0 * t) * 0.16) * 0.7;
    }
    case 'ambient-piano': {
      const notes = [220.0, 261.63, 329.63, 493.88, 392.0, 329.63];
      const stepDur = 0.75;
      const stepIdx = Math.floor(t / stepDur);
      const localT = t - stepIdx * stepDur;
      const freq = notes[stepIdx % notes.length];
      const env = Math.exp(-localT * 2.9) * Math.min(1, localT / 0.015);
      const prevFreq = notes[(stepIdx + notes.length - 1) % notes.length];
      const feltTone =
        (Math.sin(twoPi * freq * t) * 0.55 + Math.sin(twoPi * freq * 2 * t) * 0.14) * env +
        Math.sin(twoPi * prevFreq * t) * Math.exp(-(localT + stepDur) * 2.4) * 0.35 * 0.45;
      return feltTone * 0.8 + Math.sin(twoPi * 110.0 * t) * 0.18;
    }
    case 'synthwave-arpeggio': {
      const arpNotes = [130.81, 164.81, 196.0, 246.94, 196.0, 164.81, 261.63, 196.0];
      const stepDur = 0.18;
      const stepIdx = Math.floor(t / stepDur);
      const localT = t - stepIdx * stepDur;
      const freq = arpNotes[stepIdx % arpNotes.length];
      const env = Math.exp(-localT * 9.5);
      return (
        (Math.sin(twoPi * freq * t) * 0.45 + Math.sin(twoPi * freq * 2 * t) * 0.2 + Math.sin(twoPi * freq * 3 * t) * 0.08) *
          env *
          0.72 +
        Math.sin(twoPi * 65.41 * t) * 0.26
      );
    }
    case 'jazz-lounge': {
      const bassLine = [87.31, 110.0, 130.81, 146.83, 116.54, 130.81, 98.0, 110.0];
      const beatDur = 0.55;
      const beatIdx = Math.floor(t / beatDur);
      const localT = t - beatIdx * beatDur;
      const f = bassLine[beatIdx % bassLine.length];
      const bass = (Math.sin(twoPi * f * t) * 0.58 + Math.sin(twoPi * f * 2 * t) * 0.18) * Math.exp(-localT * 4.5) * Math.min(1, localT / 0.012);
      const w = hashNoise(sampleIndex, 647);
      const hp = w - state.hpPrevIn + 0.85 * state.hpPrevOut;
      state.hpPrevIn = w;
      state.hpPrevOut = hp;
      const brushEnv = 0.2 + 0.45 * Math.exp(-((t * 1.818) % 1) * 6.0);
      return bass * 0.78 + hp * 0.24 * brushEnv + Math.sin(twoPi * 261.63 * t) * 0.1 + Math.sin(twoPi * 311.13 * t) * 0.08;
    }
    case 'acoustic-folk': {
      const strings = [196.0, 246.94, 293.66, 392.0, 440.0];
      const barT = t % 1.4;
      let strum = 0;
      for (let s = 0; s < strings.length; s++) {
        const delay = s * 0.045;
        if (barT >= delay) {
          const dt = barT - delay;
          strum += (Math.sin(twoPi * strings[s] * t) * 0.24 + Math.sin(twoPi * strings[s] * 2 * t) * 0.08) * Math.exp(-dt * 3.1) * Math.min(1, dt / 0.008);
        }
      }
      return strum * 0.85;
    }
    case 'deep-meditation': {
      const strikeEnv = 0.45 + 0.55 * Math.exp(-((t * 0.35) % 1) * 2.1);
      return (
        (Math.sin(twoPi * 216.0 * t) * 0.42 +
          Math.sin(twoPi * 432.0 * t) * 0.26 +
          Math.sin(twoPi * 648.0 * t + 0.3 * Math.sin(twoPi * 0.4 * t)) * 0.14 +
          Math.sin(twoPi * 108.0 * t) * 0.25) *
        strikeEnv
      );
    }
    case 'space-nebula': {
      const glide = Math.sin(twoPi * 0.09 * t) * 1.8;
      const air = hashNoise(sampleIndex, 953);
      state.lp1 = state.lp1 * 0.94 + air * 0.06;
      return (
        (Math.sin(twoPi * (164.81 + glide) * t) * 0.32 +
          Math.sin(twoPi * (246.94 - glide * 0.6) * t) * 0.26 +
          Math.sin(twoPi * (329.63 + Math.sin(twoPi * 0.17 * t) * 2.2) * t) * 0.18 +
          state.lp1 * 0.65) *
        (0.65 + 0.35 * Math.sin(twoPi * 0.22 * t))
      );
    }
    case 'cyber-server': {
      const w = hashNoise(sampleIndex, 991);
      state.lp1 = state.lp1 * 0.91 + w * 0.09;
      const blipCycle = (t * 0.8) % 1;
      const blip = blipCycle < 0.045 ? Math.sin(twoPi * 1760 * t) * Math.exp(-blipCycle * 80) * 0.16 : 0;
      return Math.sin(twoPi * 150.0 * t) * 0.2 + Math.sin(twoPi * 225.0 * t) * 0.14 + Math.sin(twoPi * 300.0 * t) * 0.08 + state.lp1 * 1.15 + blip;
    }
    case 'tape-bloom': {
      const wow = Math.sin(twoPi * 0.65 * t) * 1.35 + Math.sin(twoPi * 1.7 * t) * 0.35;
      const w = hashNoise(sampleIndex, 271);
      state.lp1 = state.lp1 * 0.93 + w * 0.07;
      return (
        (Math.sin(twoPi * (174.61 + wow) * t) * 0.34 +
          Math.sin(twoPi * (220.0 + wow * 1.2) * t) * 0.28 +
          Math.sin(twoPi * (261.63 + wow * 1.4) * t) * 0.22) *
          0.8 +
        state.lp1 * 0.75
      );
    }
  }
}

export function mixBackgroundSoundIntoWav(
  wavBase64: string,
  sound: BackgroundSoundId,
  volumePercent = 18
): string {
  if (!wavBase64 || sound === 'none') return wavBase64;
  const srcBuf = Buffer.from(wavBase64, 'base64');
  if (srcBuf.length < 44 || srcBuf.toString('ascii', 0, 4) !== 'RIFF') return wavBase64;

  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= srcBuf.length) {
    const chunkId = srcBuf.toString('ascii', offset, offset + 4);
    const chunkSize = srcBuf.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ' && offset + 24 <= srcBuf.length) {
      numChannels = srcBuf.readUInt16LE(offset + 10) || 1;
      sampleRate = srcBuf.readUInt32LE(offset + 12) || 24000;
      bitsPerSample = srcBuf.readUInt16LE(offset + 22) || 16;
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, srcBuf.length - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || bitsPerSample !== 16 || dataSize < 4) return wavBase64;

  const frames = Math.floor(Math.floor(dataSize / 2) / numChannels);
  const clampedVol = Math.min(45, Math.max(5, Number(volumePercent) || 18)) / 100;
  const bedGain = clampedVol * BED_GAIN_MULTIPLIER[sound];
  const fadeInFrames = Math.min(Math.floor(sampleRate * 0.35), Math.floor(frames / 3));
  const fadeOutFrames = Math.min(Math.floor(sampleRate * 0.6), Math.floor(frames / 3));

  const outBuf = Buffer.from(srcBuf);
  const filterState = createAmbientFilterState();

  for (let i = 0; i < frames; i++) {
    let env = 1;
    if (i < fadeInFrames && fadeInFrames > 0) env = i / fadeInFrames;
    else if (i > frames - fadeOutFrames && fadeOutFrames > 0) env = Math.max(0, (frames - i) / fadeOutFrames);

    const scaledAmbient = computeAmbientSample(sound, i, sampleRate, filterState) * bedGain * env;
    for (let ch = 0; ch < numChannels; ch++) {
      const bytePos = dataOffset + (i * numChannels + ch) * 2;
      const combined = outBuf.readInt16LE(bytePos) / 32768 + scaledAmbient;
      const limited = Math.abs(combined) > 0.85 ? Math.tanh(combined) : combined;
      outBuf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(limited * 32767))), bytePos);
    }
  }

  return outBuf.toString('base64');
}

export const WEILNET_VOICE_MAP: Record<string, Record<string, string>> = {
  'en-US': {
    Kore: 'en_female_emotional',
    Zephyr: 'en_us_002',
    Puck: 'en_male_cody',
    Charon: 'en_male_narration',
    Fenrir: 'en_us_010',
    Elena: 'en_female_emotional',
  },
  'en-GB': {
    Kore: 'en_uk_001',
    Zephyr: 'en_uk_001',
    Puck: 'en_uk_003',
    Charon: 'en_uk_003',
    Fenrir: 'en_uk_003',
    Elena: 'en_uk_001',
  },
  'es-ES': { Kore: 'es_002', Zephyr: 'es_002', Puck: 'es_mx_002', Charon: 'es_mx_002', Fenrir: 'es_mx_002', Elena: 'es_002' },
  'fr-FR': { Kore: 'fr_001', Zephyr: 'fr_001', Puck: 'fr_002', Charon: 'fr_002', Fenrir: 'fr_002', Elena: 'fr_001' },
  'de-DE': { Kore: 'de_001', Zephyr: 'de_001', Puck: 'de_002', Charon: 'de_002', Fenrir: 'de_002', Elena: 'de_001' },
  'ja-JP': { Kore: 'jp_001', Zephyr: 'jp_003', Puck: 'jp_006', Charon: 'jp_006', Fenrir: 'jp_005', Elena: 'jp_001' },
  'ko-KR': { Kore: 'kr_002', Zephyr: 'kr_003', Puck: 'kr_004', Charon: 'kr_004', Fenrir: 'kr_004', Elena: 'kr_002' },
  'pt-BR': { Kore: 'br_003', Zephyr: 'br_001', Puck: 'br_005', Charon: 'br_005', Fenrir: 'br_005', Elena: 'br_003' },
};

export const GOOGLE_TRANSLATE_LANG: Record<string, string> = {
  'en-US': 'en',
  'en-GB': 'en',
  'es-ES': 'es',
  'fr-FR': 'fr',
  'de-DE': 'de',
  'ja-JP': 'ja',
  'ko-KR': 'ko',
  'pt-BR': 'pt',
  'it-IT': 'it',
  'hi-IN': 'hi',
  'ar-XA': 'ar',
  'tr-TR': 'tr',
  'ur-PK': 'ur',
};

export function cleanSpeechForExpressivePrimary(raw: string): string {
  return raw
    .replace(/\[0\.5s\]/gi, ', ')
    .replace(/\[1s\]/gi, '... ')
    .replace(/\[(\d+(?:\.\d+)?)s\]/gi, '... ')
    .replace(/<(?!\/?(?:breath|laugh|gasp|sigh|chuckle)\b)[^>]+>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanSpeechForServerless(raw: string): string {
  return raw
    .replace(/\[0\.5s\]/gi, ', ')
    .replace(/\[1s\]/gi, '... ')
    .replace(/\[(\d+(?:\.\d+)?)s\]/gi, '... ')
    .replace(/<laugh>/gi, 'Haha, ')
    .replace(/<chuckle>/gi, 'Heh, ')
    .replace(/<gasp>/gi, 'Oh! ')
    .replace(/<(?:breath|sigh)>/gi, '... ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\|([^|]+)\|/g, ', $1, ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitSpeechChunks(text: string, maxChars = 175, maxChunks = 40): string[] {
  const cleaned = cleanSpeechForServerless(text);
  if (!cleaned) return [];
  const sentences = cleaned.split(/(?<=[.!?。！？۔؟\n])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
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
  return chunks.slice(0, maxChunks);
}

function stripMp3MetadataTags(buf: Buffer, stripLeadingId3: boolean): Buffer {
  let start = 0;
  let end = buf.length;
  if (stripLeadingId3 && buf.length > 10 && buf.toString('ascii', 0, 3) === 'ID3') {
    const size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    if (10 + size < end) start = 10 + size;
  }
  if (end - start > 128 && buf.toString('ascii', end - 128, end - 125) === 'TAG') {
    end -= 128;
  }
  return start === 0 && end === buf.length ? buf : buf.subarray(start, end);
}

export function concatMp3Chunks(buffers: Buffer[]): Buffer {
  if (buffers.length === 1) return buffers[0];
  return Buffer.concat(buffers.map((buf, idx) => stripMp3MetadataTags(buf, idx > 0)));
}

function extractWavPcmData(wavBuf: Buffer): {
  header: Buffer;
  pcm: Buffer;
} | null {
  if (wavBuf.length < 44 || wavBuf.toString('ascii', 0, 4) !== 'RIFF') return null;
  let offset = 12;
  while (offset + 8 <= wavBuf.length) {
    const chunkId = wavBuf.toString('ascii', offset, offset + 4);
    const chunkSize = wavBuf.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      const dataStart = offset + 8;
      const dataEnd = Math.min(wavBuf.length, dataStart + chunkSize);
      return {
        header: wavBuf.subarray(0, dataStart),
        pcm: wavBuf.subarray(dataStart, dataEnd),
      };
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  return null;
}

export function concatWavBuffers(buffers: Buffer[]): Buffer | null {
  if (buffers.length === 0) return null;
  if (buffers.length === 1) return buffers[0];
  const parsed = buffers.map(extractWavPcmData);
  if (parsed.some((p) => !p)) return buffers[0];
  const parts = parsed as { header: Buffer; pcm: Buffer }[];
  const baseHeader = Buffer.from(parts[0].header);
  const combinedPcm = Buffer.concat(parts.map((p) => p.pcm));
  baseHeader.writeUInt32LE(combinedPcm.length + baseHeader.length - 8, 4);
  baseHeader.writeUInt32LE(combinedPcm.length, baseHeader.length - 4);
  return Buffer.concat([baseHeader, combinedPcm]);
}

async function fetchSingleWeilnetMp3(chunk: string, voiceId: string): Promise<Buffer | null> {
  try {
    const res = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'VocalWave-Studio/1.0',
      },
      body: JSON.stringify({ text: chunk, voice: voiceId }),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { success?: boolean; data?: string };
    if (!json?.success || !json.data) return null;
    const buf = Buffer.from(json.data, 'base64');
    return buf.length > 256 ? buf : null;
  } catch {
    return null;
  }
}

export async function synthesizeWeilnetMp3Buffer(
  text: string,
  language: string,
  voice: string
): Promise<Buffer | null> {
  const bucket = WEILNET_VOICE_MAP[language];
  if (!bucket) return null;
  const voiceId = bucket[voice] || bucket.Kore;
  if (!voiceId) return null;

  const chunks = splitSpeechChunks(text, 180, 40);
  if (chunks.length === 0) return null;

  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const part = await fetchSingleWeilnetMp3(chunk, voiceId);
    if (!part) return null;
    buffers.push(part);
  }
  return buffers.length > 0 ? concatMp3Chunks(buffers) : null;
}

async function fetchSingleTranslateMp3(chunk: string, tl: string): Promise<Buffer | null> {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(chunk)}`;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 256 ? buf : null;
  } catch {
    return null;
  }
}

export async function synthesizeGoogleTranslateMp3Buffer(
  text: string,
  language: string
): Promise<Buffer | null> {
  const tl = GOOGLE_TRANSLATE_LANG[language];
  if (!tl) return null;
  const chunks = splitSpeechChunks(text, 175, 40);
  if (chunks.length === 0) return null;

  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const part = await fetchSingleTranslateMp3(chunk, tl);
    if (!part) return null;
    buffers.push(part);
  }
  return buffers.length > 0 ? concatMp3Chunks(buffers) : null;
}

export const SOUND_OF_TEXT_VOICES: Record<string, string> = {
  'en-US': 'en-US',
  'en-GB': 'en-GB',
  'es-ES': 'es-ES',
  'fr-FR': 'fr-FR',
  'de-DE': 'de-DE',
  'ja-JP': 'ja-JP',
  'ko-KR': 'ko-KR',
  'pt-BR': 'pt-BR',
  'it-IT': 'it-IT',
  'hi-IN': 'hi-IN',
  'ar-XA': 'ar-SA',
  'tr-TR': 'tr-TR',
  'ur-PK': 'ur-PK',
};

async function fetchSingleSoundOfTextMp3(chunk: string, voiceCode: string): Promise<Buffer | null> {
  try {
    const createRes = await fetch('https://api.soundoftext.com/sounds', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'VocalWave-Studio/1.0',
      },
      body: JSON.stringify({
        engine: 'Google',
        data: { text: chunk, voice: voiceCode },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!createRes.ok) return null;
    const createJson = (await createRes.json()) as { success?: boolean; id?: string };
    if (!createJson?.success || !createJson.id) return null;

    let location: string | undefined;
    for (let attempt = 0; attempt < 16; attempt++) {
      const pollRes = await fetch(`https://api.soundoftext.com/sounds/${createJson.id}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!pollRes.ok) return null;
      const pollJson = (await pollRes.json()) as { status?: string; location?: string };
      if (pollJson.status === 'Done' && pollJson.location) {
        location = pollJson.location;
        break;
      }
      if (pollJson.status === 'Error') return null;
      await new Promise((r) => setTimeout(r, 350));
    }

    if (!location) return null;
    const audioRes = await fetch(location, { signal: AbortSignal.timeout(9000) });
    if (!audioRes.ok) return null;
    const buf = Buffer.from(await audioRes.arrayBuffer());
    return buf.length > 256 ? buf : null;
  } catch {
    return null;
  }
}

export async function synthesizeSoundOfTextMp3Buffer(
  text: string,
  language: string
): Promise<Buffer | null> {
  const voiceCode = SOUND_OF_TEXT_VOICES[language];
  if (!voiceCode) return null;
  const chunks = splitSpeechChunks(text, 175, 40);
  if (chunks.length === 0) return null;

  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const part = await fetchSingleSoundOfTextMp3(chunk, voiceCode);
    if (!part) return null;
    buffers.push(part);
  }
  return buffers.length > 0 ? concatMp3Chunks(buffers) : null;
}

export const YOUDAO_LANG_PARAMS: Record<string, string> = {
  'en-US': 'type=2',
  'en-GB': 'type=1',
  'ja-JP': 'le=jap',
  'ko-KR': 'le=ko',
  'fr-FR': 'le=fr',
  'es-ES': 'le=es',
  'de-DE': 'le=de',
  'ar-XA': 'le=ar',
};

async function fetchSingleYoudaoMp3(chunk: string, langParam: string): Promise<Buffer | null> {
  const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(chunk)}&${langParam}`;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('text/') || ct.includes('json')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 256 ? buf : null;
  } catch {
    return null;
  }
}

async function fetchSingleCyzonWav(chunk: string): Promise<Buffer | null> {
  const url = `https://tts.cyzon.us/tts?text=${encodeURIComponent(chunk)}`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'VocalWave-Studio/1.0' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('text/') || ct.includes('json')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 64 && buf.toString('ascii', 0, 4) === 'RIFF' ? buf : null;
  } catch {
    return null;
  }
}

export async function synthesizeBackupDAudioBuffer(
  text: string,
  language: string
): Promise<{ buffer: Buffer; mimeType: 'audio/mpeg' | 'audio/wav' } | null> {
  const chunks = splitSpeechChunks(text, 175, 40);
  if (chunks.length === 0) return null;

  const youdaoParam = YOUDAO_LANG_PARAMS[language];
  if (youdaoParam) {
    const mp3Buffers: Buffer[] = [];
    let failed = false;
    for (const chunk of chunks) {
      const part = await fetchSingleYoudaoMp3(chunk, youdaoParam);
      if (!part) {
        failed = true;
        break;
      }
      mp3Buffers.push(part);
    }
    if (!failed && mp3Buffers.length > 0) {
      return { buffer: concatMp3Chunks(mp3Buffers), mimeType: 'audio/mpeg' };
    }
  }

  if (language === 'en-US' || language === 'en-GB') {
    const wavBuffers: Buffer[] = [];
    for (const chunk of chunks) {
      const part = await fetchSingleCyzonWav(chunk);
      if (!part) return null;
      wavBuffers.push(part);
    }
    const merged = concatWavBuffers(wavBuffers);
    if (merged) {
      return { buffer: merged, mimeType: 'audio/wav' };
    }
  }

  return null;
}

export function getConfiguredCloudEngines() {
  return {
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
  };
}

export interface ServerlessDialogueTurn {
  speaker: 'Elena' | 'Marcus';
  line: string;
}

export async function synthesizeDialogueFallbackMp3Buffer(
  turns: ServerlessDialogueTurn[],
  language: string,
  voiceA: string,
  voiceB: string
): Promise<Buffer | null> {
  // Never read Urdu with an English voice: skip Backup A (no Urdu) & Backup D (no Urdu).
  const tryOrder: Array<'a' | 'b' | 'c' | 'd'> =
    language === 'ur-PK' ? ['b', 'c'] : ['a', 'b', 'c', 'd'];

  for (const engine of tryOrder) {
    const buffers: Buffer[] = [];
    let failed = false;
    for (const turn of turns) {
      const voice = turn.speaker === 'Marcus' ? voiceB : voiceA;
      let part: Buffer | null = null;
      if (engine === 'a') part = await synthesizeWeilnetMp3Buffer(turn.line, language, voice);
      else if (engine === 'b') part = await synthesizeGoogleTranslateMp3Buffer(turn.line, language);
      else if (engine === 'c') part = await synthesizeSoundOfTextMp3Buffer(turn.line, language);
      else if (engine === 'd') {
        const resD = await synthesizeBackupDAudioBuffer(turn.line, language);
        if (resD?.mimeType === 'audio/mpeg') part = resD.buffer;
      }
      if (!part) {
        failed = true;
        break;
      }
      buffers.push(part);
    }
    if (!failed && buffers.length > 0) {
      return concatMp3Chunks(buffers);
    }
  }
  return null;
}
