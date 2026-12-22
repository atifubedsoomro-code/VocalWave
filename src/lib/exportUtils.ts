import type { BriefingTrack, CaptionBlock } from '../types/briefing';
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

export async function exportTrackAudio(
  track: BriefingTrack,
  preferredExt?: 'wav' | 'mp3'
): Promise<boolean> {
  const blob = await getTrackAudioBlob(track.id);
  if (!blob) return false;
  const nativeExt = blob.type.includes('mpeg') || blob.type.includes('mp3') ? 'mp3' : 'wav';
  const ext = preferredExt || nativeExt;
  triggerBlobDownload(blob, `${safeSlug(track.title)}.${ext}`);
  return true;
}

export function buildCaptionBlocksFromText(
  scriptText: string,
  totalDurationSec: number
): CaptionBlock[] {
  const cleaned = scriptText
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const rawParts = cleaned
    .split(/(?<=[.!?])\s+/)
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

  const duration = Math.max(2, totalDurationSec || rawParts.length * 3);
  const totalChars = rawParts.reduce((sum, p) => sum + p.length, 0) || 1;
  let cursor = 0;

  return rawParts.map((text, idx) => {
    const slice = (text.length / totalChars) * duration;
    const startSec = Math.round(cursor * 10) / 10;
    const endSec =
      idx === rawParts.length - 1
        ? Math.round(duration * 10) / 10
        : Math.round(Math.min(duration, cursor + Math.max(0.8, slice)) * 10) / 10;
    cursor = endSec;
    return {
      id: `cap_${idx + 1}`,
      startSec,
      endSec,
      text,
    };
  });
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
