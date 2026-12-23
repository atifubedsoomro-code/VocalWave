import { AudioLines, Users } from 'lucide-react';
import type { GlobalVocalWaveStats } from '../services/globalStats';
import { LoadingWaveInline } from './LoadingWave';

interface OverallStatsProps {
  stats?: GlobalVocalWaveStats;
}

function renderStatValue(stats: GlobalVocalWaveStats, field: 'totalUsers' | 'totalVoices') {
  if (stats.loading) {
    return <LoadingWaveInline tone="light" />;
  }
  return stats[field].toLocaleString();
}

/**
 * Big statement showcase card displayed on the Home page only.
 * Hidden completely if stats fail to load instead of showing 0.
 */
export function OverallStatsCard({ stats }: OverallStatsProps) {
  if (!stats || stats.error) {
    return null;
  }

  return (
    <section
      aria-label="Overall VocalWave Stats"
      className="relative mt-6 overflow-hidden rounded-2xl border border-white/25 bg-gradient-to-br from-[#16161b] via-[#0c0c10] to-[#050507] shadow-[0_18px_50px_rgba(0,0,0,0.65)]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/55 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-12 size-44 rounded-full bg-white/[0.06] blur-3xl"
      />

      <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-white/15 px-5 py-3">
        <div className="inline-flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="size-2 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.85)] animate-pulse"
          />
          <h2 className="font-display text-sm sm:text-base font-semibold tracking-tight text-white">
            Overall Stats:
          </h2>
        </div>
        <span className="font-mono text-xs uppercase tracking-[0.12em] text-zinc-300">
          Live Totals
        </span>
      </div>

      <div className="relative grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-white/15">
        <div className="flex flex-col justify-between gap-3 px-5 py-5 sm:px-6 sm:py-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-300">
              Users Joined
            </span>
            <span className="flex size-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-white">
              <Users className="size-4" />
            </span>
          </div>
          <div>
            <p className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-white tabular-nums leading-none">
              {renderStatValue(stats, 'totalUsers')}
            </p>
            <p className="mt-2 text-xs text-zinc-300">
              Creators using VocalWave worldwide
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 px-5 py-5 sm:px-6 sm:py-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-300">
              Voices Generated
            </span>
            <span className="flex size-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.08] text-white">
              <AudioLines className="size-4" />
            </span>
          </div>
          <div>
            <p className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-white tabular-nums leading-none">
              {renderStatValue(stats, 'totalVoices')}
            </p>
            <p className="mt-2 text-xs text-zinc-300">
              Voiceovers created to date
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
