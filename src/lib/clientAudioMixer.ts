import {
  BED_GAIN_MULTIPLIER,
  computeAmbientSample,
  createAmbientFilterState,
  sanitizeBackgroundSoundId,
  type BackgroundSoundId,
} from '../../shared/ambientSynth';
import type { DeliveryStyle, EmotionTag } from '../types/briefing';

export interface VoiceMasteringOptions {
  emotion?: EmotionTag;
  deliveryStyle?: DeliveryStyle;
  hasBreathCue?: boolean;
  hasSighCue?: boolean;
  autoBreathing?: boolean;
}

function createSeededRandom(seed = 1337): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates an organic close-mic formant breath swell (pink noise shaped via
 * chest + soft-palate dual resonances) rather than raw hiss/static.
 */
function synthesizeOrganicBreath(
  sampleRate: number,
  durationSec: number,
  isSigh: boolean,
  rand: () => number
): Float32Array {
  const frames = Math.max(1, Math.floor(sampleRate * durationSec));
  const out = new Float32Array(frames);

  // Pink noise state + two gentle vocal-tract bandpass resonators (~340Hz & ~1080Hz)
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let lp1 = 0;
  let hp1 = 0;
  let bpChest = 0;
  let bpThroat = 0;

  const alphaChest = Math.min(0.45, (2 * Math.PI * (isSigh ? 290 : 340)) / sampleRate);
  const alphaThroat = Math.min(0.55, (2 * Math.PI * (isSigh ? 920 : 1080)) / sampleRate);
  const peakAmp = isSigh ? 0.024 : 0.028;

  for (let i = 0; i < frames; i++) {
    const t = i / frames;
    // Asymmetric natural breath envelope: soft attack, gentle tapered release
    const env = Math.sin(Math.PI * Math.pow(t, isSigh ? 0.55 : 0.72));

    const white = rand() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    const pink = (b0 + b1 + b2 + white * 0.08) * 0.28;

    hp1 = pink - lp1;
    lp1 += alphaChest * hp1;
    bpChest = bpChest * 0.88 + lp1 * 0.12;
    bpThroat = bpThroat * (1 - alphaThroat) + hp1 * alphaThroat;

    out[i] = (bpChest * 0.68 + bpThroat * 0.32) * env * peakAmp;
  }

  return out;
}

/**
 * Applies studio condenser EQ (high-pass cleanup, chest body warmth, nasal
 * notch removal, subtle air presence), gentle broadcast compression, safe gain
 * normalization, and optional delicate breath placement inside natural phrase gaps.
 */
