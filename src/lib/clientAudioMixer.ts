import {
  BED_GAIN_MULTIPLIER,
  computeAmbientSample,
  createAmbientFilterState,
  sanitizeBackgroundSoundId,
  type BackgroundSoundId,
} from '../../shared/ambientSynth';

function encodeInterleavedPcmWav(
  channels: Float32Array[],
  frames: number,
  sampleRate: number
): Blob {
  const numChannels = channels.length;
  const byteRate = sampleRate * numChannels * 2;
  const blockAlign = numChannels * 2;
  const dataByteLength = frames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let writeOffset = 44;
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      view.setInt16(writeOffset, Math.round(sample * 32767), true);
      writeOffset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Decodes an MP3/WAV Blob in the browser via Web Audio API and mixes any of the
 * 23 studio ambient soundscapes directly into a clean 16-bit PCM WAV Blob.
 * Used automatically whenever a serverless backup endpoint omits server-side mixing.
 */
export async function mixBackgroundSoundIntoClientBlob(
  blob: Blob,
  soundInput: unknown,
  volumePercent = 18
): Promise<Blob> {
  const sound = sanitizeBackgroundSoundId(soundInput);
  if (!blob || blob.size === 0 || sound === 'none' || typeof window === 'undefined') {
    return blob;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return blob;
  }

  const ctx = new AudioCtx();
  try {
    const srcBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(srcBuffer.slice(0));
    const sampleRate = decoded.sampleRate || 24000;
    const frames = decoded.length;
    if (frames < 8) {
      return blob;
    }

    const numChannels = Math.min(2, Math.max(1, decoded.numberOfChannels || 1));
    const outputChannels: Float32Array[] = [];
    for (let ch = 0; ch < numChannels; ch++) {
      outputChannels.push(new Float32Array(decoded.getChannelData(ch)));
    }

    const clampedVol = Math.min(45, Math.max(5, Number(volumePercent) || 18)) / 100;
    const bedGain = clampedVol * BED_GAIN_MULTIPLIER[sound as Exclude<BackgroundSoundId, 'none'>];
    const fadeInFrames = Math.min(Math.floor(sampleRate * 0.35), Math.floor(frames / 3));
    const fadeOutFrames = Math.min(Math.floor(sampleRate * 0.6), Math.floor(frames / 3));
    const filterState = createAmbientFilterState();

    for (let i = 0; i < frames; i++) {
      let env = 1;
      if (i < fadeInFrames && fadeInFrames > 0) {
        env = i / fadeInFrames;
      } else if (i > frames - fadeOutFrames && fadeOutFrames > 0) {
        env = Math.max(0, (frames - i) / fadeOutFrames);
      }

      const ambient = computeAmbientSample(
        sound as Exclude<BackgroundSoundId, 'none'>,
        i,
        sampleRate,
        filterState
      );
      const scaledAmbient = ambient * bedGain * env;

      for (let ch = 0; ch < numChannels; ch++) {
        const combined = outputChannels[ch][i] + scaledAmbient;
        outputChannels[ch][i] = Math.abs(combined) > 0.85 ? Math.tanh(combined) : combined;
      }
    }

    return encodeInterleavedPcmWav(outputChannels, frames, sampleRate);
  } catch {
    return blob;
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function resampleAudioBuffer(
  source: AudioBuffer,
  targetSampleRate: number,
  targetChannels: number
): Promise<AudioBuffer> {
  if (source.sampleRate === targetSampleRate && source.numberOfChannels === targetChannels) {
    return source;
  }
  const targetFrames = Math.max(1, Math.ceil(source.duration * targetSampleRate));
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!OfflineCtx) {
    return source;
  }
  const offline = new OfflineCtx(targetChannels, targetFrames, targetSampleRate);
  const srcNode = offline.createBufferSource();
  srcNode.buffer = source;
  srcNode.connect(offline.destination);
  srcNode.start(0);
  return offline.startRendering();
}

/**
 * Decodes multiple audio blobs in order, resamples to a shared sample rate,
 * inserts an optional silence gap between parts (e.g. podcast turns), and
 * outputs a single 16-bit PCM WAV Blob.
 */
export async function concatAudioBlobsToWav(blobs: Blob[], gapSec = 0): Promise<Blob> {
  if (blobs.length === 0) {
    throw new Error('No audio parts to join.');
  }
  if (blobs.length === 1 && gapSec <= 0) {
    return blobs[0];
  }
  if (typeof window === 'undefined') {
    throw new Error('Browser audio decoder unavailable.');
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API unavailable in this browser.');
  }

  const ctx = new AudioCtx();
  try {
    const decodedList: AudioBuffer[] = [];
    for (const blob of blobs) {
      if (!blob || blob.size === 0) {
        throw new Error('An audio part was empty.');
      }
      const arr = await blob.arrayBuffer();
      const buf = await ctx.decodeAudioData(arr.slice(0));
      if (buf.length < 4) {
        throw new Error('An audio part could not be decoded.');
      }
      decodedList.push(buf);
    }

    const targetRate = decodedList[0].sampleRate || 24000;
    const targetChannels = Math.min(
      2,
      Math.max(1, ...decodedList.map((b) => b.numberOfChannels || 1))
    );
    const gapFrames = Math.max(0, Math.floor(targetRate * gapSec));

    const resampled: AudioBuffer[] = [];
    let totalFrames = 0;
    for (let i = 0; i < decodedList.length; i++) {
      const buf = await resampleAudioBuffer(decodedList[i], targetRate, targetChannels);
      resampled.push(buf);
      totalFrames += buf.length;
      if (i < decodedList.length - 1) totalFrames += gapFrames;
    }

    const channels: Float32Array[] = [];
    for (let ch = 0; ch < targetChannels; ch++) {
      channels.push(new Float32Array(totalFrames));
    }

    let offset = 0;
    for (let i = 0; i < resampled.length; i++) {
      const buf = resampled[i];
      for (let ch = 0; ch < targetChannels; ch++) {
        const srcData = buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1));
        channels[ch].set(srcData, offset);
      }
      offset += buf.length;
      if (i < resampled.length - 1) offset += gapFrames;
    }

    return encodeInterleavedPcmWav(channels, totalFrames, targetRate);
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Decodes the generated voice track and a user-uploaded MP3/WAV file entirely
 * in the browser, loops the background music to match the full voice length,
 * applies smooth fade-in/fade-out and soft limiting, and returns a WAV Blob.
 */
export async function mixCustomAudioIntoClientBlob(
  voiceBlob: Blob,
  bgBlob: Blob,
  volumePercent = 18
): Promise<Blob> {
  if (!voiceBlob || voiceBlob.size === 0 || !bgBlob || bgBlob.size === 0) {
    return voiceBlob;
  }
  if (typeof window === 'undefined') {
    return voiceBlob;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return voiceBlob;
  }

  const ctx = new AudioCtx();
  try {
    const [voiceArr, bgArr] = await Promise.all([voiceBlob.arrayBuffer(), bgBlob.arrayBuffer()]);
    const [voiceDecoded, bgDecoded] = await Promise.all([
      ctx.decodeAudioData(voiceArr.slice(0)),
      ctx.decodeAudioData(bgArr.slice(0)),
    ]);

    const sampleRate = voiceDecoded.sampleRate || 24000;
    const frames = voiceDecoded.length;
    if (frames < 8 || bgDecoded.length < 8) {
      return voiceBlob;
    }

    const numChannels = Math.min(2, Math.max(1, voiceDecoded.numberOfChannels || 1));
    const resampledBg = await resampleAudioBuffer(bgDecoded, sampleRate, numChannels);
    const bgFrames = resampledBg.length;
    if (bgFrames < 8) {
      return voiceBlob;
    }

    const outputChannels: Float32Array[] = [];
    const bgChannels: Float32Array[] = [];
    for (let ch = 0; ch < numChannels; ch++) {
      outputChannels.push(new Float32Array(voiceDecoded.getChannelData(ch)));
      bgChannels.push(resampledBg.getChannelData(Math.min(ch, resampledBg.numberOfChannels - 1)));
    }

    const gain = Math.min(45, Math.max(5, Number(volumePercent) || 18)) / 100;
    const fadeInFrames = Math.min(Math.floor(sampleRate * 0.35), Math.floor(frames / 3));
    const fadeOutFrames = Math.min(Math.floor(sampleRate * 0.6), Math.floor(frames / 3));

    for (let i = 0; i < frames; i++) {
      let env = 1;
      if (i < fadeInFrames && fadeInFrames > 0) {
        env = i / fadeInFrames;
      } else if (i > frames - fadeOutFrames && fadeOutFrames > 0) {
        env = Math.max(0, (frames - i) / fadeOutFrames);
      }

      const bgIdx = i % bgFrames;
      for (let ch = 0; ch < numChannels; ch++) {
        const combined = outputChannels[ch][i] + bgChannels[ch][bgIdx] * gain * env;
        outputChannels[ch][i] = Math.abs(combined) > 0.85 ? Math.tanh(combined) : combined;
      }
    }

    return encodeInterleavedPcmWav(outputChannels, frames, sampleRate);
  } finally {
    await ctx.close().catch(() => {});
  }
}
