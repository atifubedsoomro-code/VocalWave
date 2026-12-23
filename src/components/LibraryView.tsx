import { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  FileAudio,
  FolderOpen,
  HardDrive,
  Pause,
  Pencil,
  Play,
  Search,
  Subtitles,
  Trash2,
} from 'lucide-react';
import { CATEGORY_OPTIONS } from '../data/presets';
import { exportTrackAudio, exportTrackSrt, exportTrackVtt } from '../lib/exportUtils';
import { formatBytes, formatDuration } from '../lib/offlineDb';
import type { BriefingCategory, BriefingTrack, SavedOfflinePlaylist } from '../types/briefing';
import { toast } from './liquid-glass/glass-toast';

interface LibraryViewProps {
  tracks: BriefingTrack[];
  playlists: SavedOfflinePlaylist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  totalOfflineBytes: number;
  onSelectTrack: (trackId: string, autoPlay?: boolean) => void;
  onTogglePlay: () => void;
  onRenameTrack: (trackId: string, nextTitle: string) => void;
  onDeleteTrack: (trackId: string) => void;
  onClearAllTracks: () => void;
  onSaveMix: (name: string) => void;
  onLoadPlaylist: (playlist: SavedOfflinePlaylist) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onOpenVoiceovers: () => void;
  onOpenGenerator: () => void;
}

