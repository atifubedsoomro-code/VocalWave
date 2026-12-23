import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Eraser,
  FileUp,
  Highlighter,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Wand2,
  X,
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
import { renderProcessedAudioBlob } from '../lib/audioExportProcessor';
import { triggerBlobDownload } from '../lib/exportUtils';
import type { UserPrefs } from '../lib/offlineDb';
import {
  applyPronunciationRules,
  cleanPastedScript,
  loadCustomPresets,
  loadPronunciations,
  saveCustomPresets,
  savePronunciations,
  splitScriptIntoChapters,
  type CustomStudioPreset,
  type PronunciationRule,
} from '../lib/studioExtras';
import {
  importScriptFromFile,
  SCRIPT_FILE_ACCEPT,
} from '../lib/scriptImporter';
import {
  generateSpeechWithRouter,
  polishScriptWithAi,
  revokeManagedAudioUrl,
} from '../services/ttsRouter';
import type {
  BackgroundSound,
  BriefingTrack,
  DeliveryStyle,
  DialogueTurn,
  EmotionTag,
  GeminiVoice,
  LanguageCode,
  PurposePresetId,
} from '../types/briefing';
import { LoadingWaveInline } from './LoadingWave';
import { SplitActionButton } from './StudioButtons';
import { StudioLiveRail, type BlueprintRow } from './StudioLiveRail';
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
  autoBreathing?: boolean;
  backgroundSound: BackgroundSound;
  backgroundVolume: number;
  customBgBlob?: Blob | null;
  customBgName?: string;
}

interface VoiceStudioViewProps {
  initialVoiceId?: GeminiVoice;
  userPrefs?: UserPrefs;
  isGenerating: boolean;
  activeEpisodeTrack?: BriefingTrack | null;
  redoingTurnIndex?: number | null;
  playingDemoVoiceId: string | null;
  onPlayDemoVoice: (voiceId: GeminiVoice, demoUrl: string) => void;
  onGenerate: (payload: StudioGeneratePayload) => void;
  onRedoPodcastLine?: (turnIndex: number, updatedTurn: DialogueTurn) => void;
}

type StepNumber = 1 | 2 | 3 | 4 | 5 | 6;

const WIZARD_STEPS: { num: StepNumber; label: string; category: string; hint: string }[] = [
  { num: 1, label: 'Project', category: 'Setup', hint: 'Name your file, pick solo or podcast format, and choose a preset.' },
  { num: 2, label: 'Script', category: 'Content', hint: 'Write, paste, or polish your spoken script with natural pauses.' },
  { num: 3, label: 'Voice', category: 'Casting', hint: 'Preview and assign your narrator voice and target language.' },
  { num: 4, label: 'Tone', category: 'Style', hint: 'Choose the emotion and delivery style for this recording.' },
  { num: 5, label: 'Ambience', category: 'Soundscape', hint: 'Keep pure voice or blend a subtle background sound bed.' },
  { num: 6, label: 'Generate', category: 'Mastering', hint: 'Fine-tune stability, speed, and pitch, then review and generate.' },
];

const PRESET_GROUPS: { group: string; ids: PurposePresetId[] }[] = [
  { group: 'Creator & Social', ids: ['youtube', 'commercial'] },
  { group: 'Shows & Stories', ids: ['podcast', 'audiobook', 'dramatic'] },
  { group: 'Learning & Info', ids: ['tutorial', 'news'] },
];

const LANGUAGE_GROUPS: { group: string; codes: LanguageCode[] }[] = [
  { group: 'English', codes: ['en-US', 'en-GB'] },
  { group: 'European', codes: ['es-ES', 'fr-FR', 'de-DE', 'pt-BR', 'it-IT', 'tr-TR'] },
  { group: 'Asian & Middle East', codes: ['ja-JP', 'ko-KR', 'hi-IN', 'ur-PK', 'ar-XA'] },
];

const EMOTION_DESCRIPTIONS: Record<EmotionTag, string> = {
  calm: 'Relaxed, steady warmth for podcasts and reflective reads.',
  energetic: 'Bright, lifted momentum for hooks, intros, and reels.',
  whisper: 'Intimate, close-mic hush for suspense and storytelling.',
  urgent: 'Punchy, fast-moving focus for ads, trailers, and alerts.',
  professional: 'Composed, trustworthy clarity for guides and briefings.',
};

const DELIVERY_DESCRIPTIONS: Record<DeliveryStyle, string> = {
  natural: 'Balanced, everyday phrasing that sounds conversational.',
  documentary: 'Deep, measured pacing suited for essays and film narration.',
  broadcast: 'Crisp, articulate announcer projection for news and promos.',
  storytelling: 'Dynamic rhythm and inflection that keeps listeners hooked.',
};

const EMPTY_DIALOGUE_TURNS: DialogueTurn[] = [
  { speaker: 'Elena', line: '' },
  { speaker: 'Marcus', line: '' },
];

const SAMPLE_DIALOGUE_TURNS: DialogueTurn[] = [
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
  return turns.length > 0 ? turns.slice(0, 16) : EMPTY_DIALOGUE_TURNS;
}

function parseImportedPodcastTurns(raw: string): { turns: DialogueTurn[]; truncated: boolean } {
  const hasExplicitSpeakers = /^(?:Elena|Marcus|Host\s*A|Host\s*B)\s*:/im.test(raw);
  if (hasExplicitSpeakers) {
    const lines = raw
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    const explicit: DialogueTurn[] = [];
    for (const line of lines) {
      const match = line.match(/^(Elena|Marcus|Host\s*A|Host\s*B)\s*:\s*(.+)$/i);
      if (match) {
        const label = match[1].toLowerCase();
        explicit.push({
          speaker: label === 'marcus' || label.endsWith('b') ? 'Marcus' : 'Elena',
          line: match[2].trim(),
        });
      } else if (explicit.length > 0) {
        explicit[explicit.length - 1].line += ` ${line}`;
      } else {
        explicit.push({
          speaker: explicit.length % 2 === 0 ? 'Elena' : 'Marcus',
          line,
        });
      }
    }
    return { turns: explicit.slice(0, 16), truncated: explicit.length > 16 };
  }

  // Alternate paragraphs: Paragraph 1 -> Host A (Elena), Paragraph 2 -> Host B (Marcus), etc.
  const paragraphChunks = raw
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').replace(/[ \t]{2,}/g, ' ').trim())
    .filter(Boolean);

  const units =
    paragraphChunks.length >= 2
      ? paragraphChunks
      : raw
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);

  const turns: DialogueTurn[] = units.slice(0, 16).map((line, idx) => ({
    speaker: idx % 2 === 0 ? 'Elena' : 'Marcus',
    line,
  }));

  return {
    turns: turns.length > 0 ? turns : EMPTY_DIALOGUE_TURNS,
    truncated: units.length > 16,
  };
}

