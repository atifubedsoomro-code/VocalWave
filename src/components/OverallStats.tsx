import { AudioLines, Users } from 'lucide-react';
import type { GlobalVocalWaveStats } from '../services/globalStats';
import { LoadingWaveInline } from './LoadingWave';

interface OverallStatsProps {
  stats?: GlobalVocalWaveStats;
}

function renderStatValue(stats: GlobalVocalWaveStats | undefined, field: 'totalUsers' | 'totalVoices') {
  if (!stats || stats.loading) {
    return <LoadingWaveInline tone="light" />;
  }
  if (stats.error) {
    return '—';
  }
  return stats[field].toLocaleString();
}

/**
 * Big statement showcase card for Home Slide 01 displaying real-time global VocalWave counters.
 */
export function OverallStatsCard({ stats }: OverallStatsProps) {
  return (
    <section
      aria-label="Overall VocalWave Stats"
      className="relative mt-4 overflow-hidden rounded-2xl border border-white/25 bg-gradient-to-br from-[#16161b] via-[#0c0c10] to-[#050507] shadow-[0_18px_50px_rgba(0,0,0,0.65)]"
    >
      {/* Subtle monochrome top sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/55 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-12 size-44 rounded-full bg-white/[0.06] blur-3xl"
      />

      {/* Card Header */}
      <div className="relative flex items-center justify-between gap-3 border-b border-white/12 px-5 py-3">
        <div className="inline-flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="size-2 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.85)] animate-pulse"
          />
          <h2 className="font-display text-sm sm:text-base font-semibold tracking-tight text-white">
            Overall Stats:
          </h2>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400">
          Global · Real-Time
        </span>
      </div>

      {/* Giant Split Stat Columns */}
      <div className="relative grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-white/12">
        <div className="flex flex-col justify-between gap-3 px-5 py-5 sm:px-6 sm:py-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-400">
              Users Joined
            </span>
            <span className="flex size-8 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white">
              <Users className="size-4" />
            </span>
          </div>
          <div>
            <p className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-white tabular-nums leading-none">
              {renderStatValue(stats, 'totalUsers')}
            </p>
            <p className="mt-2 text-xs text-zinc-400">
              Unique creators connected worldwide
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 px-5 py-5 sm:px-6 sm:py-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-400">
              Voices Generated
            </span>
            <span className="flex size-8 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white">
              <AudioLines className="size-4" />
            </span>
          </div>
          <div>
            <p className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-white tabular-nums leading-none">
              {renderStatValue(stats, 'totalVoices')}
            </p>
            <p className="mt-2 text-xs text-zinc-400">
              Studio AI voiceovers rendered to date
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Compact minor Overall Stats strip displayed cleanly across all studio windows and tabs.
 */
export function OverallStatsMini({ stats }: OverallStatsProps) {
  return (
    <div
      aria-label="Overall VocalWave Stats"
      className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl border border-white/12 bg-[#0d0d11]/90 px-4 py-2 text-xs"
    >
      <div className="inline-flex items-center gap-2 shrink-0">
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-white animate-pulse"
        />
        <span className="font-display font-semibold tracking-tight text-white">
          Overall Stats:
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="inline-flex items-center gap-1.5">
          <Users className="size-3.5 text-zinc-400 shrink-0" />
          <span className="font-mono font-semibold text-white tabular-nums">
            {renderStatValue(stats, 'totalUsers')}
          </span>
          <span className="text-[11px] text-[#a1a1aa]">Users Joined</span>
        </div>

        <span aria-hidden="true" className="hidden sm:inline text-white/20">
          |
        </span>

        <div className="inline-flex items-center gap-1.5">
          <AudioLines className="size-3.5 text-zinc-400 shrink-0" />
          <span className="font-mono font-semibold text-white tabular-nums">
            {renderStatValue(stats, 'totalVoices')}
          </span>
          <span className="text-[11px] text-[#a1a1aa]">Voices Generated</span>
        </div>
      </div>
    </div>
  );
}
