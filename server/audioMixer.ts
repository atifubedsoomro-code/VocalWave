export type BackgroundSoundType =
  | 'none'
  | 'studio-pad'
  | 'rain'
  | 'cafe'
  | 'lofi-pulse'
  | 'vinyl';

export const VALID_BACKGROUND_SOUNDS = new Set<BackgroundSoundType>([
  'none',
  'studio-pad',
  'rain',
  'cafe',
  'lofi-pulse',
  'vinyl',
]);

export function sanitizeBackgroundSound(val: unknown): BackgroundSoundType {
  if (typeof val === 'string' && VALID_BACKGROUND_SOUNDS.has(val as BackgroundSoundType)) {
    return val as BackgroundSoundType;
  }
  return 'none';
}

function deterministicNoise(index: number, seed: number): number {
  let x = (index + 1) * 374761393 + seed * 668265263;
  x = (x ^ (x >> 13)) * 1274126177;
  x = x ^ (x >> 16);
  return ((x & 0xfffffff) / 0x7ffffff) - 1;
}

/**
 * Generates an optional ambient bed and mixes it cleanly into an existing 16-bit PCM WAV buffer.
 */
export function mixBackgroundSoundIntoWav(
  wavBase64: string,
  sound: BackgroundSoundType,
  volumePercent = 18
): string {
  if (!wavBase64 || sound === 'none') {
    return wavBase64;
  }

  const srcBuf = Buffer.from(wavBase64, 'base64');
  if (srcBuf.length < 44 || srcBuf.toString('ascii', 0, 4) !== 'RIFF') {
    return wavBase64;
  }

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

  if (dataOffset < 0 || bitsPerSample !== 16 || dataSize < 4) {
    return wavBase64;
  }

  const totalSamples = Math.floor(dataSize / 2);
  const frames = Math.floor(totalSamples / numChannels);
  const clampedVol = Math.min(45, Math.max(5, Number(volumePercent) || 18)) / 100;

  // Per-bed gain calibration so ambient texture complements vocals without overpowering them
  const bedGainMap: Record<Exclude<BackgroundSoundType, 'none'>, number> = {
    'studio-pad': clampedVol * 0.42,
    rain: clampedVol * 0.36,
    cafe: clampedVol * 0.38,
    'lofi-pulse': clampedVol * 0.4,
    vinyl: clampedVol * 0.3,
  };
  const bedGain = bedGainMap[sound];

  const fadeInFrames = Math.min(Math.floor(sampleRate * 0.35), Math.floor(frames / 3));
  const fadeOutFrames = Math.min(Math.floor(sampleRate * 0.6), Math.floor(frames / 3));

  const outBuf = Buffer.from(srcBuf);

  // Stateful filter registers for smooth rain/cafe/vinyl textures
  let lp1 = 0;
  let lp2 = 0;
  let brown = 0;

  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;

    let env = 1;
    if (i < fadeInFrames && fadeInFrames > 0) {
      env = i / fadeInFrames;
    } else if (i > frames - fadeOutFrames && fadeOutFrames > 0) {
      env = Math.max(0, (frames - i) / fadeOutFrames);
    }

    let ambient = 0;

    if (sound === 'studio-pad') {
      const swell = 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.14 * t);
      const root = Math.sin(2 * Math.PI * 130.81 * t) * 0.42;
      const fifth = Math.sin(2 * Math.PI * 196.0 * t + 0.4) * 0.26;
      const ninth = Math.sin(2 * Math.PI * 293.66 * t + 1.1) * 0.18;
      const shimmer = Math.sin(2 * Math.PI * 329.63 * t + 0.2 * Math.sin(2 * Math.PI * 0.25 * t)) * 0.12;
      ambient = (root + fifth + ninth + shimmer) * swell;
    } else if (sound === 'rain') {
      const w = deterministicNoise(i, 17);
      brown = brown * 0.96 + w * 0.04;
      lp1 = lp1 * 0.86 + w * 0.14;
      const modulation = 0.8 + 0.2 * Math.sin(2 * Math.PI * 0.18 * t);
      ambient = (brown * 2.4 + lp1 * 0.55) * modulation;
    } else if (sound === 'cafe') {
      const w = deterministicNoise(i, 53);
      brown = brown * 0.975 + w * 0.025;
      lp1 = lp1 * 0.92 + brown * 0.08;
      const murmur = 0.65 + 0.35 * Math.sin(2 * Math.PI * 0.45 * t) * Math.sin(2 * Math.PI * 0.19 * t);
      const roomTone = Math.sin(2 * Math.PI * 146.83 * t) * 0.12;
      ambient = lp1 * 3.0 * murmur + roomTone;
    } else if (sound === 'lofi-pulse') {
      const beatPhase = (t * 1.1) % 1;
      const pulseEnv = Math.exp(-beatPhase * 3.2);
      const sub = Math.sin(2 * Math.PI * 98.0 * t) * 0.52 * pulseEnv;
      const chordA = Math.sin(2 * Math.PI * 246.94 * t) * 0.2;
      const chordB = Math.sin(2 * Math.PI * 293.66 * t) * 0.18;
      const w = deterministicNoise(i, 91);
      lp2 = lp2 * 0.93 + w * 0.07;
      ambient = sub + chordA + chordB + lp2 * 0.3;
    } else if (sound === 'vinyl') {
      const w = deterministicNoise(i, 131);
      lp1 = lp1 * 0.94 + w * 0.06;
      const trigger = Math.abs(deterministicNoise(i, 997));
      const crackle = trigger > 0.9987 ? deterministicNoise(i, 409) * 0.55 : 0;
      const tapeHum = Math.sin(2 * Math.PI * 110 * t) * 0.08;
      ambient = lp1 * 1.5 + crackle + tapeHum;
    }

    const scaledAmbient = ambient * bedGain * env;

    for (let ch = 0; ch < numChannels; ch++) {
      const bytePos = dataOffset + (i * numChannels + ch) * 2;
      const voiceSample = outBuf.readInt16LE(bytePos) / 32768;
      const combined = voiceSample + scaledAmbient;
      // Smooth tanh soft-limiter to prevent digital clipping
      const limited = Math.abs(combined) > 0.85 ? Math.tanh(combined) : combined;
      const pcmOut = Math.max(-32768, Math.min(32767, Math.round(limited * 32767)));
      outBuf.writeInt16LE(pcmOut, bytePos);
    }
  }

  return outBuf.toString('base64');
}