export function VoiceStudioView({
  initialVoiceId,
  userPrefs,
  isGenerating,
  activeEpisodeTrack = null,
  redoingTurnIndex = null,
  playingDemoVoiceId,
  onPlayDemoVoice,
  onGenerate,
  onRedoPodcastLine,
}: VoiceStudioViewProps) {
  const [step, setStep] = useState<StepNumber>(1);
  const [studioMode, setStudioMode] = useState<'solo' | 'dialogue'>('solo');
  const [purpose, setPurpose] = useState<PurposePresetId>('youtube');
  const [title, setTitle] = useState('');

  const [scriptText, setScriptText] = useState('');
  const [previousScript, setPreviousScript] = useState<string | null>(null);

  const [dialogueTurns, setDialogueTurns] = useState<DialogueTurn[]>(EMPTY_DIALOGUE_TURNS);
  const [previousTurns, setPreviousTurns] = useState<DialogueTurn[] | null>(null);
  const [polishing, setPolishing] = useState(false);
  const [isImportingScript, setIsImportingScript] = useState(false);

  const [voiceId, setVoiceId] = useState<GeminiVoice>(
    initialVoiceId || userPrefs?.voice || 'Kore'
  );
  const [secondaryVoiceId, setSecondaryVoiceId] = useState<GeminiVoice>(
    userPrefs?.secondaryVoice &&
      userPrefs.secondaryVoice !== (initialVoiceId || userPrefs?.voice || 'Kore')
      ? userPrefs.secondaryVoice
      : 'Puck'
  );
  const [voiceFilter, setVoiceFilter] = useState<'All' | 'Female' | 'Male' | 'English' | 'Global'>(
    'All'
  );
  const [castTarget, setCastTarget] = useState<'hostA' | 'hostB'>('hostA');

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
  const [customBgBlob, setCustomBgBlob] = useState<File | null>(null);
  const [customBgName, setCustomBgName] = useState<string>('');
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const [stability, setStability] = useState<number>(userPrefs?.stability ?? 60);
  const [speed, setSpeed] = useState<number>(userPrefs?.speed ?? 1.0);
  const [pitch, setPitch] = useState<number>(userPrefs?.pitch ?? 0);
  const [autoBreathing, setAutoBreathing] = useState<boolean>(true);

  const [playingBgDemo, setPlayingBgDemo] = useState<BackgroundSound | null>(null);
  const [bgCategoryFilter, setBgCategoryFilter] = useState<
    'All' | 'Studio & Music' | 'Nature & Weather' | 'Urban & Foley' | 'Cinematic & Sci-Fi'
  >('All');

  // Power Tools: Custom Presets, Pronunciation Dictionary, Test Line Preview, Batch ZIP
  const [customPresets, setCustomPresets] = useState<CustomStudioPreset[]>(() =>
    loadCustomPresets()
  );
  const [pronunciations, setPronunciations] = useState<PronunciationRule[]>(() =>
    loadPronunciations()
  );
  const [dictOpen, setDictOpen] = useState(false);
  const [newFind, setNewFind] = useState('');
  const [newReplace, setNewReplace] = useState('');

  const [isTestingLine, setIsTestingLine] = useState(false);
  const [testLineUrl, setTestLineUrl] = useState<string | null>(null);
  const [testLinePlaying, setTestLinePlaying] = useState(false);
  const testAudioRef = useRef<HTMLAudioElement | null>(null);

  const [isBatchExporting, setIsBatchExporting] = useState(false);
  const [batchProgressLabel, setBatchProgressLabel] = useState('');

  useEffect(() => {
    if (initialVoiceId) {
      setVoiceId(initialVoiceId);
      const profile = VOICE_CATALOG.find((v) => v.id === initialVoiceId);
      if (profile) setLanguage(profile.languageCode);
    }
  }, [initialVoiceId]);

  useEffect(() => {
    saveCustomPresets(customPresets);
  }, [customPresets]);

  useEffect(() => {
    savePronunciations(pronunciations);
  }, [pronunciations]);

  useEffect(() => {
    return () => {
      stopBackgroundSoundDemo();
      if (testLineUrl) revokeManagedAudioUrl(testLineUrl);
    };
  }, [testLineUrl]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const turnTextareaRefs = useRef<(HTMLTextAreaElement | null)[]>([]);
  const activeTurnIndexRef = useRef<number>(0);
  const scriptFileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedVoice = VOICE_CATALOG.find((v) => v.id === voiceId) || VOICE_CATALOG[0];
  const selectedCoHost = VOICE_CATALOG.find((v) => v.id === secondaryVoiceId) || VOICE_CATALOG[2];
  const selectedPreset = PURPOSE_PRESETS.find((p) => p.id === purpose) || PURPOSE_PRESETS[0];
  const selectedLanguage = LANGUAGE_OPTIONS.find((l) => l.value === language) || LANGUAGE_OPTIONS[0];
  const selectedBg =
    BACKGROUND_SOUND_OPTIONS.find((b) => b.value === backgroundSound) ||
    BACKGROUND_SOUND_OPTIONS[0];

  const activeStepMeta = WIZARD_STEPS[step - 1];
  const progressPct = Math.round((step / WIZARD_STEPS.length) * 100);

  const activeTextForStats =
    studioMode === 'dialogue'
      ? dialogueTurns.map((t) => `${t.speaker}: ${t.line}`).join('\n')
      : scriptText;
  const speakableTextForStats = activeTextForStats
    .replace(/\[\d+(?:\.\d+)?s\]/gi, ' ')
    .replace(/<(?:breath|laugh|gasp|sigh|chuckle)>/gi, ' ')
    .replace(/\|([^|]+)\|/g, '$1')
    .trim();
  const wordCount = speakableTextForStats ? speakableTextForStats.split(/\s+/).length : 0;
  const pauseCount = useMemo(() => {
    const matches = activeTextForStats.match(/\[\d+(?:\.\d+)?s\]/gi);
    return matches ? matches.length : 0;
  }, [activeTextForStats]);
  const pronunciationPreview = useMemo(
    () => applyPronunciationRules(activeTextForStats, pronunciations),
    [activeTextForStats, pronunciations]
  );
  const chapters = useMemo(
    () =>
      splitScriptIntoChapters(
        studioMode === 'dialogue'
          ? dialogueTurns
              .filter((t) => t.line.trim().length > 0)
              .map((t) => t.line.trim())
              .join('\n\n')
          : scriptText
      ),
    [studioMode, dialogueTurns, scriptText]
  );
  const estSeconds = Math.max(1, Math.round(wordCount / Math.max(0.5, speed) / 2.4));
  const hasValidContent =
    studioMode === 'dialogue'
      ? dialogueTurns.some((t) => t.line.trim().length >= 2)
      : scriptText.trim().length >= 2;

  const filteredVoices = useMemo(() => {
    return VOICE_CATALOG.filter((v) => {
      if (voiceFilter === 'Female') return v.gender === 'Female';
      if (voiceFilter === 'Male') return v.gender === 'Male';
      if (voiceFilter === 'English') return v.languageCode.startsWith('en-');
      if (voiceFilter === 'Global') return !v.languageCode.startsWith('en-');
      return true;
    });
  }, [voiceFilter]);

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
      setDialogueTurns(SAMPLE_DIALOGUE_TURNS);
      if (!title.trim()) setTitle('Two-Host Podcast Episode');
      toast.success('Loaded sample podcast dialogue');
      return;
    }
    setPreviousScript(scriptText);
    setScriptText(selectedPreset.sampleScript);
    if (!title.trim()) setTitle(`${selectedPreset.category} Voiceover`);
    toast.success('Loaded sample script');
  };

  const handleImportScriptFile = async (file: File | null | undefined) => {
    if (!file) return;
    setIsImportingScript(true);
    try {
      const imported = await importScriptFromFile(file, {
        maxWords: 20000,
        maxChars: 0,
      });

      if (studioMode === 'dialogue') {
        const parsed = parseImportedPodcastTurns(imported.text);
        setPreviousTurns(dialogueTurns);
        setDialogueTurns(parsed.turns);
        const notes: string[] = [`${parsed.turns.length} alternating turns`];
        if (imported.removedCount > 0) notes.push(`skipped ${imported.removedCount} header/title lines`);
        if (parsed.truncated) notes.push('first 16 paragraphs kept');
        toast.success(`Imported ${imported.formatLabel} as podcast`, {
          description: notes.join(' · '),
        });
      } else {
        setPreviousScript(scriptText);
        setScriptText(imported.text);
        const notes: string[] = [`${imported.formatLabel}`];
        if (imported.removedCount > 0) notes.push(`skipped ${imported.removedCount} title/header lines`);
        if (imported.truncated) notes.push('trimmed to 20,000 words');
        toast.success(`Imported script from ${file.name}`, {
          description: notes.join(' · '),
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not import that file');
    } finally {
      setIsImportingScript(false);
    }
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

  const insertScriptCue = (cue: string) => {
    if (studioMode === 'dialogue') {
      const targetIdx = Math.min(
        Math.max(0, activeTurnIndexRef.current),
        Math.max(0, dialogueTurns.length - 1)
      );
      const el = turnTextareaRefs.current[targetIdx];
      const currentLine = dialogueTurns[targetIdx]?.line ?? '';
      if (!el) {
        updateTurn(targetIdx, { line: `${currentLine.trim()} ${cue} `.trimStart() });
        return;
      }
      const start = el.selectionStart ?? currentLine.length;
      const end = el.selectionEnd ?? currentLine.length;
      const next = `${currentLine.slice(0, start)} ${cue} ${currentLine.slice(end)}`
        .replace(/\s{2,}/g, ' ')
        .trimStart();
      updateTurn(targetIdx, { line: next });
      requestAnimationFrame(() => {
        el.focus();
        const cursor = Math.min(next.length, start + cue.length + 2);
        el.setSelectionRange(cursor, cursor);
      });
      return;
    }

    const el = textareaRef.current;
    if (!el) {
      setScriptText((prev) => `${prev.trim()} ${cue} `);
      return;
    }
    const start = el.selectionStart ?? scriptText.length;
    const end = el.selectionEnd ?? scriptText.length;
    const next = `${scriptText.slice(0, start)} ${cue} ${scriptText.slice(end)}`.replace(
      /\s{2,}/g,
      ' '
    );
    setScriptText(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = Math.min(next.length, start + cue.length + 2);
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handleWrapEmphasis = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? scriptText.length;
    const end = el.selectionEnd ?? scriptText.length;
    const selected = scriptText.slice(start, end).trim();
    if (!selected) {
      toast('Select a word or phrase first to emphasize it');
      return;
    }
    const emphasized = selected === selected.toUpperCase() ? selected : selected.toUpperCase();
    const replacement = `${emphasized}`;
    const next = `${scriptText.slice(0, start)}${replacement}${scriptText.slice(end)}`;
    setPreviousScript(scriptText);
    setScriptText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, start + replacement.length);
    });
  };

  const handleCleanText = () => {
    if (studioMode !== 'solo') return;
    const cleaned = cleanPastedScript(scriptText);
    if (cleaned === scriptText.trim()) {
      toast('Script is already clean');
      return;
    }
    setPreviousScript(scriptText);
    setScriptText(cleaned);
    toast.success('Cleaned markdown, bullets, and links');
  };

  const handleAddPronunciation = () => {
    const find = newFind.trim();
    const replace = newReplace.trim();
    if (!find || !replace) return;
    setPronunciations((prev) => [
      { id: `pr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, find, replace },
      ...prev,
    ]);
    setNewFind('');
    setNewReplace('');
    toast.success(`Added rule: ${find} → ${replace}`);
  };

  const handleRemovePronunciation = (id: string) => {
    setPronunciations((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSavePreset = (name: string) => {
    const preset: CustomStudioPreset = {
      id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      voiceId,
      secondaryVoiceId,
      language,
      deliveryStyle,
      emotion,
      stability,
      speed,
      pitch,
      backgroundSound,
      backgroundVolume,
      createdAt: Date.now(),
    };
    setCustomPresets((prev) => [preset, ...prev].slice(0, 20));
    toast.success(`Saved preset "${name}"`);
  };

  const handleApplyPreset = (preset: CustomStudioPreset) => {
    setVoiceId(preset.voiceId);
    setSecondaryVoiceId(preset.secondaryVoiceId);
    setLanguage(preset.language);
    setDeliveryStyle(preset.deliveryStyle);
    setEmotion(preset.emotion);
    setStability(preset.stability);
    setSpeed(preset.speed);
    setPitch(preset.pitch);
    setBackgroundSound(preset.backgroundSound);
    setBackgroundVolume(preset.backgroundVolume);
    toast.success(`Applied "${preset.name}"`);
  };

  const handleDeletePreset = (id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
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

  const handleAssignVoiceCard = (targetId: GeminiVoice, langCode: LanguageCode) => {
    if (studioMode === 'dialogue' && castTarget === 'hostB') {
      setSecondaryVoiceId(targetId);
      toast.success(`Host B set to ${targetId}`);
      return;
    }
    setVoiceId(targetId);
    setLanguage(langCode);
    toast.success(
      studioMode === 'dialogue'
        ? `Host A set to ${targetId}`
        : `Voice set to ${targetId}`
    );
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

  const handleCustomBgSelect = (file: File | null | undefined) => {
    if (!file) return;
    const validExt = /\.(mp3|wav)$/i.test(file.name);
    const validMime =
      file.type === 'audio/mpeg' ||
      file.type === 'audio/mp3' ||
      file.type === 'audio/wav' ||
      file.type === 'audio/x-wav';
    if (!validExt && !validMime) {
      toast.error('Please upload an MP3 or WAV file');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Music file must be 10 MB or smaller');
      return;
    }
    stopBackgroundSoundDemo();
    setPlayingBgDemo(null);
    setBackgroundSound('none');
    setCustomBgBlob(file);
    setCustomBgName(file.name);
    toast.success(`Added background music: ${file.name}`);
  };

  const handleGoNext = () => {
    if (step === 2 && !hasValidContent) {
      toast.error('Add at least a short script before continuing');
      return;
    }
    setStep((s) => (s < 6 ? ((s + 1) as StepNumber) : s));
  };

  const handleGoBack = () => {
    setStep((s) => (s > 1 ? ((s - 1) as StepNumber) : s));
  };

  const handleSubmit = useCallback(() => {
    if (!hasValidContent || isGenerating) {
      setStep(2);
      toast.error('Add your script before generating');
      return;
    }
    stopBackgroundSoundDemo();
    setPlayingBgDemo(null);

    const cleanTurns = dialogueTurns
      .filter((t) => t.line.trim().length > 0)
      .map((t) => ({
        ...t,
        line: applyPronunciationRules(t.line.trim(), pronunciations).text,
      }));
    const processedScript = applyPronunciationRules(scriptText, pronunciations).text;

    const finalTitle =
      title.trim() ||
      (studioMode === 'dialogue'
        ? `${selectedVoice.name} & ${selectedCoHost.name} · Podcast`
        : `${selectedVoice.name} · ${selectedPreset.category}`);

    onGenerate({
      mode: studioMode,
      title: finalTitle,
      text:
        studioMode === 'dialogue'
          ? cleanTurns.map((t) => `${t.speaker}: ${t.line}`).join('\n\n')
          : processedScript,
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
      autoBreathing,
      backgroundSound: customBgBlob ? 'none' : backgroundSound,
      backgroundVolume,
      customBgBlob: customBgBlob || null,
      customBgName: customBgBlob ? customBgName : undefined,
    });
  }, [
    hasValidContent,
    isGenerating,
    dialogueTurns,
    pronunciations,
    scriptText,
    title,
    studioMode,
    selectedVoice.name,
    selectedCoHost.name,
    selectedPreset.category,
    onGenerate,
    voiceId,
    secondaryVoiceId,
    language,
    purpose,
    deliveryStyle,
    emotion,
    stability,
    speed,
    pitch,
    autoBreathing,
    backgroundSound,
    backgroundVolume,
    customBgBlob,
    customBgName,
  ]);

  // Cmd/Ctrl + Enter shortcut to trigger voice generation anywhere in the studio
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        if (!hasValidContent || isGenerating) return;
        e.preventDefault();
        handleSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasValidContent, isGenerating, handleSubmit]);

  const handleTestLine = async () => {
    if (isTestingLine || isGenerating || isBatchExporting) return;
    const rawCandidate =
      studioMode === 'dialogue'
        ? dialogueTurns.find((t) => t.line.trim().length > 0)?.line || selectedVoice.sampleLine
        : scriptText.trim() || selectedVoice.sampleLine;
    const firstSentence =
      rawCandidate.match(/[^.!?۔؟]+[.!?۔؟]?/)?.[0]?.trim().slice(0, 150) || selectedVoice.sampleLine;
    const finalLine = applyPronunciationRules(firstSentence, pronunciations).text;

    setIsTestingLine(true);
    try {
      const result = await generateSpeechWithRouter({
        text: finalLine,
        voiceId,
        language,
        deliveryStyle,
        emotion,
        stability,
        speed,
        pitch,
        autoBreathing,
        backgroundSound: customBgBlob ? 'none' : backgroundSound,
        backgroundVolume,
        customBgBlob: customBgBlob || null,
        globalTimeoutMs: 45000,
      });

      if (result.audioUrl) {
        if (testLineUrl) revokeManagedAudioUrl(testLineUrl);
        setTestLineUrl(result.audioUrl);
        setTestLinePlaying(true);
        requestAnimationFrame(() => {
          const el = testAudioRef.current;
          if (el) {
            el.src = result.audioUrl!;
            el.currentTime = 0;
            void el.play().catch(() => setTestLinePlaying(false));
          }
        });
        toast.success('Test line ready');
      } else {
        toast('Test line played via browser voice');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test line preview failed');
    } finally {
      setIsTestingLine(false);
    }
  };

  const handleToggleTestLinePlay = () => {
    const el = testAudioRef.current;
    if (!el || !testLineUrl) return;
    if (!el.paused) {
      el.pause();
      setTestLinePlaying(false);
    } else {
      void el.play().then(() => setTestLinePlaying(true)).catch(() => setTestLinePlaying(false));
    }
  };

  const handleBatchExportZip = async () => {
    if (chapters.length === 0 || isBatchExporting || isGenerating) return;
    setIsBatchExporting(true);
    setBatchProgressLabel(`0 / ${chapters.length}`);

    try {
      const zip = new JSZip();
      for (let i = 0; i < chapters.length; i++) {
        const chapter = chapters[i];
        setBatchProgressLabel(`${i + 1} / ${chapters.length}`);
        const text = applyPronunciationRules(chapter.text, pronunciations).text;
        const result = await generateSpeechWithRouter({
          text,
          voiceId,
          language,
          deliveryStyle,
          emotion,
          stability,
          speed,
          pitch,
          autoBreathing,
          backgroundSound: customBgBlob ? 'none' : backgroundSound,
          backgroundVolume,
          customBgBlob: customBgBlob || null,
          globalTimeoutMs: 90000,
        });
        if (!result.blob || result.usedBrowserFallback) {
          throw new Error(`Chapter ${i + 1} fell back to browser speech (ZIP needs downloadable audio).`);
        }
        if (result.audioUrl) revokeManagedAudioUrl(result.audioUrl);

        const mp3Blob = await renderProcessedAudioBlob(result.blob, {
          format: 'mp3',
          speed,
          pitch,
          mp3Kbps: 128,
        });
        const safeSlug = chapter.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 32);
        const filename = `${String(chapter.index).padStart(2, '0')}-${safeSlug || 'chapter'}.mp3`;
        zip.file(filename, mp3Blob);
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const baseTitle = (title.trim() || selectedVoice.name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      triggerBlobDownload(zipBlob, `vocalwave-${baseTitle || 'chapters'}.zip`);
      toast.success(`Exported ${chapters.length} MP3 chapters in ZIP`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Batch ZIP export failed');
    } finally {
      setIsBatchExporting(false);
      setBatchProgressLabel('');
    }
  };

  const blueprintRows: BlueprintRow[] = [
    {
      stepNum: 1,
      label: 'Project',
      value: `${title.trim() || selectedPreset.label} · ${studioMode === 'dialogue' ? 'Dialogue' : 'Solo'}`,
    },
    {
      stepNum: 2,
      label: 'Script',
      value:
        studioMode === 'dialogue'
          ? `${dialogueTurns.length} turns · ${wordCount}w`
          : `${wordCount} words · ${chapters.length} ch`,
    },
    {
      stepNum: 3,
      label: 'Voice',
      value:
        studioMode === 'dialogue'
          ? `${selectedVoice.name} & ${selectedCoHost.name}`
          : `${selectedVoice.name} · ${selectedLanguage.label}`,
    },
    {
      stepNum: 4,
      label: 'Tone',
      value: `${EMOTION_OPTIONS.find((e) => e.value === emotion)?.label || emotion} · ${DELIVERY_STYLE_OPTIONS.find((d) => d.value === deliveryStyle)?.label || deliveryStyle}`,
    },
    {
      stepNum: 5,
      label: 'Ambience',
      value: customBgBlob
        ? `${customBgName || 'Custom music'} (${backgroundVolume}%)`
        : backgroundSound === 'none'
          ? 'Pure Voice'
          : `${selectedBg.label} (${backgroundVolume}%)`,
    },
    {
      stepNum: 6,
      label: 'Mastering',
      value: `${stability}% · ${speed.toFixed(2)}x · ${pitch > 0 ? `+${pitch}` : pitch}st`,
    },
  ];

  return (
    <div className="flex w-full flex-col gap-3">
      <audio
        ref={testAudioRef}
        preload="auto"
        onEnded={() => setTestLinePlaying(false)}
        onPause={() => setTestLinePlaying(false)}
        onPlay={() => setTestLinePlaying(true)}
      />

      {/* Focused Compact Header */}
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
          <h1
            className="font-display text-lg sm:text-xl font-semibold tracking-tight text-white"
            style={{ textWrap: 'balance' }}
          >
            Voice Generator
          </h1>
          <span className="text-xs font-mono tabular-nums text-[#a1a1aa]">
            Step {step}/{WIZARD_STEPS.length} · {activeStepMeta.label}
          </span>
          <span className="hidden md:inline text-xs text-zinc-400 truncate">
            — {activeStepMeta.hint}
          </span>
        </div>

        <div className="text-right font-mono tabular-nums text-xs text-[#a1a1aa]">
          <span className="text-white font-medium">{progressPct}%</span> complete
        </div>
      </header>

      {/* Full-Width Studio: 6-Step Wizard + Attached Mini Icon Rail */}
      <div className="flex flex-col @[760px]:grid @[760px]:grid-cols-[minmax(0,1fr)_56px] gap-0 items-stretch @[760px]:items-start">
      <section
        aria-label="Step-by-step voice generator"
        className="vw-glass rounded-t-2xl rounded-b-none @[760px]:rounded-l-2xl @[760px]:rounded-r-none min-w-0 overflow-x-clip"
      >
        {/* Top Progress Rail */}
        <div className="h-1 w-full overflow-hidden rounded-t-2xl @[760px]:rounded-tr-none bg-white/[0.08]">
          <div
            className="h-full bg-white transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Compact Single-Row 6-Step Navigation Tabs (>= 640px) */}
        <nav
          aria-label="Voice creation steps"
          className="hidden sm:grid sm:grid-cols-6 border-b border-white/12"
        >
          {WIZARD_STEPS.map((s) => {
            const isActive = step === s.num;
            const isDone = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                className={`flex h-9 items-center justify-center gap-1.5 px-2 text-left transition-colors border-b-2 ${
                  isActive
                    ? 'border-white bg-white/[0.09] text-white'
                    : isDone
                      ? 'border-transparent bg-transparent text-zinc-200 hover:bg-white/[0.05]'
                      : 'border-transparent bg-transparent text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <span className="inline-flex items-center font-mono text-[11px] tabular-nums shrink-0">
                  {isDone ? (
                    <Check className="size-3 text-white" />
                  ) : (
                    <span className={isActive ? 'text-white' : 'text-zinc-500'}>0{s.num}</span>
                  )}
                </span>
                <span className="text-xs font-medium truncate">{s.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Step Content Area */}
        <div className="p-3 sm:p-4 space-y-3">
          {/* STEP 1: PROJECT & FORMAT */}
          {step === 1 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 @md:grid-cols-2 gap-2.5 items-start">
                {/* Category: File Details */}
                <div className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="vw-file-name" className="text-xs font-semibold text-white">
                      Name your file
                    </label>
                    <span className="text-[11px] text-zinc-400">Optional</span>
                  </div>
                  <input
                    id="vw-file-name"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. YouTube Intro, Product Ad, Episode 04"
                    className="w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 outline-none focus:border-white/50"
                  />
                </div>

                {/* Category: Recording Format */}
                <div className="space-y-1">
                  <h2 className="text-xs font-semibold text-white">Recording format</h2>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setStudioMode('solo')}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                        studioMode === 'solo'
                          ? 'border-white bg-white/[0.08] text-white'
                          : 'border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-white/30 hover:text-white'
                      }`}
                    >
                      <Mic className="size-3.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">Solo Narration</p>
                        <p className="text-[11px] text-zinc-400 truncate">Single voice</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStudioMode('dialogue')}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                        studioMode === 'dialogue'
                          ? 'border-white bg-white/[0.08] text-white'
                          : 'border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-white/30 hover:text-white'
                      }`}
                    >
                      <Users className="size-3.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">Podcast Dialogue</p>
                        <p className="text-[11px] text-zinc-400 truncate">Host A &amp; Host B</p>
                      </div>
                    </button>
                  </div>
                </div>
              </div>

              {/* Category: Grouped Use Case Presets */}
              <div className="space-y-2 border-t border-white/10 pt-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold text-white">Use case preset</h2>
                  <span className="text-[11px] text-[#a1a1aa]">
                    Auto-sets tone, pacing, and stability
                  </span>
                </div>

                <div className="grid grid-cols-1 @md:grid-cols-3 gap-2">
                  {PRESET_GROUPS.map((grp) => (
                    <div key={grp.group} className="space-y-1">
                      <p className="text-[11px] font-medium text-zinc-400">{grp.group}</p>
                      <div className="flex flex-col gap-1.5">
                        {grp.ids.map((id) => {
                          const preset = PURPOSE_PRESETS.find((p) => p.id === id);
                          if (!preset) return null;
                          const active = purpose === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => applyPurposePreset(preset.id)}
                              className={`rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                                active
                                  ? 'border-white bg-white text-black'
                                  : 'border-[#27272a] bg-[#09090b] text-white hover:border-white/35'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-semibold truncate">{preset.label}</p>
                                <span
                                  className={`text-[10px] font-mono tabular-nums shrink-0 ${
                                    active ? 'text-black/75' : 'text-zinc-400'
                                  }`}
                                >
                                  {preset.speed.toFixed(2)}x
                                </span>
                              </div>
                              <p
                                className={`mt-0.5 text-[11px] truncate ${
                                  active ? 'text-black/75' : 'text-zinc-400'
                                }`}
                              >
                                {preset.emotion} · {preset.deliveryStyle}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: SCRIPT & TEXT */}
          {step === 2 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs text-[#a1a1aa]">
                  <span className="font-semibold text-white">
                    {studioMode === 'dialogue' ? 'Podcast turns' : 'Spoken script'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {studioMode === 'dialogue'
                      ? `${dialogueTurns.length} turns`
                      : `${wordCount.toLocaleString()} words`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => insertScriptCue('[0.5s]')}
                    className="h-7 rounded-md border border-[#27272a] bg-[#09090b] px-2 font-mono text-[11px] text-zinc-200 hover:border-white/45 transition-colors"
                  >
                    +0.5s
                  </button>
                  <button
                    type="button"
                    onClick={() => insertScriptCue('[1s]')}
                    className="h-7 rounded-md border border-[#27272a] bg-[#09090b] px-2 font-mono text-[11px] text-zinc-200 hover:border-white/45 transition-colors"
                  >
                    +1s
                  </button>
                  <button
                    type="button"
                    onClick={() => insertScriptCue('<breath>')}
                    title="Insert natural human inhale breath cue"
                    className="h-7 rounded-md border border-[#27272a] bg-[#09090b] px-2 text-[11px] font-medium text-zinc-200 hover:border-white/45 transition-colors"
                  >
                    +Breath
                  </button>
                  <button
                    type="button"
                    onClick={() => insertScriptCue('<laugh>')}
                    title="Insert realistic human laugh cue"
                    className="h-7 rounded-md border border-[#27272a] bg-[#09090b] px-2 text-[11px] font-medium text-zinc-200 hover:border-white/45 transition-colors"
                  >
                    +Laugh
                  </button>
                  <button
                    type="button"
                    onClick={() => insertScriptCue('<gasp>')}
                    title="Insert realistic surprise gasp cue"
                    className="h-7 rounded-md border border-[#27272a] bg-[#09090b] px-2 text-[11px] font-medium text-zinc-200 hover:border-white/45 transition-colors"
                  >
                    +Gasp
                  </button>
                  <button
                    type="button"
                    onClick={() => insertScriptCue('<sigh>')}
                    title="Insert natural exhale sigh cue"
                    className="h-7 rounded-md border border-[#27272a] bg-[#09090b] px-2 text-[11px] font-medium text-zinc-200 hover:border-white/45 transition-colors"
                  >
                    +Sigh
                  </button>

                  {studioMode === 'dialogue' && (
                    <>
                      <button
                        type="button"
                        onClick={() => insertScriptCue('|yeah|')}
                        title="Insert natural listener agreement reaction"
                        className="h-7 rounded-md border border-[#27272a] bg-[#09090b] px-2 font-mono text-[11px] text-zinc-200 hover:border-white/45 transition-colors"
                      >
                        |yeah|
                      </button>
                      <button
                        type="button"
                        onClick={() => insertScriptCue('|mhm|')}
                        title="Insert natural conversational backchannel"
                        className="h-7 rounded-md border border-[#27272a] bg-[#09090b] px-2 font-mono text-[11px] text-zinc-200 hover:border-white/45 transition-colors"
                      >
                        |mhm|
                      </button>
                    </>
                  )}

                  {studioMode === 'solo' && (
                    <>
                      <button
                        type="button"
                        onClick={handleWrapEmphasis}
                        title="Capitalize selected text for vocal emphasis"
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-[#27272a] bg-[#09090b] px-2 text-[11px] font-medium text-zinc-200 hover:border-white/45 transition-colors"
                      >
                        <Highlighter className="size-3" />
                        Emphasis
                      </button>
                      <button
                        type="button"
                        onClick={handleCleanText}
                        title="Strip markdown, bullets, and URLs from pasted text"
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-[#27272a] bg-[#09090b] px-2 text-[11px] font-medium text-zinc-200 hover:border-white/45 transition-colors"
                      >
                        <Eraser className="size-3" />
                        Clean
                      </button>
                    </>
                  )}

                  <input
                    ref={scriptFileInputRef}
                    type="file"
                    accept={SCRIPT_FILE_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      void handleImportScriptFile(picked);
                      e.currentTarget.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={isImportingScript}
                    onClick={() => scriptFileInputRef.current?.click()}
                    title="Import up to 20,000 words from TXT, MD, Word (.docx/.doc), Google Docs, RTF, HTML, or PDF"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[#27272a] bg-[#09090b] px-2 text-[11px] font-medium text-zinc-200 hover:border-white/45 disabled:opacity-50 transition-colors"
                  >
                    {isImportingScript ? (
                      <LoadingWaveInline />
                    ) : (
                      <FileUp className="size-3" />
                    )}
                    {isImportingScript ? 'Importing...' : 'Import'}
                  </button>

                  <button
                    type="button"
                    onClick={handleLoadSample}
                    title={
                      studioMode === 'dialogue'
                        ? 'Insert a sample two-host podcast script'
                        : 'Insert a sample script'
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[#27272a] bg-[#09090b] px-2 text-[11px] font-medium text-zinc-200 hover:border-white/45 transition-colors"
                  >
                    <Sparkles className="size-3" />
                    Sample
                  </button>

                  {((studioMode === 'solo' && previousScript !== null) ||
                    (studioMode === 'dialogue' && previousTurns !== null)) && (
                    <button
                      type="button"
                      onClick={handleUndoPolish}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-[#27272a] bg-[#09090b] px-2 text-[11px] font-medium text-zinc-200 hover:border-white/45 transition-colors"
                    >
                      <RotateCcw className="size-3" />
                      Undo
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={polishing}
                    onClick={handlePolishScript}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-white px-2.5 text-[11px] font-semibold text-black hover:bg-zinc-200 disabled:opacity-50 transition-colors"
                  >
                    {polishing ? (
                      <LoadingWaveInline tone="dark" />
                    ) : (
                      <Wand2 className="size-3" />
                    )}
                    {polishing ? 'Polishing...' : 'Polish'}
                  </button>
                </div>
              </div>

              {studioMode === 'solo' ? (
                <div className="space-y-1.5">
                  <textarea
                    ref={textareaRef}
                    value={scriptText}
                    onChange={(e) => setScriptText(e.target.value)}
                    rows={7}
                    maxLength={250000}
                    dir={language === 'ur-PK' ? 'rtl' : 'ltr'}
                    aria-label="Voiceover script"
                    placeholder={
                      language === 'ur-PK'
                        ? 'اپنا اردو اسکرپٹ یہاں لکھیں یا پیسٹ کریں...'
                        : 'Type, paste, or import up to 20,000 words (TXT, MD, Docs, Word, PDF)...'
                    }
                    className={`cadence-scroll w-full resize-y rounded-xl border border-[#27272a] bg-[#09090b] p-3 text-xs sm:text-sm leading-relaxed text-white placeholder:text-zinc-500 outline-none focus:border-white/45 ${
                      language === 'ur-PK' ? 'text-right' : 'text-left'
                    }`}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#a1a1aa] font-mono tabular-nums">
                    <span>
                      {wordCount.toLocaleString()} / 20,000 words · ~{estSeconds}s est.
                      {wordCount > 5000 ? ' · >5k words: cloud/local fallback mode' : ''}
                    </span>
                    <span className="font-sans text-zinc-400">
                      Files auto-strip titles &amp; headers
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="cadence-scroll max-h-[260px] overflow-y-auto space-y-2 pr-1">
                    {dialogueTurns.map((turn, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-[#27272a] bg-[#09090b] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                              {idx + 1}.
                            </span>
                            <select
                              aria-label={`Speaker for turn ${idx + 1}`}
                              value={turn.speaker}
                              onChange={(e) => updateTurn(idx, { speaker: e.target.value })}
                              className="h-7 rounded-md border border-[#27272a] bg-[#141418] px-2 text-xs font-medium text-white outline-none"
                            >
                              <option value="Elena">Host A ({selectedVoice.name})</option>
                              <option value="Marcus">Host B ({selectedCoHost.name})</option>
                            </select>
                          </div>

                          <div className="flex items-center gap-1">
                            {onRedoPodcastLine &&
                              activeEpisodeTrack &&
                              activeEpisodeTrack.mode === 'dialogue' &&
                              activeEpisodeTrack.lineAudioIds?.length === dialogueTurns.length && (
                                <button
                                  type="button"
                                  disabled={
                                    isGenerating ||
                                    redoingTurnIndex !== null ||
                                    turn.line.trim().length < 1
                                  }
                                  onClick={() =>
                                    onRedoPodcastLine(idx, {
                                      speaker: turn.speaker,
                                      line: applyPronunciationRules(
                                        turn.line.trim(),
                                        pronunciations
                                      ).text,
                                    })
                                  }
                                  title={`Redo line ${idx + 1}`}
                                  aria-label={`Redo podcast line ${idx + 1}`}
                                  className="flex h-7 w-7 items-center justify-center rounded-md border border-white/25 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black disabled:opacity-35 transition-colors"
                                >
                                  <RefreshCw
                                    className={`size-3.5 ${redoingTurnIndex === idx ? 'animate-spin' : ''}`}
                                  />
                                </button>
                              )}
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveTurn(idx, -1)}
                              aria-label="Move turn up"
                              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#27272a] text-zinc-300 hover:text-white disabled:opacity-35"
                            >
                              <ArrowUp className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === dialogueTurns.length - 1}
                              onClick={() => moveTurn(idx, 1)}
                              aria-label="Move turn down"
                              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#27272a] text-zinc-300 hover:text-white disabled:opacity-35"
                            >
                              <ArrowDown className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={dialogueTurns.length <= 1}
                              onClick={() => removeTurn(idx)}
                              aria-label="Remove turn"
                              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#27272a] text-zinc-300 hover:text-red-300 disabled:opacity-35"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>

                        <textarea
                          ref={(el) => {
                            turnTextareaRefs.current[idx] = el;
                          }}
                          rows={2}
                          value={turn.line}
                          dir={language === 'ur-PK' ? 'rtl' : 'ltr'}
                          onFocus={() => {
                            activeTurnIndexRef.current = idx;
                          }}
                          onChange={(e) => updateTurn(idx, { line: e.target.value })}
                          placeholder={`What does ${turn.speaker === 'Marcus' ? 'Host B' : 'Host A'} say?`}
                          className={`w-full resize-none rounded-md border border-transparent bg-white/[0.04] p-2 text-xs sm:text-sm text-white placeholder:text-zinc-400 outline-none focus:border-white/35 ${
                            language === 'ur-PK' ? 'text-right' : 'text-left'
                          }`}
                        />
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={dialogueTurns.length >= 16}
                      onClick={addTurn}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#27272a] bg-[#09090b] px-3 text-xs font-medium text-white hover:border-white/45 disabled:opacity-40"
                    >
                      <Plus className="size-3.5" />
                      Add turn
                    </button>
                    <span className="font-mono text-[11px] tabular-nums text-[#a1a1aa]">
                      {wordCount.toLocaleString()} words · ~{estSeconds}s est.
                      {wordCount > 5000 ? ' · >5k words: primary skipped' : ''}
                    </span>
                  </div>
                </div>
              )}

              {/* Persistent Pronunciation Overrides Dictionary */}
              <div className="rounded-lg border border-[#27272a] bg-[#09090b] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setDictOpen((o) => !o)}
                  className="flex h-9 w-full items-center justify-between gap-3 px-3 text-left hover:bg-white/[0.03] transition-colors"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <BookOpen className="size-3.5 text-zinc-200" />
                    <span className="font-semibold text-white">Pronunciation Dictionary</span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {pronunciations.length} rule{pronunciations.length === 1 ? '' : 's'}
                      {pronunciationPreview.replacedCount > 0
                        ? ` · ${pronunciationPreview.replacedCount} active`
                        : ''}
                    </span>
                  </div>
                  {dictOpen ? (
                    <ChevronUp className="size-3.5 text-zinc-300 shrink-0" />
                  ) : (
                    <ChevronDown className="size-3.5 text-zinc-300 shrink-0" />
                  )}
                </button>

                {dictOpen && (
                  <div className="border-t border-white/10 p-3 space-y-2.5">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={newFind}
                        onChange={(e) => setNewFind(e.target.value)}
                        placeholder="Word (e.g. VocalWave)"
                        aria-label="Word to replace"
                        className="h-8 flex-1 rounded-lg border border-[#27272a] bg-[#121215] px-2.5 text-xs text-white placeholder:text-zinc-400 outline-none focus:border-white/45"
                      />
                      <input
                        type="text"
                        value={newReplace}
                        onChange={(e) => setNewReplace(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddPronunciation();
                          }
                        }}
                        placeholder="Pronounce as (e.g. Voh-kuhl Wave)"
                        aria-label="Phonetic replacement"
                        className="h-8 flex-1 rounded-lg border border-[#27272a] bg-[#121215] px-2.5 text-xs text-white placeholder:text-zinc-400 outline-none focus:border-white/45"
                      />
                      <button
                        type="button"
                        disabled={!newFind.trim() || !newReplace.trim()}
                        onClick={handleAddPronunciation}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-white px-3 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-40 shrink-0"
                      >
                        <Plus className="size-3.5" />
                        Add
                      </button>
                    </div>

                    {pronunciations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {pronunciations.map((rule) => (
                          <span
                            key={rule.id}
                            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/20 bg-white/[0.05] pl-2.5 pr-1 text-[11px] text-zinc-200"
                          >
                            <span className="font-medium text-white">{rule.find}</span>
                            <span className="text-zinc-400">→</span>
                            <span className="font-mono text-zinc-200">{rule.replace}</span>
                            <button
                              type="button"
                              onClick={() => handleRemovePronunciation(rule.id)}
                              aria-label={`Remove rule for ${rule.find}`}
                              className="flex h-6 w-6 items-center justify-center rounded text-zinc-300 hover:text-red-300"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: VOICE & LANGUAGE */}
          {step === 3 && (
            <div className="space-y-3.5">
              {/* Dual Host Target Switch in Podcast Dialogue Mode */}
              {studioMode === 'dialogue' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCastTarget('hostA')}
                    className={`rounded-lg border px-3 py-1.5 text-left transition-colors ${
                      castTarget === 'hostA'
                        ? 'border-white bg-white/[0.09] text-white'
                        : 'border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-white/30'
                    }`}
                  >
                    <p className="text-[11px] text-zinc-400">Host A</p>
                    <p className="text-xs font-semibold text-white truncate">{selectedVoice.name}</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCastTarget('hostB')}
                    className={`rounded-lg border px-3 py-1.5 text-left transition-colors ${
                      castTarget === 'hostB'
                        ? 'border-white bg-white/[0.09] text-white'
                        : 'border-[#27272a] bg-[#09090b] text-zinc-300 hover:border-white/30'
                    }`}
                  >
                    <p className="text-[11px] text-zinc-400">Host B</p>
                    <p className="text-xs font-semibold text-white truncate">{selectedCoHost.name}</p>
                  </button>
                </div>
              )}

              {/* Voice Filter Tabs */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-white">
                    {studioMode === 'dialogue'
                      ? `Select voice for ${castTarget === 'hostA' ? 'Host A' : 'Host B'}`
                      : 'Choose narrator voice'}
                  </h2>

                  <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#09090b] p-0.5 border border-[#27272a]">
                    {(['All', 'Female', 'Male', 'English', 'Global'] as const).map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        onClick={() => setVoiceFilter(filter)}
                        className={`h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          voiceFilter === filter
                            ? 'bg-white text-black'
                            : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {filter}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 @sm:grid-cols-2 @[1120px]:grid-cols-3 gap-2">
                  {filteredVoices.map((voice) => {
                    const isPlaying = playingDemoVoiceId === voice.id;
                    const isHostA = voiceId === voice.id;
                    const isHostB = studioMode === 'dialogue' && secondaryVoiceId === voice.id;
                    const isSelected =
                      studioMode === 'dialogue'
                        ? castTarget === 'hostA'
                          ? isHostA
                          : isHostB
                        : isHostA;

                    return (
                      <div
                        key={voice.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 transition-colors ${
                          isSelected
                            ? 'border-white bg-white/[0.08]'
                            : 'border-[#27272a] bg-[#09090b] hover:border-white/30'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleAssignVoiceCard(voice.id, voice.languageCode)}
                          className="min-w-0 flex-1 text-left space-y-0.5"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-white">{voice.name}</span>
                            {(isHostA || isHostB) && (
                              <span className="text-[11px] text-zinc-300">
                                ·{' '}
                                {studioMode === 'dialogue'
                                  ? isHostA && isHostB
                                    ? 'Host A & B'
                                    : isHostA
                                      ? 'Host A'
                                      : 'Host B'
                                  : 'Selected'}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {voice.gender} · {voice.accent} · {voice.tone}
                          </p>
                          <p className="text-[11px] text-zinc-300 line-clamp-1">
                            {voice.description}
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => onPlayDemoVoice(voice.id, voice.demoUrl)}
                          aria-label={
                            isPlaying ? `Pause ${voice.name} preview` : `Preview ${voice.name}`
                          }
                          title={isPlaying ? 'Stop preview' : 'Instant voice preview'}
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                            isPlaying
                              ? 'bg-white text-black'
                              : 'border border-white/25 bg-white/[0.06] text-white hover:bg-white hover:text-black'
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
              </div>

              {/* Categorized Language Selection */}
              <div className="space-y-2 border-t border-white/10 pt-3">
                <h2 className="text-xs font-semibold text-white">Language</h2>
                <div className="space-y-2">
                  {LANGUAGE_GROUPS.map((grp) => (
                    <div key={grp.group} className="space-y-1">
                      <p className="text-[11px] text-zinc-400">{grp.group}</p>
                      <div className="grid grid-cols-2 @sm:grid-cols-3 @lg:grid-cols-5 gap-1.5">
                        {grp.codes.map((code) => {
                          const opt = LANGUAGE_OPTIONS.find((l) => l.value === code);
                          if (!opt) return null;
                          const active = language === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setLanguage(opt.value)}
                              className={`rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                                active
                                  ? 'border-white bg-white text-black'
                                  : 'border-[#27272a] bg-[#09090b] text-white hover:border-white/35'
                              }`}
                            >
                              <p className="text-xs font-semibold truncate">{opt.label}</p>
                              <p
                                className={`text-[11px] truncate ${
                                  active ? 'text-black/75' : 'text-zinc-400'
                                }`}
                              >
                                {opt.nativeName}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: TONE & DELIVERY */}
          {step === 4 && (
            <div className="space-y-3.5">
              {/* Category: Emotion */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold text-white">Emotion</h2>
                  <p className="text-[11px] text-[#a1a1aa]">
                    Sets vocal energy and mood
                  </p>
                </div>

                <div className="grid grid-cols-2 @sm:grid-cols-3 @lg:grid-cols-5 gap-2">
                  {EMOTION_OPTIONS.map((em) => {
                    const active = emotion === em.value;
                    return (
                      <button
                        key={em.value}
                        type="button"
                        onClick={() => setEmotion(em.value)}
                        className={`rounded-lg border p-2.5 text-left transition-colors ${
                          active
                            ? 'border-white bg-white text-black'
                            : 'border-[#27272a] bg-[#09090b] text-white hover:border-white/35'
                        }`}
                      >
                        <p className="text-xs font-semibold">{em.label}</p>
                        <p
                          className={`mt-0.5 text-[11px] leading-snug ${
                            active ? 'text-black/75' : 'text-[#a1a1aa]'
                          }`}
                        >
                          {EMOTION_DESCRIPTIONS[em.value]}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Category: Delivery Style */}
              <div className="space-y-2 border-t border-white/10 pt-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold text-white">Delivery style</h2>
                  <p className="text-[11px] text-[#a1a1aa]">
                    Shapes narrator rhythm and studio projection
                  </p>
                </div>

                <div className="grid grid-cols-2 @lg:grid-cols-4 gap-2">
                  {DELIVERY_STYLE_OPTIONS.map((ds) => {
                    const active = deliveryStyle === ds.value;
                    return (
                      <button
                        key={ds.value}
                        type="button"
                        onClick={() => setDeliveryStyle(ds.value)}
                        className={`rounded-lg border p-2.5 text-left transition-colors ${
                          active
                            ? 'border-white bg-white text-black'
                            : 'border-[#27272a] bg-[#09090b] text-white hover:border-white/35'
                        }`}
                      >
                        <p className="text-xs font-semibold">{ds.label}</p>
                        <p
                          className={`mt-0.5 text-[11px] leading-snug ${
                            active ? 'text-black/75' : 'text-[#a1a1aa]'
                          }`}
                        >
                          {DELIVERY_DESCRIPTIONS[ds.value]}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Natural Human Breathing & Micro-Reactions */}
              <div className="border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => setAutoBreathing((v) => !v)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    autoBreathing
                      ? 'border-white/40 bg-white/[0.07] text-white'
                      : 'border-[#27272a] bg-[#09090b] text-zinc-300 hover:border-white/30'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">Auto natural breathing</p>
                    <p className="text-[11px] text-[#a1a1aa]">
                      Blends organic inhales and conversational pauses between longer sentences.
                    </p>
                  </div>
                  <span
                    className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                      autoBreathing ? 'bg-white' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`size-4 rounded-full transition-transform ${
                        autoBreathing ? 'translate-x-4 bg-black' : 'translate-x-0 bg-zinc-300'
                      }`}
                    />
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: BACKGROUND AMBIENCE */}
          {step === 5 && (
            <div className="space-y-3">
              {/* Pure Voice & Upload Music Row */}
              <div className="grid grid-cols-1 @sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBackgroundSound('none');
                    setCustomBgBlob(null);
                    setCustomBgName('');
                    stopBackgroundSoundDemo();
                    setPlayingBgDemo(null);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                    backgroundSound === 'none' && !customBgBlob
                      ? 'border-white bg-white text-black'
                      : 'border-[#27272a] bg-[#09090b] text-white hover:border-white/35'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <VolumeX className="size-3.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">None (Pure Voice)</p>
                      <p
                        className={`text-[11px] truncate ${
                          backgroundSound === 'none' && !customBgBlob
                            ? 'text-black/75'
                            : 'text-zinc-400'
                        }`}
                      >
                        Clean isolated studio speech
                      </p>
                    </div>
                  </div>
                  {backgroundSound === 'none' && !customBgBlob && (
                    <Check className="size-3.5 shrink-0" />
                  )}
                </button>

                <div
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                    customBgBlob
                      ? 'border-white bg-white/[0.1] text-white'
                      : 'border-[#27272a] bg-[#09090b] text-white hover:border-white/35'
                  }`}
                >
                  <input
                    ref={bgFileInputRef}
                    type="file"
                    accept=".mp3,.wav,audio/mpeg,audio/wav"
                    className="hidden"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      handleCustomBgSelect(picked);
                      e.currentTarget.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => bgFileInputRef.current?.click()}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <Upload className="size-3.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">
                        {customBgBlob ? customBgName : 'Upload music'}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        MP3 or WAV up to 10 MB
                      </p>
                    </div>
                  </button>
                  {customBgBlob && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomBgBlob(null);
                        setCustomBgName('');
                      }}
                      aria-label="Remove uploaded music"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/20 text-zinc-200 hover:bg-white/15 hover:text-white"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Ambience Level Slider when active (shared by built-in & uploaded music) */}
              {(backgroundSound !== 'none' || customBgBlob) && (
                <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-2.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-white truncate">
                      <Volume2 className="size-3.5 shrink-0" />
                      Selected: {customBgBlob ? customBgName : selectedBg.label}
                    </span>
                    <span className="font-mono tabular-nums text-white">{backgroundVolume}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={45}
                    value={backgroundVolume}
                    onChange={(e) => setBackgroundVolume(Number(e.target.value))}
                    aria-label="Ambience volume"
                    className="h-1.5 w-full cursor-pointer accent-white"
                  />
                </div>
              )}

              {/* Categorized Filter Tabs */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-white">
                    Ambient beds ({BACKGROUND_SOUND_OPTIONS.length - 1})
                  </h2>
                  <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#09090b] p-0.5 border border-[#27272a]">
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
                        className={`h-7 rounded-md px-2 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          bgCategoryFilter === cat
                            ? 'bg-white text-black'
                            : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cadence-scroll grid max-h-[260px] grid-cols-1 @sm:grid-cols-2 @[1180px]:grid-cols-3 @[1440px]:grid-cols-4 gap-2 overflow-y-auto pr-1">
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
                            ? 'border-white bg-white/[0.08]'
                            : 'border-[#27272a] bg-[#09090b] hover:border-white/30'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCustomBgBlob(null);
                            setCustomBgName('');
                            setBackgroundSound(bg.value);
                          }}
                          className="min-w-0 flex-1 text-left space-y-0.5"
                        >
                          <p className="text-xs font-semibold text-white truncate">{bg.label}</p>
                          <p className="text-[11px] text-zinc-400 truncate">{bg.description}</p>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleBgDemo(bg.value)}
                          aria-label={isDemoPlaying ? `Stop ${bg.label}` : `Preview ${bg.label}`}
                          title={isDemoPlaying ? 'Stop preview' : 'Preview sound'}
                          className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            isDemoPlaying
                              ? 'border-white bg-white text-black'
                              : 'border-white/25 bg-white/[0.06] text-white hover:bg-white hover:text-black'
                          }`}
                        >
                          {isDemoPlaying ? (
                            <>
                              <Square className="size-3 fill-current" />
                              Stop
                            </>
                          ) : (
                            <>
                              <Play className="size-3 fill-current" />
                              Demo
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 6: FINE-TUNE & GENERATE */}
          {step === 6 && (
            <div className="space-y-3.5">
              {/* Sliders with Quick Presets */}
              <div className="grid grid-cols-1 @md:grid-cols-3 gap-2.5">
                <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">Stability</span>
                    <span className="font-mono tabular-nums text-white">{stability}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={stability}
                    onChange={(e) => setStability(Number(e.target.value))}
                    aria-label="Stability and expressiveness"
                    className="h-1.5 w-full cursor-pointer accent-white"
                  />
                  <div className="flex items-center gap-1">
                    {[
                      { label: 'Expressive', val: 30 },
                      { label: 'Balanced', val: 60 },
                      { label: 'Steady', val: 85 },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setStability(opt.val)}
                        className={`h-7 flex-1 rounded-md px-1.5 text-[11px] font-medium transition-colors ${
                          stability === opt.val
                            ? 'bg-white text-black'
                            : 'bg-white/[0.06] text-zinc-300 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">Speed</span>
                    <span className="font-mono tabular-nums text-white">{speed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    value={speed}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                    aria-label="Playback and export speed"
                    className="h-1.5 w-full cursor-pointer accent-white"
                  />
                  <div className="flex items-center gap-1">
                    {[0.9, 1.0, 1.1, 1.25].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setSpeed(val)}
                        className={`h-7 flex-1 rounded-md px-1.5 font-mono text-[11px] transition-colors ${
                          Math.abs(speed - val) < 0.01
                            ? 'bg-white text-black font-semibold'
                            : 'bg-white/[0.06] text-zinc-300 hover:text-white'
                        }`}
                      >
                        {val}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">Pitch shift</span>
                    <span className="font-mono tabular-nums text-white">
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
                    aria-label="Pitch shift in semitones"
                    className="h-1.5 w-full cursor-pointer accent-white"
                  />
                  <div className="flex items-center gap-1">
                    {[
                      { label: 'Deep', val: -2 },
                      { label: 'Natural', val: 0 },
                      { label: 'Bright', val: 2 },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setPitch(opt.val)}
                        className={`h-7 flex-1 rounded-md px-1.5 text-[11px] font-medium transition-colors ${
                          pitch === opt.val
                            ? 'bg-white text-black'
                            : 'bg-white/[0.06] text-zinc-300 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Compact Review Summary Table with Direct Edit Jumps */}
              <div className="rounded-lg border border-[#27272a] bg-[#09090b] divide-y divide-white/10">
                {[
                  {
                    stepNum: 1 as StepNumber,
                    label: 'Project',
                    value: `${title.trim() || 'Auto-named'} · ${studioMode === 'dialogue' ? 'Podcast Dialogue' : 'Solo Narration'} · ${selectedPreset.label}`,
                  },
                  {
                    stepNum: 2 as StepNumber,
                    label: 'Script',
                    value: `${studioMode === 'dialogue' ? `${dialogueTurns.length} turns` : `${wordCount.toLocaleString()} words`} · ~${estSeconds}s est.`,
                  },
                  {
                    stepNum: 3 as StepNumber,
                    label: 'Voice & Language',
                    value: `${studioMode === 'dialogue' ? `${selectedVoice.name} & ${selectedCoHost.name}` : selectedVoice.name} · ${selectedLanguage.label}`,
                  },
                  {
                    stepNum: 4 as StepNumber,
                    label: 'Tone & Delivery',
                    value: `${EMOTION_OPTIONS.find((e) => e.value === emotion)?.label || emotion} · ${DELIVERY_STYLE_OPTIONS.find((d) => d.value === deliveryStyle)?.label || deliveryStyle}`,
                  },
                  {
                    stepNum: 5 as StepNumber,
                    label: 'Ambience',
                    value: customBgBlob
                      ? `${customBgName || 'Uploaded music'} · ${backgroundVolume}%`
                      : backgroundSound === 'none'
                        ? 'None (Pure Voice)'
                        : `${selectedBg.label} · ${backgroundVolume}%`,
                  },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="text-[#a1a1aa] mr-2.5">{row.label}</span>
                      <span className="font-medium text-white break-words">{row.value}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(row.stepNum)}
                      className="inline-flex h-7 shrink-0 items-center justify-center rounded-md px-2 text-[11px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white transition-colors"
                    >
                      Edit
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>

        {/* Compact Docked Back / Next Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-none @[760px]:rounded-bl-2xl border-t border-white/15 bg-[#0c0c10]/95 px-3.5 sm:px-4 py-2">
          <button
            type="button"
            disabled={step === 1}
            onClick={handleGoBack}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] px-3.5 text-xs font-medium text-zinc-200 hover:border-white/45 disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="size-3.5" />
            Back
          </button>

          <div className="flex items-center gap-2.5">
            {step < 6 ? (
              <button
                type="button"
                onClick={handleGoNext}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-white px-4 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0"
              >
                Next: {WIZARD_STEPS[step].label}
                <ArrowRight className="size-3.5" />
              </button>
            ) : (
              <SplitActionButton
                disabled={!hasValidContent || isGenerating}
                onClick={handleSubmit}
                className="!min-h-[36px] h-9"
                label={isGenerating ? 'Generating...' : 'Generate Voice'}
                icon={isGenerating ? <LoadingWaveInline tone="dark" /> : <Sparkles className="size-3.5" />}
              />
            )}
          </div>
        </div>
      </section>

      <StudioLiveRail
        rows={blueprintRows}
        activeStep={step}
        wordCount={wordCount}
        pauseCount={pauseCount}
        estSeconds={estSeconds}
        pronunciationMatchCount={pronunciationPreview.replacedCount}
        pronunciationRuleCount={pronunciations.length}
        chapterCount={chapters.length}
        hasValidContent={hasValidContent}
        isGenerating={isGenerating}
        isTestingLine={isTestingLine}
        testLineUrl={testLineUrl}
        testLinePlaying={testLinePlaying}
        isBatchExporting={isBatchExporting}
        batchProgressLabel={batchProgressLabel}
        customPresets={customPresets}
        onJumpToStep={(target) => setStep(target)}
        onTestLine={handleTestLine}
        onToggleTestLinePlay={handleToggleTestLinePlay}
        onBatchExportZip={handleBatchExportZip}
        onSavePreset={handleSavePreset}
        onApplyPreset={handleApplyPreset}
        onDeletePreset={handleDeletePreset}
        onGenerate={handleSubmit}
      />
      </div>
    </div>
  );
}
