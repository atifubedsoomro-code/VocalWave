import type { BriefingTrack } from '../types/briefing';
import { formatDuration, getTrackAudioBlob } from './offlineDb';

function safeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'briefing'
  );
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function formatSrtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(ms / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const remMs = ms % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(remMs).padStart(3, '0')}`;
}

export async function exportTrackWav(track: BriefingTrack): Promise<boolean> {
  const blob = await getTrackAudioBlob(track.id);
  if (!blob) return false;
  triggerDownload(blob, `${safeSlug(track.title)}.wav`);
  return true;
}

export function exportTrackTxt(track: BriefingTrack): void {
  const lines = [
    track.title,
    `Category: ${track.category} | Language: ${track.language} | Duration: ${formatDuration(track.durationSec)}`,
    '',
    track.summary ? `Summary: ${track.summary}` : '',
    '',
    ...(track.keyTakeaways.length > 0
      ? ['Key Takeaways:', ...track.keyTakeaways.map((k) => `- ${k}`), '']
      : []),
    'Spoken Script:',
    track.scriptText,
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${safeSlug(track.title)}.txt`);
}

export function exportTrackMarkdown(track: BriefingTrack): void {
  const md = [
    `# ${track.title}`,
    '',
    `- **Category:** ${track.category}`,
    `- **Language:** ${track.language}`,
    `- **Voice:** ${track.mode === 'dialogue' ? `${track.voice} & ${track.secondaryVoice || 'Puck'}` : track.voice}`,
    `- **Duration:** ${formatDuration(track.durationSec)}`,
    '',
    ...(track.summary ? [`## Summary`, '', track.summary, ''] : []),
    ...(track.keyTakeaways.length > 0
      ? ['## Key Takeaways', '', ...track.keyTakeaways.map((k) => `- ${k}`), '']
      : []),
    '## Transcript',
    '',
    track.turns && track.turns.length > 0
      ? track.turns.map((t) => `**${t.speaker}:** ${t.line}`).join('\n\n')
      : track.scriptText,
  ].join('\n');

  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  triggerDownload(blob, `${safeSlug(track.title)}.md`);
}

export function exportTrackSrt(track: BriefingTrack): void {
  const segments =
    track.turns && track.turns.length > 0
      ? track.turns.map((t) => `${t.speaker}: ${t.line}`)
      : track.scriptText
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter(Boolean);

  const totalDuration = Math.max(1, track.durationSec || segments.length * 4);
  const totalChars = segments.reduce((acc, s) => acc + s.length, 0) || 1;

  let cursor = 0;
  const srtBlocks = segments.map((seg, idx) => {
    const share = (seg.length / totalChars) * totalDuration;
    const start = cursor;
    const end = idx === segments.length - 1 ? totalDuration : Math.min(totalDuration, start + share);
    cursor = end;
    return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${seg}`;
  });

  const blob = new Blob([srtBlocks.join('\n\n')], { type: 'application/x-subrip;charset=utf-8' });
  triggerDownload(blob, `${safeSlug(track.title)}.srt`);
}

export function exportPlaylistMarkdown(tracks: BriefingTrack[], playlistTitle = 'Commute Briefing Playlist'): void {
  const totalSec = tracks.reduce((s, t) => s + (t.durationSec || 0), 0);
  const sections = tracks.map((track, idx) =>
    [
      `## ${idx + 1}. ${track.title}`,
      `_${track.category} · ${track.language} · ${formatDuration(track.durationSec)}_`,
      '',
      track.summary ? `${track.summary}\n` : '',
      ...(track.keyTakeaways.length > 0
        ? ['**Key Takeaways:**', ...track.keyTakeaways.map((k) => `- ${k}`), '']
        : []),
      track.turns && track.turns.length > 0
        ? track.turns.map((t) => `**${t.speaker}:** ${t.line}`).join('\n\n')
        : track.scriptText,
    ].join('\n')
  );

  const doc = [
    `# ${playlistTitle}`,
    '',
    `Total tracks: ${tracks.length} | Total listening time: ${formatDuration(totalSec)}`,
    '',
    '---',
    '',
    ...sections.flatMap((s) => [s, '', '---', '']),
  ].join('\n');

  const blob = new Blob([doc], { type: 'text/markdown;charset=utf-8' });
  triggerDownload(blob, `${safeSlug(playlistTitle)}.md`);
}

export function exportPlaylistJson(tracks: BriefingTrack[], playlistTitle = 'Commute Briefing Playlist'): void {
  const payload = {
    name: playlistTitle,
    exportedAt: new Date().toISOString(),
    trackCount: tracks.length,
    tracks: tracks.map((t) => ({
      id: t.id,
      title: t.title,
      category: t.category,
      language: t.language,
      mode: t.mode,
      voice: t.voice,
      secondaryVoice: t.secondaryVoice,
      durationSec: t.durationSec,
      summary: t.summary,
      keyTakeaways: t.keyTakeaways,
      scriptText: t.scriptText,
      turns: t.turns,
    })),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerDownload(blob, `${safeSlug(playlistTitle)}.json`);
}
