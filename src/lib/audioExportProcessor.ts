import { Mp3Encoder } from '@breezystack/lamejs';

export interface ProcessedExportOptions {
  format: 'wav' | 'mp3';
  speed?: number;
  pitch?: number;
  mp3Kbps?: number;
}

function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate || 24000;
  const frames = buffer.length;
  const blockAlign = numChannels * 2;
  const byteRate = sampleRate * blockAlign;
  const dataSize = frames * blockAlign;

  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);
  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      view.setInt16(offset, Math.round(sample * 32767), true);
      offset += 2;
    }
  }

  return new Blob([out], { type: 'audio/wav' });
}

function floatToInt16(floatData: Float32Array): Int16Array {
  const out = new Int16Array(floatData.length);
  for (let i = 0; i < floatData.length; i++) {
    const s = Math.max(-1, Math.min(1, floatData[i]));
    out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  return out;
}

function encodeAudioBufferToMp3(buffer: AudioBuffer, kbps = 128): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate || 44100;
  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);

  const left = floatToInt16(buffer.getChannelData(0));
  const right = numChannels === 2 ? floatToInt16(buffer.getChannelData(1)) : null;

  const blockSize = 1152;
  const chunks: Uint8Array[] = [];

  for (let i = 0; i < left.length; i += blockSize) {
    const leftChunk = left.subarray(i, i + blockSize);
    const mp3buf =
      right !== null
        ? encoder.encodeBuffer(leftChunk, right.subarray(i, i + blockSize))
        : encoder.encodeBuffer(leftChunk);
    if (mp3buf && mp3buf.length > 0) {
      chunks.push(new Uint8Array(mp3buf));
    }
  }

  const endBuf = encoder.flush();
  if (endBuf && endBuf.length > 0) {
    chunks.push(new Uint8Array(endBuf));
  }

  return new Blob(chunks as BlobPart[], { type: 'audio/mpeg' });
}

/**
 * Decodes audio in the browser, bakes exact playback speed and pitch shift via
 * OfflineAudioContext, and encodes either genuine 16-bit PCM WAV or genuine
 * MPEG-1 Layer 3 (MP3) frames via @breezystack/lamejs.
 */
export async function renderProcessedAudioBlob(
  sourceBlob: Blob,
  options: ProcessedExportOptions
): Promise<Blob> {
  const speed = Math.min(2.0, Math.max(0.5, Number(options.speed ?? 1.0) || 1.0));
  const pitch = Math.min(6, Math.max(-6, Number(options.pitch ?? 0) || 0));
  const needsTransform = Math.abs(speed - 1.0) > 0.01 || Math.abs(pitch) > 0.01;
  const isAlreadyMp3 = sourceBlob.type.includes('mpeg') || sourceBlob.type.includes('mp3');
  const isAlreadyWav = sourceBlob.type.includes('wav');

  // Fast pass-through when no speed/pitch transform and format already matches
  if (!needsTransform) {
    if (options.format === 'mp3' && isAlreadyMp3) return sourceBlob;
    if (options.format === 'wav' && isAlreadyWav) return sourceBlob;
  }

  if (typeof window === 'undefined') {
    return sourceBlob;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return sourceBlob;
  }

  const decodeCtx = new AudioCtx();
  try {
    const rawArr = await sourceBlob.arrayBuffer();
    const decoded = await decodeCtx.decodeAudioData(rawArr.slice(0));

    // Combined rate factor accounting for both speed and pitch detune cents
    const pitchFactor = Math.pow(2, pitch / 12);
    const effectiveRate = Math.max(0.25, speed * pitchFactor);
    const targetSampleRate = options.format === 'mp3' ? Math.max(22050, Math.min(48000, decoded.sampleRate || 24000)) : decoded.sampleRate || 24000;
    const outputFrames = Math.max(
      128,
      Math.ceil((decoded.duration / effectiveRate) * targetSampleRate)
    );
    const numChannels = Math.min(2, Math.max(1, decoded.numberOfChannels || 1));

    let rendered = decoded;
    if (needsTransform || decoded.sampleRate !== targetSampleRate) {
      const offline = new OfflineAudioContext(numChannels, outputFrames, targetSampleRate);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.playbackRate.value = speed;
      src.detune.value = pitch * 100;
      src.connect(offline.destination);
      src.start(0);
      rendered = await offline.startRendering();
    }

    if (options.format === 'mp3') {
      return encodeAudioBufferToMp3(rendered, options.mp3Kbps ?? 128);
    }
    return encodeAudioBufferToWav(rendered);
  } catch (err) {
    console.warn('Audio export processing failed, returning original blob:', err);
    return sourceBlob;
  } finally {
    await decodeCtx.close().catch(() => {});
  }
}
