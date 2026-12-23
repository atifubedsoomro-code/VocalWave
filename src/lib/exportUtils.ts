import type { BriefingTrack, CaptionBlock } from '../types/briefing';
import { renderProcessedAudioBlob } from './audioExportProcessor';
import { getTrackAudioBlob } from './offlineDb';

function safeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'vocalwave-audio'
  );
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatSrtTimestamp(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(ms / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const remMs = ms % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(remMs).padStart(3, '0')}`;
}

export function formatVttTimestamp(seconds: number): string {
  return formatSrtTimestamp(seconds).replace(',', '.');
}

/**
 * Exports a track as a genuine WAV or genuine MP3 file with speed & pitch
 * baked cleanly through Web Audio OfflineAudioContext.
 */
export async function exportTrackAudio(
  track: BriefingTrack,
  preferredExt?: 'wav' | 'mp3'
): Promise<boolean> {
  const blob = await getTrackAudioBlob(track.id);
  if (!blob) return false;
  const nativeExt: 'wav' | 'mp3' =
    blob.type.includes('mpeg') || blob.type.includes('mp3') ? 'mp3' : 'wav';
  const ext: 'wav' | 'mp3' = preferredExt || nativeExt;

  const processed = await renderProcessedAudioBlob(blob, {
    format: ext,
    speed: track.speed ?? 1.0,
    pitch: track.pitch ?? 0,
    mp3Kbps: 128,
  });

  triggerBlobDownload(processed, `${safeSlug(track.title)}.${ext}`);
  return true;
}

export function canShareAudioFiles(): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function' ||
    typeof File === 'undefined'
  ) {
    return false;
  }
  try {
    const probe = new File([new Uint8Array(1)], 'clip.mp3', { type: 'audio/mpeg' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function shareTrackAudio(
  track: BriefingTrack
): Promise<'shared' | 'cancelled' | 'unavailable' | 'error'> {
  if (!canShareAudioFiles()) return 'unavailable';
  const blob = await getTrackAudioBlob(track.id);
  if (!blob) return 'error';

  try {
    const ext: 'wav' | 'mp3' =
      blob.type.includes('mpeg') || blob.type.includes('mp3') ? 'mp3' : 'mp3';
    const processed = await renderProcessedAudioBlob(blob, {
      format: ext,
      speed: track.speed ?? 1.0,
      pitch: track.pitch ?? 0,
      mp3Kbps: 128,
    });
    const mime = processed.type || 'audio/mpeg';
    const file = new File([processed], `${safeSlug(track.title)}.${ext}`, { type: mime });
    if (!navigator.canShare({ files: [file] })) {
      return 'unavailable';
    }
    await navigator.share({
      files: [file],
      title: track.title,
    });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'error';
  }
}

function splitScriptIntoCaptionSegments(scriptText: string): string[] {
  const cleaned = scriptText
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\|([^|]+)\|/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  return cleaned
    .split(/(?<=[.!?۔؟])\s+/)
    .flatMap((sentence) => {
      const words = sentence.split(/\s+/);
      if (words.length <= 10) return [sentence];
      const chunks: string[] = [];
      for (let i = 0; i < words.length; i += 8) {
        chunks.push(words.slice(i, i + 8).join(' '));
      }
      return chunks;
    })
    .filter(Boolean);
}

export function buildCaptionBlocksFromText(
  scriptText: string,
  totalDurationSec: number
): CaptionBlock[] {
  const rawParts = splitScriptIntoCaptionSegments(scriptText);
  if (rawParts.length === 0) return [];

  const duration = Math.max(2, totalDurationSec || rawParts.length * 3);
  const totalChars = rawParts.reduce((sum, p) => sum + p.length, 0) || 1;
  let cursor = 0;

  return rawParts.map((text, idx) => {
    const slice = (text.length / totalChars) * duration;
    const startSec = Math.round(cursor * 100) / 100;
    const endSec =
      idx === rawParts.length - 1
        ? Math.round(duration * 100) / 100
        : Math.round(Math.min(duration, cursor + Math.max(0.7, slice)) * 100) / 100;
    cursor = endSec;
    return {
      id: `cap_${idx + 1}`,
      startSec,
      endSec,
      text,
    };
  });
}

interface SpeechRun {
  startSec: number;
  endSec: number;
}

/**
 * Uses Web Audio API RMS energy analysis (25ms windows) to detect true speech
 * boundaries and silence pauses (>= 180ms), aligning caption segments far more
 * tightly than character-length estimation.
 */
export async function buildWaveformSyncedCaptions(
  scriptText: string,
  audioBlob: Blob | null,
  fallbackDurationSec: number
): Promise<CaptionBlock[]> {
  const segments = splitScriptIntoCaptionSegments(scriptText);
  if (segments.length === 0) return [];
  if (!audioBlob || audioBlob.size < 256 || typeof window === 'undefined') {
    return buildCaptionBlocksFromText(scriptText, fallbackDurationSec);
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return buildCaptionBlocksFromText(scriptText, fallbackDurationSec);
  }

  const ctx = new AudioCtx();
  try {
    const arr = await audioBlob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    const sampleRate = decoded.sampleRate || 24000;
    const channelData = decoded.getChannelData(0);
    const totalDuration = decoded.duration || fallbackDurationSec || 4;

    // 25ms RMS windows
    const windowSize = Math.max(128, Math.floor(sampleRate * 0.025));
    const windowSec = windowSize / sampleRate;
    const rmsValues: number[] = [];
    let peakRms = 0;

    for (let i = 0; i < channelData.length; i += windowSize) {
      const end = Math.min(channelData.length, i + windowSize);
      let sumSq = 0;
      for (let j = i; j < end; j++) {
        const s = channelData[j];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, end - i));
      rmsValues.push(rms);
      if (rms > peakRms) peakRms = rms;
    }

    if (rmsValues.length < 4 || peakRms < 0.005) {
      return buildCaptionBlocksFromText(scriptText, totalDuration);
    }

    // Dynamic threshold anchored to peak loudness
    const silenceThreshold = Math.max(0.012, peakRms * 0.14);
    const minSilenceWindows = Math.max(4, Math.round(0.18 / windowSec));

    const runs: SpeechRun[] = [];
    let inSpeech = false;
    let runStart = 0;
    let silenceCount = 0;

    for (let w = 0; w < rmsValues.length; w++) {
      const active = rmsValues[w] >= silenceThreshold;
      if (active) {
        if (!inSpeech) {
          inSpeech = true;
          runStart = Math.max(0, w * windowSec - 0.03);
        }
        silenceCount = 0;
      } else if (inSpeech) {
        silenceCount++;
        if (silenceCount >= minSilenceWindows) {
          const runEnd = Math.min(totalDuration, (w - silenceCount + 1) * windowSec + 0.06);
          if (runEnd - runStart >= 0.25) {
            runs.push({ startSec: runStart, endSec: runEnd });
          }
          inSpeech = false;
          silenceCount = 0;
        }
      }
    }
    if (inSpeech) {
      runs.push({ startSec: runStart, endSec: totalDuration });
    }

    if (runs.length === 0) {
      return buildCaptionBlocksFromText(scriptText, totalDuration);
    }

    // Find active speech span boundaries
    const speechStart = runs[0].startSec;
    const speechEnd = runs[runs.length - 1].endSec;

    // Collect candidate pause midpoints for snapping caption boundaries
    const pauseMidpoints: number[] = [];
    for (let i = 0; i < runs.length - 1; i++) {
      pauseMidpoints.push((runs[i].endSec + runs[i + 1].startSec) / 2);
    }

    // Map cumulative character ratios onto speech-energy time span, snapping near silence valleys
    const totalChars = segments.reduce((sum, s) => sum + s.length, 0) || 1;
    const activeTotal = Math.max(
      0.5,
      runs.reduce((sum, r) => sum + (r.endSec - r.startSec), 0)
    );

    const mapActiveOffsetToTime = (targetActiveSec: number): number => {
      let acc = 0;
      for (const run of runs) {
        const len = run.endSec - run.startSec;
        if (acc + len >= targetActiveSec) {
          return run.startSec + (targetActiveSec - acc);
        }
        acc += len;
      }
      return speechEnd;
    };

    const blocks: CaptionBlock[] = [];
    let cumChars = 0;
    let prevEnd = speechStart;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      cumChars += seg.length;
      const startSec = i === 0 ? speechStart : prevEnd;
      let endSec =
        i === segments.length - 1
          ? speechEnd
          : mapActiveOffsetToTime((cumChars / totalChars) * activeTotal);

      // Snap boundary to a nearby silence valley within ±0.45s for crisp phrase cuts
      if (i < segments.length - 1) {
        let bestMid = endSec;
        let bestDist = 0.45;
        for (const mid of pauseMidpoints) {
          const dist = Math.abs(mid - endSec);
          if (dist < bestDist && mid > startSec + 0.45) {
            bestDist = dist;
            bestMid = mid;
          }
        }
        endSec = bestMid;
      }

      const cleanStart = Math.round(startSec * 100) / 100;
      const cleanEnd = Math.round(Math.max(cleanStart + 0.4, Math.min(totalDuration, endSec)) * 100) / 100;
      prevEnd = cleanEnd;

      blocks.push({
        id: `cap_${i + 1}`,
        startSec: cleanStart,
        endSec: cleanEnd,
        text: seg,
      });
    }

    return blocks;
  } catch {
    return buildCaptionBlocksFromText(scriptText, fallbackDurationSec);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function exportCaptionsSrt(blocks: CaptionBlock[], title = 'captions'): void {
  const content = blocks
    .map(
      (b, idx) =>
        `${idx + 1}\n${formatSrtTimestamp(b.startSec)} --> ${formatSrtTimestamp(b.endSec)}\n${b.text}`
    )
    .join('\n\n');
  const blob = new Blob([content], { type: 'application/x-subrip;charset=utf-8' });
  triggerBlobDownload(blob, `${safeSlug(title)}.srt`);
}

export function exportCaptionsVtt(blocks: CaptionBlock[], title = 'captions'): void {
  const body = blocks
    .map(
      (b) => `${formatVttTimestamp(b.startSec)} --> ${formatVttTimestamp(b.endSec)}\n${b.text}`
    )
    .join('\n\n');
  const blob = new Blob([`WEBVTT\n\n${body}\n`], { type: 'text/vtt;charset=utf-8' });
  triggerBlobDownload(blob, `${safeSlug(title)}.vtt`);
}

export function exportTrackSrt(track: BriefingTrack): void {
  const blocks = buildCaptionBlocksFromText(track.scriptText, track.durationSec);
  exportCaptionsSrt(blocks, track.title);
}

export function exportTrackVtt(track: BriefingTrack): void {
  const blocks = buildCaptionBlocksFromText(track.scriptText, track.durationSec);
  exportCaptionsVtt(blocks, track.title);
}
