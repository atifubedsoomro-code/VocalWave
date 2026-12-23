import { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  FileAudio,
  GripVertical,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Subtitles,
  X,
} from 'lucide-react';
import {
  canShareAudioFiles,
  exportTrackAudio,
  exportTrackSrt,
  exportTrackVtt,
  shareTrackAudio,
} from '../lib/exportUtils';
import { formatDuration } from '../lib/offlineDb';
import { isBackupProviderUsed } from '../services/ttsRouter';
import type { BriefingTrack } from '../types/briefing';
import { LoadingWave, LoadingWaveInline } from './LoadingWave';
import { SplitActionButton } from './StudioButtons';
import { VocalWaveLogo } from './VocalWaveLogo';
import { toast } from './liquid-glass/glass-toast';

export interface GenerationStepLog {
  id: string;
  text: string;
  status: 'active' | 'done';
}

interface GenerationSidebarProps {
  open: boolean;
  isGenerating: boolean;
  steps: GenerationStepLog[];
  resultTrack: BriefingTrack | null;
  isPlayingCurrent: boolean;
  savedToLibrary: boolean;
  width: number;
  minWidth?: number;
  maxWidth?: number;
  defaultWidth?: number;
  onWidthChange: (nextWidth: number) => void;
  onClose: () => void;
  onTogglePlayResult: () => void;
  onRenameResult: (trackId: string, nextTitle: string) => void;
  onSaveToLibrary: (track: BriefingTrack) => void;
  onRetryResult?: (track: BriefingTrack) => void;
}

