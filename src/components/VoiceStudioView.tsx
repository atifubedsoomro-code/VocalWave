import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Film,
  Pause,
  Play,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import {
  BACKGROUND_SOUND_OPTIONS,
  DELIVERY_STYLE_OPTIONS,
  EMOTION_OPTIONS,
  LANGUAGE_OPTIONS,
  PURPOSE_PRESETS,
  VOICE_CATALOG,
} from '../data/presets';
import {
  playBackgroundSoundDemo,
  stopBackgroundSoundDemo,
} from '../lib/ambientDemoPlayer';
import type {
  BackgroundSound,
  DeliveryStyle,
  EmotionTag,
  GeminiVoice,
  LanguageCode,
  PurposePresetId,
} from '../types/briefing';
import { HeroWaveformCanvas } from './HeroWaveformCanvas';
import { InteractiveCtaButton, SplitActionButton } from './StudioButtons';
import { toast } from './liquid-glass/glass-toast';

export interface StudioGeneratePayload {
  title: string;
  text: string;
  voiceId: GeminiVoice;
  language: LanguageCode;
  purpose: PurposePresetId;
  deliveryStyle: DeliveryStyle;
  emotion: EmotionTag;
  stability: number;
  speed: number;
  pitch: number;
  backgroundSound: BackgroundSound;
  backgroundVolume: number;
}

interface VoiceStudioViewProps {
  initialVoiceId?: GeminiVoice;
  isGenerating: boolean;
  playingDemoVoiceId: string | null;
  onPlayDemoVoice: (voiceId: GeminiVoice, demoUrl: string) => void;
  onGenerate: (payload: StudioGeneratePayload) => void;
  onOpenVoiceovers: () => void;
  onOpenVoicesCatalog: () => void;
}

