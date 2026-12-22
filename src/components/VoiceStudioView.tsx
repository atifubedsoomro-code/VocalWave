import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Film,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Users,
  Volume2,
  Wand2,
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
import type { UserPrefs } from '../lib/offlineDb';
import { polishScriptWithAi } from '../services/ttsRouter';
import type {
  BackgroundSound,
  DeliveryStyle,
  DialogueTurn,
  EmotionTag,
  GeminiVoice,
  LanguageCode,
  PurposePresetId,
} from '../types/briefing';
import { HeroWaveformCanvas } from './HeroWaveformCanvas';
import { InteractiveCtaButton, SplitActionButton } from './StudioButtons';
import { toast } from './liquid-glass/glass-toast';

export interface StudioGeneratePayload {
  mode: 'solo' | 'dialogue';
  title: string;
  text: string;
  turns?: DialogueTurn[];
  voiceId: GeminiVoice;
  secondaryVoiceId?: GeminiVoice;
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
  userPrefs?: UserPrefs;
  isGenerating: boolean;
  playingDemoVoiceId: string | null;
  onPlayDemoVoice: (voiceId: GeminiVoice, demoUrl: string) => void;
  onGenerate: (payload: StudioGeneratePayload) => void;
  onOpenVoiceovers: () => void;
  onOpenVoicesCatalog: () => void;
}

const DEFAULT_DIALOGUE_TURNS: DialogueTurn[] = [
  {
    speaker: 'Elena',
    line: 'Welcome back to VocalWave Sessions. [0.5s] Today we are talking about why clean pacing beats expensive microphones every single time.',
  },
  {
    speaker: 'Marcus',
    line: 'That is so true. The moment you add natural pauses between ideas, even a short script starts sounding like a real studio show.',
  },
  {
    speaker: 'Elena',
    line: 'Exactly — and pairing two distinct voices keeps listeners hooked all the way to the takeaway.',
  },
];

function parsePolishedDialogue(raw: string): DialogueTurn[] {
  const lines = raw
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const turns: DialogueTurn[] = [];
  for (const line of lines) {
    const match = line.match(/^(Elena|Marcus|Host\s*A|Host\s*B)\s*:\s*(.+)$/i);
    if (match) {
      const label = match[1].toLowerCase();
      turns.push({
        speaker: label === 'marcus' || label.endsWith('b') ? 'Marcus' : 'Elena',
        line: match[2].trim(),
      });
    } else if (turns.length > 0) {
      turns[turns.length - 1].line += ` ${line}`;
    } else {
      turns.push({
        speaker: turns.length % 2 === 0 ? 'Elena' : 'Marcus',
        line,
      });
    }
  }
  return turns.length > 0 ? turns.slice(0, 16) : DEFAULT_DIALOGUE_TURNS;
}

const STEPS = [
  { num: 1, title: 'Name & Preset', subtitle: 'File name, use case & mode' },
  { num: 2, title: 'Insert Text', subtitle: 'Write, paste or polish script' },
  { num: 3, title: 'Controls & Generate', subtitle: 'Voice, mix, pacing & render' },
] as const;

