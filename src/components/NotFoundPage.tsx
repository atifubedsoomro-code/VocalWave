import { ArrowLeft, Sparkles } from 'lucide-react';
import { LoadingWave } from './LoadingWave';

interface NotFoundPageProps {
  path: string;
  onGoHome: () => void;
  onOpenStudio: () => void;
}

export function NotFoundPage({ path, onGoHome, onOpenStudio }: NotFoundPageProps) {
  const safePath = path || '/';

  return (
    <section
      aria-labelledby="vw-404-title"
      className="vw-fade-slide-up mx-auto flex min-h-[62vh] w-full max-w-2xl flex-col items-center justify-center text-center px-2"
    >
      <div className="w-full max-w-sm mb-4">
        <LoadingWave size="md" subtle />
      </div>

      <p className="font-mono text-xs uppercase tracking-[0.22em] text-zinc-300">
        Error 404
      </p>

      <h1
        id="vw-404-title"
        className="mt-2 font-display text-5xl sm:text-7xl font-semibold tracking-tight text-white"
      >
        Signal not found.
      </h1>

      <p className="mt-4 max-w-md text-sm sm:text-base text-zinc-300 leading-relaxed">
        No VocalWave page exists at{' '}
        <span className="font-mono text-xs text-white break-all">{safePath}</span>. Check the
        address or jump back into the studio.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onGoHome}
          className="vw-btn-sheen inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          Return Home
        </button>

        <button
          type="button"
          onClick={onOpenStudio}
          className="vw-btn-sheen inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-5 py-2.5 text-xs font-medium text-white hover:border-white/40 transition-colors"
        >
          <Sparkles className="size-3.5" />
          Open Voice Generator
        </button>
      </div>
    </section>
  );
}
