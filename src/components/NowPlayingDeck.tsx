import { useEffect, useState } from 'react';
import {
  FileText,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { LANGUAGE_OPTIONS } from '../data/presets';
import { formatDuration, getTrackAudioBlob } from '../lib/offlineDb';
import type { BriefingTrack } from '../types/briefing';
import { GlassButton } from './liquid-glass/glass-button';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from './liquid-glass/glass-button-group';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { RangeSlider } from './liquid-glass/controls/RangeSlider';
import { Switch } from './liquid-glass/controls/Switch';

const SPEED_PRESETS = [
  { value: '1', label: '1.0×' },
  { value: '1.25', label: '1.25×' },
  { value: '1.5', label: '1.5×' },
  { value: '2', label: '2.0×' },
] as const;

const WAVE_BAR_COUNT = 44;
const IDLE_BARS = Array.from({ length: WAVE_BAR_COUNT }, (_, i) => {
  const wave = Math.sin((i / WAVE_BAR_COUNT) * Math.PI * 3) * 0.25 + 0.35;
  return Number(wave.toFixed(2));
});

async function computeWavPeaks(blob: Blob, count = WAVE_BAR_COUNT): Promise<number[]> {
  const buf = await blob.arrayBuffer();
  if (buf.byteLength < 64) return IDLE_BARS;
  const view = new DataView(buf);
  const startByte = 44;
  const totalSamples = Math.floor((buf.byteLength - startByte) / 2);
  if (totalSamples <= count) return IDLE_BARS;

  const samplesPerBar = Math.floor(totalSamples / count);
  const peaks: number[] = [];
  let maxPeak = 0.01;

  for (let b = 0; b < count; b++) {
    let peak = 0;
    const step = Math.max(1, Math.floor(samplesPerBar / 36));
    const base = b * samplesPerBar;
    for (let s = 0; s < samplesPerBar; s += step) {
      const byteOffset = startByte + (base + s) * 2;
      if (byteOffset + 1 < buf.byteLength) {
        const val = Math.abs(view.getInt16(byteOffset, true)) / 32768;
        if (val > peak) peak = val;
      }
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.16, Math.min(1, p / maxPeak)));
}

interface NowPlayingDeckProps {
  track: BriefingTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  volume: number;
  autoAdvance: boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onSkipBy: (deltaSec: number) => void;
  onPrevious: () => void;
  onNext: () => void;
  onSpeedChange: (speed: number) => void;
  onVolumeChange: (volume: number) => void;
  onAutoAdvanceChange: (enabled: boolean) => void;
  onOpenTranscript: () => void;
}

export function NowPlayingDeck({
  track,
  isPlaying,
  currentTime,
  duration,
  speed,
  volume,
  autoAdvance,
  hasPrevious,
  hasNext,
  onTogglePlay,
  onSeek,
  onSkipBy,
  onPrevious,
  onNext,
  onSpeedChange,
  onVolumeChange,
  onAutoAdvanceChange,
  onOpenTranscript,
}: NowPlayingDeckProps) {
  const [waveBars, setWaveBars] = useState<number[]>(IDLE_BARS);

  useEffect(() => {
    let canceled = false;
    if (!track) {
      setWaveBars(IDLE_BARS);
      return;
    }
    getTrackAudioBlob(track.id)
      .then((blob) => (blob ? computeWavPeaks(blob) : IDLE_BARS))
      .then((peaks) => {
        if (!canceled) setWaveBars(peaks);
      })
      .catch(() => {
        if (!canceled) setWaveBars(IDLE_BARS);
      });
    return () => {
      canceled = true;
    };
  }, [track]);

  const effectiveDuration = duration > 0 ? duration : track?.durationSec || 0;
  const clampedTime = Math.min(currentTime, effectiveDuration || 0);
  const progressRatio = effectiveDuration > 0 ? clampedTime / effectiveDuration : 0;
  const activePreset = SPEED_PRESETS.some((p) => Number(p.value) === speed) ? String(speed) : null;
  const languageLabel = track
    ? LANGUAGE_OPTIONS.find((l) => l.value === track.language)?.label || track.language
    : '';

  return (
    <section
      aria-label="Audio player"
      className="relative rounded-2xl border border-white/12 cadence-card p-4 sm:p-5"
    >
      <div className="relative flex flex-col gap-4">
        {/* Track Title & Timecode */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-base sm:text-lg font-semibold tracking-tight text-white">
              {track ? track.title : 'Studio Audio Player Ready'}
            </h2>
            {track ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-zinc-400">
                <span>{track.category || 'Notes'}</span>
                <span aria-hidden="true">·</span>
                <span>{languageLabel}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {track.mode === 'dialogue'
                    ? `${track.voice} & ${track.secondaryVoice || 'Puck'}`
                    : track.voice}
                </span>
                <span aria-hidden="true">·</span>
                <span>{track.hasOfflineAudio ? 'Saved offline' : 'Audio clip'}</span>
              </div>
            ) : (
              <p className="mt-1 text-xs text-zinc-400">
                Complete the 3-step studio flow below to generate and play your briefing.
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-xs font-medium tabular-nums text-zinc-200 whitespace-nowrap">
              {formatDuration(clampedTime)} / {formatDuration(effectiveDuration)}
            </span>
            <GlassButton
              size="md"
              material="tinted"
              className="w-10 !px-0 shrink-0 bg-zinc-900 text-white border border-white/15"
              aria-label="Read script and notes"
              disabled={!track}
              onClick={onOpenTranscript}
              icon={<FileText />}
            />
          </div>
        </div>

        {/* ElevenLabs-style Interactive PCM Waveform Scrubber */}
        <div
          aria-label="Interactive audio waveform"
          className="flex h-11 items-center gap-[3px] rounded-xl border border-white/10 bg-black/75 px-2.5 py-2"
        >
          {waveBars.map((amp, i) => {
            const barRatio = (i + 0.5) / waveBars.length;
            const isPlayed = Boolean(track) && barRatio <= progressRatio;
            return (
              <button
                key={i}
                type="button"
                disabled={!track || effectiveDuration <= 0}
                aria-label={`Seek to ${Math.round(barRatio * 100)}%`}
                onClick={() => {
                  if (!track || effectiveDuration <= 0) return;
                  onSeek(barRatio * effectiveDuration);
                }}
                className="group flex flex-1 h-full items-center justify-center cursor-pointer disabled:cursor-default focus:outline-none"
              >
                <span
                  style={{ height: `${Math.round(amp * 100)}%` }}
                  className={`w-full rounded-full transition-colors ${
                    isPlayed
                      ? 'bg-white'
                      : track
                        ? 'bg-white/25 group-hover:bg-white/50'
                        : 'bg-white/12'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* Fine Timeline Scrub */}
        <div className="w-full [&>div]:!max-w-none -mt-1">
          <RangeSlider
            label=""
            min={0}
            max={Math.max(1, Math.round(effectiveDuration * 10) / 10)}
            step={0.1}
            value={clampedTime}
            onChange={onSeek}
            size="md"
            color="#ffffff"
            restFrost={0.35}
            showValue={false}
            theme="dark"
          />
        </div>

        {/* Transport & Speed Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <GlassButtonGroup
            size="md"
            material="tinted"
            className="bg-zinc-900 text-white border border-white/15"
            aria-label="Playback controls"
          >
            <GlassButtonGroupItem
              aria-label="Previous track"
              disabled={!hasPrevious}
              onClick={onPrevious}
            >
              <SkipBack />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              aria-label="Back 15 seconds"
              disabled={!track}
              onClick={() => onSkipBy(-15)}
            >
              <RotateCcw />
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator className="bg-white/15" />
            <GlassButtonGroupItem
              aria-label={isPlaying ? 'Pause' : 'Play'}
              disabled={!track}
              onClick={onTogglePlay}
            >
              {isPlaying ? <Pause /> : <Play />}
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator className="bg-white/15" />
            <GlassButtonGroupItem
              aria-label="Forward 15 seconds"
              disabled={!track}
              onClick={() => onSkipBy(15)}
            >
              <RotateCw />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              aria-label="Next track"
              disabled={!hasNext}
              onClick={onNext}
            >
              <SkipForward />
            </GlassButtonGroupItem>
          </GlassButtonGroup>

          <GlassTabs
            aria-label="Speed presets"
            size="md"
            value={activePreset}
            onValueChange={(val) => onSpeedChange(Number(val))}
            highlightClassName="bg-white text-black"
            className="bg-zinc-900/90 border border-white/12"
            options={SPEED_PRESETS}
          />
        </div>

        {/* Fine Speed, Volume & Auto-Play Next */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] items-center gap-4 border-t border-white/10 pt-3">
          <div className="flex flex-col gap-1 [&>div]:!max-w-none">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Speed</span>
              <span className="font-mono font-medium tabular-nums text-zinc-100">
                {speed.toFixed(2)}×
              </span>
            </div>
            <RangeSlider
              label=""
              min={0.75}
              max={2.5}
              step={0.05}
              value={speed}
              onChange={onSpeedChange}
              size="sm"
              color="#ffffff"
              showValue={false}
              theme="dark"
            />
          </div>

          <div className="flex flex-col gap-1 [&>div]:!max-w-none">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Volume</span>
              <span className="font-mono font-medium tabular-nums text-zinc-100">
                {Math.round(volume * 100)}%
              </span>
            </div>
            <RangeSlider
              label=""
              min={0}
              max={100}
              step={1}
              value={Math.round(volume * 100)}
              onChange={(v) => onVolumeChange(v / 100)}
              size="sm"
              startIcon="volume"
              color="#ffffff"
              showValue={false}
              theme="dark"
            />
          </div>

          <div className="flex items-center justify-between sm:justify-end pt-1 sm:pt-3">
            <Switch
              size="sm"
              label="Auto-play next"
              labelSide="left"
              color="#ffffff"
              checked={autoAdvance}
              onChange={onAutoAdvanceChange}
              theme="dark"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
