import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Pause, Play, Volume2 } from 'lucide-react';
import {
  BACKGROUND_SOUND_OPTIONS,
  DELIVERY_STYLE_OPTIONS,
  EMOTION_OPTIONS,
  LANGUAGE_OPTIONS,
  VOICE_CATALOG,
} from '../data/presets';
import { playBackgroundSoundDemo, stopBackgroundSoundDemo } from '../lib/ambientDemoPlayer';
import type { PlayerLayout, UserPrefs } from '../lib/offlineDb';
import { generateSpeechWithRouter, revokeManagedAudioUrl } from '../services/ttsRouter';
import type {
  BackgroundSound,
  DeliveryStyle,
  EmotionTag,
  GeminiVoice,
  LanguageCode,
  OnboardingState,
} from '../types/briefing';
import { LoadingWaveInline } from './LoadingWave';
import { SplitActionButton } from './StudioButtons';
import { VocalWaveLogo } from './VocalWaveLogo';
import { GlassSlideToConfirm } from './liquid-glass/glass-slide-to-confirm';

export type WelcomeDefaultPrefsPatch = Pick<
  UserPrefs,
  | 'voice'
  | 'secondaryVoice'
  | 'language'
  | 'deliveryStyle'
  | 'emotion'
  | 'backgroundSound'
  | 'stability'
  | 'speed'
  | 'playerLayout'
>;

interface WelcomeOnboardingProps {
  initialState: OnboardingState;
  initialPrefs?: Partial<UserPrefs>;
  onComplete: (state: OnboardingState, prefs: WelcomeDefaultPrefsPatch) => void;
}

const REFERRAL_OPTIONS = [
  'YouTube',
  'X / Twitter',
  'TikTok / Reels',
  'Instagram',
  'LinkedIn',
  'Friend',
  'Google Search',
  'Other',
];

type WelcomeStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export function WelcomeOnboarding({
  initialState,
  initialPrefs,
  onComplete,
}: WelcomeOnboardingProps) {
  const [step, setStep] = useState<WelcomeStep>(1);
  const [name, setName] = useState(initialState.userName || '');
  const [referralSource, setReferralSource] = useState(initialState.referralSource || '');
  const [otherDetail, setOtherDetail] = useState(initialState.referralDetail || '');

  // Default Studio Preferences (minimal step-by-step setup)
  const [voice, setVoice] = useState<GeminiVoice>(initialPrefs?.voice || 'Kore');
  const [secondaryVoice, setSecondaryVoice] = useState<GeminiVoice>(
    initialPrefs?.secondaryVoice || 'Puck'
  );
  const [language, setLanguage] = useState<LanguageCode>(initialPrefs?.language || 'en-US');
  const [deliveryStyle, setDeliveryStyle] = useState<DeliveryStyle>(
    initialPrefs?.deliveryStyle || 'natural'
  );
  const [emotion, setEmotion] = useState<EmotionTag>(initialPrefs?.emotion || 'calm');
  const [backgroundSound, setBackgroundSound] = useState<BackgroundSound>(
    initialPrefs?.backgroundSound || 'none'
  );
  const [stability, setStability] = useState<number>(
    typeof initialPrefs?.stability === 'number' ? initialPrefs.stability : 60
  );
  const [speed, setSpeed] = useState<number>(() => {
    const raw = typeof initialPrefs?.speed === 'number' ? initialPrefs.speed : 1.0;
    return Math.min(1.5, Math.max(0.75, raw));
  });
  const [playerLayout, setPlayerLayout] = useState<PlayerLayout>(
    initialPrefs?.playerLayout || 'center'
  );

  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isPlayingWelcome, setIsPlayingWelcome] = useState(false);
  const [welcomeReady, setWelcomeReady] = useState(false);
  const [hasPlayedCharonOnce, setHasPlayedCharonOnce] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const freqBinsRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const isPlayingRef = useRef(false);
  const isSynthesizingRef = useRef(false);

  isPlayingRef.current = isPlayingWelcome;
  isSynthesizingRef.current = isSynthesizing;

  const cleanName = name.trim() || 'Creator';
  const resolvedPlatform =
    referralSource === 'Other'
      ? otherDetail.trim() || 'the web'
      : referralSource || 'the web';

  const cleanupWelcomeAudio = useCallback(() => {
    stopBackgroundSoundDemo();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    if (objectUrlRef.current) {
      revokeManagedAudioUrl(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setIsPlayingWelcome(false);
  }, []);

  useEffect(() => {
    return () => {
      cleanupWelcomeAudio();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [cleanupWelcomeAudio]);

  const attachAudioAnalyser = (audioEl: HTMLAudioElement) => {
    try {
      if (analyserRef.current) return;
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = audioCtxRef.current || new Ctx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaElementSource(audioEl);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      analyserRef.current = analyser;
      freqBinsRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } catch {
      // Fallback safely to smooth organic wave animation
    }
  };

  const triggerWelcomeSynthesis = useCallback(async () => {
    cleanupWelcomeAudio();
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
    setStep(7);
    setIsSynthesizing(true);
    setWelcomeReady(false);
    setHasPlayedCharonOnce(true);
    setStatusLabel('Preparing Charon welcome...');

    // Pre-unlock AudioContext synchronously on user click so autoplay succeeds cleanly
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = audioCtxRef.current || new Ctx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
      }
    } catch {
      // ignore
    }

    const welcomeScript = `Hello ${cleanName} [1s], Welcome to VocalWave. [0.5s] We are glad you heard about us on ${resolvedPlatform} — you can create expressive studio sound by just typing or pasting the text.`;

    try {
      const res = await generateSpeechWithRouter({
        text: welcomeScript,
        voiceId: 'Charon',
        language: 'en-GB',
        deliveryStyle: 'natural',
        emotion: 'calm',
        stability: 62,
        speed: 0.98,
        pitch: 0,
        backgroundSound: 'ocean-waves',
        backgroundVolume: 24,
        attemptTimeoutMs: 6500,
        globalTimeoutMs: 18000,
        onStatusUpdate: (msg) => setStatusLabel(msg),
      });

      setIsSynthesizing(false);

      if (res.audioUrl && !res.usedBrowserFallback && audioRef.current) {
        objectUrlRef.current = res.audioUrl;
        const el = audioRef.current;
        el.src = res.audioUrl;
        el.load();
        attachAudioAnalyser(el);
        setWelcomeReady(true);
        setStatusLabel('Charon · Calm Conversational · Ocean Surf Waves');
        try {
          if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
            await audioCtxRef.current.resume();
          }
          await el.play();
          setIsPlayingWelcome(true);
        } catch {
          setIsPlayingWelcome(false);
          setStatusLabel('Tap Play to hear Charon, or slide below anytime');
        }
      } else {
        setWelcomeReady(true);
        setIsPlayingWelcome(true);
        setStatusLabel('Charon Welcome · Ocean Surf Waves');
        playBackgroundSoundDemo('ocean-waves', 24, () => {
          setIsPlayingWelcome(false);
        }).catch(() => {
          setIsPlayingWelcome(false);
        });
      }
    } catch {
      setIsSynthesizing(false);
      setWelcomeReady(true);
      setStatusLabel('Ocean Surf Waves ready · Slide below anytime');
    }
  }, [cleanName, cleanupWelcomeAudio, resolvedPlatform]);

  const handleTogglePlay = async () => {
    const el = audioRef.current;
    if (!el || !objectUrlRef.current) {
      if (isPlayingWelcome) {
        stopBackgroundSoundDemo();
        setIsPlayingWelcome(false);
      } else {
        setIsPlayingWelcome(true);
        playBackgroundSoundDemo('ocean-waves', 24, () => {
          setIsPlayingWelcome(false);
          setHasPlayedCharonOnce(true);
        }).catch(() => {
          setIsPlayingWelcome(false);
          setHasPlayedCharonOnce(true);
        });
      }
      return;
    }

    if (!el.paused) {
      el.pause();
      setIsPlayingWelcome(false);
    } else {
      try {
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          await audioCtxRef.current.resume();
        }
        await el.play();
        setIsPlayingWelcome(true);
      } catch {
        setIsPlayingWelcome(false);
      }
    }
  };

  // Combined Ocean Surf Waves + Soundwaves Live Canvas on Step 7
  useEffect(() => {
    if (step !== 7) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || 260;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    const start = performance.now();

    const draw = (now: number) => {
      const elapsed = (now - start) / 1000;
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || 260;
      ctx.clearRect(0, 0, w, h);

      let energy = isPlayingRef.current ? 0.55 : isSynthesizingRef.current ? 0.34 : 0.16;
      const bins = freqBinsRef.current;
      if (analyserRef.current && bins && isPlayingRef.current) {
        analyserRef.current.getByteFrequencyData(bins);
        let sum = 0;
        for (let i = 0; i < bins.length; i++) sum += bins[i];
        const avg = sum / (bins.length * 255);
        energy = Math.max(0.2, Math.min(1.15, 0.25 + avg * 2.1));
      }

      // 1. Three Rolling Ocean Surf Wave Crests (low-frequency curling surf)
      const oceanLayers = [
        { amp: 20, freq: 0.0065, speed: 0.85, baseY: h * 0.62, alpha: 0.11, fill: 0.045 },
        { amp: 15, freq: 0.0105, speed: -1.15, baseY: h * 0.69, alpha: 0.18, fill: 0.06 },
        { amp: 11, freq: 0.0155, speed: 1.55, baseY: h * 0.76, alpha: 0.28, fill: 0.08 },
      ];

      oceanLayers.forEach((layer, idx) => {
        ctx.beginPath();
        const swell = 1 + Math.sin(elapsed * 0.7 + idx) * 0.22 + energy * 0.32;
        for (let x = 0; x <= w; x += 6) {
          const y =
            layer.baseY +
            Math.sin(x * layer.freq + elapsed * layer.speed) * layer.amp * swell +
            Math.cos(x * layer.freq * 1.9 - elapsed * layer.speed * 0.6) * (layer.amp * 0.38);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(255, 255, 255, ${layer.alpha})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, layer.baseY - 25, 0, h);
        grad.addColorStop(0, `rgba(255, 255, 255, ${layer.fill})`);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fill();
      });

      // 2. High-Detail Soundwave Filaments & Frequency Bars riding the Ocean Horizon
      const barCount = Math.min(72, Math.max(36, Math.floor(w / 14)));
      const horizonY = h * 0.48;
      for (let i = 0; i < barCount; i++) {
        const ratio = i / (barCount - 1);
        const x = ratio * w;
        const binVal =
          bins && analyserRef.current && isPlayingRef.current
            ? bins[Math.floor(ratio * (bins.length - 1))] / 255
            : 0;
        const harmonic =
          Math.abs(Math.sin(ratio * Math.PI * 5 - elapsed * 3.4)) * 0.55 +
          Math.abs(Math.cos(ratio * Math.PI * 9 + elapsed * 2.2)) * 0.3;
        const waveEnvelope = Math.sin(ratio * Math.PI);
        const surfLift = Math.sin(x * 0.008 + elapsed * 1.1) * 14;
        const height =
          (8 + (harmonic * 34 + binVal * 62) * energy) * waveEnvelope;

        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.22 + waveEnvelope * 0.58 * energy).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, horizonY + surfLift - height * 0.5);
        ctx.lineTo(x, horizonY + surfLift + height * 0.5);
        ctx.stroke();
      }

      // 3. Crisp Dual Acoustic Sine Ribbons
      for (let r = 0; r < 2; r++) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 4) {
          const normX = x / w;
          const env = Math.sin(normX * Math.PI);
          const y =
            horizonY +
            Math.sin(x * 0.008 + elapsed * 1.1) * 14 +
            Math.sin(x * (0.024 + r * 0.011) - elapsed * (3.2 + r * 1.4)) *
              (12 + energy * 24) *
              env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = r === 0 ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.28)';
        ctx.lineWidth = r === 0 ? 1.6 : 1;
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [step]);

  const finishOnboarding = async () => {
    cleanupWelcomeAudio();
    onComplete(
      {
        completed: true,
        userName: cleanName,
        referralSource: referralSource || 'Direct',
        referralDetail: referralSource === 'Other' ? otherDetail.trim() : undefined,
        preferredCategory: initialState.preferredCategory || 'YouTube',
      },
      {
        voice,
        secondaryVoice,
        language,
        deliveryStyle,
        emotion,
        backgroundSound,
        stability,
        speed,
        playerLayout,
      }
    );
  };

  const canContinueStep2 =
    Boolean(referralSource) && (referralSource !== 'Other' || otherDetail.trim().length > 0);

  const isWideViewport = typeof window !== 'undefined' && window.innerWidth >= 768;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to VocalWave"
      className="fixed inset-0 z-[60] h-dvh w-full flex flex-col justify-between bg-black text-white overflow-hidden px-4 sm:px-6"
    >
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={() => setIsPlayingWelcome(true)}
        onPause={() => setIsPlayingWelcome(false)}
        onEnded={() => {
          setIsPlayingWelcome(false);
          setHasPlayedCharonOnce(true);
          setStatusLabel('Charon · Slide below to explore');
        }}
        onError={() => {
          setIsPlayingWelcome(false);
          setWelcomeReady(true);
          setHasPlayedCharonOnce(true);
          setStatusLabel('Ocean Surf Waves ready · Slide below anytime');
        }}
      />

      {/* Minimal Top Brand Mark Only */}
      <div className="shrink-0 flex items-center justify-center pt-[max(1.5rem,env(safe-area-inset-top))] sm:pt-10">
        <div className="flex items-center gap-2.5">
          <VocalWaveLogo size="sm" active={isSynthesizing || isPlayingWelcome} />
          <span className="font-display text-sm font-medium tracking-[0.18em] uppercase text-white/90">
            VocalWave
          </span>
        </div>
      </div>

      {/* Center Minimalist Step Canvas */}
      <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center overflow-y-auto overscroll-contain py-4">
        {step === 1 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim().length >= 1) {
                window.scrollTo(0, 0);
                setStep(2);
              }
            }}
            className="vw-fade-slide-up w-full max-w-md flex flex-col items-center text-center gap-6 sm:gap-7"
          >
            <label
              htmlFor="vw-welcome-name"
              className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white"
            >
              What is your Name?
            </label>

            <input
              id="vw-welcome-name"
              type="text"
              autoFocus={isWideViewport}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => window.scrollTo(0, 0)}
              placeholder="Type your name..."
              className="w-full border-b border-white/25 bg-transparent pb-3 text-center font-display text-xl sm:text-2xl text-white placeholder:text-zinc-600 outline-none focus:border-white transition-colors"
            />

            <SplitActionButton
              type="submit"
              label="Next"
              icon={<ArrowRight className="size-4" />}
              disabled={name.trim().length === 0}
              className="!h-9 !text-xs"
            />
          </form>
        )}

        {step === 2 && (
          <div className="vw-fade-slide-up w-full max-w-lg flex flex-col items-center text-center gap-5 sm:gap-7">
            <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white">
              How did you hear us?
            </h1>

            <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
              {REFERRAL_OPTIONS.map((opt) => {
                const selected = referralSource === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setReferralSource(opt)}
                    className={`vw-btn-sheen rounded-full border px-3.5 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-medium transition-colors ${
                      selected
                        ? 'border-white bg-white text-black'
                        : 'border-white/20 bg-transparent text-zinc-300 hover:border-white/50 hover:text-white'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>

            {referralSource === 'Other' && (
              <input
                type="text"
                autoFocus={isWideViewport}
                value={otherDetail}
                onChange={(e) => setOtherDetail(e.target.value)}
                onBlur={() => window.scrollTo(0, 0)}
                placeholder="Tell us where you heard about VocalWave..."
                aria-label="Other referral source"
                className="w-full max-w-sm border-b border-white/25 bg-transparent pb-2.5 text-center font-display text-base text-white placeholder:text-zinc-400 outline-none focus:border-white transition-colors"
              />
            )}

            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-3 text-xs text-zinc-300 hover:text-white transition-colors"
              >
                Back
              </button>
              <SplitActionButton
                label="Next"
                icon={<ArrowRight className="size-4" />}
                disabled={!canContinueStep2}
                onClick={() => {
                  window.scrollTo(0, 0);
                  setStep(3);
                }}
                className="!text-xs"
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="vw-fade-slide-up w-full max-w-lg flex flex-col items-center text-center gap-6">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                Default voice
              </h1>
              <p className="text-xs sm:text-sm text-zinc-300">
                Change anytime in Studio Settings.
              </p>
            </div>

            <div className="w-full grid grid-cols-2 sm:grid-cols-3 gap-2">
              {VOICE_CATALOG.map((item) => {
                const selected = voice === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setVoice(item.id);
                      if (secondaryVoice === item.id) {
                        const fallback = VOICE_CATALOG.find((v) => v.id !== item.id)?.id || 'Puck';
                        setSecondaryVoice(fallback);
                      }
                    }}
                    className={`vw-btn-sheen min-h-[44px] rounded-xl border px-3 py-3 text-left transition-colors ${
                      selected
                        ? 'border-white bg-white text-black'
                        : 'border-white/15 bg-transparent text-zinc-200 hover:border-white/45 hover:text-white'
                    }`}
                  >
                    <div className="font-display text-sm font-medium">{item.name}</div>
                    <div
                      className={`mt-0.5 text-xs truncate ${
                        selected ? 'text-black/75' : 'text-zinc-300'
                      }`}
                    >
                      {item.tone}
                    </div>
                  </button>
                );
              })}
            </div>

            <label className="w-full max-w-xs flex items-center justify-between gap-4 border-b border-white/15 pb-2 text-xs text-zinc-300">
              <span>Podcast co-host</span>
              <select
                value={secondaryVoice}
                onChange={(e) => setSecondaryVoice(e.target.value as GeminiVoice)}
                aria-label="Default podcast co-host voice"
                className="min-h-[44px] bg-black text-white text-xs font-medium outline-none cursor-pointer text-right"
              >
                {VOICE_CATALOG.map((item) => (
                  <option key={item.id} value={item.id} className="bg-black text-white">
                    {item.name} ({item.accent})
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-3 text-xs text-zinc-300 hover:text-white transition-colors"
              >
                Back
              </button>
              <SplitActionButton
                label="Next"
                icon={<ArrowRight className="size-4" />}
                onClick={() => {
                  window.scrollTo(0, 0);
                  setStep(4);
                }}
                className="!text-xs"
              />
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="vw-fade-slide-up w-full max-w-xl flex flex-col items-center text-center gap-6">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                Default language
              </h1>
              <p className="text-xs sm:text-sm text-zinc-300">
                Pre-selected each time you open the generator.
              </p>
            </div>

            <div className="w-full grid grid-cols-2 sm:grid-cols-3 gap-2">
              {LANGUAGE_OPTIONS.map((opt) => {
                const selected = language === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setLanguage(opt.value)}
                    className={`vw-btn-sheen min-h-[44px] rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-white bg-white text-black'
                        : 'border-white/15 bg-transparent text-zinc-200 hover:border-white/45 hover:text-white'
                    }`}
                  >
                    <div className="text-xs sm:text-sm font-medium truncate">{opt.nativeName}</div>
                    <div
                      className={`text-xs truncate ${
                        selected ? 'text-black/75' : 'text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-3 text-xs text-zinc-300 hover:text-white transition-colors"
              >
                Back
              </button>
              <SplitActionButton
                label="Next"
                icon={<ArrowRight className="size-4" />}
                onClick={() => {
                  window.scrollTo(0, 0);
                  setStep(5);
                }}
                className="!text-xs"
              />
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="vw-fade-slide-up w-full max-w-lg flex flex-col items-center text-center gap-5 sm:gap-6">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                Default studio feel
              </h1>
              <p className="text-xs sm:text-sm text-zinc-300">
                Keep it light now — adjust per track anytime.
              </p>
            </div>

            <div className="w-full space-y-5 text-left">
              <div className="space-y-2 text-center">
                <div className="text-xs uppercase tracking-[0.14em] text-zinc-300">
                  Delivery style
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {DELIVERY_STYLE_OPTIONS.map((opt) => {
                    const selected = deliveryStyle === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDeliveryStyle(opt.value)}
                        className={`vw-btn-sheen min-h-[44px] rounded-full border px-4 py-2 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-white bg-white text-black'
                            : 'border-white/20 bg-transparent text-zinc-200 hover:border-white/50 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 text-center">
                <div className="text-xs uppercase tracking-[0.14em] text-zinc-300">
                  Emotion
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {EMOTION_OPTIONS.map((opt) => {
                    const selected = emotion === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setEmotion(opt.value)}
                        className={`vw-btn-sheen min-h-[44px] rounded-full border px-4 py-2 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-white bg-white text-black'
                            : 'border-white/20 bg-transparent text-zinc-200 hover:border-white/50 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="w-full flex items-center justify-between gap-4 border-b border-white/15 pb-2.5 text-xs text-zinc-300">
                <span>Background sound</span>
                <select
                  value={backgroundSound}
                  onChange={(e) => setBackgroundSound(e.target.value as BackgroundSound)}
                  aria-label="Default background sound"
                  className="min-h-[44px] bg-black text-white text-xs font-medium outline-none cursor-pointer text-right max-w-[60%]"
                >
                  {BACKGROUND_SOUND_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-black text-white">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <label className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300">Stability</span>
                    <span className="font-mono text-white">{stability}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={stability}
                    onChange={(e) => setStability(Number(e.target.value))}
                    className="w-full accent-white cursor-pointer"
                  />
                </label>

                <label className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300">Speed</span>
                    <span className="font-mono text-white">{speed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    value={speed}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                    className="w-full accent-white cursor-pointer"
                  />
                </label>
              </div>
            </div>

            <div className="flex items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => setStep(4)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-3 text-xs text-zinc-300 hover:text-white transition-colors"
              >
                Back
              </button>
              <SplitActionButton
                label="Next"
                icon={<ArrowRight className="size-4" />}
                onClick={() => {
                  window.scrollTo(0, 0);
                  setStep(6);
                }}
                className="!text-xs"
              />
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="vw-fade-slide-up w-full max-w-lg flex flex-col items-center text-center gap-6">
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                Player position
              </h1>
              <p className="text-xs sm:text-sm text-zinc-300">
                Both include live word-by-word captions.
              </p>
            </div>

            <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  {
                    id: 'center',
                    title: 'Bottom center',
                    desc: 'Full bar with live captions and scrubber',
                  },
                  {
                    id: 'corner',
                    title: 'Right corner',
                    desc: 'Minimal compact dock with live captions',
                  },
                ] as { id: PlayerLayout; title: string; desc: string }[]
              ).map((opt) => {
                const selected = playerLayout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPlayerLayout(opt.id)}
                    className={`vw-btn-sheen rounded-2xl border p-4 text-left transition-colors ${
                      selected
                        ? 'border-white bg-white text-black'
                        : 'border-white/15 bg-transparent text-zinc-300 hover:border-white/45 hover:text-white'
                    }`}
                  >
                    {/* Minimal viewport preview frame */}
                    <div
                      aria-hidden="true"
                      className={`relative mb-3 h-16 w-full rounded-lg border ${
                        selected ? 'border-black/20 bg-black/[0.06]' : 'border-white/15 bg-white/[0.03]'
                      }`}
                    >
                      {opt.id === 'center' ? (
                        <div
                          className={`absolute bottom-2 left-1/2 -translate-x-1/2 h-3.5 w-[78%] rounded-full ${
                            selected ? 'bg-black' : 'bg-white'
                          }`}
                        />
                      ) : (
                        <div
                          className={`absolute bottom-2 right-2 h-5 w-14 rounded-md ${
                            selected ? 'bg-black' : 'bg-white'
                          }`}
                        />
                      )}
                    </div>
                    <div className="font-display text-sm font-medium">{opt.title}</div>
                    <div
                      className={`mt-0.5 text-xs leading-snug ${
                        selected ? 'text-black/75' : 'text-zinc-300'
                      }`}
                    >
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setStep(5)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-3 text-xs text-zinc-300 hover:text-white transition-colors"
              >
                Back
              </button>
              <SplitActionButton
                label="Next"
                icon={<ArrowRight className="size-4" />}
                onClick={triggerWelcomeSynthesis}
                className="!text-xs"
              />
            </div>
          </div>
        )}

        {step === 7 && (
          <div className="vw-fade-slide-up relative w-full max-w-3xl flex flex-col items-center text-center gap-4 sm:gap-6">
            <div className="space-y-1.5 sm:space-y-2 max-w-xl px-1">
              <h1
                className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white leading-snug"
                style={{ textWrap: 'balance' }}
              >
                Hello {cleanName}, Welcome to VocalWave.
              </h1>
              <p className="text-xs sm:text-base text-zinc-300 leading-relaxed">
                We are glad you heard about us on{' '}
                <span className="text-white font-medium">{resolvedPlatform}</span> — you can create
                expressive studio sound by just typing or pasting the text.
              </p>
            </div>

            {/* Combined Real Ocean Surf Waves + Soundwaves Visualization Canvas */}
            <div className="relative w-full h-40 sm:h-60 overflow-hidden">
              <canvas
                ref={canvasRef}
                aria-label="Ocean surf and vocal soundwave visualization"
                className="h-full w-full block"
              />

              <div className="absolute bottom-2.5 sm:bottom-3 left-1/2 -translate-x-1/2 max-w-full flex items-center gap-2.5 px-2">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  disabled={isSynthesizing && !welcomeReady}
                  aria-label={
                    isSynthesizing && !welcomeReady
                      ? 'Synthesizing welcome audio'
                      : isPlayingWelcome
                        ? 'Pause welcome audio'
                        : 'Play welcome audio'
                  }
                  className="shrink-0 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-75"
                >
                  {isSynthesizing && !welcomeReady ? (
                    <LoadingWaveInline tone="dark" />
                  ) : isPlayingWelcome ? (
                    <Pause className="size-4 fill-current" />
                  ) : (
                    <Play className="size-4 fill-current ml-0.5" />
                  )}
                </button>
                <span className="inline-flex items-center gap-1.5 max-w-[calc(100vw-6.5rem)] text-xs font-mono text-zinc-200">
                  <Volume2 className="size-3.5 text-white/75 shrink-0" />
                  <span className="truncate">{statusLabel || 'Charon · Ocean Surf Waves'}</span>
                </span>
              </div>
            </div>

            {/* Interactive Slide-to-Explore Track (Always unlocked so users never get stuck) */}
            <div className="w-full max-w-sm px-2 pt-1 flex flex-col items-center gap-2">
              <div className="w-full touch-none">
                <GlassSlideToConfirm
                  size="lg"
                  threshold={0.75}
                  disabled={false}
                  fillClassName="bg-white text-black"
                  pendingLabel="Entering Studio"
                  successLabel="Welcome"
                  onConfirm={finishOnboarding}
                >
                  {hasPlayedCharonOnce || !isSynthesizing
                    ? 'Slide to explore VocalWave'
                    : 'Slide to enter VocalWave'}
                </GlassSlideToConfirm>
              </div>
              <button
                type="button"
                onClick={finishOnboarding}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 text-xs text-zinc-400 hover:text-white transition-colors"
              >
                Skip preview &amp; enter studio
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Subtle clean step indicator dots only */}
      <div
        className="shrink-0 flex items-center justify-center gap-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        aria-hidden="true"
      >
        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
          <span
            key={n}
            className={`h-1 rounded-full transition-all duration-300 ${
              step === n ? 'w-6 bg-white' : 'w-1.5 bg-white/20'
            }`}
          />
        ))}
      </div>
    </div>
  );
}