export function GenerationSidebar({
  open,
  isGenerating,
  steps,
  resultTrack,
  isPlayingCurrent,
  savedToLibrary,
  width,
  minWidth = 280,
  maxWidth = 600,
  defaultWidth = 380,
  onWidthChange,
  onClose,
  onTogglePlayResult,
  onRenameResult,
  onSaveToLibrary,
  onRetryResult,
}: GenerationSidebarProps) {
  const [editingTitle, setEditingTitle] = useState(resultTrack?.title || '');
  const [copiedScript, setCopiedScript] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [exportingExt, setExportingExt] = useState<'wav' | 'mp3' | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const canShare = canShareAudioFiles();

  const dragStartRef = useRef<{ clientX: number; startWidth: number } | null>(null);

  useEffect(() => {
    setEditingTitle(resultTrack?.title || '');
  }, [resultTrack?.id, resultTrack?.title]);

  useEffect(() => {
    if (!isDragging) return;

    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    const onPointerMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const deltaX = start.clientX - e.clientX;
      const clamped = Math.round(Math.min(maxWidth, Math.max(minWidth, start.startWidth + deltaX)));
      onWidthChange(clamped);
    };

    const onPointerUp = () => {
      dragStartRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    return () => {
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [isDragging, maxWidth, minWidth, onWidthChange]);

  if (!open) return null;

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragStartRef.current = { clientX: e.clientX, startWidth: width };
    setIsDragging(true);
  };

  const handleRenameBlur = () => {
    if (!resultTrack) return;
    const trimmed = editingTitle.trim();
    if (trimmed && trimmed !== resultTrack.title) {
      onRenameResult(resultTrack.id, trimmed);
    }
  };

  const handleCopyScript = async () => {
    if (!resultTrack) return;
    try {
      await navigator.clipboard.writeText(resultTrack.scriptText);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 1800);
      toast.success('Script copied to clipboard');
    } catch {
      toast.error('Clipboard unavailable');
    }
  };

  const handleExportAudio = async (ext: 'wav' | 'mp3') => {
    if (!resultTrack || resultTrack.usedBrowserFallback) {
      toast.error('Export unavailable in Browser Fallback mode');
      return;
    }
    setExportingExt(ext);
    try {
      const ok = await exportTrackAudio(resultTrack, ext);
      if (ok) {
        toast.success(`Downloaded ${ext.toUpperCase()} audio`, {
          description:
            ext === 'mp3'
              ? 'Encoded as genuine MP3 with speed & pitch baked in.'
              : 'Mastered WAV with speed & pitch baked in.',
        });
      } else {
        toast.error('Audio file missing from local cache');
      }
    } catch {
      toast.error(`Failed to encode ${ext.toUpperCase()} audio`);
    } finally {
      setExportingExt(null);
    }
  };

  const handleShareAudio = async () => {
    if (!resultTrack || resultTrack.usedBrowserFallback || isSharing) return;
    setIsSharing(true);
    try {
      const status = await shareTrackAudio(resultTrack);
      if (status === 'error') {
        toast.error('Could not prepare audio for sharing');
      }
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <>
      {/* Mobile backdrop only (< md) */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-[48] bg-black/70 backdrop-blur-sm md:hidden"
      />

      <aside
        aria-label="Generation studio side panel"
        style={{ width: `${width}px` }}
        className="vw-glass fixed right-0 top-16 bottom-0 z-50 w-full max-w-[92vw] md:max-w-none md:static md:top-auto md:bottom-auto md:h-dvh md:z-30 md:shrink-0 border-l border-white/15 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Chrome Side-Panel Style Draggable Left Border Resizer (Desktop >= md) */}
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Drag border to resize Studio Output panel"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={width}
          title="Drag border to resize · Double-click to reset"
          onPointerDown={handleDragStart}
          onDoubleClick={() => onWidthChange(defaultWidth)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              onWidthChange(Math.min(maxWidth, width + 24));
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              onWidthChange(Math.max(minWidth, width - 24));
            }
          }}
          className="hidden md:flex absolute left-0 top-0 bottom-0 -translate-x-1/2 w-3.5 z-40 cursor-col-resize items-center justify-center group select-none outline-none"
        >
          <div
            className={`h-full w-0.5 transition-colors ${
              isDragging ? 'bg-white/75' : 'bg-transparent group-hover:bg-white/35'
            }`}
          />
          <div
            className={`absolute flex h-12 w-3.5 items-center justify-center rounded-full border transition-all ${
              isDragging
                ? 'border-white/70 bg-white text-black shadow-lg scale-105'
                : 'border-white/20 bg-[#141418]/95 text-zinc-400 group-hover:border-white/50 group-hover:text-white'
            }`}
          >
            <GripVertical className="size-3" />
          </div>

          {isDragging && (
            <span className="pointer-events-none absolute -left-16 top-16 rounded-md border border-white/25 bg-[#0b0b0e]/95 px-2 py-0.5 font-mono text-xs text-white shadow-lg">
              {width}px
            </span>
          )}
        </div>

        {/* Locked Constant Header aligned to main h-16 Top Navbar */}
        <div className="shrink-0 h-16 px-5 flex items-center justify-between border-b border-white/12 bg-black/25">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-white truncate">
              {isGenerating ? 'Generating Voice' : 'Studio Output'}
            </h2>
            <p className="hidden md:block text-xs text-zinc-400 truncate">
              Preview &amp; export generated audio
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close generation side panel"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-zinc-300 hover:text-white transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Independently Scrollable Sidebar Content Body */}
        <div className="cadence-scroll flex-1 min-h-0 overflow-y-auto p-5 space-y-6 pb-20 md:pb-8">
          {/* 1. Centered Animated Pulsing VocalWave Logo */}
          <div className="flex flex-col items-center justify-center py-3 text-center">
            <VocalWaveLogo size="lg" active={isGenerating || isPlayingCurrent} />
            <p className="mt-3 text-xs text-[#a1a1aa]">
              {isGenerating
                ? 'Synthesizing studio acoustics'
                : resultTrack
                  ? `${resultTrack.voice} · ${resultTrack.providerUsed || 'Ready'}`
                  : 'Ready — generate a clip to inspect output'}
            </p>
          </div>

          {/* 2. Live Step-by-Step Progress (3 latest items at a time) */}
          {steps.length > 0 && (() => {
            const visibleSteps = steps.slice(-3);
            const offset = steps.length - visibleSteps.length;
            return (
              <div className="space-y-2.5 border-t border-white/12 pt-4">
                <p className="text-xs font-medium text-zinc-300">Progress</p>
                <ol className="space-y-2">
                  {visibleSteps.map((step, idx) => (
                    <li key={step.id} className="flex items-start gap-2.5 text-xs">
                      <span
                        className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-xs ${
                          step.status === 'done'
                            ? 'bg-white text-black'
                            : 'border border-white/40 text-white'
                        }`}
                      >
                        {step.status === 'done' ? '✓' : offset + idx + 1}
                      </span>
                      <span
                        className={
                          step.status === 'done' ? 'text-zinc-300' : 'text-white font-medium'
                        }
                      >
                        {step.text}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })()}

          {/* Genuine acoustic loading wave while generating without result yet */}
          {isGenerating && !resultTrack && (
            <div className="rounded-xl border border-white/12 bg-white/[0.03] px-4 py-5">
              <LoadingWave size="md" label="Shaping vocal acoustics..." />
            </div>
          )}

          {/* 3. Minimal Audio Result Card */}
          {!isGenerating && resultTrack && (
            <div className="vw-glass-subtle rounded-xl p-4 space-y-4">
              {/* Quick Rename */}
              <div>
                <label className="sr-only" htmlFor="sidebar-rename-input">
                  Track title
                </label>
                <input
                  id="sidebar-rename-input"
                  type="text"
                  value={editingTitle}
                  onChange={(e) => setEditingTitle(e.target.value)}
                  onBlur={handleRenameBlur}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-full bg-transparent text-sm font-semibold text-white outline-none border-b border-transparent focus:border-[#27272a] pb-0.5"
                />
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#a1a1aa] font-mono tabular-nums">
                  <span>{formatDuration(resultTrack.durationSec)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {resultTrack.mode === 'dialogue' && resultTrack.secondaryVoice
                      ? `${resultTrack.voice} & ${resultTrack.secondaryVoice}`
                      : resultTrack.voice}
                  </span>
                  {resultTrack.mode === 'dialogue' && resultTrack.turns?.length ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{resultTrack.turns.length} turns</span>
                    </>
                  ) : null}
                </div>
              </div>

              {resultTrack.usedBrowserFallback && (
                <p className="rounded-lg border border-[#27272a] bg-[#121215] px-3 py-2 text-xs text-zinc-300">
                  Played via device voice preview (Export unavailable)
                </p>
              )}

              {/* Play/Pause Waveform Preview Row */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onTogglePlayResult}
                  aria-label={isPlayingCurrent ? 'Pause preview' : 'Play preview'}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 transition-colors"
                >
                  {isPlayingCurrent ? (
                    <Pause className="size-4 fill-current" />
                  ) : (
                    <Play className="size-4 fill-current ml-0.5" />
                  )}
                </button>

                {/* Static minimal waveform visualization */}
                <div className="flex-1 flex items-center gap-1 h-8" aria-hidden="true">
                  {[35, 65, 90, 50, 78, 95, 60, 40, 82, 70, 48, 88, 62, 42, 74, 52].map(
                    (h, idx) => (
                      <span
                        key={idx}
                        style={{ height: `${h}%` }}
                        className={`flex-1 rounded-full transition-colors ${
                          isPlayingCurrent ? 'bg-white' : 'bg-zinc-700'
                        }`}
                      />
                    )
                  )}
                </div>
              </div>

              {isBackupProviderUsed(resultTrack.providerUsed, resultTrack.usedBrowserFallback) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-xs text-zinc-200">
                  <span className="min-w-0 flex-1">
                    Made with a backup voice. It may sound different.
                  </span>
                  {onRetryResult && (
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => onRetryResult(resultTrack)}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-white/25 bg-white/[0.08] px-3 text-xs font-medium text-white hover:bg-white hover:text-black disabled:opacity-40 transition-colors"
                    >
                      <RotateCcw className="size-3.5" />
                      Try again
                    </button>
                  )}
                </div>
              )}

              {/* Save + Compact Export Icons */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/12 pt-3">
                <SplitActionButton
                  disabled={savedToLibrary || Boolean(resultTrack.usedBrowserFallback)}
                  onClick={() => onSaveToLibrary(resultTrack)}
                  success={savedToLibrary}
                  label={savedToLibrary ? 'Saved' : 'Save to Library'}
                  icon={<BookmarkPlus className="size-4" />}
                  className="!text-xs"
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(resultTrack.usedBrowserFallback) || exportingExt !== null}
                    onClick={() => handleExportAudio('mp3')}
                    title="Export real MP3 with baked speed & pitch"
                    aria-label="Export MP3"
                    className="flex min-h-[44px] min-w-[44px] px-2.5 items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] text-xs font-mono text-zinc-200 hover:border-white/40 disabled:opacity-35 transition-colors"
                  >
                    {exportingExt === 'mp3' ? (
                      <LoadingWaveInline tone="light" />
                    ) : (
                      <FileAudio className="size-3.5" />
                    )}
                    MP3
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(resultTrack.usedBrowserFallback) || exportingExt !== null}
                    onClick={() => handleExportAudio('wav')}
                    title="Export WAV with baked speed & pitch"
                    aria-label="Export WAV"
                    className="flex min-h-[44px] min-w-[44px] px-2.5 items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] text-xs font-mono text-zinc-200 hover:border-white/40 disabled:opacity-35 transition-colors"
                  >
                    {exportingExt === 'wav' ? <LoadingWaveInline tone="light" /> : null}
                    WAV
                  </button>
                  {canShare && !resultTrack.usedBrowserFallback && (
                    <button
                      type="button"
                      disabled={isSharing}
                      onClick={handleShareAudio}
                      title="Share audio"
                      aria-label="Share audio"
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-white/[0.05] text-zinc-200 hover:border-white/40 disabled:opacity-35 transition-colors"
                    >
                      {isSharing ? (
                        <LoadingWaveInline tone="light" />
                      ) : (
                        <Share2 className="size-4" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      exportTrackSrt(resultTrack);
                      toast.success('Exported SRT subtitles');
                    }}
                    title="Export SRT captions"
                    aria-label="Export SRT captions"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-white/[0.05] text-zinc-200 hover:border-white/40 transition-colors"
                  >
                    <Subtitles className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportTrackVtt(resultTrack);
                      toast.success('Exported VTT captions');
                    }}
                    title="Export VTT captions"
                    aria-label="Export VTT captions"
                    className="flex min-h-[44px] min-w-[44px] px-2.5 items-center justify-center rounded-lg border border-white/15 bg-white/[0.05] text-xs font-mono text-zinc-200 hover:border-white/40 transition-colors"
                  >
                    VTT
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyScript}
                    title="Copy script text"
                    aria-label="Copy script text"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-white/[0.05] text-zinc-200 hover:border-white/40 transition-colors"
                  >
                    {copiedScript ? <Check className="size-4" /> : <Copy className="size-4" />}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
