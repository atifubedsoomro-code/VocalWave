import { useMemo } from 'react';
import {
  Captions,
  Download,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Share2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { canShareAudioFiles, exportTrackAudio, shareTrackAudio } from '../lib/exportUtils';
import { formatDuration, type PlayerLayout } from '../lib/offlineDb';
import type { BriefingTrack } from '../types/briefing';
import { toast } from './liquid-glass/glass-toast';

interface FloatingPlayerProps {
  track: BriefingTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  volume: number;
  playerLayout: PlayerLayout;
  overWebGL?: boolean;
  docked?: boolean;
  dockedRightPx?: number;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onSkipBy: (deltaSec: number) => void;
  onSpeedChange: (nextSpeed: number) => void;
  onVolumeChange: (nextVol: number) => void;
  onLayoutChange: (nextLayout: PlayerLayout) => void;
}

interface TimedWord {
  text: string;
  speaker?: string;
  startSec: number;
  endSec: number;
  chunkIndex: number;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

const PAUSE_TOKEN_REGEX = /^\[(\d+(?:\.\d+)?)s\]$/i;

function buildTimedWords(track: BriefingTrack | null, totalDurationSec: number): TimedWord[] {
  if (!track || totalDurationSec <= 0) return [];

  const segments: { speaker?: string; raw: string }[] =
    track.mode === 'dialogue' && track.turns && track.turns.length > 0
      ? track.turns
          .filter((t) => t.line && t.line.trim().length > 0)
          .map((t) => ({ speaker: t.speaker?.trim() || undefined, raw: t.line.trim() }))
      : track.scriptText && track.scriptText.trim().length > 0
        ? [{ raw: track.scriptText.trim() }]
        : [];

  if (segments.length === 0) return [];

  type RawItem =
    | { kind: 'pause'; weight: number }
    | { kind: 'word'; text: string; speaker?: string; weight: number; endsSentence: boolean; speakerChanged: boolean };

  const items: RawItem[] = [];
  let prevSpeaker: string | undefined;

  for (const seg of segments) {
    const tokens = seg.raw
      .replace(/(\[\d+(?:\.\d+)?s\])/gi, ' $1 ')
      .split(/\s+/)
      .filter(Boolean);

    let isFirstInSegment = true;
    for (const token of tokens) {
      const pauseMatch = token.match(PAUSE_TOKEN_REGEX);
      if (pauseMatch) {
        const secs = Math.min(4, Math.max(0.15, Number(pauseMatch[1])));
        items.push({ kind: 'pause', weight: secs * 12 });
        continue;
      }

      const clean = token.replace(/[.,!?;:"'()—–-]+/g, '');
      const baseWeight = Math.max(2.2, clean.length || token.length);
      const endsSentence = /[.!?…]$/.test(token);
      const minorBreak = /[,;:—–]$/.test(token);
      const weight = baseWeight + (endsSentence ? 5 : minorBreak ? 2.4 : 0.6);

      items.push({
        kind: 'word',
        text: token,
        speaker: seg.speaker,
        weight,
        endsSentence,
        speakerChanged: Boolean(isFirstInSegment && seg.speaker && seg.speaker !== prevSpeaker),
      });
      isFirstInSegment = false;
      if (seg.speaker) prevSpeaker = seg.speaker;
    }

    // Small natural breath between dialogue turns
    if (segments.length > 1) {
      items.push({ kind: 'pause', weight: 4 });
    }
  }

  const totalWeight = items.reduce((sum, it) => sum + it.weight, 0);
  if (totalWeight <= 0) return [];

  const result: TimedWord[] = [];
  let cursor = 0;
  let chunkIndex = 0;
  let wordsInChunk = 0;
  let charsInChunk = 0;
  const MAX_WORDS_PER_CHUNK = 9;
  const MAX_CHARS_PER_CHUNK = 58;

  for (const it of items) {
    const span = (it.weight / totalWeight) * totalDurationSec;
    if (it.kind === 'pause') {
      cursor += span;
      continue;
    }

    if (
      wordsInChunk > 0 &&
      (it.speakerChanged ||
        wordsInChunk >= MAX_WORDS_PER_CHUNK ||
        charsInChunk + it.text.length > MAX_CHARS_PER_CHUNK)
    ) {
      chunkIndex += 1;
      wordsInChunk = 0;
      charsInChunk = 0;
    }

    const startSec = cursor;
    const endSec = cursor + span;
    cursor = endSec;

    result.push({
      text: it.text,
      speaker: it.speaker,
      startSec,
      endSec,
      chunkIndex,
    });

    wordsInChunk += 1;
    charsInChunk += it.text.length + 1;

    if (it.endsSentence && wordsInChunk >= 4) {
      chunkIndex += 1;
      wordsInChunk = 0;
      charsInChunk = 0;
    }
  }

  return result;
}

function getActiveWordIndex(words: TimedWord[], currentTime: number): number {
  if (words.length === 0) return -1;
  if (currentTime <= words[0].startSec) return 0;
  for (let i = 0; i < words.length; i++) {
    if (currentTime >= words[i].startSec && currentTime < words[i].endSec) {
      return i;
    }
    if (i < words.length - 1 && currentTime >= words[i].endSec && currentTime < words[i + 1].startSec) {
      return i;
    }
  }
  return words.length - 1;
}

export function FloatingPlayer({
  track,
  isPlaying,
  currentTime,
  duration,
  speed,
  volume,
  playerLayout,
  overWebGL = false,
  docked = false,
  dockedRightPx = 0,
  onTogglePlay,
  onSeek,
  onSkipBy,
  onSpeedChange,
  onVolumeChange,
  onLayoutChange,
}: FloatingPlayerProps) {
  const safeDuration = Math.max(0.1, duration || track?.durationSec || 0);
  const progressPct = track ? Math.min(100, Math.max(0, (currentTime / safeDuration) * 100)) : 0;

  const timedWords = useMemo(
    () => buildTimedWords(track, safeDuration),
    [track, safeDuration]
  );

  const activeWordIdx = useMemo(
    () => (track && timedWords.length > 0 ? getActiveWordIndex(timedWords, currentTime) : -1),
    [track, timedWords, currentTime]
  );

  const activeChunk = useMemo(() => {
    if (activeWordIdx < 0 || timedWords.length === 0) return [];
    const targetChunk = timedWords[activeWordIdx].chunkIndex;
    return timedWords
      .map((word, globalIdx) => ({ word, globalIdx }))
      .filter(({ word }) => word.chunkIndex === targetChunk);
  }, [timedWords, activeWordIdx]);

  const rawSpeaker = activeWordIdx >= 0 ? timedWords[activeWordIdx]?.speaker : undefined;
  const activeSpeaker =
    rawSpeaker === 'Elena' ? 'Host A' : rawSpeaker === 'Marcus' ? 'Host B' : rawSpeaker;
  const showLiveCaption = Boolean(track && activeChunk.length > 0);

  const handleQuickExport = async () => {
    if (!track) return;
    if (track.usedBrowserFallback) {
      toast.error('Export unavailable for device voice previews');
      return;
    }
    const ok = await exportTrackAudio(track);
    if (ok) {
      toast.success('Audio downloaded');
    } else {
      toast.error('Audio file unavailable');
    }
  };

  const canShare = canShareAudioFiles();
  const handleQuickShare = async () => {
    if (!track || track.usedBrowserFallback) return;
    const status = await shareTrackAudio(track);
    if (status === 'error') {
      toast.error('Could not share audio file');
    }
  };

  if (!track) {
    return null;
  }

  const glassSurfaceClass = overWebGL ? 'vw-glass-stage' : 'vw-glass';

  if (playerLayout === 'corner') {
    return (
      <div
        role="region"
        aria-label="Minimal corner audio player"
        className={`absolute bottom-3 right-3 sm:right-4 z-40 w-[min(calc(100vw-1.5rem),300px)] rounded-2xl px-3 py-2 transition-[box-shadow,background-color] duration-200 ${glassSurfaceClass}`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 transition-colors shrink-0"
          >
            {isPlaying ? (
              <Pause className="size-4 fill-current" />
            ) : (
              <Play className="size-4 fill-current ml-0.5" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-white">
              {track.title}
            </p>
            <div className="mt-1 flex items-center gap-2">
              <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full bg-white transition-[width] duration-100"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="font-mono text-xs text-zinc-300 tabular-nums shrink-0">
                {formatDuration(currentTime)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onLayoutChange('center')}
            title="Expand audio player"
            aria-label="Expand audio player"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-white hover:border-white/45 transition-colors shrink-0"
          >
            <Maximize2 className="size-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Persistent audio player"
      data-docked-offset={dockedRightPx}
      className={
        docked
          ? '@container relative shrink-0 z-30 w-full border-t border-white/15 bg-[#0b0b0f]/95 backdrop-blur-xl px-3 sm:px-5 lg:px-6 py-2 sm:py-2.5'
          : `@container absolute bottom-2.5 sm:bottom-3 inset-x-2.5 sm:inset-x-5 lg:inset-x-6 z-40 rounded-2xl px-3 sm:px-4 py-2 sm:py-2.5 transition-[box-shadow,background-color] duration-200 ${glassSurfaceClass}`
      }
    >
      {/* Compact single-row mobile player (< 640px) */}
      <div className="flex sm:hidden items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 transition-colors shrink-0"
        >
          {isPlaying ? (
            <Pause className="size-4 fill-current" />
          ) : (
            <Play className="size-4 fill-current ml-0.5" />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-semibold text-white">{track.title}</p>
            <span className="font-mono text-xs text-zinc-300 tabular-nums shrink-0">
              {formatDuration(currentTime)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={0.1}
            value={Math.min(currentTime, safeDuration)}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Seek audio position"
            style={{
              background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
            }}
            className="mt-1.5 h-1.5 w-full cursor-pointer appearance-none rounded-full accent-white"
          />
        </div>

        <button
          type="button"
          disabled={Boolean(track.usedBrowserFallback)}
          onClick={handleQuickExport}
          title="Download Audio"
          aria-label="Download audio"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-white hover:border-white/45 disabled:opacity-40 shrink-0"
        >
          <Download className="size-4" />
        </button>
        {canShare && !track.usedBrowserFallback && (
          <button
            type="button"
            onClick={handleQuickShare}
            title="Share Audio"
            aria-label="Share audio"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-white hover:border-white/45 shrink-0"
          >
            <Share2 className="size-4" />
          </button>
        )}
      </div>

      {/* Desktop / tablet full player (>= 640px) with Live Word-by-Word Highlighted Captions */}
      <div className="hidden sm:block">
        {showLiveCaption && (
          <div
            aria-live="polite"
            aria-label="Live highlighted caption"
            className="mb-2 flex items-center justify-center gap-2 border-b border-white/12 pb-2 text-center"
          >
            <Captions
              className={`size-4 shrink-0 transition-colors ${
                isPlaying ? 'text-white' : 'text-zinc-400'
              }`}
            />
            <div className="min-w-0 flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-xs sm:text-sm leading-snug">
              {activeSpeaker && (
                <span className="mr-1 font-mono text-xs uppercase tracking-wider text-zinc-300">
                  {activeSpeaker}:
                </span>
              )}
              {activeChunk.map(({ word, globalIdx }) => {
                const isCurrent = globalIdx === activeWordIdx && (isPlaying || currentTime > 0);
                const isPast = globalIdx < activeWordIdx;
                return (
                  <button
                    key={`${word.startSec}-${globalIdx}`}
                    type="button"
                    onClick={() => onSeek(word.startSec)}
                    className={`cursor-pointer rounded transition-colors duration-100 ${
                      isCurrent
                        ? 'bg-white text-black font-semibold px-1.5 py-0.5'
                        : isPast
                          ? 'text-white/95 px-0.5 hover:text-white'
                          : 'text-zinc-400 px-0.5 hover:text-zinc-200'
                    }`}
                  >
                    {word.text}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 @[700px]:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_auto] items-center gap-3">
          {/* Left: Track Title & Mini Equalizer */}
          <div className="flex items-center justify-between @[700px]:justify-start gap-3 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <div
                aria-hidden="true"
                className={`flex items-end gap-0.5 h-5 w-5 shrink-0 ${isPlaying ? 'vw-eq-active' : ''}`}
              >
                <span className="vw-eq-bar w-1 h-4 rounded-full bg-white" />
                <span className="vw-eq-bar w-1 h-5 rounded-full bg-white" />
                <span className="vw-eq-bar w-1 h-3 rounded-full bg-white" />
              </div>

              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {track.title}
                </p>
                <p className="truncate text-xs text-zinc-300">
                  {`${track.voice} · ${track.language}`}
                </p>
              </div>
            </div>

            <div className="flex @[700px]:hidden items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={Boolean(track.usedBrowserFallback)}
                onClick={handleQuickExport}
                title="Download Audio"
                aria-label="Download audio"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-white hover:border-white/45 disabled:opacity-40"
              >
                <Download className="size-4" />
              </button>
              {canShare && !track.usedBrowserFallback && (
                <button
                  type="button"
                  onClick={handleQuickShare}
                  title="Share Audio"
                  aria-label="Share audio"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-white hover:border-white/45"
                >
                  <Share2 className="size-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onLayoutChange('corner')}
                title="Minimize player to corner"
                aria-label="Minimize player to corner"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-zinc-200 hover:text-white"
              >
                <Minimize2 className="size-4" />
              </button>
            </div>
          </div>

          {/* Center: Controls & Scrubbing Progress Bar */}
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onSkipBy(-5)}
                title="Back 5s (←)"
                aria-label="Skip back 5 seconds"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-full px-2 text-zinc-300 hover:text-white transition-colors"
              >
                <kbd className="hidden @[960px]:inline-flex items-center rounded border border-white/20 bg-white/[0.06] px-1.5 py-0.5 font-mono text-xs text-zinc-300">
                  ←
                </kbd>
                <RotateCcw className="size-4" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 transition-transform"
              >
                {isPlaying ? (
                  <Pause className="size-4 fill-current" />
                ) : (
                  <Play className="size-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onSkipBy(5)}
                title="Forward 5s (→)"
                aria-label="Skip forward 5 seconds"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-full px-2 text-zinc-300 hover:text-white transition-colors"
              >
                <RotateCw className="size-4" />
                <kbd className="hidden @[960px]:inline-flex items-center rounded border border-white/20 bg-white/[0.06] px-1.5 py-0.5 font-mono text-xs text-zinc-300">
                  →
                </kbd>
              </button>
            </div>

            <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums text-zinc-300">
              <span className="w-11 text-right shrink-0">{formatDuration(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={safeDuration}
                step={0.1}
                value={Math.min(currentTime, safeDuration)}
                onChange={(e) => onSeek(Number(e.target.value))}
                aria-label="Seek audio position"
                style={{
                  background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
                }}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full accent-white"
              />
              <span className="w-11 shrink-0">{formatDuration(safeDuration)}</span>
            </div>
          </div>

          {/* Right: Speed, Volume, Export & Mini Corner Collapse Button */}
          <div className="hidden @[700px]:flex items-center justify-end gap-1.5 shrink-0">
            <div className="flex items-center rounded-xl border border-white/15 bg-black/45 p-0.5">
              {SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onSpeedChange(opt)}
                  className={`min-h-[44px] min-w-[44px] px-2 text-xs font-mono rounded-lg transition-colors ${
                    speed === opt ? 'bg-white text-black font-semibold' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {opt}x
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onVolumeChange(volume > 0 ? 0 : 0.9)}
              aria-label={volume === 0 ? 'Unmute' : 'Mute'}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-300 hover:text-white transition-colors"
            >
              {volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Volume"
              className="w-16 h-1.5 cursor-pointer appearance-none rounded-full bg-white/25 accent-white"
            />

            <button
              type="button"
              disabled={Boolean(track.usedBrowserFallback)}
              onClick={handleQuickExport}
              title="Download Audio"
              aria-label="Download audio"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-white hover:border-white/45 disabled:opacity-40 transition-colors"
            >
              <Download className="size-4" />
            </button>
            {canShare && !track.usedBrowserFallback && (
              <button
                type="button"
                onClick={handleQuickShare}
                title="Share Audio"
                aria-label="Share audio"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-white hover:border-white/45 transition-colors"
              >
                <Share2 className="size-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onLayoutChange('corner')}
              title="Minimize player to corner"
              aria-label="Minimize player to corner"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-zinc-200 hover:border-white/45 hover:text-white transition-colors"
            >
              <Minimize2 className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
