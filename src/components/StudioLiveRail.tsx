import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Bookmark,
  Download,
  FileText,
  FolderKanban,
  Mic,
  Music2,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { CustomStudioPreset } from '../lib/studioExtras';
import { LoadingWaveInline } from './LoadingWave';

export interface BlueprintRow {
  stepNum: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
  value: string;
}

interface StudioLiveRailProps {
  rows: BlueprintRow[];
  activeStep: number;
  wordCount: number;
  pauseCount: number;
  estSeconds: number;
  pronunciationMatchCount: number;
  pronunciationRuleCount: number;
  chapterCount: number;
  hasValidContent: boolean;
  isGenerating: boolean;
  isTestingLine: boolean;
  testLineUrl: string | null;
  testLinePlaying: boolean;
  isBatchExporting: boolean;
  batchProgressLabel: string;
  customPresets: CustomStudioPreset[];
  onJumpToStep: (step: 1 | 2 | 3 | 4 | 5 | 6) => void;
  onTestLine: () => void;
  onToggleTestLinePlay: () => void;
  onBatchExportZip: () => void;
  onSavePreset: (name: string) => void;
  onApplyPreset: (preset: CustomStudioPreset) => void;
  onDeletePreset: (id: string) => void;
  onGenerate: () => void;
}

const STEP_ICONS: Record<BlueprintRow['stepNum'], typeof FolderKanban> = {
  1: FolderKanban,
  2: FileText,
  3: Mic,
  4: AudioLines,
  5: Music2,
  6: SlidersHorizontal,
};

