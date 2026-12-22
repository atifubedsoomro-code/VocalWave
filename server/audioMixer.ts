import {
  BED_GAIN_MULTIPLIER,
  computeAmbientSample,
  createAmbientFilterState,
  sanitizeBackgroundSoundId,
  type BackgroundSoundId,
} from '../shared/ambientSynth';

export type BackgroundSoundType = BackgroundSoundId;

export function sanitizeBackgroundSound(val: unknown): BackgroundSoundType {
  return sanitizeBackgroundSoundId(val);
}

/**
 * Generates any of the 23 distinct ambient beds and mixes it cleanly into an existing 16-bit PCM WAV buffer.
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
  const bedGain = clampedVol * BED_GAIN_MULTIPLIER[sound];

  const fadeInFrames = Math.min(Math.floor(sampleRate * 0.35), Math.floor(frames / 3));
  const fadeOutFrames = Math.min(Math.floor(sampleRate * 0.6), Math.floor(frames / 3));

  const outBuf = Buffer.from(srcBuf);
  const filterState = createAmbientFilterState();

  for (let i = 0; i < frames; i++) {
    let env = 1;
    if (i < fadeInFrames && fadeInFrames > 0) {
      env = i / fadeInFrames;
    } else if (i > frames - fadeOutFrames && fadeOutFrames > 0) {
      env = Math.max(0, (frames - i) / fadeOutFrames);
    }

    const ambient = computeAmbientSample(sound, i, sampleRate, filterState);
    const scaledAmbient = ambient * bedGain * env;

    for (let ch = 0; ch < numChannels; ch++) {
      const bytePos = dataOffset + (i * numChannels + ch) * 2;
      const voiceSample = outBuf.readInt16LE(bytePos) / 32768;
      const combined = voiceSample + scaledAmbient;
      const limited = Math.abs(combined) > 0.85 ? Math.tanh(combined) : combined;
      const pcmOut = Math.max(-32768, Math.min(32767, Math.round(limited * 32767)));
      outBuf.writeInt16LE(pcmOut, bytePos);
    }
  }

  return outBuf.toString('base64');
}
