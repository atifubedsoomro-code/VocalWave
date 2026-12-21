import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eraser,
  Loader2,
  Music2,
  Play,
  Square,
  X,
} from 'lucide-react';
import {
  BACKGROUND_SOUND_OPTIONS,
  CATEGORY_OPTIONS,
  DELIVERY_STYLE_OPTIONS,
  LANGUAGE_OPTIONS,
  VOICE_OPTIONS,
} from '../data/presets';
import { base64ToWavBlob } from '../lib/offlineDb';
import type {
  BackgroundSound,
  BriefingCategory,
  BriefingMode,
  DeliveryStyle,
  GeminiVoice,
  LanguageCode,
} from '../types/briefing';
import { RangeSlider } from './liquid-glass/controls/RangeSlider';
import { GlassActionButton } from './liquid-glass/glass-action-button';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { toast } from './liquid-glass/glass-toast';

export interface ComposeRequest {
  title: string;
  sourceText: string;
  mode: BriefingMode;
  voice: GeminiVoice;
  secondaryVoice: GeminiVoice;
  language: LanguageCode;
  category: BriefingCategory;
  deliveryStyle: DeliveryStyle;
  stability: number;
  backgroundSound: BackgroundSound;
  backgroundVolume: number;
  targetMinutes: number;
}

export interface GenerationStepStatus {
  step: number;
  label: string;
  detail: string;
  status: 'pending' | 'active' | 'done' | 'error';
}

export interface GenerationProgressState {
  isGenerating: boolean;
  steps: GenerationStepStatus[];
  errorMessage?: string | null;
}

interface BriefingComposerProps {
  mode: BriefingMode;
  voice: GeminiVoice;
  secondaryVoice: GeminiVoice;
  language: LanguageCode;
  category: BriefingCategory;
  targetMinutes: number;
  generationState: GenerationProgressState;
  onModeChange: (mode: BriefingMode) => void;
  onVoiceChange: (voice: GeminiVoice) => void;
  onSecondaryVoiceChange: (voice: GeminiVoice) => void;
  onLanguageChange: (language: LanguageCode) => void;
  onCategoryChange: (category: BriefingCategory) => void;
  onTargetMinutesChange: (minutes: number) => void;
  onGenerate: (req: ComposeRequest) => Promise<void>;
  onCancelGeneration: () => void;
  onDismissProgress: () => void;
}

type ComposerStep = '1' | '2' | '3';

const MODE_OPTIONS = [
  { value: 'verbatim', label: 'Voiceover / Script' },
  { value: 'briefing', label: 'Quick Summary' },
  { value: 'dialogue', label: 'Two-Host' },
] as const;

const DURATION_OPTIONS = [
  { value: '1', label: '1 min' },
  { value: '2', label: '2 min' },
  { value: '4', label: '4 min' },
] as const;

