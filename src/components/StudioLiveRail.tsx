import { useState } from 'react';
import {
  Bookmark,
  Download,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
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

  const handleSave = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSavePreset(trimmed);
    setPresetName('');
  };

  return (
    <aside
      aria-label="Live session blueprint"
      className="flex flex-col gap-4 @[1020px]:sticky @[1020px]:top-4"
    >
      {/* Blueprint Summary + Live Metrics */}
      <div className="vw-glass rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#a1a1aa]">
              Live Session
            </p>
            <h2 className="text-sm font-semibold text-white">Blueprint</h2>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-zinc-300">
            ~{estSeconds}s
          </span>
        </div>

        {/* Live Numeric Metrics */}
        <div className="grid grid-cols-3 divide-x divide-white/10 border-b border-white/10 bg-black/25">
          <div className="px-3 py-2.5 text-center">
            <p className="font-mono text-sm font-semibold text-white tabular-nums">{wordCount}</p>
            <p className="text-[10px] text-[#a1a1aa]">Words</p>
          </div>
          <div className="px-3 py-2.5 text-center">
            <p className="font-mono text-sm font-semibold text-white tabular-nums">{pauseCount}</p>
            <p className="text-[10px] text-[#a1a1aa]">Pauses</p>
          </div>
          <div className="px-3 py-2.5 text-center">
            <p className="font-mono text-sm font-semibold text-white tabular-nums">
              {pronunciationRuleCount}
            </p>
            <p className="text-[10px] text-[#a1a1aa]">
              {pronunciationMatchCount > 0 ? `${pronunciationMatchCount} hits` : 'Fixes'}
            </p>
          </div>
        </div>

        {/* Clickable Jump Rows */}
        <div className="divide-y divide-white/[0.08]">
          {rows.map((row) => {
            const isCurrent = activeStep === row.stepNum;
            return (
              <button
                key={row.label}
                type="button"
                onClick={() => onJumpToStep(row.stepNum)}
                className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                  isCurrent ? 'bg-white/[0.07]' : 'hover:bg-white/[0.04]'
                }`}
              >
                <span className="text-[11px] text-[#a1a1aa] shrink-0">
                  <span className="font-mono mr-1.5 text-zinc-500">0{row.stepNum}</span>
                  {row.label}
                </span>
                <span className="truncate text-xs font-medium text-white">{row.value}</span>
              </button>
            );
          })}
        </div>

        {/* Primary Always-Visible Generate Action */}
        <div className="border-t border-white/10 p-4 space-y-2.5 bg-black/20">
          <button
            type="button"
            disabled={!hasValidContent || isGenerating || isBatchExporting}
            onClick={onGenerate}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-40 transition-colors"
          >
            {isGenerating ? (
              <>
                <LoadingWaveInline tone="dark" />
                <span>Generating...</span>
              </>
            ) : (
              <>
                <Sparkles className="size-3.5" />
                <span>Generate Voice</span>
                <kbd className="ml-1 hidden sm:inline-flex items-center rounded border border-black/20 bg-black/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-black/75">
                  ⌘↵
                </kbd>
              </>
            )}
          </button>

          {/* Test Line Preview + Batch Chapters ZIP */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isTestingLine || isGenerating || isBatchExporting}
              onClick={onTestLine}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#09090b] px-3 py-2 text-[11px] font-medium text-white hover:border-white/40 disabled:opacity-40 transition-colors"
            >
              {isTestingLine ? (
                <LoadingWaveInline />
              ) : (
                <Volume2 className="size-3.5 shrink-0" />
              )}
              <span className="truncate">{isTestingLine ? 'Testing...' : 'Test Line'}</span>
            </button>

            <button
              type="button"
              disabled={!hasValidContent || isBatchExporting || isGenerating}
              onClick={onBatchExportZip}
              title={`Export ${chapterCount} chapter${chapterCount === 1 ? '' : 's'} as MP3 files in a ZIP`}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#09090b] px-3 py-2 text-[11px] font-medium text-white hover:border-white/40 disabled:opacity-40 transition-colors"
            >
              {isBatchExporting ? (
                <LoadingWaveInline />
              ) : (
                <Download className="size-3.5 shrink-0" />
              )}
              <span className="truncate">
                {isBatchExporting
                  ? batchProgressLabel || 'Zipping...'
                  : `ZIP (${chapterCount})`}
              </span>
            </button>
          </div>

          {testLineUrl && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#09090b] px-3 py-2">
              <button
                type="button"
                onClick={onToggleTestLinePlay}
                className="flex size-7 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 transition-colors shrink-0"
                aria-label={testLinePlaying ? 'Pause test line' : 'Play test line'}
              >
                {testLinePlaying ? (
                  <Pause className="size-3 fill-current" />
                ) : (
                  <Play className="size-3 fill-current ml-0.5" />
                )}
              </button>
              <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-300">
                1-sentence voice check ready
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Saved Custom Presets */}
      <div className="vw-glass rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Bookmark className="size-3.5 text-zinc-300" />
            <h3 className="text-xs font-semibold text-white">Custom Presets</h3>
          </div>
          <span className="font-mono text-[10px] tabular-nums text-[#a1a1aa]">
            {customPresets.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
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
            className="min-w-0 flex-1 rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/40"
          />
          <button
            type="button"
            disabled={!presetName.trim()}
            onClick={handleSave}
            aria-label="Save custom preset"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 text-[11px] font-medium text-white hover:bg-white hover:text-black disabled:opacity-35 transition-colors shrink-0"
          >
            <Plus className="size-3" />
            Save
          </button>
        </div>

        {customPresets.length === 0 ? (
          <p className="text-[11px] leading-relaxed text-[#a1a1aa]">
            Save your favorite voice, tone, ambience, speed, and pitch combinations for one-click recall.
          </p>
        ) : (
          <div className="cadence-scroll max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
            {customPresets.map((preset) => (
              <div
                key={preset.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#09090b] px-2.5 py-2 hover:border-white/30 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onApplyPreset(preset)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-xs font-medium text-white">{preset.name}</p>
                  <p className="truncate font-mono text-[10px] text-[#a1a1aa]">
                    {preset.voiceId} · {preset.emotion} · {preset.speed.toFixed(2)}x
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => onDeletePreset(preset.id)}
                  aria-label={`Delete preset ${preset.name}`}
                  className="flex size-6 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-white/10 hover:text-red-300 transition-colors"
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
