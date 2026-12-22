import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { exportTrackAudio } from '../lib/exportUtils';
import { formatDuration } from '../lib/offlineDb';
import type { BriefingTrack } from '../types/briefing';
import { toast } from './liquid-glass/glass-toast';

interface FloatingPlayerProps {
  track: BriefingTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  volume: number;
  overWebGL?: boolean;
  dockedRightPx?: number;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onSkipBy: (deltaSec: number) => void;
  onSpeedChange: (nextSpeed: number) => void;
  onVolumeChange: (nextVol: number) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export function FloatingPlayer({
  track,
  isPlaying,
  currentTime,
  duration,
  speed,
  volume,
  overWebGL = false,
  dockedRightPx = 0,
  onTogglePlay,
  onSeek,
  onSkipBy,
  onSpeedChange,
  onVolumeChange,
}: FloatingPlayerProps) {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('vw_player_collapsed') === '1';
    } catch {
      return false;
    }
  });

  const safeDuration = Math.max(0.1, duration || track?.durationSec || 0);
  const progressPct = track ? Math.min(100, Math.max(0, (currentTime / safeDuration) * 100)) : 0;

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('vw_player_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleQuickExport = async () => {
    if (!track) return;
    if (track.usedBrowserFallback) {
      toast.error('Export unavailable in Browser Fallback mode');
      return;
    }
    const ok = await exportTrackAudio(track);
    if (ok) {
      toast.success('Audio downloaded');
    } else {
      toast.error('Audio file unavailable');
    }
  };

  const glassSurfaceClass = overWebGL ? 'vw-glass-stage' : 'vw-glass';

  if (collapsed) {
    return (
      <div
        role="region"
        aria-label="Minimized audio player"
        className={`absolute bottom-3.5 right-4 z-40 flex items-center gap-2.5 rounded-2xl px-3 py-2 transition-[box-shadow,background-color] duration-200 ${glassSurfaceClass}`}
      >
        <div
          aria-hidden="true"
          className={`flex items-end gap-0.5 h-4 w-4 shrink-0 ${isPlaying ? 'vw-eq-active' : ''}`}
        >
          <span className="vw-eq-bar w-0.5 h-3 rounded-full bg-white" />
          <span className="vw-eq-bar w-0.5 h-4 rounded-full bg-white" />
          <span className="vw-eq-bar w-0.5 h-2.5 rounded-full bg-white" />
        </div>

        <button
          type="button"
          disabled={!track}
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="flex size-8 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-35 transition-colors shrink-0"
        >
          {isPlaying ? (
            <Pause className="size-3.5 fill-current" />
          ) : (
            <Play className="size-3.5 fill-current ml-0.5" />
          )}
        </button>

        <div className="min-w-0 max-w-[130px] hidden sm:block">
          <p className="truncate text-xs font-medium text-white">
            {track ? track.title : 'Player'}
          </p>
          <p className="font-mono text-[10px] text-[#a1a1aa] tabular-nums">
            {formatDuration(currentTime)} / {formatDuration(track ? safeDuration : 0)}
          </p>
        </div>

        <button
          type="button"
          onClick={toggleCollapsed}
          title="Expand player"
          aria-label="Expand bottom player"
          className="flex size-7 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-zinc-200 hover:text-white transition-colors shrink-0"
        >
          <ChevronUp className="size-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Persistent audio player"
      data-docked-offset={dockedRightPx}
      className={`@container absolute bottom-3 inset-x-3 sm:inset-x-5 z-40 mx-auto max-w-6xl rounded-2xl px-4 py-2.5 transition-[box-shadow,background-color] duration-200 ${glassSurfaceClass}`}
    >
      <div className="grid grid-cols-1 @[700px]:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_auto] items-center gap-3">
        {/* Left: Track Title, Voice Metadata & Mini Equalizer */}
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
              <p className="truncate text-sm font-medium text-white">
                {track ? track.title : 'No track loaded'}
              </p>
              <p className="truncate text-xs text-[#a1a1aa]">
                {track
                  ? `${track.voice} · ${track.language}${track.providerUsed ? ` · ${track.providerUsed}` : ''}`
                  : 'Generate or play any voice sample'}
              </p>
            </div>
          </div>

          {/* Compact mini collapse toggle when workspace narrower than 700px */}
          <div className="flex @[700px]:hidden items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!track || Boolean(track.usedBrowserFallback)}
              onClick={handleQuickExport}
              title="Download Audio"
              aria-label="Download audio"
              className="flex size-7 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-white hover:border-white/40 disabled:opacity-35"
            >
              <Download className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Collapse player to corner"
              aria-label="Collapse player to corner"
              className="flex size-7 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-zinc-200 hover:text-white"
            >
              <ChevronDown className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Controls & Scrubbing Progress Bar */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              disabled={!track}
              onClick={() => onSkipBy(-5)}
              title="Back 5s"
              aria-label="Skip back 5 seconds"
              className="flex size-8 items-center justify-center rounded-full text-[#a1a1aa] hover:text-white disabled:opacity-35 transition-colors"
            >
              <RotateCcw className="size-4" />
            </button>

            <button
              type="button"
              disabled={!track}
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex size-9 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-35 transition-transform"
            >
              {isPlaying ? (
                <Pause className="size-4 fill-current" />
              ) : (
                <Play className="size-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              disabled={!track}
              onClick={() => onSkipBy(5)}
              title="Forward 5s"
              aria-label="Skip forward 5 seconds"
              className="flex size-8 items-center justify-center rounded-full text-[#a1a1aa] hover:text-white disabled:opacity-35 transition-colors"
            >
              <RotateCw className="size-4" />
            </button>
          </div>

          <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-[#a1a1aa]">
            <span className="w-10 text-right shrink-0">{formatDuration(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={safeDuration}
              step={0.1}
              disabled={!track}
              value={Math.min(currentTime, safeDuration)}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="Seek audio position"
              style={{
                background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255,255,255,0.16) ${progressPct}%)`,
              }}
              className="h-1 flex-1 cursor-pointer appearance-none rounded-full accent-white disabled:opacity-40"
            />
            <span className="w-10 shrink-0">{formatDuration(track ? safeDuration : 0)}</span>
          </div>
        </div>

        {/* Right: Speed, Volume, Export & Mini Corner Collapse Button */}
        <div className="hidden @[700px]:flex items-center justify-end gap-2 shrink-0">
          <div className="flex items-center rounded-lg border border-white/15 bg-black/40 p-0.5">
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onSpeedChange(opt)}
                className={`px-2 py-1 text-[11px] font-mono rounded-md transition-colors ${
                  speed === opt ? 'bg-white text-black font-semibold' : 'text-[#a1a1aa] hover:text-white'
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
            className="flex size-8 items-center justify-center rounded-lg text-[#a1a1aa] hover:text-white transition-colors"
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
            className="w-16 h-1 cursor-pointer appearance-none rounded-full bg-white/20 accent-white"
          />

          <button
            type="button"
            disabled={!track || Boolean(track.usedBrowserFallback)}
            onClick={handleQuickExport}
            title="Download Audio"
            aria-label="Download audio"
            className="flex size-8 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-white hover:border-white/40 disabled:opacity-35 transition-colors"
          >
            <Download className="size-4" />
          </button>

          <button
            type="button"
            onClick={toggleCollapsed}
            title="Minimize player to corner"
            aria-label="Minimize player to corner"
            className="flex size-8 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-[#a1a1aa] hover:border-white/40 hover:text-white transition-colors"
          >
            <Minimize2 className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
