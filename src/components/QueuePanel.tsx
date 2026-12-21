import { useMemo, useState, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileAudio,
  FileText,
  FolderOpen,
  GripVertical,
  HardDriveDownload,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Subtitles,
  Trash2,
} from 'lucide-react';
import { CATEGORY_OPTIONS } from '../data/presets';
import {
  exportTrackMarkdown,
  exportTrackSrt,
  exportTrackTxt,
} from '../lib/exportUtils';
import { formatBytes, formatDuration } from '../lib/offlineDb';
import type {
  BriefingCategory,
  BriefingTrack,
  SavedOfflinePlaylist,
} from '../types/briefing';
import { GlassButton } from './liquid-glass/glass-button';
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuSeparator,
  GlassDropdownMenuTrigger,
} from './liquid-glass/glass-dropdown-menu';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { toast } from './liquid-glass/glass-toast';

interface QueuePanelProps {
  viewMode: 'playlist' | 'offline';
  queue: BriefingTrack[];
  currentTrackId: string | null;
  isPlaying: boolean;
  speed: number;
  savedPlaylists: SavedOfflinePlaylist[];
  totalOfflineBytes: number;
  onCreateTrack: () => void;
  onSelectTrack: (trackId: string) => void;
  onTogglePlay: () => void;
  onReorderQueue: (fromIndex: number, toIndex: number) => void;
  onDeleteTrack: (trackId: string) => void;
  onDownloadTrack: (track: BriefingTrack) => void;
  onOpenTranscript: (track: BriefingTrack) => void;
  onOpenSaveOfflineDialog: () => void;
  onOpenClearQueueDialog: () => void;
  onLoadOfflinePlaylist: (playlist: SavedOfflinePlaylist) => void;
  onDeleteOfflinePlaylist: (playlistId: string) => void;
}

