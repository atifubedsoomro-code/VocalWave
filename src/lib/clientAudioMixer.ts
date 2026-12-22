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
