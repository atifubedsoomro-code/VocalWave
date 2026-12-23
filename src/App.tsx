import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, PanelRightClose, PanelRightOpen, Settings, X } from 'lucide-react';
import { FloatingPlayer } from './components/FloatingPlayer';
import {
  DevCreditsPage,
  DocumentationPage,
  PolicyPage,
  SupportPage,
} from './components/FooterPages';
import { GenerationSidebar, type GenerationStepLog } from './components/GenerationSidebar';
import { Home3DLanding } from './components/Home3DLanding';
import { LibraryView } from './components/LibraryView';
import { NotFoundPage } from './components/NotFoundPage';
import { PWAInstallButton } from './components/PWAInstallButton';
import { VideoVoiceoverStudio } from './components/VideoVoiceoverStudio';
import { VocalWaveLogo } from './components/VocalWaveLogo';
import { VoiceStudioView, type StudioGeneratePayload } from './components/VoiceStudioView';
import { VoicesDirectoryView } from './components/VoicesDirectoryView';
import { WelcomeOnboarding } from './components/WelcomeOnboarding';
import { StudioSettingsPanel } from './components/StudioSettingsPanel';
import { GlassStyles } from './components/liquid-glass/glass-layer';
import { GlassToaster, toast } from './components/liquid-glass/glass-toast';
import { PURPOSE_PRESETS } from './data/presets';
import { triggerBlobDownload } from './lib/exportUtils';
import {
  deleteOfflinePlaylist,
  deleteTrackAudioIfUnused,
  deleteTrackAudioKey,
  exportLocalLibraryBackup,
  formatDuration,
  getTotalOfflineStorageBytes,
  getTrackAudioBlob,
  getTrackAudioUrl,
  importLocalLibraryBackup,
  listOfflinePlaylists,
  loadActiveQueue,
  loadOnboarding,
  loadPrefs,
  persistActiveQueue,
  persistOnboarding,
  persistPrefs,
  saveOfflinePlaylist,
  saveTrackAudioBlob,
  type UserPrefs,
} from './lib/offlineDb';
import {
  getInitialGlobalStats,
  recordUniqueUserEntry,
  recordVoiceGenerated,
  subscribeToGlobalStats,
  type GlobalVocalWaveStats,
} from './services/globalStats';
import {
  generateDialogueWithRouter,
  generateSpeechWithRouter,
  rebuildDialogueTrack,
  resetProviderCooldowns,
  revokeManagedAudioUrl,
} from './services/ttsRouter';
import type {
  BriefingTrack,
  DialogueTurn,
  GeminiVoice,
  OnboardingState,
  SavedOfflinePlaylist,
} from './types/briefing';

type AppView =
  | 'home'
  | 'studio'
  | 'voiceovers'
  | 'library'
  | 'voices'
  | 'policy'
  | 'support'
  | 'documentation'
  | 'dev'
  | 'not-found';

const ROUTE_PATHS: Record<AppView, string> = {
  home: '/',
  studio: '/studio',
  voiceovers: '/voiceovers',
  library: '/library',
  voices: '/voices',
  policy: '/policy',
  support: '/support',
  documentation: '/documentation',
  dev: '/dev',
  'not-found': '/404',
};

const ROUTE_SEO: Record<AppView, { title: string; description: string }> = {
  home: {
    title: 'VocalWave — AI Voice Studio',
    description:
      'Create expressive AI voiceovers, layer ambient soundscapes, and sync video captions directly in your browser with automatic backup voices.',
  },
  studio: {
    title: 'Voice Generator — VocalWave AI Studio',
    description:
      'Generate natural AI voice narration with simple presets, pause controls, and automatic backup voices on VocalWave.',
  },
  voiceovers: {
    title: 'Video Voiceovers & Captions — VocalWave Studio',
    description:
      'Upload MP4, MOV, or WebM clips, trim timelines, sync AI voiceovers, style timed captions, and export SRT, VTT, or WebM.',
  },
  library: {
    title: 'Local Audio Library — VocalWave',
    description:
      'Manage saved AI voiceovers, organize mixes, rename clips, and export MP3, WAV, SRT, or VTT files.',
  },
  voices: {
    title: 'Studio Voice Directory — VocalWave',
    description:
      'Instant voice previews across genders, accents, and tones with zero wait.',
  },
  policy: {
    title: 'Privacy Policy — VocalWave',
    description:
      'Review VocalWave private on-device storage and zero-tracking policy.',
  },
  support: {
    title: 'Support Center — VocalWave',
    description:
      'Help and answers for voice generation, playback, and video voiceover exports.',
  },
  documentation: {
    title: 'Documentation — VocalWave',
    description:
      'Learn VocalWave voice controls, video caption workflows, and backup voice routing.',
  },
  dev: {
    title: 'Team Terminators — VocalWave Developers',
    description:
      'Meet Team Terminators in Pakistan, led by Atif Ubed, engineering VocalWave AI Voice & Video Studio.',
  },
  'not-found': {
    title: '404 — Page Not Found | VocalWave',
    description: 'The requested VocalWave page could not be found.',
  },
};

function resolveViewFromPath(pathname: string): AppView {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') return 'home';
  if (clean === '/studio' || clean === '/create') return 'studio';
  if (clean === '/voiceovers') return 'voiceovers';
  if (clean === '/library' || clean === '/playlist' || clean === '/offline') return 'library';
  if (clean === '/voices') return 'voices';
  if (clean === '/policy' || clean === '/privacy') return 'policy';
  if (clean === '/support') return 'support';
  if (clean === '/documentation' || clean === '/docs') return 'documentation';
  if (clean === '/dev') return 'dev';
  return 'not-found';
}

const PRIMARY_TABS: { id: AppView; label: string; path: string }[] = [
  { id: 'home', label: 'Home', path: '/' },
  { id: 'studio', label: 'Voice Generator', path: '/studio' },
  { id: 'voiceovers', label: 'Voiceovers & Video', path: '/voiceovers' },
  { id: 'library', label: 'Library', path: '/library' },
  { id: 'voices', label: 'Voices', path: '/voices' },
];