export function QueuePanel({
  viewMode,
  queue,
  currentTrackId,
  isPlaying,
  speed,
  savedPlaylists,
  totalOfflineBytes,
  onCreateTrack,
  onSelectTrack,
  onTogglePlay,
  onReorderQueue,
  onDeleteTrack,
  onDownloadTrack,
  onOpenTranscript,
  onOpenSaveOfflineDialog,
  onOpenClearQueueDialog,
  onLoadOfflinePlaylist,
  onDeleteOfflinePlaylist,
}: QueuePanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | BriefingCategory>('All');
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: queue.length };
    for (const opt of CATEGORY_OPTIONS) {
      counts[opt.value] = 0;
    }
    for (const track of queue) {
      const cat = track.category || 'Notes';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [queue]);

  const categoryTabs = useMemo(
    () => [
      { value: 'All', label: `All (${categoryCounts.All ?? 0})` },
      ...CATEGORY_OPTIONS.map((opt) => ({
        value: opt.value,
        label: `${opt.label} (${categoryCounts[opt.value] ?? 0})`,
      })),
    ],
    [categoryCounts]
  );

  const filteredQueue = useMemo(() => {
    return queue.filter((t) => {
      const matchesCat = categoryFilter === 'All' || (t.category || 'Notes') === categoryFilter;
      if (!matchesCat) return false;
      if (!normalizedQuery) return true;
      return (
        t.title.toLowerCase().includes(normalizedQuery) ||
        t.summary.toLowerCase().includes(normalizedQuery) ||
        t.voice.toLowerCase().includes(normalizedQuery) ||
        (t.category || '').toLowerCase().includes(normalizedQuery)
      );
    });
  }, [queue, normalizedQuery, categoryFilter]);

  const filteredPlaylists = useMemo(() => {
    if (!normalizedQuery) return savedPlaylists;
    return savedPlaylists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(normalizedQuery) ||
        pl.tracks.some(
          (t) =>
            t.title.toLowerCase().includes(normalizedQuery) ||
            (t.category || '').toLowerCase().includes(normalizedQuery)
        )
    );
  }, [savedPlaylists, normalizedQuery]);

  const totalQueueDurationSec = useMemo(
    () => queue.reduce((acc, t) => acc + (t.durationSec || 0), 0),
    [queue]
  );

  const adjustedDurationSec = speed > 0 ? totalQueueDurationSec / speed : totalQueueDurationSec;
  const isDragEnabled = normalizedQuery.length === 0 && categoryFilter === 'All';

  const handleDragStart = (e: DragEvent<HTMLDivElement>, index: number) => {
    if (!isDragEnabled) return;
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>, index: number) => {
    if (!isDragEnabled || draggedIndex === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropTargetIndex !== index) {
      setDropTargetIndex(index);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>, targetIndex: number) => {
    e.preventDefault();
    if (!isDragEnabled) return;
    const rawFrom = e.dataTransfer.getData('text/plain');
    const fromIndex = draggedIndex !== null ? draggedIndex : Number(rawFrom);
    if (
      Number.isInteger(fromIndex) &&
      fromIndex !== targetIndex &&
      fromIndex >= 0 &&
      fromIndex < queue.length
    ) {
      onReorderQueue(fromIndex, targetIndex);
    }
    setDraggedIndex(null);
    setDropTargetIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDropTargetIndex(null);
  };

  if (viewMode === 'offline') {
    return (
      <section
        id="offline-library-section"
        aria-label="Offline saved mixes"
        className="flex flex-col gap-4 rounded-2xl border border-white/14 cadence-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl border border-white/15 bg-zinc-900 text-white">
              <FolderOpen className="size-5" />
            </div>
            <div>
              <h1 className="font-display text-lg sm:text-xl font-semibold text-white">
                Offline Saved Mixes
              </h1>
              <p className="text-xs text-zinc-400">
                {savedPlaylists.length} {savedPlaylists.length === 1 ? 'mix' : 'mixes'} cached in
                browser · {formatBytes(totalOfflineBytes)} ready without internet
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-zinc-900 text-zinc-100 border border-white/15"
              icon={<Plus />}
              iconPosition="start"
              onClick={onCreateTrack}
            >
              Create Audio
            </GlassButton>
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white text-black"
              disabled={queue.length === 0}
              icon={<HardDriveDownload />}
              iconPosition="start"
              onClick={onOpenSaveOfflineDialog}
            >
              Save Current Playlist ({queue.length})
            </GlassButton>
          </div>
        </div>

        <GlassInput
          size="md"
          material="tinted"
          className="w-full bg-zinc-900 text-white border border-white/15"
          value={searchQuery}
          onValueChange={setSearchQuery}
          placeholder="Search saved offline mixes by title or category..."
          clearLabel="Clear search"
        />

        {filteredPlaylists.length === 0 ? (
          <div className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 px-5 py-10 text-center">
            <p className="font-display text-base font-semibold text-zinc-200">
              {savedPlaylists.length === 0
                ? 'No offline mixes saved yet'
                : 'No mixes match your search'}
            </p>
            <p className="mt-1.5 max-w-md text-xs text-zinc-400">
              Build a playlist in Create, then press Save Offline to store WAV audio locally for
              flights, commutes, or offline playback.
            </p>
            <div className="mt-4">
              <GlassButton
                size="md"
                material="tinted"
                className="bg-white text-black"
                icon={<Plus />}
                iconPosition="start"
                onClick={onCreateTrack}
              >
                Go to Create Studio
              </GlassButton>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredPlaylists.map((playlist) => {
              const uniqueCategories = Array.from(
                new Set(playlist.tracks.map((t) => t.category || 'Notes'))
              );
              return (
                <div
                  key={playlist.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.1] bg-black/75 p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate font-display text-sm sm:text-base font-semibold text-white">
                          {playlist.name}
                        </h2>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 font-mono text-[11px] text-zinc-400">
                          <span className="tabular-nums">
                            {playlist.tracks.length}{' '}
                            {playlist.tracks.length === 1 ? 'track' : 'tracks'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatDuration(playlist.totalDurationSec)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatBytes(playlist.totalBytes)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{new Date(playlist.updatedAt).toLocaleDateString()}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <GlassButton
                          size="sm"
                          material="tinted"
                          className="bg-white text-black"
                          onClick={() => onLoadOfflinePlaylist(playlist)}
                        >
                          Play Mix
                        </GlassButton>
                        <GlassButton
                          size="sm"
                          material="tinted"
                          className="w-8 !px-0 bg-zinc-900 text-white border border-white/15"
                          aria-label={`Delete saved mix ${playlist.name}`}
                          icon={<Trash2 />}
                          onClick={() => onDeleteOfflinePlaylist(playlist.id)}
                        />
                      </div>
                    </div>

                    {uniqueCategories.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {uniqueCategories.map((cat) => (
                          <span
                            key={cat}
                            className="rounded-md border border-white/12 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-300"
                          >
                            {cat}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="border-t border-white/[0.08] pt-2.5 font-mono text-[11px] text-zinc-400 space-y-1">
                    {playlist.tracks.slice(0, 4).map((t, idx) => (
                      <div
                        key={`${playlist.id}_${t.id}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate">
                          {String(idx + 1).padStart(2, '0')} · {t.title}
                        </span>
                        <span className="tabular-nums text-zinc-500 shrink-0">
                          {formatDuration(t.durationSec)}
                        </span>
                      </div>
                    ))}
                    {playlist.tracks.length > 4 && (
                      <p className="text-zinc-500">+ {playlist.tracks.length - 4} more tracks</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      id="queue-section"
      aria-label="Categorized listening playlist"
      className="flex flex-col gap-3.5 rounded-2xl border border-white/14 cadence-card p-4 sm:p-5"
    >
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base sm:text-lg font-semibold text-white">
            Categorized Playlist
          </h2>
          <p className="text-xs text-zinc-400">
            Organize tracks by topic, drag to reorder, or export individual scripts and audio.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <GlassButton
            size="md"
            material="tinted"
            className="bg-zinc-900 text-zinc-100 border border-white/15"
            icon={<Plus />}
            iconPosition="start"
            onClick={onCreateTrack}
          >
            New Audio
          </GlassButton>

          <GlassButton
            size="md"
            material="tinted"
            className="bg-white text-black"
            disabled={queue.length === 0}
            icon={<HardDriveDownload />}
            iconPosition="start"
            onClick={onOpenSaveOfflineDialog}
          >
            Save Offline
          </GlassButton>

          <GlassButton
            size="md"
            material="tinted"
            className="w-10 !px-0 bg-zinc-900 text-white border border-white/15"
            aria-label="Clear playlist"
            disabled={queue.length === 0}
            icon={<Trash2 />}
            onClick={onOpenClearQueueDialog}
          />
        </div>
      </div>

      {/* Category Filter Tabs with Track Counts */}
      <div className="overflow-x-auto pb-0.5">
        <GlassTabs
          aria-label="Filter playlist by category"
          size="sm"
          value={categoryFilter}
          onValueChange={(v) => setCategoryFilter(v as 'All' | BriefingCategory)}
          highlightClassName="bg-white text-black"
          className="bg-zinc-900/90 border border-white/12"
          options={categoryTabs}
        />
      </div>

      {/* Search Input */}
      <GlassInput
        size="md"
        material="tinted"
        className="w-full bg-zinc-900 text-white border border-white/15"
        value={searchQuery}
        onValueChange={setSearchQuery}
        placeholder="Search tracks by title, topic, summary, or voice..."
        clearLabel="Clear search"
      />

      {/* Summary Line */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 font-mono text-[11px] text-zinc-400">
        <span className="tabular-nums">
          Showing {filteredQueue.length} of {queue.length} {queue.length === 1 ? 'track' : 'tracks'}{' '}
          · {formatDuration(totalQueueDurationSec)} · {formatDuration(adjustedDurationSec)} at{' '}
          {speed.toFixed(2)}×
        </span>
        <span className="text-zinc-500">
          {isDragEnabled ? 'Drag tracks to reorder' : 'Select All to drag & reorder'}
        </span>
      </div>

      {/* Categorized Track List */}
      <div className="cadence-scroll max-h-[540px] overflow-y-auto pr-0.5 space-y-2">
        {filteredQueue.length === 0 ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 px-5 py-8 text-center">
            <p className="font-display text-sm font-semibold text-zinc-200">
              {queue.length === 0
                ? 'Your playlist is empty'
                : `No ${categoryFilter === 'All' ? '' : categoryFilter + ' '}tracks found`}
            </p>
            <p className="mt-1 max-w-sm text-xs text-zinc-400">
              {queue.length === 0
                ? 'Head to Create to turn text, scripts, or articles into studio audio.'
                : 'Switch categories above or clear your search query.'}
            </p>
            <div className="mt-4">
              {queue.length === 0 ? (
                <GlassButton
                  size="md"
                  material="tinted"
                  className="bg-white text-black"
                  icon={<Plus />}
                  iconPosition="start"
                  onClick={onCreateTrack}
                >
                  Create First Track
                </GlassButton>
              ) : (
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="bg-zinc-900 text-white border border-white/15"
                  onClick={() => {
                    setCategoryFilter('All');
                    setSearchQuery('');
                  }}
                >
                  Show All Categories
                </GlassButton>
              )}
            </div>
          </div>
        ) : (
          filteredQueue.map((track) => {
            const realIndex = queue.findIndex((t) => t.id === track.id);
            const isActive = track.id === currentTrackId;
            const isDragging = draggedIndex === realIndex;
            const isDropTarget = dropTargetIndex === realIndex && draggedIndex !== realIndex;

            return (
              <div
                key={track.id}
                draggable={isDragEnabled}
                onDragStart={(e) => handleDragStart(e, realIndex)}
                onDragOver={(e) => handleDragOver(e, realIndex)}
                onDrop={(e) => handleDrop(e, realIndex)}
                onDragEnd={handleDragEnd}
                className={`group flex items-center gap-2 sm:gap-2.5 rounded-2xl border px-2.5 sm:px-3 py-2.5 transition-colors ${
                  isActive
                    ? 'border-white/35 bg-white/[0.08]'
                    : 'border-white/[0.08] bg-black/70 hover:border-white/18 hover:bg-white/[0.04]'
                } ${isDragging ? 'opacity-40' : 'opacity-100'} ${
                  isDropTarget ? 'ring-1 ring-white' : ''
                }`}
              >
                <div
                  aria-hidden="true"
                  title={isDragEnabled ? 'Drag to reorder' : 'Select All to reorder'}
                  className={`hidden sm:flex h-8 w-5 shrink-0 items-center justify-center text-zinc-500 ${
                    isDragEnabled
                      ? 'cursor-grab active:cursor-grabbing group-hover:text-zinc-300'
                      : 'opacity-30'
                  }`}
                >
                  <GripVertical className="size-4" />
                </div>

                <span className="hidden sm:inline-block w-5 shrink-0 font-mono text-xs tabular-nums text-zinc-500">
                  {String(realIndex + 1).padStart(2, '0')}
                </span>

                <GlassButton
                  size="sm"
                  material="tinted"
                  className={`w-8 !px-0 shrink-0 ${
                    isActive
                      ? 'bg-white text-black'
                      : 'bg-zinc-900 text-white border border-white/15'
                  }`}
                  aria-label={isActive && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                  icon={isActive && isPlaying ? <Pause /> : <Play />}
                  onClick={() => {
                    if (isActive) {
                      onTogglePlay();
                    } else {
                      onSelectTrack(track.id);
                    }
                  }}
                />

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (isActive) {
                      onTogglePlay();
                    } else {
                      onSelectTrack(track.id);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (isActive) {
                        onTogglePlay();
                      } else {
                        onSelectTrack(track.id);
                      }
                    }
                  }}
                  className="min-w-0 flex-1 cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-lg px-1"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate text-sm font-medium text-white">{track.title}</span>
                    <span className="hidden md:inline-block shrink-0 rounded-md border border-white/12 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                      {track.category || 'Notes'}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono text-[11px] text-zinc-400">
                    <span className="tabular-nums">{formatDuration(track.durationSec)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {track.mode === 'dialogue'
                        ? `${track.voice} & ${track.secondaryVoice || 'Puck'}`
                        : track.voice}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{track.mode === 'verbatim' ? 'Voiceover' : track.mode === 'dialogue' ? 'Two-Host' : 'Summary'}</span>
                    <span className="hidden sm:inline" aria-hidden="true">·</span>
                    <span className="hidden sm:inline">{formatBytes(track.byteLength)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <GlassDropdownMenu>
                    <GlassDropdownMenuTrigger asChild>
                      <GlassButton
                        size="sm"
                        material="tinted"
                        className="w-8 !px-0 bg-zinc-900 text-white border border-white/15"
                        aria-label={`Options for ${track.title}`}
                        icon={<MoreHorizontal />}
                      />
                    </GlassDropdownMenuTrigger>
                    <GlassDropdownMenuContent align="end">
                      <GlassDropdownMenuItem onSelect={() => onSelectTrack(track.id)}>
                        <Play className="size-4" />
                        Play now
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuItem
                        disabled={!isDragEnabled || realIndex <= 0}
                        onSelect={() => onReorderQueue(realIndex, realIndex - 1)}
                      >
                        <ArrowUp className="size-4" />
                        Move up
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuItem
                        disabled={!isDragEnabled || realIndex >= queue.length - 1}
                        onSelect={() => onReorderQueue(realIndex, realIndex + 1)}
                      >
                        <ArrowDown className="size-4" />
                        Move down
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuItem onSelect={() => onOpenTranscript(track)}>
                        <FileText className="size-4" />
                        Read script
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuSeparator />
                      <GlassDropdownMenuItem onSelect={() => onDownloadTrack(track)}>
                        <FileAudio className="size-4" />
                        Export WAV (.wav)
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuItem
                        onSelect={() => {
                          exportTrackMarkdown(track);
                          toast.success('Exported Markdown notes');
                        }}
                      >
                        <Download className="size-4" />
                        Export Markdown (.md)
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuItem
                        onSelect={() => {
                          exportTrackTxt(track);
                          toast.success('Exported plain text script');
                        }}
                      >
                        <FileText className="size-4" />
                        Export Script (.txt)
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuItem
                        onSelect={() => {
                          exportTrackSrt(track);
                          toast.success('Exported SRT subtitles');
                        }}
                      >
                        <Subtitles className="size-4" />
                        Export Subtitles (.srt)
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuSeparator />
                      <GlassDropdownMenuItem
                        destructive
                        onSelect={() => onDeleteTrack(track.id)}
                      >
                        <Trash2 className="size-4" />
                        Remove
                      </GlassDropdownMenuItem>
                    </GlassDropdownMenuContent>
                  </GlassDropdownMenu>

                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="w-8 !px-0 bg-zinc-900 text-white border border-white/15"
                    aria-label={`Remove ${track.title}`}
                    icon={<Trash2 />}
                    onClick={() => onDeleteTrack(track.id)}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
