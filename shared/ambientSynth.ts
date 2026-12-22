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

export const BACKGROUND_SOUND_IDS: readonly BackgroundSoundId[] = [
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
] as const;

export const VALID_BACKGROUND_SOUND_SET = new Set<string>(BACKGROUND_SOUND_IDS);

export function sanitizeBackgroundSoundId(val: unknown): BackgroundSoundId {
  if (typeof val === 'string' && VALID_BACKGROUND_SOUND_SET.has(val)) {
    return val as BackgroundSoundId;
  }
  return 'none';
}

export interface AmbientFilterState {
  lp1: number;
  lp2: number;
  brown: number;
  hpPrevIn: number;
  hpPrevOut: number;
  resonatorA: number;
  resonatorB: number;
}

export function createAmbientFilterState(): AmbientFilterState {
  return {
    lp1: 0,
    lp2: 0,
    brown: 0,
    hpPrevIn: 0,
    hpPrevOut: 0,
    resonatorA: 0,
    resonatorB: 0,
  };
}

function hashNoise(index: number, seed: number): number {
  let x = (index + 1) * 374761393 + seed * 668265263;
  x = (x ^ (x >> 13)) * 1274126177;
  x = x ^ (x >> 16);
  return ((x & 0xfffffff) / 0x7ffffff) - 1;
}