export default function App() {
  const initialPrefs = useMemo(() => loadPrefs(), []);

  const [missingPath, setMissingPath] = useState<string>(() => window.location.pathname);

  const [activeView, setActiveView] = useState<AppView>(() => {
    const view = resolveViewFromPath(window.location.pathname);
    if (view !== 'not-found') {
      const targetPath = ROUTE_PATHS[view];
      if (window.location.pathname !== targetPath) {
        window.history.replaceState({ view }, '', targetPath);
      }
    }
    return view;
  });

  const [onboarding, setOnboarding] = useState<OnboardingState>(() => loadOnboarding());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [studioPrefsVersion, setStudioPrefsVersion] = useState(0);
  const [selectedVoiceFromCatalog, setSelectedVoiceFromCatalog] = useState<GeminiVoice | undefined>(
    undefined
  );

  // Library & Preferences State (100% local IndexedDB + localStorage)
  const [tracks, setTracks] = useState<BriefingTrack[]>(() => loadActiveQueue());
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(() => {
    const saved = loadActiveQueue();
    return saved[0]?.id ?? null;
  });
  const [playlists, setPlaylists] = useState<SavedOfflinePlaylist[]>([]);
  const [totalOfflineBytes, setTotalOfflineBytes] = useState(0);
  const [globalStats, setGlobalStats] = useState<GlobalVocalWaveStats>(() =>
    getInitialGlobalStats()
  );

  const [prefs, setPrefs] = useState<UserPrefs>(() => initialPrefs);

  // Floating Audio Player State
  const [speed, setSpeed] = useState<number>(initialPrefs.speed || 1.0);
  const [volume, setVolume] = useState<number>(0.9);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Right-Side Chrome-Style Docked & Resizable Generation Side Panel
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('vw_sidebar_width'));
      if (Number.isFinite(saved) && saved >= 280 && saved <= 620) return saved;
    } catch {
      // ignore
    }
    return 380;
  });
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [redoingTurnIndex, setRedoingTurnIndex] = useState<number | null>(null);
  const [generationSteps, setGenerationSteps] = useState<GenerationStepLog[]>([]);
  const [resultTrack, setResultTrack] = useState<BriefingTrack | null>(null);
  const [resultSavedToLibrary, setResultSavedToLibrary] = useState(false);
  const lastGeneratePayloadRef = useRef<StudioGeneratePayload | null>(null);

  const isDesktopSplit = viewportWidth >= 768;
  const maxSidebarWidth = Math.max(280, Math.min(620, viewportWidth - 400));
  const clampedSidebarWidth = Math.min(Math.max(sidebarWidth, 280), maxSidebarWidth);
  const dockedRightPx = sidebarOpen && isDesktopSplit ? clampedSidebarWidth : 0;

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleSidebarWidthChange = useCallback((nextWidth: number) => {
    setSidebarWidth(nextWidth);
    try {
      localStorage.setItem('vw_sidebar_width', String(nextWidth));
    } catch {
      // ignore
    }
  }, []);

  // Instant Demo Audio State
  const [playingDemoVoiceId, setPlayingDemoVoiceId] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const demoAudioRef = useRef<HTMLAudioElement | null>(null);
  const workspaceScrollRef = useRef<HTMLDivElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const isSeekingRef = useRef(false);
  const speedRef = useRef(speed);
  const volumeRef = useRef(volume);

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) || (resultTrack?.id === currentTrackId ? resultTrack : null),
    [tracks, resultTrack, currentTrackId]
  );

  const refreshLibraryMetrics = useCallback(async () => {
    try {
      const [lists, bytes] = await Promise.all([
        listOfflinePlaylists(),
        getTotalOfflineStorageBytes(),
      ]);
      setPlaylists(lists);
      setTotalOfflineBytes(bytes);
    } catch (err) {
      console.warn('Local library read skipped:', err);
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    refreshLibraryMetrics();
  }, [refreshLibraryMetrics]);

  // Real-time global counters from Firestore (zero PII)
  useEffect(() => {
    const unsubscribe = subscribeToGlobalStats(setGlobalStats);
    return () => unsubscribe();
  }, []);

  // Count each unique user entering VocalWave once
  useEffect(() => {
    if (onboarding.completed) {
      void recordUniqueUserEntry();
    }
  }, [onboarding.completed]);

  useEffect(() => {
    persistActiveQueue(tracks);
  }, [tracks]);

  useEffect(() => {
    persistPrefs({ ...prefs, speed });
  }, [prefs, speed]);

  const handleUpdatePrefs = useCallback((patch: Partial<UserPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      if (typeof patch.speed === 'number') setSpeed(patch.speed);
      persistPrefs(next);
      return next;
    });
  }, []);

  const handleUpdateOnboarding = useCallback((patch: Partial<OnboardingState>) => {
    setOnboarding((prev) => {
      const next = { ...prev, ...patch };
      persistOnboarding(next);
      return next;
    });
  }, []);

  useEffect(() => {
    speedRef.current = speed;
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
      audioRef.current.preservesPitch = true;
    }
  }, [speed]);

  useEffect(() => {
    volumeRef.current = volume;
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
    if (demoAudioRef.current) {
      demoAudioRef.current.volume = volume;
    }
  }, [volume]);

  const stopDemoAudio = useCallback(() => {
    const demoEl = demoAudioRef.current;
    if (demoEl) {
      demoEl.pause();
      demoEl.currentTime = 0;
    }
    setPlayingDemoVoiceId(null);
  }, []);

  const loadTrackIntoPlayer = useCallback(
    async (track: BriefingTrack | null, autoPlay: boolean) => {
      const el = audioRef.current;
      if (!el) return;

      el.pause();
      if (activeObjectUrlRef.current) {
        revokeManagedAudioUrl(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }

      if (!track) {
        el.removeAttribute('src');
        el.load();
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
        return;
      }

      if (track.usedBrowserFallback) {
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(track.durationSec || 0);
        return;
      }

      const url = await getTrackAudioUrl(track.id);
      if (!url) {
        toast.error('Local audio missing', {
          description: 'Generate this script again to restore playback.',
        });
        setIsPlaying(false);
        return;
      }

      activeObjectUrlRef.current = url;
      el.src = url;
      el.load();
      el.playbackRate = speedRef.current;
      el.preservesPitch = true;
      el.volume = volumeRef.current;
      setCurrentTime(0);
      setDuration(track.durationSec || 0);

      if (autoPlay) {
        stopDemoAudio();
        try {
          await el.play();
          setIsPlaying(true);
        } catch {
          setIsPlaying(false);
        }
      } else {
        setIsPlaying(false);
      }
    },
    [stopDemoAudio]
  );

  // Load first track cleanly on mount without auto-playing
  const initialLoadedRef = useRef(false);
  useEffect(() => {
    if (initialLoadedRef.current) return;
    initialLoadedRef.current = true;
    if (currentTrack) {
      loadTrackIntoPlayer(currentTrack, false);
    }
  }, [currentTrack, loadTrackIntoPlayer]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        revokeManagedAudioUrl(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
    };
  }, []);

  const handleNavigate = useCallback((view: AppView, replace = false) => {
    setActiveView(view);
    setMobileMenuOpen(false);
    const targetPath = ROUTE_PATHS[view];
    if (window.location.pathname !== targetPath) {
      if (replace) {
        window.history.replaceState({ view }, '', targetPath);
      } else {
        window.history.pushState({ view }, '', targetPath);
      }
    }
    if (workspaceScrollRef.current) {
      workspaceScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const nextPath = window.location.pathname;
      const nextView = resolveViewFromPath(nextPath);
      if (nextView === 'not-found') {
        setMissingPath(nextPath);
      }
      setActiveView(nextView);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Sync per-route SEO meta tags & canonical URL
  useEffect(() => {
    const meta = ROUTE_SEO[activeView];
    document.title = meta.title;
    const canonicalUrl =
      activeView === 'not-found'
        ? `${window.location.origin}${missingPath || window.location.pathname}`
        : `${window.location.origin}${ROUTE_PATHS[activeView]}`;

    const setMetaTag = (attr: 'name' | 'property', key: string, value: string) => {
      let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.content = value;
    };

    setMetaTag('name', 'description', meta.description);
    setMetaTag('property', 'og:title', meta.title);
    setMetaTag('property', 'og:description', meta.description);
    setMetaTag('property', 'og:url', canonicalUrl);
    setMetaTag('name', 'twitter:title', meta.title);
    setMetaTag('name', 'twitter:description', meta.description);
    setMetaTag('name', 'robots', activeView === 'not-found' ? 'noindex, nofollow' : 'index, follow');

    let canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.rel = 'canonical';
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.href = canonicalUrl;
  }, [activeView, missingPath]);

  const handlePlayDemoVoice = useCallback(
    async (voiceId: GeminiVoice, demoUrl: string) => {
      const demoEl = demoAudioRef.current;
      if (!demoEl) return;

      if (playingDemoVoiceId === voiceId && !demoEl.paused) {
        stopDemoAudio();
        return;
      }

      // Pause floating player if currently active
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setIsPlaying(false);
      }

      demoEl.src = demoUrl;
      demoEl.volume = volumeRef.current;
      setPlayingDemoVoiceId(voiceId);

      try {
        await demoEl.play();
      } catch {
        setPlayingDemoVoiceId(null);
        toast.error('Could not play voice sample');
      }
    },
    [playingDemoVoiceId, stopDemoAudio]
  );

  const handleSelectTrack = useCallback(
    async (trackId: string, autoPlay = true) => {
      const target =
        tracks.find((t) => t.id === trackId) ||
        (resultTrack?.id === trackId ? resultTrack : null);
      setCurrentTrackId(trackId);
      await loadTrackIntoPlayer(target, autoPlay);
    },
    [tracks, resultTrack, loadTrackIntoPlayer]
  );

  const handleTogglePlay = useCallback(async () => {
    const el = audioRef.current;
    if (!el || !currentTrack) return;

    if (currentTrack.usedBrowserFallback) {
      toast('Browser Fallback track', {
        description: 'Generate again while online to play and export studio audio.',
      });
      return;
    }

    if (!el.src || el.readyState === 0) {
      await loadTrackIntoPlayer(currentTrack, true);
      return;
    }

    if (!el.paused) {
      el.pause();
      setIsPlaying(false);
    } else {
      stopDemoAudio();
      try {
        el.playbackRate = speedRef.current;
        el.preservesPitch = true;
        el.volume = volumeRef.current;
        await el.play();
        setIsPlaying(true);
      } catch {
        toast.error('Playback failed');
      }
    }
  }, [currentTrack, loadTrackIntoPlayer, stopDemoAudio]);

  const handleSeek = (sec: number) => {
    const el = audioRef.current;
    if (!el || !currentTrack) return;
    isSeekingRef.current = true;
    el.currentTime = sec;
    setCurrentTime(sec);
    setTimeout(() => {
      isSeekingRef.current = false;
    }, 150);
  };

  const handleSkipBy = useCallback(
    (deltaSec: number) => {
      const el = audioRef.current;
      if (!el || !currentTrack) return;
      const maxDur = el.duration || currentTrack.durationSec || 0;
      const next = Math.max(0, Math.min(maxDur, el.currentTime + deltaSec));
      el.currentTime = next;
      setCurrentTime(next);
    },
    [currentTrack]
  );

  // Global keyboard playback shortcuts (Space: play/pause, Arrows: seek -5s/+5s)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (!currentTrack || !onboarding.completed) return;

      if (e.code === 'Space') {
        if (target && (target.tagName === 'BUTTON' || target.tagName === 'A')) return;
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSkipBy(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSkipBy(5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentTrack, onboarding.completed, handleTogglePlay, handleSkipBy]);

  // Multi-Provider Failover Voice Generation wired to Right-Side Sidebar
  const handleGenerateVoice = async (payload: StudioGeneratePayload) => {
    lastGeneratePayloadRef.current = payload;
    stopDemoAudio();
    setMobileMenuOpen(false);
    setSettingsOpen(false);
    setSidebarOpen(true);
    setIsGenerating(true);
    setResultTrack(null);
    setResultSavedToLibrary(false);
    setGenerationSteps([
      { id: 'step-0', text: 'Analyzing script, pauses, and tone...', status: 'active' },
    ]);

    const pushStep = (text: string) => {
      setGenerationSteps((prev) => {
        if (prev.length > 0 && prev[prev.length - 1].text === text) return prev;
        return [
          ...prev.map((s) => ({ ...s, status: 'done' as const })),
          { id: `step-${prev.length}`, text, status: 'active' as const },
        ];
      });
    };

    try {
      const result =
        payload.mode === 'dialogue' && payload.turns && payload.turns.length > 0
          ? await generateDialogueWithRouter({
              turns: payload.turns,
              voiceId: payload.voiceId,
              secondaryVoiceId:
                payload.secondaryVoiceId || (payload.voiceId === 'Puck' ? 'Kore' : 'Puck'),
              language: payload.language,
              deliveryStyle: payload.deliveryStyle,
              emotion: payload.emotion,
              speed: payload.speed,
              pitch: payload.pitch,
              autoBreathing: payload.autoBreathing,
              backgroundSound: payload.backgroundSound,
              backgroundVolume: payload.backgroundVolume,
              customBgBlob: payload.customBgBlob,
              onStatusUpdate: (stepMessage) => pushStep(stepMessage),
            })
          : await generateSpeechWithRouter({
              text: payload.text,
              voiceId: payload.voiceId,
              language: payload.language,
              deliveryStyle: payload.deliveryStyle,
              emotion: payload.emotion,
              stability: payload.stability,
              speed: payload.speed,
              pitch: payload.pitch,
              autoBreathing: payload.autoBreathing,
              backgroundSound: payload.backgroundSound,
              backgroundVolume: payload.backgroundVolume,
              customBgBlob: payload.customBgBlob,
              globalTimeoutMs: 180000,
              onStatusUpdate: (stepMessage) => pushStep(stepMessage),
            });

      const id = `vw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const presetCategory =
        PURPOSE_PRESETS.find((p) => p.id === payload.purpose)?.category || 'YouTube';

      if (result.blob) {
        await saveTrackAudioBlob(id, result.blob);
      }

      // Store dry per-line podcast audio blobs so any single line can be redone later
      let lineAudioIds: string[] | undefined;
      if (result.lineBlobs && result.lineBlobs.length > 0) {
        lineAudioIds = [];
        for (let idx = 0; idx < result.lineBlobs.length; idx++) {
          const lineKey = `${id}_line_${idx}`;
          await saveTrackAudioBlob(lineKey, result.lineBlobs[idx]);
          lineAudioIds.push(lineKey);
        }
      }

      // Keep uploaded background music locally in IndexedDB so podcast line redos preserve it
      let customBgAudioId: string | undefined;
      if (payload.customBgBlob && payload.customBgBlob.size > 0) {
        customBgAudioId = `${id}_bg`;
        await saveTrackAudioBlob(customBgAudioId, payload.customBgBlob);
      }

      if (result.audioUrl) {
        revokeManagedAudioUrl(result.audioUrl);
      }

      const generatedTrack: BriefingTrack = {
        id,
        title: payload.title,
        summary: payload.text.slice(0, 140),
        keyTakeaways: [],
        scriptText: payload.text,
        turns:
          payload.mode === 'dialogue' && payload.turns
            ? payload.turns.filter((t) => t.line.trim().length > 0)
            : payload.turns,
        mode: payload.mode === 'dialogue' ? 'dialogue' : 'verbatim',
        voice: payload.voiceId,
        secondaryVoice: payload.mode === 'dialogue' ? payload.secondaryVoiceId : undefined,
        language: payload.language,
        category: presetCategory,
        emotion: payload.emotion,
        deliveryStyle: payload.deliveryStyle,
        purpose: payload.purpose,
        speed: payload.speed,
        pitch: payload.pitch,
        backgroundSound: payload.backgroundSound,
        backgroundVolume: payload.backgroundVolume,
        providerUsed: result.providerUsed,
        usedBrowserFallback: result.usedBrowserFallback,
        mimeType: result.blob?.type || 'audio/wav',
        durationSec: result.durationSec,
        byteLength: result.blob?.size || 0,
        coverUrl: '',
        createdAt: Date.now(),
        hasOfflineAudio: Boolean(result.blob),
        lineAudioIds,
        customBgAudioId,
        customBgName: payload.customBgName,
      };

      setGenerationSteps((prev) => [
        ...prev.map((s) => ({ ...s, status: 'done' as const })),
        {
          id: 'step-complete',
          text: result.usedBrowserFallback
            ? 'Played via Browser Fallback (Export unavailable)'
            : `Audio mastered via ${result.providerUsed}`,
          status: 'done',
        },
      ]);

      setResultTrack(generatedTrack);
      setCurrentTrackId(generatedTrack.id);

      setTracks((prev) => [generatedTrack, ...prev]);
      setResultSavedToLibrary(true);
      await refreshLibraryMetrics();

      if (!result.usedBrowserFallback) {
        void recordVoiceGenerated();
        await loadTrackIntoPlayer(generatedTrack, true);
      }

      toast.success('Voiceover ready', {
        description: `${generatedTrack.title} · ${formatDuration(generatedTrack.durationSec)}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate voiceover.';
      setGenerationSteps((prev) => [
        ...prev.map((s) => ({ ...s, status: 'done' as const })),
        { id: 'step-err', text: msg, status: 'done' },
      ]);
      toast.error('Voice generation interrupted', { description: msg });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRedoPodcastLine = async (turnIndex: number, updatedTurn: DialogueTurn) => {
    const targetTrack =
      resultTrack?.mode === 'dialogue' && (resultTrack.lineAudioIds?.length ?? 0) > turnIndex
        ? resultTrack
        : null;
    if (!targetTrack || !targetTrack.lineAudioIds || redoingTurnIndex !== null || isGenerating) {
      return;
    }

    setRedoingTurnIndex(turnIndex);
    setMobileMenuOpen(false);
    setSettingsOpen(false);
    setSidebarOpen(true);
    const hostLabel = updatedTurn.speaker === 'Marcus' ? 'Host B' : 'Host A';
    setGenerationSteps([
      {
        id: 'redo-start',
        text: `Remaking line ${turnIndex + 1} (${hostLabel})...`,
        status: 'active',
      },
    ]);

    try {
      const lineVoice =
        updatedTurn.speaker === 'Marcus'
          ? targetTrack.secondaryVoice || (targetTrack.voice === 'Puck' ? 'Kore' : 'Puck')
          : targetTrack.voice;

      const lineResult = await generateSpeechWithRouter({
        text: updatedTurn.line,
        voiceId: lineVoice,
        language: targetTrack.language,
        deliveryStyle: targetTrack.deliveryStyle,
        emotion: targetTrack.emotion,
        speed: targetTrack.speed,
        pitch: targetTrack.pitch,
        autoBreathing: true,
        backgroundSound: 'none',
        backgroundVolume: 0,
        customBgBlob: null,
        skipBrowserFallback: true,
        partLabelPrefix: `Line ${turnIndex + 1}`,
        onStatusUpdate: (stepMessage) => {
          setGenerationSteps((prev) => [
            ...prev.map((s) => ({ ...s, status: 'done' as const })),
            { id: `redo-${prev.length}`, text: stepMessage, status: 'active' as const },
          ]);
        },
      });

      if (!lineResult.blob) {
        throw new Error(`Could not regenerate line ${turnIndex + 1}.`);
      }
      if (lineResult.audioUrl) revokeManagedAudioUrl(lineResult.audioUrl);

      const lineKey = targetTrack.lineAudioIds[turnIndex];
      await saveTrackAudioBlob(lineKey, lineResult.blob);

      // Load all dry line blobs in order and rebuild the episode once with background music
      const lineBlobs: Blob[] = [];
      for (const key of targetTrack.lineAudioIds) {
        const blob = await getTrackAudioBlob(key);
        if (!blob) {
          throw new Error('A saved podcast line is missing. Please regenerate the episode.');
        }
        lineBlobs.push(blob);
      }

      const customBgBlob = targetTrack.customBgAudioId
        ? await getTrackAudioBlob(targetTrack.customBgAudioId)
        : null;

      const rebuilt = await rebuildDialogueTrack({
        lineBlobs,
        backgroundSound: targetTrack.backgroundSound,
        backgroundVolume: targetTrack.backgroundVolume,
        customBgBlob,
      });

      await saveTrackAudioBlob(targetTrack.id, rebuilt.blob);
      revokeManagedAudioUrl(rebuilt.audioUrl);

      const updatedTurns = [...(targetTrack.turns || [])];
      if (updatedTurns[turnIndex]) {
        updatedTurns[turnIndex] = updatedTurn;
      }

      const updatedTrack: BriefingTrack = {
        ...targetTrack,
        turns: updatedTurns,
        scriptText: updatedTurns.map((t) => `${t.speaker}: ${t.line}`).join('\n\n'),
        durationSec: rebuilt.durationSec,
        byteLength: rebuilt.blob.size,
        mimeType: rebuilt.blob.type || 'audio/wav',
        providerUsed: lineResult.providerUsed,
        usedBrowserFallback: false,
      };

      setResultTrack(updatedTrack);
      setTracks((prev) => prev.map((t) => (t.id === updatedTrack.id ? updatedTrack : t)));
      setCurrentTrackId(updatedTrack.id);
      await loadTrackIntoPlayer(updatedTrack, true);
      await refreshLibraryMetrics();

      setGenerationSteps((prev) => [
        ...prev.map((s) => ({ ...s, status: 'done' as const })),
        { id: 'redo-done', text: `Line ${turnIndex + 1} updated and episode rebuilt`, status: 'done' },
      ]);
      toast.success(`Updated line ${turnIndex + 1}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not remake that line.';
      setGenerationSteps((prev) => [
        ...prev.map((s) => ({ ...s, status: 'done' as const })),
        { id: 'redo-err', text: msg, status: 'done' },
      ]);
      toast.error('Line remake failed', { description: msg });
    } finally {
      setRedoingTurnIndex(null);
    }
  };

  const handleRetryResult = async (track: BriefingTrack) => {
    if (isGenerating) return;
    resetProviderCooldowns();
    if (lastGeneratePayloadRef.current && resultTrack?.id === track.id) {
      await handleGenerateVoice(lastGeneratePayloadRef.current);
      return;
    }
    const storedBg = track.customBgAudioId ? await getTrackAudioBlob(track.customBgAudioId) : null;
    await handleGenerateVoice({
      mode: track.mode === 'dialogue' ? 'dialogue' : 'solo',
      title: track.title,
      text: track.scriptText,
      turns: track.turns,
      voiceId: track.voice,
      secondaryVoiceId: track.secondaryVoice,
      language: track.language,
      purpose: track.purpose || 'youtube',
      deliveryStyle: track.deliveryStyle || 'natural',
      emotion: track.emotion || 'professional',
      stability: 60,
      speed: track.speed ?? 1.0,
      pitch: track.pitch ?? 0,
      backgroundSound: track.backgroundSound || 'none',
      backgroundVolume: track.backgroundVolume ?? 18,
      customBgBlob: storedBg,
      customBgName: track.customBgName,
    });
  };

  const handleRenameTrack = (trackId: string, nextTitle: string) => {
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, title: nextTitle } : t)));
    setResultTrack((prev) => (prev && prev.id === trackId ? { ...prev, title: nextTitle } : prev));
  };

  const handleSaveResultToLibrary = (track: BriefingTrack) => {
    setTracks((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev;
      return [track, ...prev];
    });
    setResultSavedToLibrary(true);
    refreshLibraryMetrics();
    toast.success('Saved to Local Library', { description: track.title });
  };

  const cleanupTrackAuxAudio = async (track: BriefingTrack | undefined) => {
    if (!track) return;
    if (track.lineAudioIds) {
      for (const key of track.lineAudioIds) {
        await deleteTrackAudioKey(key);
      }
    }
    if (track.customBgAudioId) {
      await deleteTrackAudioKey(track.customBgAudioId);
    }
  };

  const handleDeleteTrack = async (trackId: string) => {
    const doomed = tracks.find((t) => t.id === trackId);
    const remaining = tracks.filter((t) => t.id !== trackId);
    setTracks(remaining);

    if (currentTrackId === trackId) {
      const next = remaining[0] ?? null;
      setCurrentTrackId(next?.id ?? null);
      await loadTrackIntoPlayer(next, false);
    }
    if (resultTrack?.id === trackId) {
      setResultTrack(null);
    }

    const activeIds = new Set(remaining.map((t) => t.id));
    await deleteTrackAudioIfUnused(trackId, activeIds);
    await cleanupTrackAuxAudio(doomed);
    await refreshLibraryMetrics();
    toast('Clip deleted and local audio freed');
  };

  const handleClearAllTracks = async () => {
    const oldTracks = [...tracks];
    setTracks([]);
    setCurrentTrackId(null);
    setResultTrack(null);
    await loadTrackIntoPlayer(null, false);
    for (const t of oldTracks) {
      await deleteTrackAudioIfUnused(t.id, new Set());
      await cleanupTrackAuxAudio(t);
    }
    await refreshLibraryMetrics();
    toast('Local clips cleared');
  };

  const handleSaveMix = async (name: string) => {
    if (tracks.length === 0) return;
    const saved = await saveOfflinePlaylist(name, tracks);
    await refreshLibraryMetrics();
    toast.success('Saved offline mix', {
      description: `${saved.name} (${saved.tracks.length} clips)`,
    });
  };

  const handleLoadPlaylist = async (playlist: SavedOfflinePlaylist) => {
    setTracks(playlist.tracks);
    if (playlist.tracks.length > 0) {
      setCurrentTrackId(playlist.tracks[0].id);
      await loadTrackIntoPlayer(playlist.tracks[0], true);
    }
    toast.success('Loaded mix', { description: playlist.name });
  };

  const handleDeletePlaylist = async (playlistId: string) => {
    const activeIds = new Set(tracks.map((t) => t.id));
    await deleteOfflinePlaylist(playlistId, activeIds);
    await refreshLibraryMetrics();
    toast('Saved mix deleted');
  };

  const handleExportBackup = async () => {
    try {
      const backup = await exportLocalLibraryBackup(tracks, { ...prefs, speed }, onboarding);
      const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
      const dateStamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(blob, `vocalwave-backup-${dateStamp}.json`);
      toast.success('Backup downloaded', {
        description: `${backup.tracks.length} clips & studio preferences exported.`,
      });
    } catch {
      toast.error('Could not create backup JSON');
    }
  };

  const handleImportBackup = async (file: File) => {
    try {
      const raw = await file.text();
      const restored = await importLocalLibraryBackup(raw);
      setTracks(restored.tracks);
      if (restored.prefs) {
        setPrefs(restored.prefs);
        setSpeed(restored.prefs.speed || 1.0);
      }
      if (restored.onboarding) {
        setOnboarding(restored.onboarding);
      }
      if (restored.tracks[0]) {
        setCurrentTrackId(restored.tracks[0].id);
        await loadTrackIntoPlayer(restored.tracks[0], false);
      }
      await refreshLibraryMetrics();
      toast.success('Backup restored', {
        description: `${restored.tracks.length} clips (${restored.importedAudioCount} audio files) imported.`,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid backup file');
    }
  };

  const isHome3D = activeView === 'home';

  return (
    <div className="fixed inset-0 h-dvh w-full overflow-hidden flex items-stretch bg-[#070709] text-white">
      <GlassStyles />
      <GlassToaster />

      {!onboarding.completed && (
        <WelcomeOnboarding
          initialState={onboarding}
          initialPrefs={{ ...prefs, speed }}
          onComplete={(next, nextPrefs) => {
            setOnboarding(next);
            persistOnboarding(next);
            handleUpdatePrefs(nextPrefs);
            setStudioPrefsVersion((v) => v + 1);
          }}
        />
      )}

      {!isHome3D && (
        <div
          aria-hidden="true"
          className="fixed inset-0 -z-10 pointer-events-none overflow-hidden"
        >
          <div className="absolute -top-40 left-1/4 h-[34rem] w-[34rem] rounded-full bg-white/[0.045] blur-[120px]" />
          <div className="absolute top-1/3 -right-28 h-[28rem] w-[28rem] rounded-full bg-zinc-400/[0.04] blur-[110px]" />
          <div className="absolute -bottom-32 left-1/3 h-[30rem] w-[30rem] rounded-full bg-white/[0.035] blur-[120px]" />
        </div>
      )}

      {/* Left Main Website Workspace (Locked 100dvh flex shell; auto-reflows beside Chrome-style Side Panel) */}
      <div className="relative flex-1 min-w-0 h-dvh overflow-hidden flex flex-col @container">

      {/* Main Audio Engine Element (Controlled by FloatingPlayer) */}
      <audio
        ref={audioRef}
        preload="auto"
        onTimeUpdate={() => {
          if (!isSeekingRef.current) {
            setCurrentTime(audioRef.current?.currentTime || 0);
          }
        }}
        onLoadedMetadata={() =>
          setDuration(audioRef.current?.duration || currentTrack?.durationSec || 0)
        }
        onEnded={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => {
          setIsPlaying(false);
          toast.error('Audio playback error');
        }}
      />

      {/* Instant Pre-Cached Voice Demo Element */}
      <audio
        ref={demoAudioRef}
        preload="none"
        onEnded={() => setPlayingDemoVoiceId(null)}
        onPause={() => {
          if (demoAudioRef.current?.ended || demoAudioRef.current?.paused) {
            setPlayingDemoVoiceId(null);
          }
        }}
        onError={() => setPlayingDemoVoiceId(null)}
      />

      {/* Global Top Navigation Bar (Constantly Locked at Top of Workspace) */}
      <header
        className={`relative shrink-0 z-40 h-16 border-b border-white/12 ${
          isHome3D ? 'bg-[#070709]/92' : 'vw-glass-subtle'
        }`}
      >
        <div className="flex h-full w-full items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 lg:px-8">
          {/* Left: Animated Brand Logo */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleNavigate('home');
            }}
            className="vw-wave-btn inline-flex min-h-[44px] items-center gap-2 rounded-xl px-2 font-display text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <VocalWaveLogo active={isGenerating || isPlaying || Boolean(playingDemoVoiceId)} size="sm" />
            <span>VocalWave</span>
          </a>

          {/* Center: Primary Studio Tabs (Container-query responsive so wide sidepanel never clips nav) */}
          <nav
            aria-label="Primary studio navigation"
            className="hidden @[860px]:flex items-center gap-1 rounded-xl border border-white/12 bg-white/[0.04] p-1"
          >
            {PRIMARY_TABS.map((tab) => {
              const isActive = activeView === tab.id;
              return (
                <a
                  key={tab.id}
                  href={tab.path}
                  onClick={(e) => {
                    e.preventDefault();
                    handleNavigate(tab.id);
                  }}
                  className={`vw-btn-sheen inline-flex min-h-[44px] items-center justify-center rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </a>
              );
            })}
          </nav>

          {/* Right: SidePanel Toggle + Download App + Settings + Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setSettingsOpen(false);
                setSidebarOpen((prev) => !prev);
              }}
              aria-label={sidebarOpen ? 'Close Studio Output side panel' : 'Open Studio Output side panel'}
              title={sidebarOpen ? 'Close Studio Output panel' : 'Open Studio Output panel'}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-colors ${
                sidebarOpen
                  ? 'border-white bg-white text-black'
                  : 'border-white/20 bg-white/[0.06] text-zinc-200 hover:text-white'
              }`}
            >
              {sidebarOpen ? (
                <PanelRightClose className="size-4" />
              ) : (
                <PanelRightOpen className="size-4" />
              )}
            </button>

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setSettingsOpen((prev) => !prev);
              }}
              aria-label="Studio settings"
              aria-expanded={settingsOpen}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-colors ${
                settingsOpen
                  ? 'border-white bg-white text-black'
                  : 'border-white/20 bg-[#121215] text-zinc-200 hover:text-white'
              }`}
            >
              <Settings className="size-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setMobileMenuOpen((prev) => !prev);
              }}
              aria-label="Toggle navigation menu"
              className="flex @[860px]:hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/20 bg-[#121215] text-zinc-200 hover:text-white"
            >
              {mobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
            </button>
          </div>
        </div>

        {/* Drawer Navigation when workspace pane < 860px */}
        {mobileMenuOpen && (
          <>
            <div
              aria-hidden="true"
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 top-16 z-30 bg-black/35 @[860px]:hidden"
            />
            <div className="absolute top-full inset-x-0 z-40 @[860px]:hidden border-b border-white/15 bg-[#0d0d11]/98 backdrop-blur-xl px-4 py-3 flex flex-col gap-1.5 shadow-2xl">
              {PRIMARY_TABS.map((tab) => (
                <a
                  key={tab.id}
                  href={tab.path}
                  onClick={(e) => {
                    e.preventDefault();
                    handleNavigate(tab.id);
                  }}
                  className={`vw-wave-btn inline-flex min-h-[44px] items-center rounded-xl px-4 text-sm font-medium transition-colors ${
                    activeView === tab.id
                      ? 'bg-white text-black'
                      : 'text-zinc-200 hover:text-white'
                  }`}
                >
                  {tab.label}
                </a>
              ))}
            </div>
          </>
        )}
      </header>

      {/* Personalized Local-First Studio Settings Panel */}
      <StudioSettingsPanel
        open={settingsOpen}
        overWebGL={isHome3D}
        prefs={{ ...prefs, speed }}
        onboarding={onboarding}
        trackCount={tracks.length}
        totalOfflineBytes={totalOfflineBytes}
        playerLayout={prefs.playerLayout || 'center'}
        hasTrack={Boolean(currentTrack)}
        onClose={() => setSettingsOpen(false)}
        onUpdatePrefs={handleUpdatePrefs}
        onUpdateOnboarding={handleUpdateOnboarding}
        onReplayWelcome={() => {
          setSettingsOpen(false);
          setOnboarding((prev) => ({ ...prev, completed: false }));
        }}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onClearAllTracks={() => {
          handleClearAllTracks();
          setSettingsOpen(false);
        }}
      />

      {/* Independently Scrollable Workspace Content Area */}
      <div
        ref={workspaceScrollRef}
        data-vw-scroll-root
        className="cadence-scroll relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col"
      >
      <main
        className={
          isHome3D
            ? 'flex-1'
            : 'flex-1 w-full px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-6'
        }
      >
        {activeView === 'home' && (
          <Home3DLanding
            trackCount={tracks.length}
            offlineCount={tracks.filter((t) => t.hasOfflineAudio).length}
            globalStats={globalStats}
            dockedRightPx={dockedRightPx}
            userName={onboarding.userName}
            playingDemoVoiceId={playingDemoVoiceId}
            onPlayDemoVoice={handlePlayDemoVoice}
            onEnterStudio={() => handleNavigate('studio')}
            onOpenVoiceovers={() => handleNavigate('voiceovers')}
            onOpenLibrary={() => handleNavigate('library')}
            onOpenVoices={() => handleNavigate('voices')}
            onOpenDocs={() => handleNavigate('documentation')}
          />
        )}

        {activeView === 'studio' && (
          <VoiceStudioView
            key={`studio-prefs-${studioPrefsVersion}`}
            initialVoiceId={selectedVoiceFromCatalog}
            userPrefs={{ ...prefs, speed }}
            isGenerating={isGenerating}
            activeEpisodeTrack={resultTrack}
            redoingTurnIndex={redoingTurnIndex}
            playingDemoVoiceId={playingDemoVoiceId}
            onPlayDemoVoice={handlePlayDemoVoice}
            onGenerate={handleGenerateVoice}
            onRedoPodcastLine={handleRedoPodcastLine}
          />
        )}

        {activeView === 'voiceovers' && <VideoVoiceoverStudio libraryTracks={tracks} />}

        {activeView === 'library' && (
          <LibraryView
            tracks={tracks}
            playlists={playlists}
            currentTrackId={currentTrackId}
            isPlaying={isPlaying}
            totalOfflineBytes={totalOfflineBytes}
            onSelectTrack={handleSelectTrack}
            onTogglePlay={handleTogglePlay}
            onRenameTrack={handleRenameTrack}
            onDeleteTrack={handleDeleteTrack}
            onClearAllTracks={handleClearAllTracks}
            onSaveMix={handleSaveMix}
            onLoadPlaylist={handleLoadPlaylist}
            onDeletePlaylist={handleDeletePlaylist}
            onOpenVoiceovers={() => handleNavigate('voiceovers')}
            onOpenGenerator={() => handleNavigate('studio')}
          />
        )}

        {activeView === 'voices' && (
          <VoicesDirectoryView
            playingDemoVoiceId={playingDemoVoiceId}
            onPlayDemoVoice={handlePlayDemoVoice}
            onUseVoiceInStudio={(vId) => {
              setSelectedVoiceFromCatalog(vId);
              handleNavigate('studio');
              toast.success(`Selected ${vId}`, {
                description: 'Loaded into the Voice Generator.',
              });
            }}
          />
        )}

        {activeView === 'policy' && <PolicyPage />}
        {activeView === 'support' && (
          <SupportPage onOpenDocs={() => handleNavigate('documentation')} />
        )}
        {activeView === 'documentation' && <DocumentationPage />}
        {activeView === 'dev' && <DevCreditsPage />}
        {activeView === 'not-found' && (
          <NotFoundPage
            path={missingPath}
            onGoHome={() => handleNavigate('home')}
            onOpenStudio={() => handleNavigate('studio')}
          />
        )}
      </main>

      {/* Clean Footer Bar with dynamic clearance only when player floats over content */}
      <footer
        className={`relative z-10 w-full px-4 sm:px-6 lg:px-8 pt-8 transition-[padding] duration-200 ${
          !currentTrack
            ? 'pb-10'
            : (prefs.playerLayout || 'center') === 'corner'
              ? 'pb-28'
              : isHome3D
                ? 'pb-28 sm:pb-48'
                : 'pb-8'
        }`}
      >
        <div className="flex flex-col @[680px]:flex-row @[680px]:items-center justify-between gap-4 border-t border-white/15 pt-5 text-xs text-zinc-300">
          <p className="flex flex-wrap items-center gap-1">
            <span>VocalWave ·</span>
            <a
              href="/dev"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('dev');
              }}
              className="vw-wave-btn inline-flex min-h-[44px] items-center rounded-lg px-2 text-zinc-200 hover:text-white transition-colors"
            >
              Created by Atif Ubed · Team Terminators
            </a>
          </p>

          <nav aria-label="Footer links" className="flex flex-wrap items-center gap-1">
            <a
              href="/policy"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('policy');
              }}
              className={`vw-wave-btn inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-3 transition-colors ${
                activeView === 'policy' ? 'text-white font-medium' : 'text-zinc-300 hover:text-white'
              }`}
            >
              Policy
            </a>
            <a
              href="/support"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('support');
              }}
              className={`vw-wave-btn inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-3 transition-colors ${
                activeView === 'support' ? 'text-white font-medium' : 'text-zinc-300 hover:text-white'
              }`}
            >
              Support
            </a>
            <a
              href="/documentation"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('documentation');
              }}
              className={`vw-wave-btn inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-3 transition-colors ${
                activeView === 'documentation' ? 'text-white font-medium' : 'text-zinc-300 hover:text-white'
              }`}
            >
              Documentation
            </a>
            <a
              href="/dev"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('dev');
              }}
              className={`vw-wave-btn inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-3 transition-colors ${
                activeView === 'dev' ? 'text-white font-medium' : 'text-zinc-300 hover:text-white'
              }`}
            >
              Developers
            </a>
          </nav>
        </div>
      </footer>
      </div>

      {/* Persistent Spotify-Inspired Bottom Floating Player */}
      <FloatingPlayer
        track={currentTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        speed={speed}
        volume={volume}
        playerLayout={prefs.playerLayout || 'center'}
        overWebGL={isHome3D}
        docked={!isHome3D && (prefs.playerLayout || 'center') === 'center'}
        dockedRightPx={dockedRightPx}
        onTogglePlay={handleTogglePlay}
        onSeek={handleSeek}
        onSkipBy={handleSkipBy}
        onSpeedChange={setSpeed}
        onVolumeChange={setVolume}
        onLayoutChange={(nextLayout) => handleUpdatePrefs({ playerLayout: nextLayout })}
      />
      </div>

      {/* Right Chrome-Style Docked & Border-Draggable Studio Output Side Panel */}
      <GenerationSidebar
        open={sidebarOpen}
        isGenerating={isGenerating}
        steps={generationSteps}
        resultTrack={resultTrack}
        isPlayingCurrent={Boolean(resultTrack && currentTrackId === resultTrack.id && isPlaying)}
        savedToLibrary={resultSavedToLibrary}
        width={clampedSidebarWidth}
        minWidth={280}
        maxWidth={maxSidebarWidth}
        defaultWidth={380}
        onWidthChange={handleSidebarWidthChange}
        onClose={() => setSidebarOpen(false)}
        onTogglePlayResult={() => {
          if (!resultTrack) return;
          if (currentTrackId === resultTrack.id) {
            handleTogglePlay();
          } else {
            handleSelectTrack(resultTrack.id, true);
          }
        }}
        onRenameResult={handleRenameTrack}
        onSaveToLibrary={handleSaveResultToLibrary}
        onRetryResult={handleRetryResult}
      />
    </div>
  );
}