export function BriefingComposer({
  mode,
  voice,
  secondaryVoice,
  language,
  category,
  targetMinutes,
  generationState,
  onModeChange,
  onVoiceChange,
  onSecondaryVoiceChange,
  onLanguageChange,
  onCategoryChange,
  onTargetMinutesChange,
  onGenerate,
  onCancelGeneration,
  onDismissProgress,
}: BriefingComposerProps) {
  const [step, setStep] = useState<ComposerStep>('1');
  const [title, setTitle] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [deliveryStyle, setDeliveryStyle] = useState<DeliveryStyle>('natural');
  const [stability, setStability] = useState<number>(65);
  const [backgroundSound, setBackgroundSound] = useState<BackgroundSound>('none');
  const [backgroundVolume, setBackgroundVolume] = useState<number>(18);
  const [resetKey, setResetKey] = useState(0);

  // Voice audition preview playback state
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const [previewLoadingVoice, setPreviewLoadingVoice] = useState<GeminiVoice | null>(null);
  const [previewPlayingVoice, setPreviewPlayingVoice] = useState<GeminiVoice | null>(null);

  useEffect(() => {
    return () => {
      previewAudioRef.current?.pause();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const stopPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setPreviewPlayingVoice(null);
  };

  const handleAuditionVoice = async (targetVoice: GeminiVoice) => {
    if (previewPlayingVoice === targetVoice) {
      stopPreview();
      return;
    }
    stopPreview();
    setPreviewLoadingVoice(targetVoice);
    try {
      const res = await fetch('/api/voice/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voice: targetVoice,
          language,
          deliveryStyle,
          backgroundSound,
          backgroundVolume,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Voice audition unavailable.' }));
        throw new Error(err.error || 'Voice audition unavailable.');
      }
      const data = (await res.json()) as { audioBase64: string; mimeType?: string };
      const blob = base64ToWavBlob(data.audioBase64, data.mimeType || 'audio/wav');
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;

      if (!previewAudioRef.current) {
        previewAudioRef.current = new Audio();
      }
      const audio = previewAudioRef.current;
      audio.src = url;
      audio.onended = () => setPreviewPlayingVoice(null);
      audio.onerror = () => setPreviewPlayingVoice(null);
      await audio.play();
      setPreviewPlayingVoice(targetVoice);
    } catch (err) {
      toast.error('Voice audition failed', {
        description: err instanceof Error ? err.message : 'Unable to preview voice.',
      });
    } finally {
      setPreviewLoadingVoice(null);
    }
  };

  const trimmedLength = sourceText.trim().length;
  const wordCount = useMemo(() => {
    const trimmed = sourceText.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [sourceText]);

  const estimatedReadMin = Math.max(1, Math.round(wordCount / 160));
  const hasValidContent = trimmedLength >= 5;
  const canGenerate = hasValidContent && !generationState.isGenerating;

  const secondarySelectOptions = useMemo(
    () =>
      VOICE_OPTIONS.map((v) => ({
        value: v.value,
        label: `${v.label} · ${v.description.split(' · ')[0]}`,
        disabled: v.value === voice,
      })),
    [voice]
  );

  const languageSelectOptions = useMemo(
    () =>
      LANGUAGE_OPTIONS.map((l) => ({
        value: l.value,
        label: `${l.label} (${l.nativeName})`,
      })),
    []
  );

  const categorySelectOptions = useMemo(
    () =>
      CATEGORY_OPTIONS.map((c) => ({
        value: c.value,
        label: c.label,
      })),
    []
  );

  const backgroundSelectOptions = useMemo(
    () =>
      BACKGROUND_SOUND_OPTIONS.map((b) => ({
        value: b.value,
        label: `${b.label} — ${b.description}`,
      })),
    []
  );

  const activeLanguageLabel =
    LANGUAGE_OPTIONS.find((l) => l.value === language)?.label ?? language;
  const activeModeLabel =
    MODE_OPTIONS.find((m) => m.value === mode)?.label ?? mode;
  const activeDeliveryLabel =
    DELIVERY_STYLE_OPTIONS.find((d) => d.value === deliveryStyle)?.label ?? deliveryStyle;
  const activeBackgroundLabel =
    BACKGROUND_SOUND_OPTIONS.find((b) => b.value === backgroundSound)?.label ?? 'None';

  const handleClear = () => {
    stopPreview();
    setTitle('');
    setSourceText('');
    setStep('1');
    setResetKey((k) => k + 1);
  };

  const handleAction = async () => {
    if (!hasValidContent) {
      setStep('1');
      throw new Error('Please enter at least 5 characters before creating audio.');
    }
    stopPreview();
    await onGenerate({
      title: title.trim(),
      sourceText: sourceText.trim(),
      mode,
      voice,
      secondaryVoice,
      language,
      category,
      deliveryStyle,
      stability,
      backgroundSound,
      backgroundVolume,
      targetMinutes,
    });
  };

  return (
    <section
      id="studio-section"
      aria-label="Create speech and voiceover audio"
      className="flex flex-1 flex-col gap-4 rounded-2xl border border-white/12 cadence-card p-4 sm:p-5"
    >
      {/* Header & Stepper */}
      <div className="flex flex-col gap-3 border-b border-white/10 pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm sm:text-base font-semibold tracking-tight text-white">
              Voiceover &amp; Briefing Studio
            </h2>
            <p className="text-xs text-zinc-400">
              {step === '1'
                ? 'Step 1 of 3 — Enter a voiceover script, article, or notes.'
                : step === '2'
                  ? 'Step 2 of 3 — Audition voices, style, and optional background sound.'
                  : 'Step 3 of 3 — Review your mix settings and create audio.'}
            </p>
          </div>

          {(title || sourceText) && !generationState.isGenerating && (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-zinc-900 text-zinc-300 border border-white/12"
              onClick={handleClear}
              icon={<Eraser />}
              iconPosition="start"
            >
              Reset
            </GlassButton>
          )}
        </div>

        <div className="overflow-x-auto pb-0.5">
          <GlassTabs
            aria-label="Creation steps"
            size="sm"
            value={step}
            onValueChange={(next) => {
              if (next !== '1' && !hasValidContent) return;
              setStep(next as ComposerStep);
            }}
            highlightClassName="bg-white text-black"
            className="bg-zinc-900/90 border border-white/12"
            options={[
              { value: '1', label: '1. Script / Text' },
              { value: '2', label: '2. Voice & Mix', disabled: !hasValidContent },
              { value: '3', label: '3. Create Audio', disabled: !hasValidContent },
            ]}
          />
        </div>
      </div>

      {/* STEP 1: Content, Language & Category */}
      {step === '1' && (
        <div className="flex flex-1 flex-col gap-3.5">
          <GlassInput
            size="md"
            material="tinted"
            className="w-full bg-zinc-900 text-white border border-white/15"
            value={title}
            onValueChange={setTitle}
            placeholder="Project or track title (optional)"
            clearLabel="Clear title"
          />

          <div className="flex flex-1 min-h-[180px] flex-col">
            <textarea
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              maxLength={35000}
              placeholder="Write a voiceover script, YouTube narration, game dialogue, or paste any article (supports <breath>, <laugh>, or natural punctuation)..."
              aria-label="Script or article text"
              className="cadence-scroll h-full min-h-[180px] w-full flex-1 resize-y rounded-2xl border border-white/12 bg-black px-3.5 py-3 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1 font-mono text-[11px] text-zinc-500">
              <span className="tabular-nums">
                {sourceText.length.toLocaleString()} / 35,000 chars · {wordCount.toLocaleString()} words
                {wordCount > 0 ? ` · ~${estimatedReadMin} min` : ''}
              </span>
              <span>
                {hasValidContent
                  ? 'Ready for Voice & Mix'
                  : `${Math.max(0, 5 - trimmedLength)} more characters needed`}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <GlassSelect
              label="Spoken Language"
              value={language}
              onValueChange={(v) => {
                if (v) onLanguageChange(v as LanguageCode);
              }}
              options={languageSelectOptions}
              className="!w-full"
            />

            <GlassSelect
              label="Category"
              value={category}
              onValueChange={(v) => {
                if (v) onCategoryChange(v as BriefingCategory);
              }}
              options={categorySelectOptions}
              className="!w-full"
            />
          </div>

          <div className="flex items-center justify-end pt-1">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white text-black"
              disabled={!hasValidContent}
              icon={<ArrowRight />}
              iconPosition="end"
              onClick={() => setStep('2')}
            >
              Next: Voice &amp; Mix
            </GlassButton>
          </div>
        </div>
      )}

      {/* STEP 2: Voice Audition, Style, Stability & Optional Background Sound */}
      {step === '2' && (
        <div className="flex flex-1 flex-col gap-4">
          {/* Format & Target Duration */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-zinc-300">Output Mode</span>
              <GlassTabs
                aria-label="Output mode"
                size="sm"
                value={mode}
                onValueChange={(v) => onModeChange(v as BriefingMode)}
                highlightClassName="bg-white text-black"
                className="bg-zinc-900/90 border border-white/12"
                options={MODE_OPTIONS}
              />
            </div>

            {mode !== 'verbatim' && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-zinc-300">Duration</span>
                <GlassTabs
                  aria-label="Target length"
                  size="sm"
                  value={String(targetMinutes)}
                  onValueChange={(v) => onTargetMinutesChange(Number(v))}
                  highlightClassName="bg-white text-black"
                  className="bg-zinc-900/90 border border-white/12"
                  options={DURATION_OPTIONS}
                />
              </div>
            )}
          </div>

          {/* Voice Library Cards with Live Audition Preview */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-300">
                {mode === 'dialogue' ? 'Lead Host Voice (Elena)' : 'Studio Voice'}
              </span>
              <span className="font-mono text-[11px] text-zinc-500">
                Preview includes selected style &amp; ambience
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {VOICE_OPTIONS.map((v) => {
                const selected = v.value === voice;
                const isPreviewing = previewPlayingVoice === v.value;
                const isLoadingPreview = previewLoadingVoice === v.value;
                return (
                  <div
                    key={v.value}
                    role="button"
                    tabIndex={0}
                    onClick={() => onVoiceChange(v.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onVoiceChange(v.value);
                      }
                    }}
                    className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                      selected
                        ? 'border-white/45 bg-white/[0.08]'
                        : 'border-white/10 bg-black/70 hover:border-white/20'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-white">{v.label}</div>
                      <div className="truncate text-[11px] text-zinc-400">{v.description}</div>
                    </div>

                    <GlassButton
                      size="sm"
                      material="tinted"
                      className={`shrink-0 ${
                        isPreviewing
                          ? 'bg-white text-black'
                          : 'bg-zinc-900 text-zinc-200 border border-white/15'
                      }`}
                      aria-label={isPreviewing ? `Stop ${v.label} preview` : `Preview ${v.label}`}
                      disabled={isLoadingPreview}
                      icon={
                        isLoadingPreview ? (
                          <Loader2 className="animate-spin" />
                        ) : isPreviewing ? (
                          <Square />
                        ) : (
                          <Play />
                        )
                      }
                      iconPosition="start"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAuditionVoice(v.value);
                      }}
                    >
                      {isPreviewing ? 'Stop' : 'Preview'}
                    </GlassButton>
                  </div>
                );
              })}
            </div>
          </div>

          {mode === 'dialogue' && (
            <GlassSelect
              label="Second Host Voice (Marcus)"
              value={secondaryVoice}
              onValueChange={(v) => {
                if (v) onSecondaryVoiceChange(v as GeminiVoice);
              }}
              options={secondarySelectOptions}
              className="!w-full"
            />
          )}

          {/* Voice Settings + Optional Background Ambience */}
          <div className="rounded-2xl border border-white/10 bg-black/70 p-3.5 space-y-3.5">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-zinc-300">Delivery Style</span>
              <div className="overflow-x-auto">
                <GlassTabs
                  aria-label="Delivery style"
                  size="sm"
                  value={deliveryStyle}
                  onValueChange={(v) => setDeliveryStyle(v as DeliveryStyle)}
                  highlightClassName="bg-white text-black"
                  className="bg-zinc-900/90 border border-white/12"
                  options={DELIVERY_STYLE_OPTIONS}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1 [&>div]:!max-w-none">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Voice Stability</span>
                <span className="font-mono font-medium tabular-nums text-zinc-200">
                  {stability}% · {stability >= 75 ? 'Consistent' : stability <= 35 ? 'More Expressive' : 'Balanced'}
                </span>
              </div>
              <RangeSlider
                label=""
                min={0}
                max={100}
                step={5}
                value={stability}
                onChange={setStability}
                size="sm"
                color="#ffffff"
                showValue={false}
                theme="dark"
              />
            </div>

            {/* Optional Background Sound */}
            <div className="border-t border-white/10 pt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                  <Music2 className="size-3.5 text-zinc-400" />
                  <span>Background Sound (Optional)</span>
                </span>
                <span className="font-mono text-[11px] text-zinc-500">
                  {backgroundSound === 'none' ? 'Off · Pure voice' : `Mixed at ${backgroundVolume}%`}
                </span>
              </div>

              <GlassSelect
                label=""
                value={backgroundSound}
                onValueChange={(v) => {
                  if (v) setBackgroundSound(v as BackgroundSound);
                }}
                options={backgroundSelectOptions}
                className="!w-full"
              />

              {backgroundSound !== 'none' && (
                <div className="flex flex-col gap-1 [&>div]:!max-w-none">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Background Ambience Level</span>
                    <span className="font-mono font-medium tabular-nums text-zinc-200">
                      {backgroundVolume}%
                    </span>
                  </div>
                  <RangeSlider
                    label=""
                    min={5}
                    max={45}
                    step={1}
                    value={backgroundVolume}
                    onChange={setBackgroundVolume}
                    size="sm"
                    color="#ffffff"
                    showValue={false}
                    theme="dark"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-zinc-900 text-zinc-200 border border-white/15"
              icon={<ArrowLeft />}
              iconPosition="start"
              onClick={() => setStep('1')}
            >
              Back
            </GlassButton>

            <GlassButton
              size="md"
              material="tinted"
              className="bg-white text-black"
              icon={<ArrowRight />}
              iconPosition="end"
              onClick={() => {
                stopPreview();
                setStep('3');
              }}
            >
              Next: Review &amp; Create
            </GlassButton>
          </div>
        </div>
      )}

      {/* STEP 3: Review Summary, Live Progress & Create */}
      {step === '3' && (
        <div className="flex flex-1 flex-col gap-4">
          <div className="rounded-2xl border border-white/10 bg-black/75 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-500">Title</span>
              <span className="font-medium text-white truncate max-w-[65%]">
                {title.trim() || 'Auto-generated from script'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-500">Script / Source</span>
              <span className="font-mono text-zinc-200 tabular-nums">
                {wordCount.toLocaleString()} words · {category}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-500">Language &amp; Mode</span>
              <span className="font-mono text-zinc-200">
                {activeLanguageLabel} · {activeModeLabel}
                {mode !== 'verbatim' ? ` (${targetMinutes} min)` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-500">Voice &amp; Style</span>
              <span className="font-mono text-zinc-200">
                {mode === 'dialogue' ? `${voice} & ${secondaryVoice}` : voice} · {activeDeliveryLabel} ({stability}%)
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-500">Background Sound</span>
              <span className="font-mono text-zinc-200">
                {activeBackgroundLabel}
                {backgroundSound !== 'none' ? ` (${backgroundVolume}%)` : ''}
              </span>
            </div>
          </div>

          {generationState.steps.length > 0 && (
            <div
              aria-live="polite"
              className="rounded-2xl border border-white/12 bg-black/90 p-3.5 sm:p-4"
            >
              <div className="mb-2.5 flex items-center justify-between gap-3">
                <span className="font-display text-xs font-semibold text-white">
                  {generationState.isGenerating
                    ? 'Creating Your Audio'
                    : generationState.errorMessage
                      ? 'Generation Paused'
                      : 'Audio Ready'}
                </span>

                {generationState.isGenerating ? (
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-zinc-900 text-zinc-200 border border-white/15"
                    icon={<X />}
                    iconPosition="start"
                    onClick={onCancelGeneration}
                  >
                    Cancel
                  </GlassButton>
                ) : (
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-zinc-900 text-zinc-300 border border-white/15"
                    onClick={onDismissProgress}
                  >
                    Hide
                  </GlassButton>
                )}
              </div>

              <ol className="space-y-2">
                {generationState.steps.map((s) => (
                  <li
                    key={s.step}
                    className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-xs transition-colors ${
                      s.status === 'active'
                        ? 'border-white/30 bg-white/[0.06] text-white'
                        : s.status === 'done'
                          ? 'border-white/10 bg-zinc-950/60 text-zinc-300'
                          : s.status === 'error'
                            ? 'border-white/25 bg-zinc-900 text-zinc-200'
                            : 'border-white/[0.06] bg-black/40 text-zinc-500'
                    }`}
                  >
                    <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-white/20">
                      {s.status === 'done' ? (
                        <Check className="size-3 text-white" />
                      ) : s.status === 'active' ? (
                        <Loader2 className="size-3 animate-spin text-white" />
                      ) : s.status === 'error' ? (
                        <X className="size-3 text-white" />
                      ) : (
                        <span className="font-mono text-[9px]">{s.step}</span>
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          Step {s.step}: {s.label}
                        </span>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          {s.status === 'active'
                            ? 'Working'
                            : s.status === 'done'
                              ? 'Done'
                              : s.status === 'error'
                                ? 'Stopped'
                                : 'Next'}
                        </span>
                      </div>
                      {s.detail && <p className="mt-0.5 text-[11px] text-zinc-400">{s.detail}</p>}
                    </div>
                  </li>
                ))}
              </ol>

              {generationState.errorMessage && (
                <p className="mt-2.5 text-xs text-zinc-300">{generationState.errorMessage}</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-zinc-900 text-zinc-200 border border-white/15"
              disabled={generationState.isGenerating}
              icon={<ArrowLeft />}
              iconPosition="start"
              onClick={() => setStep('2')}
            >
              Back
            </GlassButton>

            <GlassActionButton
              key={resetKey}
              size="md"
              material="tinted"
              className="bg-white text-black"
              disabled={!canGenerate}
              pendingLabel="Creating..."
              successLabel="Added"
              errorLabel="Try Again"
              resetAfter={2000}
              onAction={handleAction}
            >
              Create Audio
            </GlassActionButton>
          </div>
        </div>
      )}
    </section>
  );
}
