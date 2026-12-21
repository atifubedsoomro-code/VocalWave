import { Download, FileAudio, FileCode, FileText, Subtitles } from 'lucide-react';
import {
  exportPlaylistJson,
  exportPlaylistMarkdown,
  exportTrackMarkdown,
  exportTrackSrt,
  exportTrackTxt,
  exportTrackWav,
} from '../lib/exportUtils';
import { formatBytes, formatDuration } from '../lib/offlineDb';
import type { BriefingTrack } from '../types/briefing';
import { GlassButton } from './liquid-glass/glass-button';
import { toast } from './liquid-glass/glass-toast';

interface ExportCenterProps {
  queue: BriefingTrack[];
}

export function ExportCenter({ queue }: ExportCenterProps) {
  const totalSec = queue.reduce((acc, t) => acc + (t.durationSec || 0), 0);
  const totalBytes = queue.reduce((acc, t) => acc + (t.byteLength || 0), 0);

  const handleWav = async (track: BriefingTrack) => {
    const ok = await exportTrackWav(track);
    if (ok) {
      toast.success('Exported WAV audio', { description: track.title });
    } else {
      toast.error('WAV audio missing from local cache');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 py-2 sm:py-4">
      <section className="rounded-2xl border border-white/14 cadence-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-semibold text-white">
              Export Center
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-zinc-400">
              Download studio WAV audio, readable Markdown digests, plain scripts, or timed SRT subtitles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-zinc-900 text-zinc-100 border border-white/15"
              disabled={queue.length === 0}
              icon={<FileCode />}
              iconPosition="start"
              onClick={() => {
                exportPlaylistJson(queue);
                toast.success('Exported playlist JSON');
              }}
            >
              Playlist JSON
            </GlassButton>
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white text-black"
              disabled={queue.length === 0}
              icon={<Download />}
              iconPosition="start"
              onClick={() => {
                exportPlaylistMarkdown(queue);
                toast.success('Exported playlist Markdown digest');
              }}
            >
              Full Digest (.md)
            </GlassButton>
          </div>
        </div>

        <div className="mt-3 font-mono text-xs text-zinc-400 tabular-nums">
          {queue.length} {queue.length === 1 ? 'briefing' : 'briefings'} ready ·{' '}
          {formatDuration(totalSec)} total · {formatBytes(totalBytes)} audio
        </div>

        {queue.length === 0 ? (
          <div className="mt-4 flex min-h-[180px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 px-6 py-10 text-center">
            <p className="font-display text-sm font-semibold text-zinc-200">
              Nothing in queue to export yet
            </p>
            <p className="mt-1 max-w-sm text-xs text-zinc-500">
              Create a briefing in Studio first, then return here to download audio, subtitles, or notes.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {queue.map((track, idx) => (
              <div
                key={track.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-black/70 p-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-zinc-500 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate text-sm font-medium text-white">
                      {track.title}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                    {track.category} · {track.language} · {formatDuration(track.durationSec)} ·{' '}
                    {formatBytes(track.byteLength)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-white text-black"
                    icon={<FileAudio />}
                    iconPosition="start"
                    onClick={() => handleWav(track)}
                  >
                    WAV
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-zinc-900 text-zinc-100 border border-white/15"
                    icon={<FileText />}
                    iconPosition="start"
                    onClick={() => {
                      exportTrackMarkdown(track);
                      toast.success('Exported Markdown');
                    }}
                  >
                    MD
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-zinc-900 text-zinc-100 border border-white/15"
                    icon={<FileText />}
                    iconPosition="start"
                    onClick={() => {
                      exportTrackTxt(track);
                      toast.success('Exported TXT script');
                    }}
                  >
                    TXT
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-zinc-900 text-zinc-100 border border-white/15"
                    icon={<Subtitles />}
                    iconPosition="start"
                    onClick={() => {
                      exportTrackSrt(track);
                      toast.success('Exported SRT subtitles');
                    }}
                  >
                    SRT
                  </GlassButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
