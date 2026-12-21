import { useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Headphones,
  Layers,
  Mic,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import { CadenceAcousticScene } from '../three/CadenceAcousticScene';
import { GlassButton } from './liquid-glass/glass-button';

interface Home3DLandingProps {
  trackCount: number;
  offlineCount: number;
  onEnterStudio: () => void;
  onOpenPlaylist: () => void;
  onOpenPrivacy: () => void;
}

export function Home3DLanding({
  trackCount,
  offlineCount,
  onEnterStudio,
  onOpenPlaylist,
  onOpenPrivacy,
}: Home3DLandingProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new CadenceAcousticScene({ container });
    return () => {
      scene.dispose();
    };
  }, []);

  return (
    <div className="relative w-full min-h-[340vh] bg-black text-zinc-100">
      {/* Fixed Interactive Three.js WebGL Canvas */}
      <div
        ref={mountRef}
        aria-label="Interactive 3D VocalWave Acoustic Sculpture"
        className="fixed inset-0 top-14 z-0 cursor-grab active:cursor-grabbing"
      />

      {/* Scroll-Driven Marketing Story Chapters (Zero CSS backdrop-blur over WebGL) */}
      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 pointer-events-none">
        {/* Chapter 1: Hero Proposition */}
        <section className="min-h-[88vh] flex flex-col justify-center py-12">
          <div className="pointer-events-auto max-w-xl rounded-2xl border border-white/14 bg-black/82 p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.9)]">
            <div className="flex items-center gap-3 mb-5">
              <img
                src="/vocalwave-logo.png"
                alt="VocalWave logo"
                className="size-10 object-contain shrink-0"
              />
              <span className="font-mono text-xs uppercase tracking-[0.2em] text-zinc-400">
                VocalWave Audio Studio
              </span>
            </div>

            <h1
              className="font-display text-4xl sm:text-5xl font-semibold tracking-tight text-white leading-[1.08]"
              style={{ textWrap: 'balance' }}
            >
              Read less. Hear what matters.
            </h1>

            <p className="mt-4 text-sm sm:text-base leading-relaxed text-zinc-300">
              Turn long-form articles, research papers, and daily engineering notes into crisp studio narration or two-host dialogue — ready offline on any device.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <GlassButton
                size="lg"
                material="tinted"
                className="bg-white text-black font-semibold"
                icon={<ArrowRight />}
                iconPosition="end"
                onClick={onEnterStudio}
              >
                Open Audio Studio
              </GlassButton>

              <GlassButton
                size="lg"
                material="tinted"
                className="bg-zinc-900 text-zinc-200 border border-white/15"
                onClick={onOpenPlaylist}
              >
                View Playlist
              </GlassButton>
            </div>

            <div className="mt-6 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
              <span>
                12 languages · 5 studio voices · {trackCount} queued · {offlineCount} offline mixes
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-zinc-300">
                Scroll <ArrowDown className="size-3.5" />
              </span>
            </div>
          </div>
        </section>

        {/* Chapter 2: Step-by-Step Workflow */}
        <section className="min-h-[85vh] flex items-center justify-end py-16">
          <div className="pointer-events-auto max-w-lg rounded-2xl border border-white/14 bg-black/82 p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.9)]">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-zinc-400">
              02 · Acoustic Pipeline
            </p>
            <h2
              className="mt-2 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              From raw text to studio 24kHz audio in four guided steps.
            </h2>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-white/10 pt-5">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Layers className="size-4 text-zinc-300" />
                  <span>01 · Smart Distill</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Condense dense articles into 1, 2, or 4-minute commute briefings — or read verbatim.
                </p>
              </div>

              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Mic className="size-4 text-zinc-300" />
                  <span>02 · Studio Voices</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Solo narration or natural two-host dialogue across five studio voice profiles.
                </p>
              </div>

              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Radio className="size-4 text-zinc-300" />
                  <span>03 · Drag & Queue</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Reorder tracks by drag-and-drop and listen smoothly from 0.75× to 2.5× speed.
                </p>
              </div>

              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Headphones className="size-4 text-zinc-300" />
                  <span>04 · Offline & Sync</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Audio caches locally in your browser while playlists and preferences sync via Firebase.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Chapter 3: Multilingual Narration & Exports */}
        <section className="min-h-[85vh] flex items-center justify-start py-16">
          <div className="pointer-events-auto max-w-xl rounded-2xl border border-white/14 bg-black/82 p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.9)]">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-zinc-400">
              03 · Global Narration
            </p>
            <h2
              className="mt-2 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Translate and narrate across 12 languages effortlessly.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-zinc-300">
              Paste source notes in any language and generate spoken audio in English, Spanish, French, German, Japanese, Korean, Portuguese, Italian, Hindi, Arabic, or Turkish — complete with downloadable WAV audio, SRT captions, and Markdown transcripts.
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <GlassButton
                size="md"
                material="tinted"
                className="bg-white text-black"
                onClick={onOpenPlaylist}
              >
                Open Playlist Queue
              </GlassButton>
              <GlassButton
                size="md"
                material="tinted"
                className="bg-zinc-900 text-zinc-200 border border-white/15"
                onClick={onEnterStudio}
              >
                Start Creating
              </GlassButton>
            </div>
          </div>
        </section>

        {/* Chapter 4: Final Launch CTA */}
        <section className="min-h-[82vh] flex items-center justify-center py-16">
          <div className="pointer-events-auto w-full max-w-2xl rounded-2xl border border-white/14 bg-black/85 p-6 sm:p-10 text-center shadow-[0_24px_80px_rgba(0,0,0,0.95)]">
            <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-2xl border border-white/12 bg-zinc-950 p-2.5">
              <img
                src="/vocalwave-logo.png"
                alt="VocalWave brand mark"
                className="size-full object-contain"
              />
            </div>

            <p className="font-mono text-xs uppercase tracking-[0.18em] text-zinc-400">
              04 · Built For Your Commute
            </p>
            <h2
              className="mt-2 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Start building your commute mix.
            </h2>
            <p className="mt-3 mx-auto max-w-lg text-sm leading-relaxed text-zinc-300">
              Create your first briefing step by step, arrange your playlist, save mixes offline, and export WAV, SRT, or Markdown digests anytime.
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <GlassButton
                size="lg"
                material="tinted"
                className="bg-white text-black font-semibold"
                icon={<ArrowRight />}
                iconPosition="end"
                onClick={onEnterStudio}
              >
                Launch VocalWave Studio
              </GlassButton>
            </div>

            <div className="mt-8 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-500">
              <span>VocalWave · Liquid Glass Audio Studio</span>
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPrivacy();
                }}
                className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-white transition-colors"
              >
                <ShieldCheck className="size-3.5" />
                <span>Privacy & Storage</span>
              </a>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
