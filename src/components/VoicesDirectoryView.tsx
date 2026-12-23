import { useMemo, useState } from 'react';
import { ArrowRight, Pause, Play, Search } from 'lucide-react';
import { VOICE_CATALOG } from '../data/presets';
import type { GeminiVoice } from '../types/briefing';

interface VoicesDirectoryViewProps {
  playingDemoVoiceId: string | null;
  onPlayDemoVoice: (voiceId: GeminiVoice, demoUrl: string) => void;
  onUseVoiceInStudio: (voiceId: GeminiVoice) => void;
}

export function VoicesDirectoryView({
  playingDemoVoiceId,
  onPlayDemoVoice,
  onUseVoiceInStudio,
}: VoicesDirectoryViewProps) {
  const [genderFilter, setGenderFilter] = useState<'All' | 'Female' | 'Male'>('All');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return VOICE_CATALOG.filter((v) => {
      if (genderFilter !== 'All' && v.gender !== genderFilter) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.accent.toLowerCase().includes(q) ||
        v.tone.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q)
      );
    });
  }, [genderFilter, query]);

  return (
    <div className="flex w-full flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#27272a] pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
            Studio Voice Directory
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#a1a1aa]">
            Pre-cached instant audio samples across genders, ages, and accents. Click Play with
            zero wait.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[#27272a] bg-[#121215] p-1">
          {(['All', 'Female', 'Male'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGenderFilter(g)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                genderFilter === g ? 'bg-white text-black' : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </header>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-[#a1a1aa]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search voices by accent, tone, or description..."
          aria-label="Search voices"
          className="w-full rounded-xl border border-[#27272a] bg-[#121215] pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-white/40"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#27272a] p-10 text-center text-sm text-[#a1a1aa]">
          No voices match that filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 @[680px]:grid-cols-2 @[1020px]:grid-cols-3 @[1400px]:grid-cols-4 gap-4">
          {filtered.map((voice) => {
            const isPlaying = playingDemoVoiceId === voice.id;
            return (
              <div
                key={voice.id}
                className="vw-glass flex flex-col justify-between gap-4 rounded-2xl p-5 transition-all duration-200 hover:border-white/35 hover:-translate-y-0.5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-semibold text-white">{voice.name}</h2>
                    <p className="text-xs text-[#a1a1aa]">
                      {voice.gender} · {voice.age} · {voice.accent} · {voice.tone}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onPlayDemoVoice(voice.id, voice.demoUrl)}
                    aria-label={isPlaying ? `Pause ${voice.name}` : `Play ${voice.name} sample`}
                    className={`flex size-10 shrink-0 items-center justify-center rounded-full transition-colors ${
                      isPlaying
                        ? 'bg-white text-black'
                        : 'border border-[#27272a] bg-[#09090b] text-white hover:bg-white hover:text-black'
                    }`}
                  >
                    {isPlaying ? (
                      <Pause className="size-4 fill-current" />
                    ) : (
                      <Play className="size-4 fill-current ml-0.5" />
                    )}
                  </button>
                </div>

                <p className="text-xs sm:text-sm leading-relaxed text-zinc-300">
                  {voice.description}
                </p>

                <div className="flex items-center justify-between gap-3 border-t border-[#27272a] pt-3">
                  <span className="truncate text-xs italic text-[#a1a1aa]">
                    “{voice.sampleLine}”
                  </span>
                  <button
                    type="button"
                    onClick={() => onUseVoiceInStudio(voice.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    Use Voice
                    <ArrowRight className="size-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