export function LibraryView({
  tracks,
  playlists,
  currentTrackId,
  isPlaying,
  totalOfflineBytes,
  onSelectTrack,
  onTogglePlay,
  onRenameTrack,
  onDeleteTrack,
  onClearAllTracks,
  onSaveMix,
  onLoadPlaylist,
  onDeletePlaylist,
  onOpenVoiceovers,
  onOpenGenerator,
}: LibraryViewProps) {
  const [activeTab, setActiveTab] = useState<'clips' | 'mixes'>('clips');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | BriefingCategory>('All');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mixName, setMixName] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((t) => {
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.scriptText.toLowerCase().includes(q) ||
        t.voice.toLowerCase().includes(q)
      );
    });
  }, [tracks, query, categoryFilter]);

  const startRename = (track: BriefingTrack) => {
    setEditingId(track.id);
    setEditingValue(track.title);
  };

  const commitRename = (trackId: string) => {
    const trimmed = editingValue.trim();
    if (trimmed) {
      onRenameTrack(trackId, trimmed);
    }
    setEditingId(null);
  };

  const handleCopyScript = async (track: BriefingTrack) => {
    try {
      await navigator.clipboard.writeText(track.scriptText);
      setCopiedId(track.id);
      setTimeout(() => setCopiedId((prev) => (prev === track.id ? null : prev)), 1800);
      toast.success('Script copied');
    } catch {
      toast.error('Clipboard access unavailable');
    }
  };

  const handleDownload = async (track: BriefingTrack, ext: 'mp3' | 'wav') => {
    if (track.usedBrowserFallback) {
      toast.error('Export unavailable in Browser Fallback mode');
      return;
    }
    const ok = await exportTrackAudio(track, ext);
    if (ok) {
      toast.success(`Exported ${ext.toUpperCase()}`, { description: track.title });
    } else {
      toast.error('Audio blob missing from local cache');
    }
  };

  const handleCreateMix = () => {
    if (tracks.length === 0) return;
    onSaveMix(mixName.trim() || `Studio Mix · ${new Date().toLocaleDateString()}`);
    setMixName('');
    setActiveTab('mixes');
  };

  return (
    <div className="flex w-full flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#27272a] pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
            Local Audio Library
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#a1a1aa]">
            {tracks.length} clip{tracks.length === 1 ? '' : 's'} · {playlists.length} saved mix
            {playlists.length === 1 ? '' : 'es'} ·{' '}
            <span className="font-mono text-zinc-300 tabular-nums">
              {formatBytes(totalOfflineBytes)}
            </span>{' '}
            cached locally
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-[#27272a] bg-[#121215] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('clips')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'clips' ? 'bg-white text-black' : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              Generated Clips ({tracks.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mixes')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'mixes' ? 'bg-white text-black' : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              Saved Mixes ({playlists.length})
            </button>
          </div>
        </div>
      </header>

      {activeTab === 'clips' && (
        <>
          {/* Search + Category + Save Mix Controls */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-col @[640px]:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-[#a1a1aa]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search clips by title, script, or voice..."
                  aria-label="Search audio library"
                  className="w-full rounded-xl border border-[#27272a] bg-[#121215] pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-white/40"
                />
              </div>

              {tracks.length > 0 && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={mixName}
                    onChange={(e) => setMixName(e.target.value)}
                    placeholder="New mix name..."
                    aria-label="New mix name"
                    className="w-40 @[640px]:w-48 rounded-xl border border-[#27272a] bg-[#121215] px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-white/40"
                  />
                  <button
                    type="button"
                    onClick={handleCreateMix}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#27272a] bg-[#121215] px-3.5 py-2.5 text-xs font-medium text-white hover:border-white/40 transition-colors whitespace-nowrap shrink-0"
                  >
                    <BookmarkPlus className="size-3.5" />
                    Save Mix
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('All')}
                  className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                    categoryFilter === 'All'
                      ? 'border-white bg-white text-black font-medium'
                      : 'border-[#27272a] bg-[#121215] text-[#a1a1aa] hover:text-white'
                  }`}
                >
                  All
                </button>
                {CATEGORY_OPTIONS.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setCategoryFilter(cat.value)}
                    className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                      categoryFilter === cat.value
                        ? 'border-white bg-white text-black font-medium'
                        : 'border-[#27272a] bg-[#121215] text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {tracks.length > 0 && (
                <div className="flex items-center gap-2">
                  {confirmClear ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onClearAllTracks();
                          setConfirmClear(false);
                        }}
                        className="rounded-md bg-red-500/20 border border-red-500/40 px-2.5 py-1 text-xs font-medium text-red-300 hover:bg-red-500/30 transition-colors"
                      >
                        Confirm Clear All
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="rounded-md border border-[#27272a] px-2.5 py-1 text-xs text-[#a1a1aa] hover:text-white"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="text-xs text-[#a1a1aa] hover:text-white transition-colors"
                    >
                      Clear Library
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {filteredTracks.length === 0 ? (
            <div className="vw-glass rounded-2xl border-dashed p-12 text-center flex flex-col items-center gap-3">
              <HardDrive className="size-8 text-zinc-600" />
              <p className="text-sm font-medium text-white">
                {tracks.length === 0
                  ? 'Your local library is empty'
                  : 'No clips match your current filter'}
              </p>
              <p className="max-w-md text-xs text-[#a1a1aa]">
                Generate studio narration in the Voice Generator and save clips directly to your
                browser cache for instant playback and MP3, WAV, SRT, or VTT export.
              </p>
              <button
                type="button"
                onClick={onOpenGenerator}
                className="mt-1 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors"
              >
                Open Voice Generator
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 @[1020px]:grid-cols-2 gap-3.5">
              {filteredTracks.map((track) => {
                const isCurrent = track.id === currentTrackId;
                const isTrackPlaying = isCurrent && isPlaying;
                const isEditing = editingId === track.id;

                return (
                  <article
                    key={track.id}
                    className={`vw-glass rounded-2xl p-4 transition-colors ${
                      isCurrent ? 'border-white/45' : 'hover:border-white/30'
                    }`}
                  >
                    <div className="flex flex-col @[780px]:flex-row @[780px]:items-center justify-between gap-4">
                      {/* Left: Play + Title + Metadata */}
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (isCurrent) {
                              onTogglePlay();
                            } else {
                              onSelectTrack(track.id, true);
                            }
                          }}
                          aria-label={isTrackPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                          className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 transition-colors"
                        >
                          {isTrackPlaying ? (
                            <Pause className="size-4 fill-current" />
                          ) : (
                            <Play className="size-4 fill-current ml-0.5" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editingValue}
                              autoFocus
                              onChange={(e) => setEditingValue(e.target.value)}
                              onBlur={() => commitRename(track.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitRename(track.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              aria-label="Rename track title"
                              className="w-full max-w-md rounded-md border border-white/30 bg-[#09090b] px-2.5 py-1 text-sm font-medium text-white outline-none"
                            />
                          ) : (
                            <div className="flex items-center gap-2 min-w-0">
                              <h2 className="truncate text-sm sm:text-base font-semibold text-white">
                                {track.title}
                              </h2>
                              <button
                                type="button"
                                onClick={() => startRename(track)}
                                title="Rename clip"
                                aria-label={`Rename ${track.title}`}
                                className="text-zinc-500 hover:text-white transition-colors shrink-0"
                              >
                                <Pencil className="size-3.5" />
                              </button>
                            </div>
                          )}

                          <p className="mt-1 text-xs text-[#a1a1aa] tabular-nums">
                            {track.voice} · {track.category} ·{' '}
                            <span className="font-mono">{formatDuration(track.durationSec)}</span>
                            {track.byteLength > 0 ? ` · ${formatBytes(track.byteLength)}` : ''}
                            {track.usedBrowserFallback
                              ? ' · Browser Fallback (Export unavailable)'
                              : track.providerUsed
                                ? ` · ${track.providerUsed}`
                                : ''}
                          </p>

                          <p className="mt-2 line-clamp-2 text-xs text-zinc-400 leading-relaxed">
                            {track.scriptText}
                          </p>
                        </div>
                      </div>

                      {/* Right: Compact Export & Manage Actions */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!track.usedBrowserFallback && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDownload(track, 'mp3')}
                              title="Download MP3"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:border-white/40 hover:text-white transition-colors"
                            >
                              <FileAudio className="size-3.5" />
                              MP3
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownload(track, 'wav')}
                              title="Download WAV"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:border-white/40 hover:text-white transition-colors"
                            >
                              <FileAudio className="size-3.5" />
                              WAV
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            exportTrackSrt(track);
                            toast.success('Exported SRT captions');
                          }}
                          title="Export SRT subtitles"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:border-white/40 hover:text-white transition-colors"
                        >
                          <Subtitles className="size-3.5" />
                          SRT
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            exportTrackVtt(track);
                            toast.success('Exported VTT captions');
                          }}
                          title="Export WebVTT captions"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:border-white/40 hover:text-white transition-colors"
                        >
                          <Subtitles className="size-3.5" />
                          VTT
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyScript(track)}
                          title="Copy script"
                          aria-label="Copy script"
                          className="inline-flex items-center justify-center rounded-lg border border-[#27272a] bg-[#09090b] p-1.5 text-zinc-300 hover:border-white/40 hover:text-white transition-colors"
                        >
                          {copiedId === track.id ? (
                            <Check className="size-3.5" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTrack(track.id)}
                          title="Delete clip"
                          aria-label={`Delete ${track.title}`}
                          className="inline-flex items-center justify-center rounded-lg border border-[#27272a] bg-[#09090b] p-1.5 text-zinc-400 hover:border-red-500/40 hover:text-red-300 transition-colors"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {activeTab === 'mixes' && (
        <>
          {playlists.length === 0 ? (
            <div className="vw-glass rounded-2xl border-dashed p-12 text-center flex flex-col items-center gap-3">
              <FolderOpen className="size-8 text-zinc-600" />
              <p className="text-sm font-medium text-white">No saved mixes yet</p>
              <p className="max-w-md text-xs text-[#a1a1aa]">
                Bundle your active clips into a named offline mix from the Generated Clips tab, or
                sync any clip straight into Video Voiceovers.
              </p>
              <button
                type="button"
                onClick={onOpenVoiceovers}
                className="vw-glass-subtle mt-1 rounded-lg px-4 py-2 text-xs font-medium text-white hover:border-white/40 transition-colors"
              >
                Open Video Voiceovers
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 @[680px]:grid-cols-2 @[1120px]:grid-cols-3 gap-4">
              {playlists.map((pl) => (
                <article
                  key={pl.id}
                  className="vw-glass flex flex-col justify-between gap-4 rounded-2xl p-5"
                >
                  <div>
                    <h2 className="text-base font-semibold text-white">{pl.name}</h2>
                    <p className="mt-1 text-xs text-[#a1a1aa] tabular-nums">
                      {pl.tracks.length} track{pl.tracks.length === 1 ? '' : 's'} ·{' '}
                      <span className="font-mono">{formatDuration(pl.totalDurationSec)}</span> ·{' '}
                      {formatBytes(pl.totalBytes)}
                    </p>
                    <p className="mt-2 text-xs text-zinc-500">
                      Saved {new Date(pl.updatedAt).toLocaleDateString()}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#27272a]">
                    <button
                      type="button"
                      onClick={() => onLoadPlaylist(pl)}
                      className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors"
                    >
                      Load into Clips
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePlaylist(pl.id)}
                      aria-label={`Delete mix ${pl.name}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#27272a] px-3 py-1.5 text-xs text-zinc-400 hover:border-red-500/40 hover:text-red-300 transition-colors"
                    >
                      <Trash2 className="size-3.5" />
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
