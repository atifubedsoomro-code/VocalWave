import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  Download,
  HardDriveDownload,
  Home,
  ListMusic,
  LogIn,
  LogOut,
  Mic,
} from 'lucide-react';
import {
  BriefingComposer,
  type ComposeRequest,
  type GenerationProgressState,
  type GenerationStepStatus,
} from './components/BriefingComposer';
import { CookiesPage } from './components/CookiesPage';
import { ExportCenter } from './components/ExportCenter';
import { Home3DLanding } from './components/Home3DLanding';
import { NowPlayingDeck } from './components/NowPlayingDeck';
import { QueuePanel } from './components/QueuePanel';
import { WelcomeView } from './components/WelcomeView';
import { GlassButton } from './components/liquid-glass/glass-button';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from './components/liquid-glass/glass-dialog';
import { GlassInput } from './components/liquid-glass/glass-input';
import { GlassSlideToConfirm } from './components/liquid-glass/glass-slide-to-confirm';
import { GlassToaster, toast } from './components/liquid-glass/glass-toast';
import { exportTrackWav } from './lib/exportUtils';
import {
  deleteCloudPlaylist,
  fetchCloudPlaylists,
  fetchCloudUserProfile,
  signInWithGoogle,
  signOutAccount,
  subscribeAuthState,
  syncCloudPlaylist,
  syncCloudUserProfile,
  testConnection,
} from './lib/firebase';
import {
  deleteOfflinePlaylist,
  deleteTrackAudioIfUnused,
  formatDuration,
  getTotalOfflineStorageBytes,
  getTrackAudioUrl,
  listOfflinePlaylists,
  loadActiveQueue,
  loadCookies,
  loadOnboarding,
  loadPrefs,
  persistActiveQueue,
  persistCookies,
  persistOnboarding,
  persistPrefs,
  saveOfflinePlaylist,
  saveTrackAudio,
} from './lib/offlineDb';
import type {
  BriefingCategory,
  BriefingTrack,
  CookiePreferences,
  LanguageCode,
  OnboardingState,
  SavedOfflinePlaylist,
  SynthesizeResponse,
} from './types/briefing';

type AppView = 'home' | 'studio' | 'playlist' | 'offline' | 'export' | 'privacy' | 'welcome';

const ROUTE_PATHS: Record<AppView, string> = {
  home: '/',
  studio: '/create',
  playlist: '/playlist',
  offline: '/offline',
  export: '/export',
  privacy: '/privacy',
  welcome: '/welcome',
};

const ROUTE_SEO: Record<AppView, { title: string; description: string }> = {
  home: {
    title: 'VocalWave — AI Speech & Audio Briefing Studio',
    description:
      'Turn articles, notes, and scripts into natural studio audio in 12 languages with voice auditioning, waveform playback, and offline playlists on VocalWave.',
  },
  studio: {
    title: 'Create Audio Briefing — VocalWave Studio',
    description:
      'Paste text, audition 5 studio voices, tune delivery style and stability, and generate 24kHz audio briefings step by step on VocalWave.',
  },
  playlist: {
    title: 'Listening Playlist & Waveform Player — VocalWave',
    description:
      'Reorder queued audio briefings, scrub live PCM waveforms, adjust speed up to 2.5x, and inspect synced transcripts in VocalWave.',
  },
  offline: {
    title: 'Offline Mixes & Cloud Library — VocalWave',
    description:
      'Manage locally cached WAV commute mixes and sync saved listening playlists across devices with VocalWave.',
  },
  export: {
    title: 'Export WAV, SRT & Markdown — VocalWave',
    description:
      'Download clean 24kHz WAV audio tracks, time-synced SRT subtitles, Markdown notes, and JSON playlist bundles from VocalWave.',
  },
  privacy: {
    title: 'Cookies & Offline Storage Preferences — VocalWave',
    description:
      'Review and customize essential offline storage, voice preferences, and onboarding memory settings on VocalWave.',
  },
  welcome: {
    title: 'Welcome Setup — VocalWave Audio Studio',
    description:
      'Configure your first-time listening preferences and offline storage choices before entering VocalWave Audio Studio.',
  },
};

function resolveViewFromPath(pathname: string, firstTime: boolean): AppView {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (firstTime) return 'welcome';
  if (clean === '/create') return 'studio';
  if (clean === '/playlist') return 'playlist';
  if (clean === '/offline') return 'offline';
  if (clean === '/export') return 'export';
  if (clean === '/privacy') return 'privacy';
  return 'home';
}

const INITIAL_STEPS: GenerationStepStatus[] = [
  { step: 1, label: 'Reading your text', detail: 'Checking text and language...', status: 'pending' },
  { step: 2, label: 'Writing spoken script', detail: 'Preparing natural phrasing...', status: 'pending' },
  { step: 3, label: 'Recording studio voice', detail: 'Synthesizing clear WAV audio...', status: 'pending' },
  { step: 4, label: 'Saving offline audio', detail: 'Caching clip in local storage...', status: 'pending' },
];