export function VoiceStudioView({
  initialVoiceId,
  isGenerating,
  playingDemoVoiceId,
  onPlayDemoVoice,
  onGenerate,
  onOpenVoiceovers,
  onOpenVoicesCatalog,
}: VoiceStudioViewProps) {
  const [purpose, setPurpose] = useState<PurposePresetId>('youtube');
  const [scriptText, setScriptText] = useState(
    'Most creators spend hours editing visuals, yet viewers decide to stay within the first five seconds of sound. [0.5s] Turn any script into crisp, studio-grade voice narration in seconds.'
  );
  const [title, setTitle] = useState('');
  const [voiceId, setVoiceId] = useState<GeminiVoice>(initialVoiceId || 'Kore');
  const [language, setLanguage] = useState<LanguageCode>('en-US');
  const [deliveryStyle, setDeliveryStyle] = useState<DeliveryStyle>('storytelling');
  const [emotion, setEmotion] = useState<EmotionTag>('energetic');
  const [stability, setStability] = useState<number>(60);
  const [speed, setSpeed] = useState<number>(1.0);
  const [pitch, setPitch] = useState<number>(0);
  const [backgroundSound, setBackgroundSound] = useState<BackgroundSound>('none');
  const [backgroundVolume, setBackgroundVolume] = useState<number>(18);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [playingBgDemo, setPlayingBgDemo] = useState<BackgroundSound | null>(null);
  const [bgCategoryFilter, setBgCategoryFilter] = useState<
    'All' | 'Studio & Music' | 'Nature & Weather' | 'Urban & Foley' | 'Cinematic & Sci-Fi'
  >('All');

  useEffect(() => {
    if (initialVoiceId) {
      setVoiceId(initialVoiceId);
    }
  }, [initialVoiceId]);

  useEffect(() => {
    return () => {
      stopBackgroundSoundDemo();
    };
  }, []);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedVoice = VOICE_CATALOG.find((v) => v.id === voiceId) || VOICE_CATALOG[0];
  const wordCount = scriptText.trim() ? scriptText.trim().split(/\s+/).length : 0;
  const estSeconds = Math.max(1, Math.round((wordCount / Math.max(0.5, speed)) / 2.4));

  const applyPurposePreset = (presetId: PurposePresetId) => {
    setPurpose(presetId);
    const preset = PURPOSE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDeliveryStyle(preset.deliveryStyle);
    setEmotion(preset.emotion);
    setStability(preset.stability);
    setSpeed(preset.speed);
    setPitch(preset.pitch);
  };

  const handleLoadSample = () => {
    const preset = PURPOSE_PRESETS.find((p) => p.id === purpose) || PURPOSE_PRESETS[0];
    setScriptText(preset.sampleScript);
    setTitle(`${preset.category} Voiceover`);
  };

  const insertPauseTag = (tag: '[0.5s]' | '[1s]') => {
    const el = textareaRef.current;
    if (!el) {
      setScriptText((prev) => `${prev.trim()} ${tag} `);
      return;
    }
    const start = el.selectionStart ?? scriptText.length;
    const end = el.selectionEnd ?? scriptText.length;
    const next = `${scriptText.slice(0, start)} ${tag} ${scriptText.slice(end)}`.replace(/\s{2,}/g, ' ');
    setScriptText(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = Math.min(next.length, start + tag.length + 2);
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handleToggleBgDemo = async (targetSound: BackgroundSound) => {
    if (targetSound === 'none') {
      stopBackgroundSoundDemo();
      setPlayingBgDemo(null);
      return;
    }
    if (playingBgDemo === targetSound) {
      stopBackgroundSoundDemo();
      setPlayingBgDemo(null);
      return;
    }
    setBackgroundSound(targetSound);
    setPlayingBgDemo(targetSound);
    try {
      await playBackgroundSoundDemo(targetSound, backgroundVolume, () => {
        setPlayingBgDemo((curr) => (curr === targetSound ? null : curr));
      });
    } catch {
      setPlayingBgDemo(null);
      toast.error('Could not preview background sound');
    }
  };

  const handleSubmit = () => {
    if (scriptText.trim().length < 2 || isGenerating) return;
    stopBackgroundSoundDemo();
    setPlayingBgDemo(null);
    onGenerate({
      title: title.trim() || `${selectedVoice.name} · ${PURPOSE_PRESETS.find((p) => p.id === purpose)?.category || 'Voiceover'}`,
      text: scriptText,
      voiceId,
      language,
      purpose,
      deliveryStyle,
      emotion,
      stability,
      speed,
      pitch,
      backgroundSound,
      backgroundVolume,
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10">
      {/* Section A: Minimal Hero Header with Reactive Waveform Canvas */}
      <section className="vw-glass relative overflow-hidden rounded-2xl px-6 py-8 sm:px-8 sm:py-10">
        <HeroWaveformCanvas active={isGenerating || Boolean(playingDemoVoiceId)} />

        <div className="relative z-10 flex flex-col gap-4 max-w-2xl">
          <h1
            className="font-display text-3xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08]"
            style={{ textWrap: 'balance' }}
          >
            Studio AI voices and video voiceovers, built for zero friction.
          </h1>
          <p className="text-sm sm:text-base text-[#a1a1aa]">
            Direct scripts, sculpt delivery, and sync captions onto video right in your browser.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <InteractiveCtaButton
              label="Open Video Voiceovers"
              hoverLabel="Launch Timeline"
              icon={<Film className="size-3.5" />}
              onClick={onOpenVoiceovers}
            />
            <SplitActionButton
              variant="glass"
              label="Browse All Voices"
              icon={<ArrowRight className="size-4" />}
              onClick={onOpenVoicesCatalog}
            />
          </div>
        </div>
      </section>

      {/* Section B: Single-Focus Voice Generator Workspace */}
      <section aria-label="Voice generator studio" className="vw-glass rounded-2xl p-5 sm:p-6 space-y-5">
        {/* Purpose / Use-Case One-Click Presets */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#a1a1aa]">Use Case Preset</span>
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-white hover:text-zinc-300 transition-colors"
            >
              <Sparkles className="size-3.5" />
              Try Sample Script
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PURPOSE_PRESETS.map((preset) => {
              const active = purpose === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPurposePreset(preset.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-black'
                      : 'border border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:text-white hover:border-white/30'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Distraction-Free Script Editor */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Clip title (optional)"
              aria-label="Clip title"
              className="w-full sm:w-64 rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/40"
            />

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-[#a1a1aa] mr-1">Insert pause:</span>
              <button
                type="button"
                onClick={() => insertPauseTag('[0.5s]')}
                className="rounded-md border border-[#27272a] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200 hover:border-white/40 transition-colors"
              >
                +[0.5s]
              </button>
              <button
                type="button"
                onClick={() => insertPauseTag('[1s]')}
                className="rounded-md border border-[#27272a] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200 hover:border-white/40 transition-colors"
              >
                +[1s]
              </button>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            value={scriptText}
            onChange={(e) => setScriptText(e.target.value)}
            rows={6}
            maxLength={5000}
            aria-label="Voiceover script"
            placeholder="Write or paste your narration, dialogue, ad copy, or tutorial script..."
            className="cadence-scroll w-full resize-y rounded-xl border border-[#27272a] bg-[#09090b] p-4 text-sm sm:text-base leading-relaxed text-white placeholder:text-zinc-500 outline-none focus:border-white/40"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#a1a1aa] font-mono tabular-nums">
            <span>
              {scriptText.length.toLocaleString()} / 5,000 chars · {wordCount} words · ~{estSeconds}s audio
            </span>
            <span>
              {selectedVoice.name} · {selectedVoice.accent} · {emotion}
            </span>
          </div>
        </div>

        {/* Collapsible Studio Controls Drawer */}
        <div className="border-t border-[#27272a] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setControlsOpen((o) => !o)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#27272a] bg-[#09090b] px-3.5 py-2 text-xs font-medium text-white hover:border-white/35 transition-colors"
            >
              <SlidersHorizontal className="size-3.5" />
              <span>Studio Controls</span>
              <span className="text-[#a1a1aa] font-normal">
                · {selectedVoice.name} · {language}
              </span>
              {controlsOpen ? (
                <ChevronUp className="size-3.5 text-[#a1a1aa]" />
              ) : (
                <ChevronDown className="size-3.5 text-[#a1a1aa]" />
              )}
            </button>

            <SplitActionButton
              disabled={scriptText.trim().length < 2 || isGenerating}
              onClick={handleSubmit}
              label={isGenerating ? 'Generating...' : 'Generate'}
              icon={<Sparkles className="size-4" />}
            />
          </div>

          {controlsOpen && (
            <div className="mt-4 space-y-5 border-t border-white/12 pt-4">
              <div className="grid grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-3 gap-4">
                {/* Voice Selection */}
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-[#a1a1aa]">Voice</span>
                  <select
                    value={voiceId}
                    onChange={(e) => {
                      const next = e.target.value as GeminiVoice;
                      setVoiceId(next);
                      const profile = VOICE_CATALOG.find((v) => v.id === next);
                      if (profile) setLanguage(profile.languageCode);
                    }}
                    className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
                  >
                    {VOICE_CATALOG.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} — {v.gender} · {v.accent} · {v.tone}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Language */}
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-[#a1a1aa]">Language</span>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                    className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
                  >
                    {LANGUAGE_OPTIONS.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label} ({l.nativeName})
                      </option>
                    ))}
                  </select>
                </label>

                {/* Emotion Tag */}
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-[#a1a1aa]">Emotion Tag</span>
                  <select
                    value={emotion}
                    onChange={(e) => setEmotion(e.target.value as EmotionTag)}
                    className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
                  >
                    {EMOTION_OPTIONS.map((em) => (
                      <option key={em.value} value={em.value}>
                        {em.label}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Delivery Style */}
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-[#a1a1aa]">Delivery Style</span>
                  <select
                    value={deliveryStyle}
                    onChange={(e) => setDeliveryStyle(e.target.value as DeliveryStyle)}
                    className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
                  >
                    {DELIVERY_STYLE_OPTIONS.map((ds) => (
                      <option key={ds.value} value={ds.value}>
                        {ds.label}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Background Sound (Optional + 6.5s Demo Button) */}
                <div className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-[#a1a1aa]">
                    Background Sound ({BACKGROUND_SOUND_OPTIONS.length - 1} Beds)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Background sound bed"
                      value={backgroundSound}
                      onChange={(e) => {
                        const next = e.target.value as BackgroundSound;
                        setBackgroundSound(next);
                        if (next === 'none') {
                          stopBackgroundSoundDemo();
                          setPlayingBgDemo(null);
                        }
                      }}
                      className="flex-1 min-w-0 rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
                    >
                      <option value="none">None (Pure Voice)</option>
                      {(
                        [
                          'Studio & Music',
                          'Nature & Weather',
                          'Urban & Foley',
                          'Cinematic & Sci-Fi',
                        ] as const
                      ).map((group) => (
                        <optgroup key={group} label={group}>
                          {BACKGROUND_SOUND_OPTIONS.filter((b) => b.category === group).map((bg) => (
                            <option key={bg.value} value={bg.value}>
                              {bg.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={backgroundSound === 'none'}
                      onClick={() => handleToggleBgDemo(backgroundSound)}
                      title="Hear 6.5s background sound demo"
                      aria-label={
                        playingBgDemo === backgroundSound
                          ? 'Stop background sound demo'
                          : 'Play 6.5s background sound demo'
                      }
                      className={`inline-flex h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-35 ${
                        playingBgDemo === backgroundSound && backgroundSound !== 'none'
                          ? 'border-white bg-white text-black'
                          : 'border-white/20 bg-white/[0.06] text-white hover:border-white/45'
                      }`}
                    >
                      {playingBgDemo === backgroundSound && backgroundSound !== 'none' ? (
                        <>
                          <Square className="size-3 fill-current" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Play className="size-3 fill-current" />
                          <span>6s Demo</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Background Level when enabled or Stability */}
                {backgroundSound !== 'none' ? (
                  <label className="flex flex-col gap-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium text-[#a1a1aa]">Ambience Volume</span>
                      <span className="font-mono text-white">{backgroundVolume}%</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={45}
                      value={backgroundVolume}
                      onChange={(e) => setBackgroundVolume(Number(e.target.value))}
                      className="mt-2 h-1.5 w-full cursor-pointer accent-white"
                    />
                  </label>
                ) : (
                  <label className="flex flex-col gap-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium text-[#a1a1aa]">Stability / Expressiveness</span>
                      <span className="font-mono text-white">{stability}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={stability}
                      onChange={(e) => setStability(Number(e.target.value))}
                      className="mt-2 h-1.5 w-full cursor-pointer accent-white"
                    />
                  </label>
                )}

                {/* Speed */}
                <label className="flex flex-col gap-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium text-[#a1a1aa]">Speed</span>
                    <span className="font-mono text-white">{speed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    value={speed}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                    className="mt-2 h-1.5 w-full cursor-pointer accent-white"
                  />
                </label>

                {/* Pitch */}
                <label className="flex flex-col gap-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium text-[#a1a1aa]">Pitch Shift</span>
                    <span className="font-mono text-white">
                      {pitch > 0 ? `+${pitch}` : pitch}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-4}
                    max={4}
                    step={1}
                    value={pitch}
                    onChange={(e) => setPitch(Number(e.target.value))}
                    className="mt-2 h-1.5 w-full cursor-pointer accent-white"
                  />
                </label>
              </div>

              {/* Audition Soundboard for All 23 Background Beds */}
              <div className="rounded-xl border border-white/10 bg-black/25 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <Volume2 className="size-3.5 text-white" />
                    <span className="font-medium text-white">Background Sound Audition</span>
                    <span className="text-[11px] text-[#a1a1aa]">
                      Click Play to hear a 6.5s demo &amp; assign
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        'All',
                        'Studio & Music',
                        'Nature & Weather',
                        'Urban & Foley',
                        'Cinematic & Sci-Fi',
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setBgCategoryFilter(cat)}
                        className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
                          bgCategoryFilter === cat
                            ? 'bg-white text-black font-medium'
                            : 'text-[#a1a1aa] hover:text-white bg-white/[0.04]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cadence-scroll grid max-h-52 grid-cols-1 @sm:grid-cols-2 @xl:grid-cols-3 gap-2 overflow-y-auto pr-1">
                  {BACKGROUND_SOUND_OPTIONS.filter(
                    (b) =>
                      b.value !== 'none' &&
                      (bgCategoryFilter === 'All' || b.category === bgCategoryFilter)
                  ).map((bg) => {
                    const isSelected = backgroundSound === bg.value;
                    const isDemoPlaying = playingBgDemo === bg.value;
                    return (
                      <div
                        key={bg.value}
                        className={`flex items-center justify-between gap-2.5 rounded-lg border p-2.5 transition-colors ${
                          isSelected
                            ? 'border-white/50 bg-white/[0.09]'
                            : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setBackgroundSound(bg.value)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-medium text-white">{bg.label}</p>
                          <p className="truncate text-[10px] text-[#a1a1aa]">{bg.description}</p>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleBgDemo(bg.value)}
                          aria-label={
                            isDemoPlaying ? `Stop ${bg.label} demo` : `Play 6.5s ${bg.label} demo`
                          }
                          title={isDemoPlaying ? 'Stop demo' : 'Play 6.5s demo'}
                          className={`flex size-7 shrink-0 items-center justify-center rounded-full transition-colors ${
                            isDemoPlaying
                              ? 'bg-white text-black'
                              : 'border border-white/20 bg-white/[0.06] text-white hover:bg-white hover:text-black'
                          }`}
                        >
                          {isDemoPlaying ? (
                            <Square className="size-3 fill-current" />
                          ) : (
                            <Play className="size-3 fill-current ml-0.5" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section C: Instant-Play "Listen to Voices" Demo Strip (Zero API Wait) */}
      <section aria-label="Listen to Voices demo strip" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Listen to Voices</h2>
            <p className="text-xs text-[#a1a1aa]">
              Instant pre-cached studio samples — click to preview or assign to your script.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenVoicesCatalog}
            className="text-xs font-medium text-white hover:underline"
          >
            Explore Voice Directory →
          </button>
        </div>

        <div className="grid grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-3 gap-3">
          {VOICE_CATALOG.map((voice) => {
            const isPlaying = playingDemoVoiceId === voice.id;
            const isSelected = voiceId === voice.id;
            return (
              <div
                key={voice.id}
                className={`vw-glass group flex items-center justify-between gap-3 rounded-xl p-4 transition-all duration-200 hover:-translate-y-0.5 ${
                  isSelected
                    ? 'border-white/45'
                    : 'hover:border-white/30'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setVoiceId(voice.id);
                        setLanguage(voice.languageCode);
                      }}
                      className="text-sm font-semibold text-white hover:underline text-left truncate"
                    >
                      {voice.name}
                    </button>
                    {isSelected && (
                      <span className="text-[11px] text-[#a1a1aa]">· Selected</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[#a1a1aa] truncate">
                    {voice.gender} · {voice.accent} · {voice.tone}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onPlayDemoVoice(voice.id, voice.demoUrl)}
                  aria-label={isPlaying ? `Pause ${voice.name}` : `Play ${voice.name} sample`}
                  className={`flex size-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                    isPlaying
                      ? 'bg-white text-black'
                      : 'border border-[#27272a] bg-[#09090b] text-white hover:bg-white hover:text-black'
                  }`}
                >
                  {isPlaying ? (
                    <Pause className="size-3.5 fill-current" />
                  ) : (
                    <Play className="size-3.5 fill-current ml-0.5" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