export function StudioLiveRail({
  rows,
  activeStep,
  wordCount,
  pauseCount,
  estSeconds,
  pronunciationMatchCount,
  pronunciationRuleCount,
  chapterCount,
  hasValidContent,
  isGenerating,
  isTestingLine,
  testLineUrl,
  testLinePlaying,
  isBatchExporting,
  batchProgressLabel,
  customPresets,
  onJumpToStep,
  onTestLine,
  onToggleTestLinePlay,
  onBatchExportZip,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
  onGenerate,
}: StudioLiveRailProps) {
  const [presetName, setPresetName] = useState('');
  const [presetsOpen, setPresetsOpen] = useState(false);
  const railRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!presetsOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (railRef.current && !railRef.current.contains(event.target as Node)) {
        setPresetsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPresetsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [presetsOpen]);

  const handleSave = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSavePreset(trimmed);
    setPresetName('');
  };

  const getStepTooltip = (row: BlueprintRow) => {
    if (row.stepNum === 2) {
      const extras = [
        `${wordCount} words`,
        `~${estSeconds}s`,
        pauseCount > 0 ? `${pauseCount} pauses` : null,
        pronunciationRuleCount > 0
          ? `${pronunciationMatchCount || pronunciationRuleCount} fixes`
          : null,
      ].filter(Boolean);
      return `0${row.stepNum} ${row.label} — ${extras.join(' · ')}`;
    }
    return `0${row.stepNum} ${row.label} — ${row.value}`;
  };

  return (
    <aside
      ref={railRef}
      aria-label="Quick studio controls"
      className="relative z-20 @[760px]:sticky @[760px]:top-4 shrink-0"
    >
      {/* Attached Icon-Only Mini Rail */}
      <div className="vw-glass rounded-b-2xl rounded-t-none border-t-0 @[760px]:rounded-l-none @[760px]:rounded-r-2xl @[760px]:border-t @[760px]:border-l-0 bg-black/35">
        <div className="flex flex-row @[760px]:flex-col items-center justify-between @[760px]:justify-start gap-1 overflow-x-auto @[760px]:overflow-visible px-2 py-2 @[760px]:px-1.5 @[760px]:py-2.5">
          {/* Step Jump Icons (1-6) */}
          {rows.map((row) => {
            const Icon = STEP_ICONS[row.stepNum];
            const isCurrent = activeStep === row.stepNum;
            const isDone = activeStep > row.stepNum;
            const tooltip = getStepTooltip(row);
            return (
              <button
                key={row.stepNum}
                type="button"
                onClick={() => onJumpToStep(row.stepNum)}
                title={tooltip}
                aria-label={tooltip}
                aria-current={isCurrent ? 'step' : undefined}
                className={`relative flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl transition-colors ${
                  isCurrent
                    ? 'bg-white text-black shadow-sm'
                    : isDone
                      ? 'text-zinc-100 hover:bg-white/[0.12]'
                      : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <Icon className="size-[18px]" />
                {isDone && !isCurrent && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 top-2 size-1.5 rounded-full bg-white/80"
                  />
                )}
              </button>
            );
          })}

          {/* Divider */}
          <div
            aria-hidden="true"
            className="mx-0.5 h-6 w-px shrink-0 bg-white/15 @[760px]:mx-0 @[760px]:my-1.5 @[760px]:h-px @[760px]:w-7"
          />

          {/* Test Line Preview Icon */}
          <button
            type="button"
            disabled={isTestingLine || isGenerating || isBatchExporting}
            onClick={onTestLine}
            title={isTestingLine ? 'Generating voice preview...' : 'Test line preview'}
            aria-label={isTestingLine ? 'Generating voice preview' : 'Test line preview'}
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-zinc-200 hover:bg-white/[0.12] hover:text-white disabled:opacity-40 transition-colors"
          >
            {isTestingLine ? <LoadingWaveInline /> : <Volume2 className="size-[18px]" />}
          </button>

          {/* Play / Pause Preview Icon (only when preview is ready) */}
          {testLineUrl && (
            <button
              type="button"
              onClick={onToggleTestLinePlay}
              title={testLinePlaying ? 'Pause voice preview' : 'Play voice preview'}
              aria-label={testLinePlaying ? 'Pause voice preview' : 'Play voice preview'}
              className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/15 text-white hover:bg-white hover:text-black transition-colors"
            >
              {testLinePlaying ? (
                <Pause className="size-4 fill-current" />
              ) : (
                <Play className="size-4 fill-current ml-0.5" />
              )}
            </button>
          )}

          {/* Batch Export ZIP Icon */}
          <button
            type="button"
            disabled={!hasValidContent || isBatchExporting || isGenerating}
            onClick={onBatchExportZip}
            title={
              isBatchExporting
                ? batchProgressLabel || 'Exporting chapters ZIP...'
                : `Export ${chapterCount} chapter${chapterCount === 1 ? '' : 's'} as ZIP`
            }
            aria-label={
              isBatchExporting
                ? batchProgressLabel || 'Exporting chapters ZIP'
                : `Export ${chapterCount} chapter${chapterCount === 1 ? '' : 's'} as ZIP`
            }
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-zinc-200 hover:bg-white/[0.12] hover:text-white disabled:opacity-40 transition-colors"
          >
            {isBatchExporting ? <LoadingWaveInline /> : <Download className="size-[18px]" />}
          </button>

          {/* Custom Presets Popover Toggle Icon */}
          <button
            type="button"
            onClick={() => setPresetsOpen((prev) => !prev)}
            title={`Custom presets (${customPresets.length})`}
            aria-label={`Custom presets (${customPresets.length})`}
            aria-expanded={presetsOpen}
            className={`relative flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl transition-colors ${
              presetsOpen
                ? 'bg-white/20 text-white'
                : 'text-zinc-200 hover:bg-white/[0.12] hover:text-white'
            }`}
          >
            <Bookmark className="size-[18px]" />
            {customPresets.length > 0 && (
              <span
                aria-hidden="true"
                className="absolute right-2 top-2 size-1.5 rounded-full bg-white"
              />
            )}
          </button>

          {/* Primary Generate Voice Icon */}
          <button
            type="button"
            disabled={!hasValidContent || isGenerating || isBatchExporting}
            onClick={onGenerate}
            title={isGenerating ? 'Generating voice...' : 'Generate Voice (⌘↵)'}
            aria-label={isGenerating ? 'Generating voice' : 'Generate Voice'}
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-white text-black hover:bg-zinc-200 disabled:opacity-40 transition-colors @[760px]:mt-1"
          >
            {isGenerating ? (
              <LoadingWaveInline tone="dark" />
            ) : (
              <Sparkles className="size-[18px]" />
            )}
          </button>
        </div>
      </div>

      {/* On-Demand Anchored Custom Presets Popover (outside scrolling container) */}
      {presetsOpen && (
        <div
          role="dialog"
          aria-label="Custom presets"
          className="vw-glass absolute bottom-full right-0 mb-2 z-40 w-[min(calc(100vw-2rem),300px)] rounded-2xl border border-white/20 bg-[#0d0d12]/98 p-4 shadow-2xl space-y-3 @[760px]:top-0 @[760px]:bottom-auto @[760px]:right-full @[760px]:mb-0 @[760px]:mr-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Bookmark className="size-4 text-zinc-200" />
              <h3 className="text-xs font-semibold text-white">Custom Presets</h3>
            </div>
            <button
              type="button"
              onClick={() => setPresetsOpen(false)}
              aria-label="Close custom presets"
              className="flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white transition-colors"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSave();
                }
              }}
              placeholder="Save current setup..."
              aria-label="Custom preset name"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[#27272a] bg-[#09090b] px-3 text-xs text-white placeholder:text-zinc-400 outline-none focus:border-white/45"
            />
            <button
              type="button"
              disabled={!presetName.trim()}
              onClick={handleSave}
              aria-label="Save custom preset"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-white/20 bg-white/[0.08] px-3 text-xs font-medium text-white hover:bg-white hover:text-black disabled:opacity-40 transition-colors shrink-0"
            >
              <Plus className="size-4" />
            </button>
          </div>

          {customPresets.length === 0 ? (
            <p className="text-xs leading-relaxed text-zinc-300">
              Save your voice, tone, background sound, speed, and pitch for one-click recall.
            </p>
          ) : (
            <div className="cadence-scroll max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
              {customPresets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#09090b] pl-3 pr-1 py-1 hover:border-white/35 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onApplyPreset(preset);
                      setPresetsOpen(false);
                    }}
                    className="min-h-[44px] min-w-0 flex-1 text-left flex flex-col justify-center"
                  >
                    <p className="truncate text-xs font-medium text-white">{preset.name}</p>
                    <p className="truncate font-mono text-xs text-zinc-300">
                      {preset.voiceId} · {preset.emotion} · {preset.speed.toFixed(2)}x
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePreset(preset.id)}
                    aria-label={`Delete preset ${preset.name}`}
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-red-300 transition-colors"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