export async function masterBackupVoiceBlob(
  blob: Blob,
  opts: VoiceMasteringOptions = {}
): Promise<Blob> {
  if (!blob || blob.size === 0 || typeof window === 'undefined') {
    return blob;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  if (!AudioCtx || !OfflineCtx) {
    return blob;
  }

  const ctx = new AudioCtx();
  try {
    const srcArr = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(srcArr.slice(0));
    if (decoded.length < 32 || decoded.duration < 0.08) {
      return blob;
    }

    const targetRate = 44100;
    const numChannels = Math.min(2, Math.max(1, decoded.numberOfChannels || 1));
    const targetFrames = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineCtx(numChannels, targetFrames, targetRate);

    const source = offline.createBufferSource();
    source.buffer = decoded;

    // 1. Sub-rumble & plosive cleanup
    const highpass = offline.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 75;
    highpass.Q.value = 0.707;

    // 2. Chest body warmth (replaces thin/tinny backup timbre)
    const isWarmMood =
      opts.emotion === 'calm' ||
      opts.emotion === 'whisper' ||
      opts.deliveryStyle === 'documentary' ||
      opts.deliveryStyle === 'storytelling';
    const chestBoost = offline.createBiquadFilter();
    chestBoost.type = 'peaking';
    chestBoost.frequency.value = 190;
    chestBoost.Q.value = 0.9;
    chestBoost.gain.value = isWarmMood ? 4.2 : 3.0;

    // 3. Nasal / telephone-band de-honk notch
    const deHonk = offline.createBiquadFilter();
    deHonk.type = 'peaking';
    deHonk.frequency.value = 1150;
    deHonk.Q.value = 1.4;
    deHonk.gain.value = -2.2;

    // 4. Studio condenser air & diction sheen
    const airPresence = offline.createBiquadFilter();
    airPresence.type = 'highshelf';
    airPresence.frequency.value = opts.emotion === 'whisper' || opts.emotion === 'calm' ? 3600 : 4200;
    airPresence.gain.value =
      opts.emotion === 'whisper'
        ? 1.0
        : opts.emotion === 'energetic' || opts.deliveryStyle === 'broadcast'
          ? 2.8
          : 2.0;

    // 5. Gentle broadcast compressor for intimate vocal forwardness
    const compressor = offline.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 12;
    compressor.ratio.value = 2.6;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.14;

    source.connect(highpass);
    highpass.connect(chestBoost);
    chestBoost.connect(deHonk);
    deHonk.connect(airPresence);
    airPresence.connect(compressor);
    compressor.connect(offline.destination);

    source.start(0);
    const rendered = await offline.startRendering();

    const outChannels: Float32Array[] = [];
    let peak = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const data = new Float32Array(rendered.getChannelData(ch));
      outChannels.push(data);
      for (let i = 0; i < data.length; i++) {
        const abs = Math.abs(data[i]);
        if (abs > peak) peak = abs;
      }
    }

    // Safe level normalization so quiet backup engines match studio volume
    if (peak > 0.01 && peak < 0.72) {
      const makeupGain = Math.min(1.65, 0.88 / peak);
      for (let ch = 0; ch < numChannels; ch++) {
        const data = outChannels[ch];
        for (let i = 0; i < data.length; i++) {
          const val = data[i] * makeupGain;
          data[i] = Math.abs(val) > 0.88 ? Math.tanh(val) : val;
        }
      }
    }

    // Optional organic breath placement in natural phrase silence gaps
    const shouldAddBreaths = Boolean(opts.autoBreathing || opts.hasBreathCue || opts.hasSighCue);
    if (shouldAddBreaths && rendered.duration > 1.2) {
      const primaryCh = outChannels[0];
      const windowFrames = Math.floor(targetRate * 0.02); // 20ms windows
      const minGapFrames = Math.floor(targetRate * 0.32); // >= 320ms true pause
      const minSpacingFrames = Math.floor(targetRate * 3.8); // max once per ~3.8s
      const guardFrames = Math.floor(targetRate * 0.25);
      const rand = createSeededRandom(rendered.length);

      let gapStart = -1;
      let lastBreathAt = -minSpacingFrames;
      let breathsAdded = 0;

      for (let pos = guardFrames; pos < rendered.length - guardFrames; pos += windowFrames) {
        let sq = 0;
        const end = Math.min(rendered.length, pos + windowFrames);
        for (let i = pos; i < end; i++) {
          sq += primaryCh[i] * primaryCh[i];
        }
        const rms = Math.sqrt(sq / Math.max(1, end - pos));

        if (rms < 0.008) {
          if (gapStart < 0) gapStart = pos;
        } else {
          if (gapStart >= 0) {
            const gapLen = pos - gapStart;
            if (
              gapLen >= minGapFrames &&
              pos - lastBreathAt >= minSpacingFrames &&
              breathsAdded < 4
            ) {
              const isSigh = Boolean(opts.hasSighCue && breathsAdded === 0);
              const breathDur = Math.min(isSigh ? 0.34 : 0.23, (gapLen / targetRate) * 0.72);
              const breathSamples = synthesizeOrganicBreath(targetRate, breathDur, isSigh, rand);
              const insertOffset = Math.max(
                0,
                gapStart + Math.floor((gapLen - breathSamples.length) * 0.55)
              );

              for (let b = 0; b < breathSamples.length; b++) {
                const targetIdx = insertOffset + b;
                if (targetIdx >= rendered.length) break;
                for (let ch = 0; ch < numChannels; ch++) {
                  outChannels[ch][targetIdx] += breathSamples[b];
                }
              }

              lastBreathAt = insertOffset;
              breathsAdded += 1;
            }
            gapStart = -1;
          }
        }
      }
    }

    return encodeInterleavedPcmWav(outChannels, rendered.length, targetRate);
  } catch {
    return blob;
  } finally {
    await ctx.close().catch(() => {});
  }
}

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