export function VoiceStudioView({
  initialVoiceId,
  userPrefs,
  isGenerating,
  playingDemoVoiceId,
  onPlayDemoVoice,
  onGenerate,
  onOpenVoiceovers,
  onOpenVoicesCatalog,
}: VoiceStudioViewProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [studioMode, setStudioMode] = useState<'solo' | 'dialogue'>('solo');
  const [purpose, setPurpose] = useState<PurposePresetId>('youtube');
  const [title, setTitle] = useState('');

  const [scriptText, setScriptText] = useState(
    'Most creators spend hours editing visuals, yet viewers decide to stay within the first five seconds of sound. [0.5s] Turn any script into crisp, studio-grade voice narration in seconds.'
  );
  const [previousScript, setPreviousScript] = useState<string | null>(null);

  const [dialogueTurns, setDialogueTurns] = useState<DialogueTurn[]>(DEFAULT_DIALOGUE_TURNS);
  const [previousTurns, setPreviousTurns] = useState<DialogueTurn[] | null>(null);
  const [polishing, setPolishing] = useState(false);

  const [voiceId, setVoiceId] = useState<GeminiVoice>(
    initialVoiceId || userPrefs?.voice || 'Kore'
  );
  const [secondaryVoiceId, setSecondaryVoiceId] = useState<GeminiVoice>(
    userPrefs?.secondaryVoice && userPrefs.secondaryVoice !== (initialVoiceId || userPrefs?.voice || 'Kore')
      ? userPrefs.secondaryVoice
      : 'Puck'
  );
  const [language, setLanguage] = useState<LanguageCode>(userPrefs?.language || 'en-US');
  const [emotion, setEmotion] = useState<EmotionTag>(userPrefs?.emotion || 'energetic');
  const [deliveryStyle, setDeliveryStyle] = useState<DeliveryStyle>(
    userPrefs?.deliveryStyle || 'storytelling'
  );
  const [backgroundSound, setBackgroundSound] = useState<BackgroundSound>(
    userPrefs?.backgroundSound || 'none'
  );
  const [backgroundVolume, setBackgroundVolume] = useState<number>(
    userPrefs?.backgroundVolume ?? 18
  );
  const [stability, setStability] = useState<number>(userPrefs?.stability ?? 60);
  const [speed, setSpeed] = useState<number>(userPrefs?.speed ?? 1.0);
  const [pitch, setPitch] = useState<number>(userPrefs?.pitch ?? 0);

  const [playingBgDemo, setPlayingBgDemo] = useState<BackgroundSound | null>(null);
  const [bgCategoryFilter, setBgCategoryFilter] = useState<
    'All' | 'Studio & Music' | 'Nature & Weather' | 'Urban & Foley' | 'Cinematic & Sci-Fi'
  >('All');

  useEffect(() => {
    if (initialVoiceId) {
      setVoiceId(initialVoiceId);
      const profile = VOICE_CATALOG.find((v) => v.id === initialVoiceId);
      if (profile) setLanguage(profile.languageCode);
    }
  }, [initialVoiceId]);

  useEffect(() => {
    return () => {
      stopBackgroundSoundDemo();
    };
  }, []);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const selectedVoice = VOICE_CATALOG.find((v) => v.id === voiceId) || VOICE_CATALOG[0];
  const selectedCoHost = VOICE_CATALOG.find((v) => v.id === secondaryVoiceId) || VOICE_CATALOG[2];

  const activeTextForStats =
    studioMode === 'dialogue'
      ? dialogueTurns.map((t) => `${t.speaker}: ${t.line}`).join('\n')
      : scriptText;
  const wordCount = activeTextForStats.trim()
    ? activeTextForStats.trim().split(/\s+/).length
    : 0;
  const estSeconds = Math.max(1, Math.round(wordCount / Math.max(0.5, speed) / 2.4));
  const hasValidContent =
    studioMode === 'dialogue'
      ? dialogueTurns.some((t) => t.line.trim().length >= 2)
      : scriptText.trim().length >= 2;

  const applyPurposePreset = (presetId: PurposePresetId) => {
    setPurpose(presetId);
    const preset = PURPOSE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDeliveryStyle(preset.deliveryStyle);
    setEmotion(preset.emotion);
    setStability(preset.stability);
    setSpeed(preset.speed);
    setPitch(preset.pitch);
    if (presetId === 'podcast') {
      setStudioMode('dialogue');
    }
  };

  const handleLoadSample = () => {
    if (studioMode === 'dialogue') {
      setPreviousTurns(dialogueTurns);
      setDialogueTurns(DEFAULT_DIALOGUE_TURNS);
      if (!title.trim()) setTitle('Two-Host Podcast Episode');
      toast.success('Loaded sample podcast dialogue');
      return;
    }
    const preset = PURPOSE_PRESETS.find((p) => p.id === purpose) || PURPOSE_PRESETS[0];
    setPreviousScript(scriptText);
    setScriptText(preset.sampleScript);
    if (!title.trim()) setTitle(`${preset.category} Voiceover`);
    toast.success('Loaded sample script');
  };

  const handlePolishScript = async () => {
    const raw =
      studioMode === 'dialogue'
        ? dialogueTurns.map((t) => `${t.speaker}: ${t.line}`).join('\n')
        : scriptText;

    if (raw.trim().length < 5) {
      toast.error('Enter at least a short draft or bullet points first');
      return;
    }

    setPolishing(true);
    try {
      const res = await polishScriptWithAi({
        text: raw,
        mode: studioMode,
        language,
        purpose,
      });

      if (studioMode === 'dialogue') {
        setPreviousTurns(dialogueTurns);
        setDialogueTurns(parsePolishedDialogue(res.polishedText));
      } else {
        setPreviousScript(scriptText);
        setScriptText(res.polishedText);
      }

      toast.success('Script polished for voice', {
        description:
          res.provider === 'gemini-helium'
            ? 'Refined phrasing with natural [0.5s] / [1s] pauses.'
            : 'Added natural pacing pauses to your script.',
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to polish script right now');
    } finally {
      setPolishing(false);
    }
  };

  const handleUndoPolish = () => {
    if (studioMode === 'dialogue' && previousTurns) {
      setDialogueTurns(previousTurns);
      setPreviousTurns(null);
      toast('Restored previous dialogue turns');
    } else if (studioMode === 'solo' && previousScript !== null) {
      setScriptText(previousScript);
      setPreviousScript(null);
      toast('Restored previous script draft');
    }
  };

  const insertPauseTag = (tag: '[0.5s]' | '[1s]') => {
    const el = textareaRef.current;
    if (!el) {
      setScriptText((prev) => `${prev.trim()} ${tag} `);
      return;
    }
    const start = el.selectionStart ?? scriptText.length;
    const end = el.selectionEnd ?? scriptText.length;
    const next = `${scriptText.slice(0, start)} ${tag} ${scriptText.slice(end)}`.replace(
      /\s{2,}/g,
      ' '
    );
    setScriptText(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = Math.min(next.length, start + tag.length + 2);
      el.setSelectionRange(cursor, cursor);
    });
  };

  const updateTurn = (idx: number, patch: Partial<DialogueTurn>) => {
    setDialogueTurns((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const addTurn = () => {
    setDialogueTurns((prev) => {
      const nextSpeaker =
        prev.length > 0 && prev[prev.length - 1].speaker === 'Elena' ? 'Marcus' : 'Elena';
      return [...prev, { speaker: nextSpeaker, line: '' }];
    });
  };

  const removeTurn = (idx: number) => {
    setDialogueTurns((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const moveTurn = (idx: number, dir: -1 | 1) => {
    setDialogueTurns((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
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
    if (!hasValidContent || isGenerating) return;
    stopBackgroundSoundDemo();
    setPlayingBgDemo(null);

    const presetCategory =
      PURPOSE_PRESETS.find((p) => p.id === purpose)?.category || 'Voiceover';
    const cleanTurns = dialogueTurns.filter((t) => t.line.trim().length > 0);
    const finalTitle =
      title.trim() ||
      (studioMode === 'dialogue'
        ? `${selectedVoice.name} & ${selectedCoHost.name} · Podcast`
        : `${selectedVoice.name} · ${presetCategory}`);

    onGenerate({
      mode: studioMode,
      title: finalTitle,
      text:
        studioMode === 'dialogue'
          ? cleanTurns.map((t) => `${t.speaker}: ${t.line.trim()}`).join('\n\n')
          : scriptText,
      turns: studioMode === 'dialogue' ? cleanTurns : undefined,
      voiceId,
      secondaryVoiceId: studioMode === 'dialogue' ? secondaryVoiceId : undefined,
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
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
      {/* Section A: Compact Hero Header */}
      <section className="vw-glass relative overflow-hidden rounded-2xl px-6 py-7 sm:px-8 sm:py-8">
        <HeroWaveformCanvas active={isGenerating || Boolean(playingDemoVoiceId)} />
        <div className="relative z-10 flex flex-col gap-3.5 max-w-2xl">
          <h1
            className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white leading-[1.1]"
            style={{ textWrap: 'balance' }}
          >
            Create studio voices in three guided steps.
          </h1>
          <p className="text-xs sm:text-sm text-[#a1a1aa]">
            Name your file, polish solo or two-host dialogue scripts, dial exact studio acoustics, and export real MP3 or WAV audio.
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

      {/* Section B: Step-by-Step Voice Generator Studio */}
      <section
        aria-label="Voice generator studio"
        className="vw-glass rounded-2xl p-5 sm:p-6 space-y-6"
      >
        {/* Interactive 3-Step Stepper */}
        <nav aria-label="Creation steps" className="grid grid-cols-1 @md:grid-cols-3 gap-2">
          {STEPS.map((s) => {
            const isActive = step === s.num;
            const isCompleted = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                  isActive
                    ? 'border-white bg-white text-black'
                    : isCompleted
                      ? 'border-white/30 bg-white/[0.06] text-white hover:border-white/55'
                      : 'border-[#27272a] bg-[#09090b]/80 text-[#a1a1aa] hover:border-white/30 hover:text-white'
                }`}
              >
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold ${
                    isActive
                      ? 'bg-black text-white'
                      : isCompleted
                        ? 'bg-white text-black'
                        : 'border border-white/25 text-zinc-300'
                  }`}
                >
                  {isCompleted ? <Check className="size-3.5" /> : s.num}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold truncate">{s.title}</span>
                  <span
                    className={`block text-[10px] truncate ${
                      isActive ? 'text-black/70' : 'text-[#a1a1aa]'
                    }`}
                  >
                    {s.subtitle}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        {/* STEP 1: Name the File + Use Case Preset + Mode Toggle */}
        {step === 1 && (
          <div className="space-y-6 pt-1">
            <div className="space-y-2">
              <label
                htmlFor="vw-file-name"
                className="block text-xs font-medium text-white"
              >
                File Name
              </label>
              <input
                id="vw-file-name"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Product Launch Hook, Episode 12 Intro..."
                className="w-full rounded-xl border border-[#27272a] bg-[#09090b] px-4 py-3 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-white/50"
              />
              <p className="text-[11px] text-[#a1a1aa]">
                Used for your Local Library entry and exported .mp3 / .wav filename.
              </p>
            </div>

            {/* Format Mode Toggle: Solo Narration vs Two-Host Podcast Dialogue */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-white">Recording Format</span>
              <div className="grid grid-cols-1 @sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setStudioMode('solo')}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                    studioMode === 'solo'
                      ? 'border-white bg-white/[0.09] text-white'
                      : 'border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-white/30'
                  }`}
                >
                  <Mic className="size-4 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-white">Solo Narration</p>
                    <p className="text-[11px] text-[#a1a1aa]">
                      Single studio narrator with pause cues &amp; AI script polishing.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setStudioMode('dialogue')}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                    studioMode === 'dialogue'
                      ? 'border-white bg-white/[0.09] text-white'
                      : 'border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-white/30'
                  }`}
                >
                  <Users className="size-4 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-white">Podcast Dialogue (2 Hosts)</p>
                    <p className="text-[11px] text-[#a1a1aa]">
                      Two-speaker show with Elena &amp; Marcus and per-host voice casting.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Use Case Preset Grid */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-white">Use Case Preset</span>
                <span className="text-[11px] text-[#a1a1aa]">
                  Pre-tunes delivery, emotion, stability &amp; speed
                </span>
              </div>

              <div className="grid grid-cols-1 @sm:grid-cols-2 @xl:grid-cols-4 gap-2">
                {PURPOSE_PRESETS.map((preset) => {
                  const active = purpose === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPurposePreset(preset.id)}
                      className={`rounded-xl border px-3.5 py-3 text-left transition-all ${
                        active
                          ? 'border-white bg-white text-black'
                          : 'border-[#27272a] bg-[#09090b] text-white hover:border-white/35'
                      }`}
                    >
                      <p className="text-xs font-semibold truncate">{preset.label}</p>
                      <p
                        className={`mt-1 text-[10px] font-mono ${
                          active ? 'text-black/70' : 'text-[#a1a1aa]'
                        }`}
                      >
                        {preset.deliveryStyle} · {preset.speed.toFixed(2)}x
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors"
              >
                Next: Insert Text
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Insert Text (Solo OR Two-Host Dialogue) + Polish for Voice */}
        {step === 2 && (
          <div className="space-y-4 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-white">
                  {studioMode === 'dialogue' ? 'Podcast Dialogue Script' : 'Narration Script'}
                </span>
                <span className="text-[11px] font-mono text-[#a1a1aa]">
                  · {studioMode === 'dialogue' ? `${dialogueTurns.length} turns` : `${wordCount} words`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {studioMode === 'solo' && (
                  <>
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
                  </>
                )}

                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="inline-flex items-center gap-1 rounded-md border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[11px] text-zinc-200 hover:border-white/40 transition-colors"
                >
                  <Sparkles className="size-3" />
                  Sample
                </button>

                {((studioMode === 'solo' && previousScript !== null) ||
                  (studioMode === 'dialogue' && previousTurns !== null)) && (
                  <button
                    type="button"
                    onClick={handleUndoPolish}
                    className="inline-flex items-center gap-1 rounded-md border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[11px] text-zinc-200 hover:border-white/40 transition-colors"
                  >
                    <RotateCcw className="size-3" />
                    Undo
                  </button>
                )}

                <button
                  type="button"
                  disabled={polishing}
                  onClick={handlePolishScript}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-black hover:bg-zinc-200 disabled:opacity-50 transition-colors"
                >
                  {polishing ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Wand2 className="size-3" />
                  )}
                  {polishing ? 'Polishing...' : 'Polish for Voice'}
                </button>
              </div>
            </div>

            {studioMode === 'solo' ? (
              <div className="space-y-2">
                <textarea
                  ref={textareaRef}
                  value={scriptText}
                  onChange={(e) => setScriptText(e.target.value)}
                  rows={8}
                  maxLength={5000}
                  aria-label="Voiceover script"
                  placeholder="Write or paste rough notes, bullet points, or your narration script — then tap Polish for Voice to add natural pacing..."
                  className="cadence-scroll w-full resize-y rounded-xl border border-[#27272a] bg-[#09090b] p-4 text-sm sm:text-base leading-relaxed text-white placeholder:text-zinc-500 outline-none focus:border-white/45"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#a1a1aa]">
                  <span>
                    {scriptText.length.toLocaleString()} / 5,000 chars · {wordCount} words · ~{estSeconds}s est.
                  </span>
                  <span>Tip: Paste bullets &amp; click Polish for Voice</span>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="cadence-scroll max-h-[380px] overflow-y-auto space-y-2.5 pr-1">
                  {dialogueTurns.map((turn, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#27272a] bg-[#09090b] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] text-zinc-500">
                            #{idx + 1}
                          </span>
                          <select
                            aria-label={`Speaker for turn ${idx + 1}`}
                            value={turn.speaker}
                            onChange={(e) => updateTurn(idx, { speaker: e.target.value })}
                            className="rounded-md border border-[#27272a] bg-[#141418] px-2 py-1 text-xs font-medium text-white outline-none"
                          >
                            <option value="Elena">Elena ({selectedVoice.name})</option>
                            <option value="Marcus">Marcus ({selectedCoHost.name})</option>
                          </select>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveTurn(idx, -1)}
                            aria-label="Move turn up"
                            className="flex size-7 items-center justify-center rounded-md border border-[#27272a] text-zinc-400 hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === dialogueTurns.length - 1}
                            onClick={() => moveTurn(idx, 1)}
                            aria-label="Move turn down"
                            className="flex size-7 items-center justify-center rounded-md border border-[#27272a] text-zinc-400 hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={dialogueTurns.length <= 1}
                            onClick={() => removeTurn(idx)}
                            aria-label="Remove turn"
                            className="flex size-7 items-center justify-center rounded-md border border-[#27272a] text-zinc-400 hover:text-red-300 disabled:opacity-30"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        value={turn.line}
                        onChange={(e) => updateTurn(idx, { line: e.target.value })}
                        placeholder={`What does ${turn.speaker} say?`}
                        className="w-full resize-none rounded-lg border border-transparent bg-white/[0.03] p-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 outline-none focus:border-white/30"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={dialogueTurns.length >= 16}
                    onClick={addTurn}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-xs font-medium text-white hover:border-white/40 disabled:opacity-40"
                  >
                    <Plus className="size-3.5" />
                    Add Speaker Turn
                  </button>
                  <span className="font-mono text-xs text-[#a1a1aa]">
                    {wordCount} words · ~{estSeconds}s est.
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#27272a] bg-[#09090b] px-4 py-2.5 text-xs font-medium text-zinc-200 hover:border-white/40 transition-colors"
              >
                <ArrowLeft className="size-3.5" />
                Back
              </button>
              <button
                type="button"
                disabled={!hasValidContent}
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-40 transition-colors"
              >
                Next: Studio Controls
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Exact Studio Controls Order -> Generation */}
        {step === 3 && (
          <div className="space-y-5 pt-1">
            {/* Exact ordered control list: Voice -> Language -> Emotion -> Delivery Style -> Background Sounds -> Stability / Expressiveness -> Speed -> Pitch Shift */}
            <div className="grid grid-cols-1 @md:grid-cols-2 gap-4">
              {/* 1. Voice */}
              <label className="flex flex-col gap-1.5 text-xs">
                <span className="font-medium text-white">
                  {studioMode === 'dialogue' ? '1. Host A Voice (Elena)' : '1. Voice'}
                </span>
                <select
                  value={voiceId}
                  onChange={(e) => {
                    const next = e.target.value as GeminiVoice;
                    setVoiceId(next);
                    const profile = VOICE_CATALOG.find((v) => v.id === next);
                    if (profile) setLanguage(profile.languageCode);
                  }}
                  className="rounded-xl border border-[#27272a] bg-[#09090b] px-3.5 py-2.5 text-xs text-white outline-none focus:border-white/45"
                >
                  {VOICE_CATALOG.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} — {v.gender} · {v.accent} · {v.tone}
                    </option>
                  ))}
                </select>
              </label>

              {studioMode === 'dialogue' && (
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium text-white">1b. Host B Voice (Marcus)</span>
                  <select
                    value={secondaryVoiceId}
                    onChange={(e) => setSecondaryVoiceId(e.target.value as GeminiVoice)}
                    className="rounded-xl border border-[#27272a] bg-[#09090b] px-3.5 py-2.5 text-xs text-white outline-none focus:border-white/45"
                  >
                    {VOICE_CATALOG.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} — {v.gender} · {v.accent} · {v.tone}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* 2. Language */}
              <label className="flex flex-col gap-1.5 text-xs">
                <span className="font-medium text-white">2. Language</span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                  className="rounded-xl border border-[#27272a] bg-[#09090b] px-3.5 py-2.5 text-xs text-white outline-none focus:border-white/45"
                >
                  {LANGUAGE_OPTIONS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label} ({l.nativeName})
                    </option>
                  ))}
                </select>
              </label>

              {/* 3. Emotion */}
              <label className="flex flex-col gap-1.5 text-xs">
                <span className="font-medium text-white">3. Emotion</span>
                <select
                  value={emotion}
                  onChange={(e) => setEmotion(e.target.value as EmotionTag)}
                  className="rounded-xl border border-[#27272a] bg-[#09090b] px-3.5 py-2.5 text-xs text-white outline-none focus:border-white/45"
                >
                  {EMOTION_OPTIONS.map((em) => (
                    <option key={em.value} value={em.value}>
                      {em.label}
                    </option>
                  ))}
                </select>
              </label>

              {/* 4. Delivery Style */}
              <label className="flex flex-col gap-1.5 text-xs">
                <span className="font-medium text-white">4. Delivery Style</span>
                <select
                  value={deliveryStyle}
                  onChange={(e) => setDeliveryStyle(e.target.value as DeliveryStyle)}
                  className="rounded-xl border border-[#27272a] bg-[#09090b] px-3.5 py-2.5 text-xs text-white outline-none focus:border-white/45"
                >
                  {DELIVERY_STYLE_OPTIONS.map((ds) => (
                    <option key={ds.value} value={ds.value}>
                      {ds.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* 5. Background Sounds (selector + 6.5s demo + volume slider + soundboard) */}
            <div className="rounded-xl border border-white/12 bg-black/25 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white">
                  <Volume2 className="size-3.5" />
                  5. Background Sounds ({BACKGROUND_SOUND_OPTIONS.length - 1} Beds)
                </span>
                <div className="flex items-center gap-2">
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
                    className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-xs text-white outline-none focus:border-white/40"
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
                    className={`inline-flex h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-35 ${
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
                        <span>6.5s Demo</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {backgroundSound !== 'none' && (
                <label className="flex flex-col gap-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#a1a1aa]">Ambience Volume</span>
                    <span className="font-mono text-white">{backgroundVolume}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={45}
                    value={backgroundVolume}
                    onChange={(e) => setBackgroundVolume(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer accent-white"
                  />
                </label>
              )}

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

              <div className="cadence-scroll grid max-h-48 grid-cols-1 @sm:grid-cols-2 @xl:grid-cols-3 gap-2 overflow-y-auto pr-1">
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
                      className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 transition-colors ${
                        isSelected
                          ? 'border-white/55 bg-white/[0.1]'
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
                        aria-label={isDemoPlaying ? `Stop ${bg.label}` : `Preview ${bg.label}`}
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

            {/* 6. Stability / Expressiveness -> 7. Speed -> 8. Pitch Shift */}
            <div className="grid grid-cols-1 @md:grid-cols-3 gap-4 rounded-xl border border-[#27272a] bg-[#09090b]/80 p-4">
              <label className="flex flex-col gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="font-medium text-white">Stability / Expressiveness</span>
                  <span className="font-mono text-white">{stability}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={stability}
                  onChange={(e) => setStability(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-white"
                />
                <span className="text-[10px] text-[#a1a1aa]">
                  Higher = steadier broadcast cadence
                </span>
              </label>

              <label className="flex flex-col gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="font-medium text-white">Speed</span>
                  <span className="font-mono text-white">{speed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.5}
                  step={0.05}
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-white"
                />
                <span className="text-[10px] text-[#a1a1aa]">
                  Baked into downloaded MP3 &amp; WAV
                </span>
              </label>

              <label className="flex flex-col gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="font-medium text-white">Pitch Shift</span>
                  <span className="font-mono text-white">
                    {pitch > 0 ? `+${pitch}` : pitch} st
                  </span>
                </div>
                <input
                  type="range"
                  min={-4}
                  max={4}
                  step={1}
                  value={pitch}
                  onChange={(e) => setPitch(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-white"
                />
                <span className="text-[10px] text-[#a1a1aa]">
                  Baked into downloaded MP3 &amp; WAV
                </span>
              </label>
            </div>

            {/* Summary & Generate Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#27272a] bg-[#09090b] px-4 py-2.5 text-xs font-medium text-zinc-200 hover:border-white/40 transition-colors"
              >
                <ArrowLeft className="size-3.5" />
                Back to Script
              </button>

              <div className="flex flex-wrap items-center gap-3">
                <span className="hidden @sm:inline font-mono text-[11px] text-[#a1a1aa]">
                  {studioMode === 'dialogue'
                    ? `${selectedVoice.name} & ${selectedCoHost.name}`
                    : selectedVoice.name}{' '}
                  · {language} · ~{estSeconds}s
                </span>
                <SplitActionButton
                  disabled={!hasValidContent || isGenerating}
                  onClick={handleSubmit}
                  label={isGenerating ? 'Generating...' : 'Generate'}
                  icon={<Sparkles className="size-4" />}
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Section C: Instant-Play "Listen to Voices" Demo Strip */}
      <section aria-label="Listen to Voices demo strip" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Listen to Voices</h2>
            <p className="text-xs text-[#a1a1aa]">
              Instant pre-cached studio samples — click to preview or assign directly.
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
                  isSelected ? 'border-white/45' : 'hover:border-white/30'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setVoiceId(voice.id);
                        setLanguage(voice.languageCode);
                        toast.success(`Selected ${voice.name}`);
                      }}
                      className="text-sm font-semibold text-white hover:underline text-left truncate"
                    >
                      {voice.name}
                    </button>
                    {isSelected && <span className="text-[11px] text-[#a1a1aa]">· Selected</span>}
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
