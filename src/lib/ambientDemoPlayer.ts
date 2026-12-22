import {
  BED_GAIN_MULTIPLIER,
  computeAmbientSample,
  createAmbientFilterState,
  type BackgroundSoundId,
} from '../../shared/ambientSynth';

let activeDemoAudio: HTMLAudioElement | null = null;
let activeDemoUrl: string | null = null;

export function stopBackgroundSoundDemo(): void {
  if (activeDemoAudio) {
    activeDemoAudio.pause();
    activeDemoAudio.currentTime = 0;
    activeDemoAudio = null;
  }
  if (activeDemoUrl) {
    try {
      URL.revokeObjectURL(activeDemoUrl);
    } catch {
      // ignore
    }
    activeDemoUrl = null;
  }
}

function encodeWavFromFloatSamples(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Generates and plays a 6.5-second studio preview of the selected background sound
 * with zero network wait. Automatically fades in/out smoothly.
 */
export async function playBackgroundSoundDemo(
  sound: BackgroundSoundId,
  volumePercent = 28,
  onEnded?: () => void
): Promise<boolean> {
  stopBackgroundSoundDemo();
  if (sound === 'none') {
    onEnded?.();
    return false;
  }

  const sampleRate = 24000;
  const durationSec = 6.5;
  const totalFrames = Math.floor(sampleRate * durationSec);
  const fadeInFrames = Math.floor(sampleRate * 0.4);
  const fadeOutFrames = Math.floor(sampleRate * 0.8);
  const samples = new Float32Array(totalFrames);
  const state = createAmbientFilterState();

  // Slightly boosted monitoring gain for standalone bed auditioning while honoring volume slider
  const previewGain = Math.min(1.1, Math.max(0.25, (volumePercent / 30) * BED_GAIN_MULTIPLIER[sound] * 2.2));

  for (let i = 0; i < totalFrames; i++) {
    let env = 1;
    if (i < fadeInFrames) env = i / fadeInFrames;
    else if (i > totalFrames - fadeOutFrames) env = Math.max(0, (totalFrames - i) / fadeOutFrames);

    const raw = computeAmbientSample(sound, i, sampleRate, state) * previewGain * env;
    samples[i] = Math.abs(raw) > 0.88 ? Math.tanh(raw) : raw;
  }

  const blob = encodeWavFromFloatSamples(samples, sampleRate);
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.volume = 0.92;

  activeDemoUrl = url;
  activeDemoAudio = audio;

  const cleanup = () => {
    if (activeDemoAudio === audio) {
      activeDemoAudio = null;
    }
    if (activeDemoUrl === url) {
      URL.revokeObjectURL(url);
      activeDemoUrl = null;
    }
    onEnded?.();
  };

  audio.addEventListener('ended', cleanup, { once: true });
  audio.addEventListener('error', cleanup, { once: true });

  await audio.play();
  return true;
}