export const BED_GAIN_MULTIPLIER: Record<Exclude<BackgroundSoundId, 'none'>, number> = {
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

/**
 * Computes one deterministic sample [-1..1] for any of the 23 distinct ambient sound beds.
 * Shared across Node WAV mixing and browser 6.5s demo synthesis for exact acoustic parity.
 */
export function computeAmbientSample(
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
      const root = Math.sin(twoPi * 130.81 * t) * 0.42;
      const fifth = Math.sin(twoPi * 196.0 * t + 0.4) * 0.26;
      const ninth = Math.sin(twoPi * 293.66 * t + 1.1) * 0.18;
      const shimmer =
        Math.sin(twoPi * 329.63 * t + 0.2 * Math.sin(twoPi * 0.25 * t)) * 0.12;
      return (root + fifth + ninth + shimmer) * swell;
    }

    case 'rain': {
      const w = hashNoise(sampleIndex, 17);
      state.brown = state.brown * 0.96 + w * 0.04;
      state.lp1 = state.lp1 * 0.86 + w * 0.14;
      const modulation = 0.8 + 0.2 * Math.sin(twoPi * 0.18 * t);
      return (state.brown * 2.4 + state.lp1 * 0.55) * modulation;
    }

    case 'cafe': {
      const w = hashNoise(sampleIndex, 53);
      state.brown = state.brown * 0.975 + w * 0.025;
      state.lp1 = state.lp1 * 0.92 + state.brown * 0.08;
      const murmur =
        0.65 + 0.35 * Math.sin(twoPi * 0.45 * t) * Math.sin(twoPi * 0.19 * t);
      const roomTone = Math.sin(twoPi * 146.83 * t) * 0.12;
      return state.lp1 * 3.0 * murmur + roomTone;
    }

    case 'lofi-pulse': {
      const beatPhase = (t * 1.1) % 1;
      const pulseEnv = Math.exp(-beatPhase * 3.2);
      const sub = Math.sin(twoPi * 98.0 * t) * 0.52 * pulseEnv;
      const chordA = Math.sin(twoPi * 246.94 * t) * 0.2;
      const chordB = Math.sin(twoPi * 293.66 * t) * 0.18;
      const w = hashNoise(sampleIndex, 91);
      state.lp2 = state.lp2 * 0.93 + w * 0.07;
      return sub + chordA + chordB + state.lp2 * 0.3;
    }

    case 'vinyl': {
      const w = hashNoise(sampleIndex, 131);
      state.lp1 = state.lp1 * 0.94 + w * 0.06;
      const trigger = Math.abs(hashNoise(sampleIndex, 997));
      const crackle = trigger > 0.9987 ? hashNoise(sampleIndex, 409) * 0.55 : 0;
      const tapeHum = Math.sin(twoPi * 110 * t) * 0.08;
      return state.lp1 * 1.5 + crackle + tapeHum;
    }

    case 'ocean-waves': {
      const w = hashNoise(sampleIndex, 211);
      state.brown = state.brown * 0.97 + w * 0.03;
      state.lp1 = state.lp1 * 0.88 + w * 0.12;
      // Slow 0.16Hz surf crash envelope with brighter crest
      const surfPhase = 0.5 - 0.5 * Math.cos(twoPi * 0.16 * t);
      const crest = Math.pow(surfPhase, 2.2);
      const deepSurf = state.brown * (1.4 + 2.4 * surfPhase);
      const foam = state.lp1 * 0.9 * crest;
      return deepSurf + foam;
    }

    case 'thunderstorm': {
      const w = hashNoise(sampleIndex, 307);
      state.brown = state.brown * 0.968 + w * 0.032;
      state.lp1 = state.lp1 * 0.8 + w * 0.2;
      // Rolling sub-thunder rumble bursts every ~3.2s
      const stormCycle = (t * 0.31) % 1;
      const rumbleBurst =
        stormCycle < 0.45 ? Math.sin((stormCycle / 0.45) * Math.PI) : 0;
      const thunder =
        (Math.sin(twoPi * 48 * t + Math.sin(twoPi * 7.2 * t) * 1.4) * 0.45 +
          Math.sin(twoPi * 63 * t) * 0.35 +
          state.brown * 1.8) *
        rumbleBurst;
      const heavyRain = state.lp1 * 0.72 + state.brown * 1.4;
      return heavyRain * 0.7 + thunder * 0.85;
    }

    case 'fireplace': {
      const w = hashNoise(sampleIndex, 419);
      state.brown = state.brown * 0.972 + w * 0.028;
      // Warm roaring low flame
      const flameMod = 0.65 + 0.35 * Math.sin(twoPi * 0.62 * t) * Math.cos(twoPi * 0.29 * t);
      const hp = w - state.hpPrevIn + 0.88 * state.hpPrevOut;
      state.hpPrevIn = w;
      state.hpPrevOut = hp;
      const popGate = Math.abs(hashNoise(sampleIndex, 773)) > 0.9965 ? 1 : 0;
      const pop = popGate * hashNoise(sampleIndex, 881) * 0.95;
      const snapGate = Math.abs(hashNoise(Math.floor(sampleIndex / 3), 521)) > 0.998 ? 1 : 0;
      const snap = snapGate * hp * 0.65;
      return state.brown * 2.5 * flameMod + pop + snap;
    }

    case 'forest-breeze': {
      const w = hashNoise(sampleIndex, 503);
      state.lp1 = state.lp1 * 0.92 + w * 0.08;
      const lpFast = state.lp2 * 0.7 + w * 0.3;
      state.lp2 = lpFast;
      const rustle = (lpFast - state.lp1) * (1.2 + 0.9 * Math.sin(twoPi * 0.24 * t));
      // Subtle woodland bird chirp harmonic every ~2.6s
      const birdCycle = (t * 0.38) % 1;
      let bird = 0;
      if (birdCycle > 0.15 && birdCycle < 0.27) {
        const bp = (birdCycle - 0.15) / 0.12;
        const chirpFreq = 1850 + Math.sin(bp * Math.PI * 3) * 420;
        bird = Math.sin(twoPi * chirpFreq * t) * Math.sin(bp * Math.PI) * 0.14;
      }
      return rustle * 1.4 + state.lp1 * 0.8 + bird;
    }

    case 'night-crickets': {
      const w = hashNoise(sampleIndex, 613);
      state.brown = state.brown * 0.98 + w * 0.02;
      // Pulsed twin-tone nocturnal cricket chorus
      const pulse = Math.max(0, Math.sin(twoPi * 16 * t)) * (Math.sin(twoPi * 1.3 * t) > -0.15 ? 1 : 0.15);
      const cricketA = Math.sin(twoPi * 3680 * t) * 0.14 * pulse;
      const pulseB = Math.max(0, Math.sin(twoPi * 13 * t + 1.1)) * (Math.cos(twoPi * 0.9 * t) > -0.1 ? 1 : 0.1);
      const cricketB = Math.sin(twoPi * 4120 * t) * 0.11 * pulseB;
      return state.brown * 1.6 + cricketA + cricketB;
    }

    case 'city-traffic': {
      const w = hashNoise(sampleIndex, 709);
      state.brown = state.brown * 0.978 + w * 0.022;
      const rumble = Math.sin(twoPi * 82 * t) * 0.14 + Math.sin(twoPi * 124 * t) * 0.1;
      // Slow passing vehicle swell every ~3s
      const passPhase = (t * 0.34) % 1;
      const whoosh = Math.pow(Math.sin(passPhase * Math.PI), 3) * 0.65;
      state.lp1 = state.lp1 * 0.89 + w * 0.11;
      return state.brown * 2.2 + rumble + state.lp1 * whoosh;
    }

    case 'subway-hum': {
      const railBeat = (t * 2.4) % 1;
      const clack =
        (railBeat < 0.06 ? Math.exp(-railBeat * 65) : 0) +
        (railBeat > 0.18 && railBeat < 0.24 ? Math.exp(-(railBeat - 0.18) * 65) * 0.7 : 0);
      const w = hashNoise(sampleIndex, 823);
      state.brown = state.brown * 0.96 + w * 0.04;
      const tunnelDrone =
        Math.sin(twoPi * 58 * t) * 0.38 +
        Math.sin(twoPi * 87 * t) * 0.24 +
        Math.sin(twoPi * 116 * t) * 0.12;
      return tunnelDrone * 0.65 + state.brown * 1.6 + clack * w * 0.45;
    }

    case 'office-focus': {
      const w = hashNoise(sampleIndex, 911);
      state.brown = state.brown * 0.975 + w * 0.025;
      const hvac = state.brown * 1.8 + Math.sin(twoPi * 120 * t) * 0.06;
      // Occasional soft mechanical keystroke cluster
      const typingWindow = Math.sin(twoPi * 0.55 * t) > 0.15 ? 1 : 0;
      const keyPhase = (t * 7.5) % 1;
      const keyClick =
        typingWindow && keyPhase < 0.035
          ? Math.exp(-keyPhase * 120) * hashNoise(sampleIndex, 31) * 0.38
          : 0;
      return hvac + keyClick;
    }

    case 'cinematic-drone': {
      const lfo = 0.75 + 0.25 * Math.sin(twoPi * 0.12 * t);
      const d1 = Math.sin(twoPi * 73.42 * t) * 0.46;
      const a1 = Math.sin(twoPi * 110.0 * t + 0.3) * 0.3;
      const d2 = Math.sin(twoPi * 146.83 * t + Math.sin(twoPi * 0.2 * t) * 0.6) * 0.22;
      const grit = Math.sin(twoPi * 220.0 * t) * 0.1 * Math.sin(twoPi * 0.35 * t);
      return (d1 + a1 + d2 + grit) * lfo;
    }

    case 'tension-tick': {
      // Crisp 120 BPM muffled timepiece tick + brooding minor-second underscore
      const tickPhase = (t * 2.0) % 1;
      const tickEnv = Math.exp(-tickPhase * 85);
      const isStrong = Math.floor(t * 2.0) % 2 === 0;
      const tickTone =
        Math.sin(twoPi * (isStrong ? 1420 : 1140) * t) * tickEnv * (isStrong ? 0.48 : 0.34);
      const bed =
        Math.sin(twoPi * 92.5 * t) * 0.24 +
        Math.sin(twoPi * 98.0 * t) * 0.16;
      return tickTone + bed * 0.7;
    }

    case 'ambient-piano': {
      // Arpeggiated A-minor felt piano notes (A3, C4, E4, B4, G4, E4)
      const notes = [220.0, 261.63, 329.63, 493.88, 392.0, 329.63];
      const stepDur = 0.75;
      const stepIdx = Math.floor(t / stepDur);
      const localT = t - stepIdx * stepDur;
      const freq = notes[stepIdx % notes.length];
      const env = Math.exp(-localT * 2.9) * Math.min(1, localT / 0.015);
      const prevFreq = notes[(stepIdx + notes.length - 1) % notes.length];
      const prevTail = Math.exp(-(localT + stepDur) * 2.4) * 0.35;
      const feltTone =
        (Math.sin(twoPi * freq * t) * 0.55 + Math.sin(twoPi * freq * 2 * t) * 0.14) * env +
        Math.sin(twoPi * prevFreq * t) * prevTail * 0.45;
      const warmBed = Math.sin(twoPi * 110.0 * t) * 0.18;
      return feltTone * 0.8 + warmBed;
    }

    case 'synthwave-arpeggio': {
      const arpNotes = [130.81, 164.81, 196.0, 246.94, 196.0, 164.81, 261.63, 196.0];
      const stepDur = 0.18;
      const stepIdx = Math.floor(t / stepDur);
      const localT = t - stepIdx * stepDur;
      const freq = arpNotes[stepIdx % arpNotes.length];
      const env = Math.exp(-localT * 9.5);
      // Warm analog triangle-ish harmonic blend
      const voice =
        (Math.sin(twoPi * freq * t) * 0.45 +
          Math.sin(twoPi * freq * 2 * t) * 0.2 +
          Math.sin(twoPi * freq * 3 * t) * 0.08) *
        env;
      const bass = Math.sin(twoPi * 65.41 * t) * 0.26;
      return voice * 0.72 + bass;
    }

    case 'jazz-lounge': {
      // Warm walking upright bass (F2 -> A2 -> C3 -> D3) + soft brushed ride shimmer
      const bassLine = [87.31, 110.0, 130.81, 146.83, 116.54, 130.81, 98.0, 110.0];
      const beatDur = 0.55;
      const beatIdx = Math.floor(t / beatDur);
      const localT = t - beatIdx * beatDur;
      const f = bassLine[beatIdx % bassLine.length];
      const bassEnv = Math.exp(-localT * 4.5) * Math.min(1, localT / 0.012);
      const bass =
        (Math.sin(twoPi * f * t) * 0.58 + Math.sin(twoPi * f * 2 * t) * 0.18) * bassEnv;
      // Soft brushed snare/ride texture on offbeats
      const w = hashNoise(sampleIndex, 647);
      const hp = w - state.hpPrevIn + 0.85 * state.hpPrevOut;
      state.hpPrevIn = w;
      state.hpPrevOut = hp;
      const brushEnv = 0.2 + 0.45 * Math.exp(-((t * 1.818) % 1) * 6.0);
      const chord = Math.sin(twoPi * 261.63 * t) * 0.1 + Math.sin(twoPi * 311.13 * t) * 0.08;
      return bass * 0.78 + hp * 0.24 * brushEnv + chord;
    }

    case 'acoustic-folk': {
      // Warm strummed G-add9 chord arpeggio pattern every 1.4s
      const strings = [196.0, 246.94, 293.66, 392.0, 440.0];
      const barDur = 1.4;
      const barT = t % barDur;
      let strum = 0;
      for (let s = 0; s < strings.length; s++) {
        const delay = s * 0.045;
        if (barT >= delay) {
          const dt = barT - delay;
          const env = Math.exp(-dt * 3.1) * Math.min(1, dt / 0.008);
          strum +=
            (Math.sin(twoPi * strings[s] * t) * 0.24 +
              Math.sin(twoPi * strings[s] * 2 * t) * 0.08) *
            env;
        }
      }
      return strum * 0.85;
    }

    case 'deep-meditation': {
      // Resonant 432 Hz singing bowl + warm sub-octave shimmer
      const bowlCycle = (t * 0.35) % 1;
      const strikeEnv = 0.45 + 0.55 * Math.exp(-bowlCycle * 2.1);
      const f1 = Math.sin(twoPi * 216.0 * t) * 0.42;
      const f2 = Math.sin(twoPi * 432.0 * t) * 0.26;
      const f3 = Math.sin(twoPi * 648.0 * t + 0.3 * Math.sin(twoPi * 0.4 * t)) * 0.14;
      const sub = Math.sin(twoPi * 108.0 * t) * 0.25;
      return (f1 + f2 + f3 + sub) * strikeEnv;
    }

    case 'space-nebula': {
      const glide = Math.sin(twoPi * 0.09 * t) * 1.8;
      const cA = Math.sin(twoPi * (164.81 + glide) * t) * 0.32;
      const cB = Math.sin(twoPi * (246.94 - glide * 0.6) * t) * 0.26;
      const cC = Math.sin(twoPi * (329.63 + Math.sin(twoPi * 0.17 * t) * 2.2) * t) * 0.18;
      const air = hashNoise(sampleIndex, 953);
      state.lp1 = state.lp1 * 0.94 + air * 0.06;
      const shimmer = 0.65 + 0.35 * Math.sin(twoPi * 0.22 * t);
      return (cA + cB + cC + state.lp1 * 0.65) * shimmer;
    }

    case 'cyber-server': {
      const fanHarmonic =
        Math.sin(twoPi * 150.0 * t) * 0.2 +
        Math.sin(twoPi * 225.0 * t) * 0.14 +
        Math.sin(twoPi * 300.0 * t) * 0.08;
      const w = hashNoise(sampleIndex, 991);
      state.lp1 = state.lp1 * 0.91 + w * 0.09;
      // Subtle telemetry blip every ~1.25s
      const blipCycle = (t * 0.8) % 1;
      const blip =
        blipCycle < 0.045
          ? Math.sin(twoPi * 1760 * t) * Math.exp(-blipCycle * 80) * 0.16
          : 0;
      return fanHarmonic + state.lp1 * 1.15 + blip;
    }

    case 'tape-bloom': {
      // Nostalgic wow/flutter warped synth chord
      const wow = Math.sin(twoPi * 0.65 * t) * 1.35 + Math.sin(twoPi * 1.7 * t) * 0.35;
      const f1 = Math.sin(twoPi * (174.61 + wow) * t) * 0.34;
      const f2 = Math.sin(twoPi * (220.0 + wow * 1.2) * t) * 0.28;
      const f3 = Math.sin(twoPi * (261.63 + wow * 1.4) * t) * 0.22;
      const w = hashNoise(sampleIndex, 271);
      state.lp1 = state.lp1 * 0.93 + w * 0.07;
      return (f1 + f2 + f3) * 0.8 + state.lp1 * 0.75;
    }
  }
}