export default function App() {
  const initialPrefs = useMemo(() => loadPrefs(), []);
  const [cookies, setCookies] = useState<CookiePreferences>(() => loadCookies());
  const [onboarding, setOnboarding] = useState<OnboardingState>(() => loadOnboarding());

  // Welcome & Cookies show automatically ONLY on the very first visit; resolves real URL routes
  const [activeView, setActiveView] = useState<AppView>(() => {
    const ob = loadOnboarding();
    const ck = loadCookies();
    const firstTime = !ob.completed || !ck.consentTimestamp;
    const view = resolveViewFromPath(window.location.pathname, firstTime);
    const targetPath = ROUTE_PATHS[view];
    if (window.location.pathname !== targetPath) {
      window.history.replaceState({ view }, '', targetPath);
    }
    return view;
  });

  // Firebase Auth Readiness & User State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [speed, setSpeed] = useState<number>(initialPrefs.speed);
  const [mode, setMode] = useState(initialPrefs.mode);
  const [voice, setVoice] = useState(initialPrefs.voice);
  const [secondaryVoice, setSecondaryVoice] = useState(initialPrefs.secondaryVoice);
  const [language, setLanguage] = useState<LanguageCode>(initialPrefs.language || 'en-US');
  const [category, setCategory] = useState<BriefingCategory>(initialPrefs.category || 'Tech & AI');
  const [targetMinutes, setTargetMinutes] = useState<number>(
    [1, 2, 4].includes(initialPrefs.targetMinutes) ? initialPrefs.targetMinutes : 1
  );
  const [autoAdvance, setAutoAdvance] = useState(true);

  const [queue, setQueue] = useState<BriefingTrack[]>(() => loadActiveQueue());
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(() => {
    const saved = loadActiveQueue();
    return saved[0]?.id ?? null;
  });

  const [libraryTab, setLibraryTab] = useState<'queue' | 'offline'>('queue');
  const [savedPlaylists, setSavedPlaylists] = useState<SavedOfflinePlaylist[]>([]);
  const [totalOfflineBytes, setTotalOfflineBytes] = useState(0);

  // Step-by-step streaming generation state
  const generationAbortRef = useRef<AbortController | null>(null);
  const [generationState, setGenerationState] = useState<GenerationProgressState>({
    isGenerating: false,
    steps: [],
    errorMessage: null,
  });

  // Audio Engine State
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const isSeekingRef = useRef(false);
  const speedRef = useRef(speed);
  const volumeRef = useRef(0.9);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);

  // Dialog States
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [transcriptTrack, setTranscriptTrack] = useState<BriefingTrack | null>(null);

  const currentTrackIndex = useMemo(
    () => queue.findIndex((t) => t.id === currentTrackId),
    [queue, currentTrackId]
  );
  const currentTrack = currentTrackIndex >= 0 ? queue[currentTrackIndex] : null;

  const refreshOfflineLibrary = useCallback(async (cloudUid?: string) => {
    try {
      const [localLists, bytes] = await Promise.all([
        listOfflinePlaylists(),
        getTotalOfflineStorageBytes(),
      ]);

      if (cloudUid) {
        try {
          const cloudLists = await fetchCloudPlaylists(cloudUid);
          const mergedMap = new Map<string, SavedOfflinePlaylist>();
          for (const pl of cloudLists) {
            mergedMap.set(pl.id, pl);
          }
          for (const pl of localLists) {
            mergedMap.set(pl.id, pl);
          }
          const merged = Array.from(mergedMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
          setSavedPlaylists(merged);
          setTotalOfflineBytes(bytes);
          return;
        } catch (err) {
          console.warn('Cloud playlist sync fallback to local:', err);
        }
      }

      setSavedPlaylists(localLists);
      setTotalOfflineBytes(bytes);
    } catch (err) {
      console.error('Failed to read offline library:', err);
    }
  }, []);

  // Validate Firestore connectivity once at startup
  useEffect(() => {
    testConnection().catch(() => {});
  }, []);

  // Subscribe to Firebase Authentication state
  useEffect(() => {
    const unsubscribe = subscribeAuthState((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Hydrate cloud profile & playlists once signed in
  const lastHydratedUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      lastHydratedUidRef.current = null;
      refreshOfflineLibrary();
      return;
    }

    if (lastHydratedUidRef.current === user.uid) return;
    lastHydratedUidRef.current = user.uid;

    (async () => {
      try {
        const cloudProfile = await fetchCloudUserProfile(user.uid);
        if (cloudProfile) {
          const nextOb: OnboardingState = {
            completed: cloudProfile.onboardingCompleted,
            referralSource: cloudProfile.referralSource || '',
            referralDetail: cloudProfile.referralDetail || '',
            preferredCategory: cloudProfile.preferredCategory || 'Tech & AI',
          };
          const nextCookies: CookiePreferences = {
            essential: true,
            preferences: Boolean(cloudProfile.cookies?.preferences ?? true),
            analytics: Boolean(cloudProfile.cookies?.analytics ?? false),
            consentTimestamp: cloudProfile.cookies?.consentTimestamp ?? Date.now(),
          };
          setOnboarding(nextOb);
          persistOnboarding(nextOb);
          setCookies(nextCookies);
          persistCookies(nextCookies);

          if (cloudProfile.prefs) {
            setSpeed(cloudProfile.prefs.speed || 1.0);
            setMode(cloudProfile.prefs.mode || 'briefing');
            setVoice(cloudProfile.prefs.voice || 'Kore');
            setSecondaryVoice(cloudProfile.prefs.secondaryVoice || 'Puck');
            setLanguage((cloudProfile.prefs.language as LanguageCode) || 'en-US');
            setCategory(cloudProfile.prefs.category || 'Tech & AI');
            setTargetMinutes(
              [1, 2, 4].includes(cloudProfile.prefs.targetMinutes)
                ? cloudProfile.prefs.targetMinutes
                : 1
            );
            persistPrefs(cloudProfile.prefs);
          }
          if (cloudProfile.onboardingCompleted && cloudProfile.cookies?.consentTimestamp) {
            setActiveView((curr) => {
              if (curr === 'welcome') {
                window.history.replaceState({ view: 'home' }, '', ROUTE_PATHS.home);
                return 'home';
              }
              return curr;
            });
          }
        } else {
          // Seed new cloud profile from local first-time choices
          await syncCloudUserProfile(user, onboarding, cookies, {
            theme: 'dark',
            speed,
            voice,
            secondaryVoice,
            mode,
            language,
            category,
            targetMinutes,
          });
        }
      } catch (err) {
        console.warn('Cloud profile load skipped:', err);
      }
      await refreshOfflineLibrary(user.uid);
    })();
  }, [
    authReady,
    user,
    refreshOfflineLibrary,
    onboarding,
    cookies,
    speed,
    voice,
    secondaryVoice,
    mode,
    language,
    category,
    targetMinutes,
  ]);

  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  // Persist local preferences + debounced cloud profile sync (skipping no-ops)
  const lastCloudPrefsKeyRef = useRef<string>('');
  useEffect(() => {
    const nextPrefs = {
      theme: 'dark' as const,
      speed,
      voice,
      secondaryVoice,
      mode,
      language,
      category,
      targetMinutes,
    };
    if (cookies.preferences) {
      persistPrefs(nextPrefs);
    }

    if (!user || !authReady) return;
    const key = JSON.stringify({ nextPrefs, onboarding, cookies });
    if (lastCloudPrefsKeyRef.current === key) return;

    const timer = setTimeout(() => {
      lastCloudPrefsKeyRef.current = key;
      syncCloudUserProfile(user, onboarding, cookies, nextPrefs).catch(() => {});
    }, 1500);

    return () => clearTimeout(timer);
  }, [
    user,
    authReady,
    cookies,
    onboarding,
    speed,
    voice,
    secondaryVoice,
    mode,
    language,
    category,
    targetMinutes,
  ]);

  useEffect(() => {
    persistActiveQueue(queue);
  }, [queue]);

  // Keep refs updated without recreating audio loader
  useEffect(() => {
    speedRef.current = speed;
    const el = audioRef.current;
    if (el) {
      el.playbackRate = speed;
      el.preservesPitch = true;
    }
  }, [speed]);

  useEffect(() => {
    volumeRef.current = volume;
    const el = audioRef.current;
    if (el) {
      el.volume = volume;
    }
  }, [volume]);

  const loadTrackAudioIntoElement = useCallback(
    async (track: BriefingTrack | null, autoPlay: boolean) => {
      const el = audioRef.current;
      if (!el) return;

      el.pause();

      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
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

      const url = await getTrackAudioUrl(track.id);
      if (!url) {
        toast.error('Offline audio missing', {
          description: 'Create this briefing again to restore WAV playback.',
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
        try {
          await el.play();
          setIsPlaying(true);
        } catch {
          setIsPlaying(false);
          toast('Ready to play', {
            description: 'Tap Play in the Audio Player to start listening.',
          });
        }
      } else {
        setIsPlaying(false);
      }
    },
    []
  );

  const mountedTrackLoadedRef = useRef(false);
  useEffect(() => {
    if (mountedTrackLoadedRef.current) return;
    mountedTrackLoadedRef.current = true;
    if (currentTrack) {
      loadTrackAudioIntoElement(currentTrack, false);
    }
  }, [currentTrack, loadTrackAudioIntoElement]);

  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
    };
  }, []);

  const handleSelectTrack = useCallback(
    async (trackId: string, autoPlay = true) => {
      const target = queue.find((t) => t.id === trackId) || null;
      setCurrentTrackId(trackId);
      await loadTrackAudioIntoElement(target, autoPlay);
    },
    [queue, loadTrackAudioIntoElement]
  );

  const handleTogglePlay = async () => {
    const el = audioRef.current;
    if (!el || !currentTrack) return;

    if (!el.src || el.readyState === 0) {
      await loadTrackAudioIntoElement(currentTrack, true);
      return;
    }

    if (!el.paused) {
      el.pause();
      setIsPlaying(false);
    } else {
      try {
        el.playbackRate = speedRef.current;
        el.preservesPitch = true;
        el.volume = volumeRef.current;
        await el.play();
        setIsPlaying(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to play audio.';
        toast.error('Audio playback failed', { description: msg });
      }
    }
  };

  const handleSeek = (time: number) => {
    const el = audioRef.current;
    if (!el || !currentTrack) return;
    isSeekingRef.current = true;
    el.currentTime = time;
    setCurrentTime(time);
    setTimeout(() => {
      isSeekingRef.current = false;
    }, 150);
  };

  const handleSkipBy = (deltaSec: number) => {
    const el = audioRef.current;
    if (!el || !currentTrack) return;
    const maxDur = el.duration || currentTrack.durationSec || 0;
    const next = Math.max(0, Math.min(maxDur, el.currentTime + deltaSec));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const handleNextTrack = useCallback(async () => {
    if (currentTrackIndex < 0 || currentTrackIndex >= queue.length - 1) return;
    const next = queue[currentTrackIndex + 1];
    setCurrentTrackId(next.id);
    await loadTrackAudioIntoElement(next, true);
  }, [currentTrackIndex, queue, loadTrackAudioIntoElement]);

  const handlePreviousTrack = useCallback(async () => {
    const el = audioRef.current;
    if (el && el.currentTime > 4) {
      el.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    if (currentTrackIndex > 0) {
      const prev = queue[currentTrackIndex - 1];
      setCurrentTrackId(prev.id);
      await loadTrackAudioIntoElement(prev, isPlaying);
    }
  }, [currentTrackIndex, queue, isPlaying, loadTrackAudioIntoElement]);

  const handleAudioEnded = () => {
    if (autoAdvance && currentTrackIndex >= 0 && currentTrackIndex < queue.length - 1) {
      handleNextTrack();
    } else {
      setIsPlaying(false);
    }
  };

  const handleCancelGeneration = () => {
    generationAbortRef.current?.abort();
  };

  const handleDismissProgress = () => {
    setGenerationState({ isGenerating: false, steps: [], errorMessage: null });
  };

  const handleGenerateBriefing = async (req: ComposeRequest) => {
    generationAbortRef.current?.abort();
    const controller = new AbortController();
    generationAbortRef.current = controller;

    const timeoutId = setTimeout(() => controller.abort(), 110000);

    setGenerationState({
      isGenerating: true,
      errorMessage: null,
      steps: INITIAL_STEPS.map((s, idx) => ({
        ...s,
        status: idx === 0 ? 'active' : 'pending',
      })),
    });

    try {
      const res = await fetch('/api/briefing/synthesize-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({ error: 'Failed to create briefing.' }));
        throw new Error(errBody.error || 'Failed to create audio briefing.');
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('Streaming response unavailable.');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let finalPayload: SynthesizeResponse | null = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIndex = buffer.indexOf('\n');
        while (newlineIndex !== -1) {
          const rawLine = buffer.slice(0, newlineIndex).trim();
          buffer = buffer.slice(newlineIndex + 1);
          newlineIndex = buffer.indexOf('\n');

          if (!rawLine) continue;
          const evt = JSON.parse(rawLine) as
            | { type: 'progress'; step: number; label: string; detail: string }
            | { type: 'complete'; data: SynthesizeResponse }
            | { type: 'error'; error: string };

          if (evt.type === 'progress') {
            setGenerationState((prev) => ({
              isGenerating: true,
              errorMessage: null,
              steps: (prev.steps.length ? prev.steps : INITIAL_STEPS).map((item) => {
                if (item.step < evt.step) {
                  return { ...item, status: 'done' };
                }
                if (item.step === evt.step) {
                  return {
                    ...item,
                    label: evt.label || item.label,
                    detail: evt.detail || item.detail,
                    status: 'active',
                  };
                }
                return { ...item, status: 'pending' };
              }),
            }));
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Could not create audio.');
          } else if (evt.type === 'complete') {
            finalPayload = evt.data;
          }
        }
      }

      if (!finalPayload) {
        throw new Error('Audio stream finished without returning audio.');
      }

      const id = `trk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await saveTrackAudio(id, finalPayload.audioBase64, finalPayload.mimeType || 'audio/wav');

      const newTrack: BriefingTrack = {
        id,
        title: finalPayload.title,
        summary: finalPayload.summary,
        keyTakeaways: finalPayload.keyTakeaways || [],
        scriptText: finalPayload.scriptText,
        turns: finalPayload.turns,
        mode: finalPayload.mode,
        voice: finalPayload.voice,
        secondaryVoice: finalPayload.secondaryVoice,
        language: finalPayload.language || req.language,
        category: (finalPayload.category as BriefingCategory) || req.category,
        durationSec: finalPayload.durationSec,
        byteLength: finalPayload.byteLength,
        coverUrl: '',
        createdAt: Date.now(),
        hasOfflineAudio: true,
      };

      setQueue((prev) => [...prev, newTrack]);
      await refreshOfflineLibrary(user?.uid);

      if (!currentTrackId) {
        setCurrentTrackId(newTrack.id);
        await loadTrackAudioIntoElement(newTrack, true);
      }

      setGenerationState((prev) => ({
        isGenerating: false,
        errorMessage: null,
        steps: prev.steps.map((s) => ({
          ...s,
          status: 'done',
          detail: s.step === 4 ? `${newTrack.title} is ready to play` : s.detail,
        })),
      }));

      toast.success('Added to playlist', {
        description: `${newTrack.title} · ${formatDuration(newTrack.durationSec)}`,
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const msg = isAbort
        ? 'Canceled or timed out. Try a shorter length or Quick Summary.'
        : err instanceof Error
          ? err.message
          : 'Failed to generate audio briefing.';

      setGenerationState((prev) => ({
        isGenerating: false,
        errorMessage: msg,
        steps: prev.steps.map((s) =>
          s.status === 'active' ? { ...s, status: 'error', detail: msg } : s
        ),
      }));

      toast.error(isAbort ? 'Generation canceled' : 'Could not create audio', {
        description: msg,
      });
      throw new Error(msg);
    } finally {
      clearTimeout(timeoutId);
      if (generationAbortRef.current === controller) {
        generationAbortRef.current = null;
      }
    }
  };

  const handleReorderQueue = (fromIndex: number, toIndex: number) => {
    setQueue((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleDeleteTrack = (trackId: string) => {
    const index = queue.findIndex((t) => t.id === trackId);
    if (index === -1) return;
    const removed = queue[index];
    const remaining = queue.filter((t) => t.id !== trackId);

    setQueue(remaining);

    if (currentTrackId === trackId) {
      const fallback = remaining[index] ?? remaining[index - 1] ?? null;
      setCurrentTrackId(fallback?.id ?? null);
      loadTrackAudioIntoElement(fallback, false);
    }

    let undone = false;
    toast('Removed from playlist', {
      description: removed.title,
      action: {
        label: 'Undo',
        onAction: () => {
          undone = true;
          setQueue((curr) => {
            const copy = [...curr];
            copy.splice(Math.min(index, copy.length), 0, removed);
            return copy;
          });
        },
      },
    });

    setTimeout(() => {
      if (undone) return;
      const activeIds = new Set(remaining.map((t) => t.id));
      deleteTrackAudioIfUnused(trackId, activeIds).then(() => refreshOfflineLibrary(user?.uid));
    }, 6500);
  };

  const handleDownloadTrack = async (track: BriefingTrack) => {
    const ok = await exportTrackWav(track);
    if (!ok) {
      toast.error('Offline WAV audio unavailable.');
      return;
    }
    toast.success('Exported WAV audio', { description: track.title });
  };

  const handleConfirmSaveOffline = async () => {
    if (queue.length === 0) return;
    const defaultName = `Commute Mix · ${new Date().toLocaleDateString()}`;
    const saved = await saveOfflinePlaylist(playlistName || defaultName, queue);
    if (user) {
      syncCloudPlaylist(user.uid, saved).catch((err) => {
        console.warn('Cloud playlist upload failed:', err);
      });
    }
    setPlaylistName('');
    setSaveDialogOpen(false);
    setLibraryTab('offline');
    handleNavigate('offline');
    await refreshOfflineLibrary(user?.uid);
    toast.success(user ? 'Saved offline & synced' : 'Saved for offline listening', {
      description: `${saved.name} (${saved.tracks.length} tracks)`,
    });
  };

  const handleConfirmClearQueue = async () => {
    const oldQueue = [...queue];
    setQueue([]);
    setCurrentTrackId(null);
    await loadTrackAudioIntoElement(null, false);
    for (const t of oldQueue) {
      await deleteTrackAudioIfUnused(t.id, new Set());
    }
    await refreshOfflineLibrary(user?.uid);
    setClearDialogOpen(false);
    toast('Playlist cleared');
  };

  const handleLoadOfflinePlaylist = async (playlist: SavedOfflinePlaylist) => {
    setQueue(playlist.tracks);
    setLibraryTab('queue');
    handleNavigate('playlist');
    if (playlist.tracks.length > 0) {
      const first = playlist.tracks[0];
      setCurrentTrackId(first.id);
      await loadTrackAudioIntoElement(first, true);
    }
    toast.success('Loaded saved mix', { description: playlist.name });
  };

  const handleDeleteOfflinePlaylist = async (playlistId: string) => {
    const activeIds = new Set(queue.map((t) => t.id));
    await deleteOfflinePlaylist(playlistId, activeIds);
    if (user) {
      deleteCloudPlaylist(user.uid, playlistId).catch(() => {});
    }
    await refreshOfflineLibrary(user?.uid);
    toast('Saved mix deleted');
  };

  const handleNavigate = useCallback(
    (view: AppView, replace = false) => {
      setActiveView(view);
      if (view === 'playlist') setLibraryTab('queue');
      if (view === 'offline') setLibraryTab('offline');
      const targetPath = ROUTE_PATHS[view];
      if (window.location.pathname !== targetPath) {
        if (replace) {
          window.history.replaceState({ view }, '', targetPath);
        } else {
          window.history.pushState({ view }, '', targetPath);
        }
      }
      if (view === 'home') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    []
  );

  // Listen to browser Back / Forward navigation
  useEffect(() => {
    const onPopState = () => {
      const firstTime = !onboarding.completed || !cookies.consentTimestamp;
      const view = resolveViewFromPath(window.location.pathname, firstTime);
      setActiveView(view);
      if (view === 'playlist') setLibraryTab('queue');
      if (view === 'offline') setLibraryTab('offline');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [onboarding.completed, cookies.consentTimestamp]);

  // Synchronize per-route SEO title, meta descriptions, canonical link, and social cards
  useEffect(() => {
    const meta = ROUTE_SEO[activeView];
    document.title = meta.title;
    const canonicalUrl = `${window.location.origin}${ROUTE_PATHS[activeView]}`;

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

    let canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.rel = 'canonical';
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.href = canonicalUrl;
  }, [activeView]);

  const handleCompleteOnboarding = (
    nextOnboarding: OnboardingState,
    nextCookies: CookiePreferences
  ) => {
    setOnboarding(nextOnboarding);
    persistOnboarding(nextOnboarding);
    setCookies(nextCookies);
    persistCookies(nextCookies);

    if (nextOnboarding.preferredCategory) {
      setCategory(nextOnboarding.preferredCategory);
    }

    if (user) {
      syncCloudUserProfile(user, nextOnboarding, nextCookies, {
        theme: 'dark',
        speed,
        voice,
        secondaryVoice,
        mode,
        language,
        category: nextOnboarding.preferredCategory || category,
        targetMinutes,
      }).catch(() => {});
    }

    handleNavigate('home', true);
    toast.success('Welcome to VocalWave', {
      description: nextOnboarding.referralSource
        ? `Thanks for letting us know (${nextOnboarding.referralSource}).`
        : 'Ready to explore VocalWave.',
    });
  };

  const handleSkipOnboarding = () => {
    const nextOnboarding: OnboardingState = { ...onboarding, completed: true };
    const nextCookies: CookiePreferences = {
      essential: true,
      preferences: true,
      analytics: false,
      consentTimestamp: Date.now(),
    };
    setOnboarding(nextOnboarding);
    persistOnboarding(nextOnboarding);
    setCookies(nextCookies);
    persistCookies(nextCookies);
    handleNavigate('home', true);
  };

  const handleSaveCookies = (next: CookiePreferences) => {
    setCookies(next);
    persistCookies(next);
    if (user) {
      syncCloudUserProfile(user, onboarding, next, {
        theme: 'dark',
        speed,
        voice,
        secondaryVoice,
        mode,
        language,
        category,
        targetMinutes,
      }).catch(() => {});
    }
    toast.success('Cookie settings saved');
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    try {
      const signedIn = await signInWithGoogle();
      toast.success('Signed in to Firebase', {
        description: signedIn.email || signedIn.displayName || 'Cloud sync enabled',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      toast.error('Sign-in canceled or failed', { description: msg });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutAccount();
      toast('Signed out');
    } finally {
      setAuthBusy(false);
    }
  };

  const sidebarItems: {
    id: Exclude<AppView, 'welcome' | 'privacy'>;
    label: string;
    mobileLabel: string;
    icon: typeof Mic;
  }[] = [
    { id: 'home', label: 'Home', mobileLabel: 'Home', icon: Home },
    { id: 'studio', label: 'Create', mobileLabel: 'Create', icon: Mic },
    { id: 'playlist', label: `Playlist (${queue.length})`, mobileLabel: 'Playlist', icon: ListMusic },
    {
      id: 'offline',
      label: `Offline (${savedPlaylists.length})`,
      mobileLabel: 'Offline',
      icon: HardDriveDownload,
    },
    { id: 'export', label: 'Export', mobileLabel: 'Export', icon: Download },
  ];

  const showWorkspace =
    activeView === 'studio' || activeView === 'playlist' || activeView === 'offline';
  const isHome3D = activeView === 'home';

  return (
    <div className="relative min-h-dvh flex flex-col bg-black text-zinc-100">
      {/* WhatsApp-style monochrome acoustic icon wallpaper (hidden when 3D WebGL scene is active) */}
      {!isHome3D && (
        <div
          aria-hidden="true"
          className="fixed inset-0 -z-10 pointer-events-none cadence-wallpaper"
        />
      )}

      {/* Persistent Hidden HTML5 Audio Element */}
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
        onEnded={handleAudioEnded}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => {
          setIsPlaying(false);
          toast.error('Audio decoder error', {
            description: 'Could not play this WAV file. Try creating it again.',
          });
        }}
      />

      {/* Top Navigation Bar (56px, 3-zone contract; NO backdrop-blur when over WebGL canvas) */}
      <header
        className={`sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 sm:gap-8 border-b border-white/10 px-4 sm:px-6 ${
          isHome3D ? 'bg-black/95' : 'bg-black/90 backdrop-blur-md'
        }`}
      >
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            if (activeView !== 'welcome') handleNavigate('home');
          }}
          className="flex items-center gap-2.5 font-display text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          <img
            src="/vocalwave-logo.png"
            alt="VocalWave logo"
            className="size-7 object-contain shrink-0"
          />
          <span>VocalWave</span>
        </a>

        {activeView !== 'welcome' && (
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400"
          >
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('home');
              }}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'home' ? 'text-white' : 'hover:text-white'
              }`}
            >
              Home
            </a>
            <a
              href="/create"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('studio');
              }}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'studio' ? 'text-white' : 'hover:text-white'
              }`}
            >
              Create
            </a>
            <a
              href="/playlist"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('playlist');
              }}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'playlist' || activeView === 'offline'
                  ? 'text-white'
                  : 'hover:text-white'
              }`}
            >
              Playlist
            </a>
            <a
              href="/export"
              onClick={(e) => {
                e.preventDefault();
                handleNavigate('export');
              }}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'export' ? 'text-white' : 'hover:text-white'
              }`}
            >
              Export
            </a>
          </nav>
        )}

        <div className="flex items-center gap-3 shrink-0">
          {activeView === 'welcome' ? (
            <span className="font-mono text-xs text-zinc-500 whitespace-nowrap">
              First-Time Setup
            </span>
          ) : isHome3D ? (
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white text-black whitespace-nowrap shrink-0"
              onClick={() => handleNavigate('studio')}
            >
              Open Studio
            </GlassButton>
          ) : (
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white text-black whitespace-nowrap shrink-0"
              disabled={queue.length === 0}
              onClick={() => {
                setPlaylistName(`Commute Mix · ${new Date().toLocaleDateString()}`);
                setSaveDialogOpen(true);
              }}
            >
              Save Offline
            </GlassButton>
          )}
        </div>
      </header>

      {/* First-Time Only Welcome & Cookies Flow */}
      {activeView === 'welcome' && (
        <main className="mx-auto flex w-full max-w-4xl flex-1 px-4 py-6">
          <WelcomeView
            initialState={onboarding}
            initialCookies={cookies}
            onComplete={handleCompleteOnboarding}
            onSkip={handleSkipOnboarding}
          />
        </main>
      )}

      {/* 3D Interactive Scroll-Based Marketing Home Page (/) */}
      {isHome3D && (
        <main className="flex-1 pb-20 lg:pb-0">
          <Home3DLanding
            trackCount={queue.length}
            offlineCount={savedPlaylists.length}
            onEnterStudio={() => handleNavigate('studio')}
            onOpenPlaylist={() => handleNavigate('playlist')}
            onOpenPrivacy={() => handleNavigate('privacy')}
          />
        </main>
      )}

      {/* Studio / Playlist / Offline / Export / Privacy Workspace with Floating Sidebar */}
      {activeView !== 'welcome' && !isHome3D && (
        <div className="mx-auto flex w-full max-w-[1540px] flex-1 gap-4 lg:gap-5 px-3 sm:px-4 lg:px-5 pt-4 pb-24 lg:pb-6">
          {/* Desktop Floating Sidebar */}
          <aside
            aria-label="Floating workspace sidebar"
            className="hidden lg:flex sticky top-20 self-start w-52 shrink-0 flex-col gap-2 rounded-2xl border border-white/14 cadence-card p-3"
          >
            <span className="px-2 pb-1 font-mono text-[11px] uppercase tracking-wider text-zinc-500">
              Navigation
            </span>

            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <GlassButton
                  key={item.id}
                  size="md"
                  material="tinted"
                  pull={false}
                  icon={<Icon />}
                  iconPosition="start"
                  className={`w-full justify-start rounded-xl ${
                    isActive
                      ? 'bg-white text-black'
                      : 'bg-zinc-900/90 text-zinc-200 border border-white/12'
                  }`}
                  onClick={() => handleNavigate(item.id)}
                >
                  {item.label}
                </GlassButton>
              );
            })}

            <div className="my-1 border-t border-white/10" />

            <span className="px-2 pb-1 font-mono text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <Cloud className="size-3" />
              <span>Firebase Sync</span>
            </span>

            {user ? (
              <div className="flex flex-col gap-2 px-1">
                <div className="rounded-xl border border-white/10 bg-black/60 px-2.5 py-2">
                  <p className="truncate text-xs font-medium text-white">
                    {user.displayName || 'Signed-in listener'}
                  </p>
                  <p className="truncate text-[11px] text-zinc-400">{user.email}</p>
                </div>
                <GlassButton
                  size="sm"
                  material="tinted"
                  pull={false}
                  icon={<LogOut />}
                  iconPosition="start"
                  disabled={authBusy}
                  className="w-full justify-start rounded-xl bg-zinc-900 text-zinc-300 border border-white/12"
                  onClick={handleSignOut}
                >
                  Sign Out
                </GlassButton>
              </div>
            ) : (
              <GlassButton
                size="md"
                material="tinted"
                pull={false}
                icon={<LogIn />}
                iconPosition="start"
                disabled={authBusy || !authReady}
                className="w-full justify-start rounded-xl bg-zinc-900 text-zinc-100 border border-white/15"
                onClick={handleSignIn}
              >
                {authBusy ? 'Signing in...' : 'Google Sync'}
              </GlassButton>
            )}
          </aside>

          {/* Active Page View */}
          <main className="flex min-w-0 flex-1 flex-col gap-4">
            {activeView === 'privacy' && (
              <CookiesPage
                cookies={cookies}
                onSaveCookies={handleSaveCookies}
                onDone={() => handleNavigate('studio')}
              />
            )}

            {activeView === 'export' && (
              <div className="flex flex-col gap-4">
                {currentTrack && (
                  <NowPlayingDeck
                    track={currentTrack}
                    isPlaying={isPlaying}
                    currentTime={currentTime}
                    duration={duration}
                    speed={speed}
                    volume={volume}
                    autoAdvance={autoAdvance}
                    hasPrevious={currentTrackIndex > 0 || currentTime > 4}
                    hasNext={currentTrackIndex >= 0 && currentTrackIndex < queue.length - 1}
                    onTogglePlay={handleTogglePlay}
                    onSeek={handleSeek}
                    onSkipBy={handleSkipBy}
                    onPrevious={handlePreviousTrack}
                    onNext={handleNextTrack}
                    onSpeedChange={setSpeed}
                    onVolumeChange={setVolume}
                    onAutoAdvanceChange={setAutoAdvance}
                    onOpenTranscript={() => {
                      if (currentTrack) setTranscriptTrack(currentTrack);
                    }}
                  />
                )}
                <ExportCenter queue={queue} />
              </div>
            )}

            {showWorkspace && (
              <div className="grid flex-1 grid-cols-1 xl:grid-cols-[minmax(0,1.08fr)_minmax(400px,0.92fr)] gap-4 items-start">
                {/* Left Column: Audio Player + Step-by-Step Composer */}
                <div id="now-playing" className="flex flex-col gap-4 min-w-0">
                  <NowPlayingDeck
                    track={currentTrack}
                    isPlaying={isPlaying}
                    currentTime={currentTime}
                    duration={duration}
                    speed={speed}
                    volume={volume}
                    autoAdvance={autoAdvance}
                    hasPrevious={currentTrackIndex > 0 || currentTime > 4}
                    hasNext={currentTrackIndex >= 0 && currentTrackIndex < queue.length - 1}
                    onTogglePlay={handleTogglePlay}
                    onSeek={handleSeek}
                    onSkipBy={handleSkipBy}
                    onPrevious={handlePreviousTrack}
                    onNext={handleNextTrack}
                    onSpeedChange={setSpeed}
                    onVolumeChange={setVolume}
                    onAutoAdvanceChange={setAutoAdvance}
                    onOpenTranscript={() => {
                      if (currentTrack) setTranscriptTrack(currentTrack);
                    }}
                  />

                  <div className={activeView === 'studio' ? 'block' : 'hidden xl:block'}>
                    <BriefingComposer
                      mode={mode}
                      voice={voice}
                      secondaryVoice={secondaryVoice}
                      language={language}
                      category={category}
                      targetMinutes={targetMinutes}
                      generationState={generationState}
                      onModeChange={setMode}
                      onVoiceChange={setVoice}
                      onSecondaryVoiceChange={setSecondaryVoice}
                      onLanguageChange={setLanguage}
                      onCategoryChange={setCategory}
                      onTargetMinutesChange={setTargetMinutes}
                      onGenerate={handleGenerateBriefing}
                      onCancelGeneration={handleCancelGeneration}
                      onDismissProgress={handleDismissProgress}
                    />
                  </div>
                </div>

                {/* Right Column: Categorized Playlist & Saved Offline Mixes */}
                <div
                  className={`min-w-0 xl:h-full ${
                    activeView === 'playlist' || activeView === 'offline'
                      ? 'block'
                      : 'hidden xl:block'
                  }`}
                >
                  <QueuePanel
                    activeTab={libraryTab}
                    onTabChange={(tab) => {
                      setLibraryTab(tab);
                      if (activeView === 'playlist' || activeView === 'offline') {
                        handleNavigate(tab === 'queue' ? 'playlist' : 'offline');
                      }
                    }}
                    queue={queue}
                    currentTrackId={currentTrackId}
                    isPlaying={isPlaying}
                    speed={speed}
                    savedPlaylists={savedPlaylists}
                    totalOfflineBytes={totalOfflineBytes}
                    onSelectTrack={(id) => handleSelectTrack(id, true)}
                    onTogglePlay={handleTogglePlay}
                    onReorderQueue={handleReorderQueue}
                    onDeleteTrack={handleDeleteTrack}
                    onDownloadTrack={handleDownloadTrack}
                    onOpenTranscript={(track) => setTranscriptTrack(track)}
                    onOpenSaveOfflineDialog={() => {
                      setPlaylistName(`Commute Mix · ${new Date().toLocaleDateString()}`);
                      setSaveDialogOpen(true);
                    }}
                    onOpenClearQueueDialog={() => setClearDialogOpen(true)}
                    onLoadOfflinePlaylist={handleLoadOfflinePlaylist}
                    onDeleteOfflinePlaylist={handleDeleteOfflinePlaylist}
                  />
                </div>
              </div>
            )}
          </main>
        </div>
      )}

      {/* Mobile / Tablet Floating Bottom Dock (< lg; NO backdrop-blur on 3D Home) */}
      {activeView !== 'welcome' && (
        <nav
          aria-label="Floating mobile navigation"
          className={`fixed bottom-3 inset-x-3 z-40 lg:hidden flex items-center gap-2 overflow-x-auto rounded-2xl border border-white/15 p-2 shadow-[0_14px_40px_rgba(0,0,0,0.9)] ${
            isHome3D ? 'bg-[#09090b]/95' : 'bg-[#09090b]/95 backdrop-blur-xl'
          }`}
        >
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <GlassButton
                key={item.id}
                size="sm"
                material="tinted"
                pull={false}
                icon={<Icon />}
                iconPosition="start"
                className={`shrink-0 ${
                  isActive
                    ? 'bg-white text-black'
                    : 'bg-zinc-900 text-zinc-200 border border-white/12'
                }`}
                onClick={() => handleNavigate(item.id)}
              >
                {item.mobileLabel}
              </GlassButton>
            );
          })}
        </nav>
      )}

      {/* Mobile / Tablet Floating Bottom Dock (< lg; NO backdrop-blur on 3D Home) */}

      {/* Save Playlist Offline Dialog */}
      <GlassDialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <GlassDialogContent>
          <GlassDialogTitle>Save Mix for Offline Listening</GlassDialogTitle>
          <GlassDialogDescription>
            Save all {queue.length} audio tracks in your browser
            {user ? ' and sync playlist metadata to Firebase.' : ' so you can listen without internet.'}
          </GlassDialogDescription>
          <GlassInput
            size="md"
            className="w-full"
            value={playlistName}
            onValueChange={setPlaylistName}
            placeholder="Morning Commute Mix"
            clearLabel="Clear mix name"
          />
          <GlassDialogFooter>
            <GlassDialogClose>Cancel</GlassDialogClose>
            <GlassDialogClose variant="solid" onClick={handleConfirmSaveOffline}>
              Save Offline
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* Clear Queue Alert Dialog with Slide-to-Confirm */}
      <GlassDialog alert open={clearDialogOpen} onOpenChange={setClearDialogOpen}>
        <GlassDialogContent>
          <GlassDialogTitle>Clear Current Playlist?</GlassDialogTitle>
          <GlassDialogDescription>
            Removes {queue.length} tracks from your current playlist. Saved offline mixes will not be deleted.
          </GlassDialogDescription>
          <div className="pt-1">
            <GlassSlideToConfirm
              size="sm"
              fillClassName="bg-white text-black"
              pendingLabel="Clearing"
              successLabel="Cleared"
              resetAfter={600}
              onConfirm={handleConfirmClearQueue}
            >
              Slide to clear playlist
            </GlassSlideToConfirm>
          </div>
          <GlassDialogFooter>
            <GlassDialogClose>Cancel</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* Script & Notes Dialog */}
      <GlassDialog
        open={Boolean(transcriptTrack)}
        onOpenChange={(open) => {
          if (!open) setTranscriptTrack(null);
        }}
      >
        <GlassDialogContent className="w-[min(38rem,calc(100%-2rem))]">
          <GlassDialogTitle>{transcriptTrack?.title || 'Spoken Script'}</GlassDialogTitle>
          <GlassDialogDescription>
            {transcriptTrack?.summary || 'Spoken narration script and key takeaways.'}
          </GlassDialogDescription>

          {transcriptTrack && (
            <div className="flex flex-col gap-3 max-h-[52dvh] overflow-y-auto cadence-scroll pr-1 text-sm text-zinc-200">
              {transcriptTrack.keyTakeaways.length > 0 && (
                <div className="rounded-2xl border border-white/10 bg-black/60 p-3">
                  <p className="font-mono text-xs font-medium text-zinc-400 mb-1.5">
                    Key Takeaways
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-xs leading-relaxed text-zinc-300">
                    {transcriptTrack.keyTakeaways.map((point, i) => (
                      <li key={i}>{point}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-2.5 leading-relaxed">
                {transcriptTrack.turns && transcriptTrack.turns.length > 0 ? (
                  transcriptTrack.turns.map((turn, idx) => (
                    <div key={idx} className="text-sm">
                      <span className="font-mono text-xs font-semibold text-white">
                        {turn.speaker}:{' '}
                      </span>
                      <span className="text-zinc-300">{turn.line}</span>
                    </div>
                  ))
                ) : (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-300">
                    {transcriptTrack.scriptText}
                  </p>
                )}
              </div>
            </div>
          )}

          <GlassDialogFooter>
            <GlassDialogClose>Close</GlassDialogClose>
            {transcriptTrack && (
              <GlassButton
                size="lg"
                material="tinted"
                className="bg-white text-black"
                icon={<Download />}
                iconPosition="start"
                onClick={() => handleDownloadTrack(transcriptTrack)}
              >
                Export WAV
              </GlassButton>
            )}
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      <GlassToaster title="Playlist" side="bottom" align="end" />
    </div>
  );
}
