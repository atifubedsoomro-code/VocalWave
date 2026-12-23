import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Captions,
  Download,
  FileUp,
  Film,
  GripVertical,
  Mic,
  Pause,
  Play,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CAPTION_STYLE_OPTIONS, VOICE_CATALOG } from '../data/presets';
import {
  buildWaveformSyncedCaptions,
  exportCaptionsSrt,
  exportCaptionsVtt,
  triggerBlobDownload,
} from '../lib/exportUtils';
import { exportVideoToMp4 } from '../lib/mp4Exporter';
import { formatDuration, getTrackAudioBlob } from '../lib/offlineDb';
import { importScriptFromFile, SCRIPT_FILE_ACCEPT } from '../lib/scriptImporter';
import { LoadingWave, LoadingWaveInline } from './LoadingWave';
import { recordVoiceGenerated } from '../services/globalStats';
import { generateSpeechWithRouter, revokeManagedAudioUrl } from '../services/ttsRouter';
import type {
  BriefingTrack,
  CaptionBlock,
  CaptionStylePreset,
  GeminiVoice,
} from '../types/briefing';
import { toast } from './liquid-glass/glass-toast';

interface VideoVoiceoverStudioProps {
  libraryTracks: BriefingTrack[];
}

type ActiveTool = 'none' | 'trim' | 'mix' | 'voice' | 'captions';

const ACCEPTED_VIDEO_EXT = /\.(mp4|mov|webm)$/i;
const SAMPLE_VIDEO_SCRIPT =
  'Here is how the timeline workflow brings crisp studio narration directly onto your video clip in real time.';

export function VideoVoiceoverStudio({ libraryTracks }: VideoVoiceoverStudioProps) {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Timeline editing state
  const [activeTool, setActiveTool] = useState<ActiveTool>('voice');
  const [trimStart, setTrimStart] = useState<number>(0);
  const [trimEnd, setTrimEnd] = useState<number>(0);
  const [splitMarkers, setSplitMarkers] = useState<number[]>([]);

  // Audio mix state
  const [muteOriginalAudio, setMuteOriginalAudio] = useState(false);
  const [videoVolume, setVideoVolume] = useState(0.5);
  const [voiceoverVolume, setVoiceoverVolume] = useState(1.0);

  // Synced AI Voiceover state
  const [voScript, setVoScript] = useState('');
  const [isImportingScript, setIsImportingScript] = useState(false);
  const [voVoice, setVoVoice] = useState<GeminiVoice>('Kore');
  const [voAudioUrl, setVoAudioUrl] = useState<string | null>(null);
  const [voBlob, setVoBlob] = useState<Blob | null>(null);
  const [voLabel, setVoLabel] = useState<string>('');
  const [voGenerating, setVoGenerating] = useState(false);
  const [voStatus, setVoStatus] = useState<string>('');

  // Captions state
  const [captions, setCaptions] = useState<CaptionBlock[]>([]);
  const [captionStyle, setCaptionStyle] = useState<CaptionStylePreset>('clean');
  const [exportingVideo, setExportingVideo] = useState(false);
  const [exportProgressLabel, setExportProgressLabel] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const voAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scriptFileInputRef = useRef<HTMLInputElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  // Resizable two-column split ratio on desktop (@[860px])
  const [splitLeftPct, setSplitLeftPct] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('vw_video_split_pct'));
      if (Number.isFinite(saved) && saved >= 42 && saved <= 72) return saved;
    } catch {
      // ignore
    }
    return 60;
  });
  const [isSplitDragging, setIsSplitDragging] = useState(false);

  useEffect(() => {
    if (!isSplitDragging) return;
    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    const onPointerMove = (e: PointerEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = Math.round(Math.min(72, Math.max(42, ((e.clientX - rect.left) / rect.width) * 100)));
      setSplitLeftPct(pct);
      try {
        localStorage.setItem('vw_video_split_pct', String(pct));
      } catch {
        // ignore
      }
    };

    const onPointerUp = () => setIsSplitDragging(false);

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [isSplitDragging]);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (voAudioUrl) revokeManagedAudioUrl(voAudioUrl);
    };
  }, [videoUrl, voAudioUrl]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = muteOriginalAudio;
      videoRef.current.volume = muteOriginalAudio ? 0 : videoVolume;
    }
  }, [muteOriginalAudio, videoVolume]);

  useEffect(() => {
    if (voAudioRef.current) {
      voAudioRef.current.volume = voiceoverVolume;
    }
  }, [voiceoverVolume]);

  const activeCaption = useMemo(() => {
    return captions.find((c) => currentTime >= c.startSec && currentTime <= c.endSec) || null;
  }, [captions, currentTime]);

  const activeCaptionStyleDef =
    CAPTION_STYLE_OPTIONS.find((c) => c.value === captionStyle) || CAPTION_STYLE_OPTIONS[0];

  const loadSelectedVideo = (file: File) => {
    const validMime =
      file.type.startsWith('video/mp4') ||
      file.type.startsWith('video/quicktime') ||
      file.type.startsWith('video/webm');
    if (!validMime && !ACCEPTED_VIDEO_EXT.test(file.name)) {
      toast.error('Unsupported video format', {
        description: 'Attach a local .mp4, .mov, or .webm file.',
      });
      return;
    }
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const nextUrl = URL.createObjectURL(file);
    setVideoFile(file);
    setVideoUrl(nextUrl);
    setCurrentTime(0);
    setIsPlaying(false);
    setTrimStart(0);
    setTrimEnd(0);
    setSplitMarkers([]);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadSelectedVideo(file);
  };

  const togglePlayBoth = async () => {
    const vid = videoRef.current;
    if (!vid) return;
    const vo = voAudioRef.current;

    if (vid.paused) {
      if (vid.currentTime < trimStart || (trimEnd > 0 && vid.currentTime >= trimEnd)) {
        vid.currentTime = trimStart;
      }
      await vid.play().catch(() => {});
      if (vo && voAudioUrl) {
        vo.currentTime = Math.max(0, vid.currentTime - trimStart);
        await vo.play().catch(() => {});
      }
      setIsPlaying(true);
    } else {
      vid.pause();
      vo?.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (nextTime: number) => {
    const vid = videoRef.current;
    const vo = voAudioRef.current;
    if (vid) vid.currentTime = nextTime;
    if (vo && voAudioUrl) {
      vo.currentTime = Math.max(0, nextTime - trimStart);
    }
    setCurrentTime(nextTime);
  };

  const handleSplitAtPlayhead = () => {
    if (!videoDuration) return;
    const stamp = Math.round(currentTime * 10) / 10;
    if (stamp <= trimStart || (trimEnd > 0 && stamp >= trimEnd)) {
      toast('Move playhead inside the trimmed region to split');
      return;
    }
    setSplitMarkers((prev) =>
      prev.includes(stamp) ? prev : [...prev, stamp].sort((a, b) => a - b)
    );
    toast.success(`Added split marker at ${formatDuration(stamp)}`);
  };

  const handleImportVoScriptFile = async (file: File | null | undefined) => {
    if (!file) return;
    setIsImportingScript(true);
    try {
      const imported = await importScriptFromFile(file, { maxWords: 20000, maxChars: 0 });
      setVoScript(imported.text);
      const notes: string[] = [imported.formatLabel];
      if (imported.removedCount > 0) notes.push(`skipped ${imported.removedCount} title/header lines`);
      if (imported.truncated) notes.push('trimmed to 20,000 words');
      toast.success(`Imported script from ${file.name}`, {
        description: notes.join(' · '),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not import that file');
    } finally {
      setIsImportingScript(false);
    }
  };

  const handleGenerateVoiceover = async () => {
    if (voScript.trim().length < 2) {
      toast.error('Enter voiceover text first');
      return;
    }
    setVoGenerating(true);
    setVoStatus('Starting failover voice router...');

    try {
      const result = await generateSpeechWithRouter({
        text: voScript.trim(),
        voiceId: voVoice,
        onStatusUpdate: (msg) => setVoStatus(msg),
      });

      if (result.usedBrowserFallback || !result.audioUrl) {
        toast('Played with device voice', {
          description: 'Cloud voices are busy right now — syncing needs downloadable audio.',
        });
        setVoStatus('Device voice previewed');
        return;
      }

      if (voAudioUrl) revokeManagedAudioUrl(voAudioUrl);
      setVoAudioUrl(result.audioUrl);
      setVoBlob(result.blob);
      setVoLabel(`${voVoice} · ${result.providerUsed}`);
      void recordVoiceGenerated();
      const synced = await buildWaveformSyncedCaptions(
        voScript,
        result.blob,
        result.durationSec || videoDuration || 10
      );
      setCaptions(
        synced.map((b) => ({
          ...b,
          startSec: Math.round((b.startSec + trimStart) * 100) / 100,
          endSec: Math.round((b.endSec + trimStart) * 100) / 100,
        }))
      );
      toast.success('Voiceover & waveform captions synced');
    } catch {
      toast.error('Could not synthesize voiceover');
    } finally {
      setVoGenerating(false);
    }
  };

  const handleAttachLibraryTrack = async (trackId: string) => {
    const track = libraryTracks.find((t) => t.id === trackId);
    if (!track) return;
    const blob = await getTrackAudioBlob(track.id);
    if (!blob) {
      toast.error('Audio blob missing from local cache');
      return;
    }
    if (voAudioUrl) revokeManagedAudioUrl(voAudioUrl);
    const url = URL.createObjectURL(blob);
    setVoAudioUrl(url);
    setVoBlob(blob);
    setVoLabel(track.title);
    setVoScript(track.scriptText);
    const synced = await buildWaveformSyncedCaptions(
      track.scriptText,
      blob,
      track.durationSec || videoDuration || 10
    );
    setCaptions(
      synced.map((b) => ({
        ...b,
        startSec: Math.round((b.startSec + trimStart) * 100) / 100,
        endSec: Math.round((b.endSec + trimStart) * 100) / 100,
      }))
    );
    toast.success(`Attached "${track.title}" with synced captions`);
  };

  const handleAutoGenerateCaptions = async () => {
    const dur = Math.max(2, (trimEnd > 0 ? trimEnd - trimStart : videoDuration) || 12);
    const blocks = await buildWaveformSyncedCaptions(voScript, voBlob, dur);
    setCaptions(
      blocks.map((b) => ({
        ...b,
        startSec: Math.round((b.startSec + trimStart) * 100) / 100,
        endSec: Math.round((b.endSec + trimStart) * 100) / 100,
      }))
    );
    setActiveTool('captions');
    toast.success(
      voBlob
        ? `Generated ${blocks.length} waveform-synced captions`
        : `Generated ${blocks.length} caption blocks`
    );
  };

  const handleExportRenderedVideo = async () => {
    const vid = videoRef.current;
    if (!vid || !videoUrl) return;

    setExportingVideo(true);
    setExportProgressLabel('Preparing MP4 encoder...');

    const baseName = (videoFile?.name || 'video').replace(/\.[^.]+$/, '');

    try {
      // 1. Prefer WebCodecs H.264/AAC MP4 (drops directly into CapCut, Premiere, Reels & Shorts)
      const mp4Blob = await exportVideoToMp4({
        videoEl: vid,
        videoFile,
        voiceoverBlob: voBlob,
        muteOriginalAudio,
        videoVolume,
        voiceoverVolume,
        trimStart,
        trimEnd: trimEnd > 0 ? trimEnd : videoDuration,
        captions,
        captionStyle,
        onProgress: (_pct, label) => setExportProgressLabel(label),
      });

      if (mp4Blob && mp4Blob.size > 0) {
        triggerBlobDownload(mp4Blob, `vocalwave-${baseName}.mp4`);
        toast.success('Exported MP4 video', {
          description: 'Ready for CapCut, Premiere, Reels, and Shorts.',
        });
        return;
      }

      // 2. Graceful fallback to WebM MediaRecorder if WebCodecs H.264 isn't supported
      if (typeof MediaRecorder === 'undefined') {
        toast.error('Video export unsupported in this browser — export SRT/VTT captions instead');
        return;
      }
      setExportProgressLabel('Rendering WebM...');
      toast('Browser lacks WebCodecs MP4 — falling back to WebM...');
      const canvas = document.createElement('canvas');
      canvas.width = vid.videoWidth || 1280;
      canvas.height = vid.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const stream = canvas.captureStream(30);

      // Try attaching audio from video and/or voiceover via AudioContext
      try {
        const audioCtx = new AudioContext();
        const dest = audioCtx.createMediaStreamDestination();
        if (!muteOriginalAudio) {
          const vidSrc = audioCtx.createMediaElementSource(vid);
          const vidGain = audioCtx.createGain();
          vidGain.gain.value = videoVolume;
          vidSrc.connect(vidGain).connect(dest);
          vidGain.connect(audioCtx.destination);
        }
        const vo = voAudioRef.current;
        if (vo && voAudioUrl) {
          const voSrc = audioCtx.createMediaElementSource(vo);
          const voGain = audioCtx.createGain();
          voGain.gain.value = voiceoverVolume;
          voSrc.connect(voGain).connect(dest);
          voGain.connect(audioCtx.destination);
        }
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch {
        // Fallback to video-only stream if MediaElementSource already attached
      }

      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const renderDone = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      vid.pause();
      vid.currentTime = trimStart;
      if (voAudioRef.current && voAudioUrl) {
        voAudioRef.current.currentTime = 0;
      }

      recorder.start(250);
      await vid.play();
      if (voAudioRef.current && voAudioUrl) {
        await voAudioRef.current.play().catch(() => {});
      }

      const stopBound = trimEnd > 0 ? trimEnd : videoDuration;
      let rafId = 0;
      const drawFrame = () => {
        ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
        const cap = captions.find(
          (c) => vid.currentTime >= c.startSec && vid.currentTime <= c.endSec
        );
        if (cap) {
          ctx.font = `600 ${Math.round(canvas.height * 0.04)}px sans-serif`;
          ctx.textAlign = 'center';
          const pad = 16;
          const textW = ctx.measureText(cap.text).width;
          const boxW = Math.min(canvas.width - 40, textW + pad * 2);
          const boxH = Math.round(canvas.height * 0.075);
          const bx = (canvas.width - boxW) / 2;
          const by = canvas.height - boxH - 28;
          ctx.fillStyle = captionStyle === 'karaoke' ? '#ffffff' : 'rgba(9,9,11,0.82)';
          ctx.fillRect(bx, by, boxW, boxH);
          ctx.fillStyle = captionStyle === 'karaoke' ? '#000000' : '#ffffff';
          ctx.fillText(cap.text, canvas.width / 2, by + boxH * 0.68, canvas.width - 60);
        }

        if (vid.paused || vid.ended || vid.currentTime >= stopBound) {
          cancelAnimationFrame(rafId);
          vid.pause();
          voAudioRef.current?.pause();
          if (recorder.state !== 'inactive') recorder.stop();
          return;
        }
        rafId = requestAnimationFrame(drawFrame);
      };
      rafId = requestAnimationFrame(drawFrame);

      await renderDone;
      const outBlob = new Blob(chunks, { type: 'video/webm' });
      triggerBlobDownload(outBlob, `vocalwave-${baseName}.webm`);
      toast.success('Exported WebM video');
    } catch {
      toast.error('Unable to render video in browser — export SRT/VTT captions instead');
    } finally {
      setExportingVideo(false);
      setExportProgressLabel('');
    }
  };

  return (
    <div className="flex w-full flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Video Voiceover &amp; Caption Studio
          </h1>
          <p className="text-xs sm:text-sm text-[#a1a1aa]">
            Attach a local video, sync AI speech with silence-detected captions, and export MP4.
          </p>
        </div>

        {videoUrl && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={captions.length === 0}
              onClick={() => exportCaptionsSrt(captions, videoFile?.name || 'video')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215] px-3 py-2 text-xs font-mono text-white hover:border-white/40 disabled:opacity-40 transition-colors"
            >
              <Download className="size-3.5" />
              SRT
            </button>
            <button
              type="button"
              disabled={captions.length === 0}
              onClick={() => exportCaptionsVtt(captions, videoFile?.name || 'video')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215] px-3 py-2 text-xs font-mono text-white hover:border-white/40 disabled:opacity-40 transition-colors"
            >
              <Download className="size-3.5" />
              VTT
            </button>
            <button
              type="button"
              disabled={exportingVideo}
              onClick={handleExportRenderedVideo}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Film className="size-3.5" />
              {exportingVideo ? exportProgressLabel || 'Rendering MP4...' : 'Export MP4'}
            </button>
          </div>
        )}
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) loadSelectedVideo(f);
        }}
      />

      {voAudioUrl && <audio ref={voAudioRef} src={voAudioUrl} preload="auto" />}

      {!videoUrl ? (
        /* Drag-and-Drop Video Upload Zone */
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`vw-glass flex min-h-[340px] flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
            isDragging
              ? 'border-white'
              : 'border-white/15 hover:border-white/35'
          }`}
        >
          <div className="flex size-12 items-center justify-center rounded-xl border border-[#27272a] bg-[#09090b] text-white">
            <Upload className="size-5" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-white">
            Drop a video file here
          </h2>
          <p className="mt-1 max-w-md text-xs sm:text-sm text-[#a1a1aa]">
            Processed locally in your browser via HTML5 Video and Web Audio. Supports MP4, MOV, and
            WebM.
          </p>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-5 rounded-lg bg-white px-5 py-2 text-xs sm:text-sm font-semibold text-black hover:bg-zinc-200 transition-colors"
          >
            Select Video File
          </button>
        </div>
      ) : (
        <div
          ref={splitContainerRef}
          className="flex flex-col @[860px]:flex-row gap-4 @[860px]:gap-0 items-stretch"
        >
          {/* Left: Live Preview Player + Icon-First Compact Toolbar */}
          <div
            style={{ ['--vw-left-pct' as string]: `${splitLeftPct}%` }}
            className="space-y-4 w-full @[860px]:w-[var(--vw-left-pct)] @[860px]:shrink-0 @[860px]:pr-3 min-w-0"
          >
            <div className="relative overflow-hidden rounded-2xl border border-[#27272a] bg-black aspect-video flex items-center justify-center">
              <video
                ref={videoRef}
                src={videoUrl}
                playsInline
                onLoadedMetadata={() => {
                  const dur = videoRef.current?.duration || 0;
                  setVideoDuration(dur);
                  setTrimEnd(dur);
                }}
                onTimeUpdate={() => {
                  const t = videoRef.current?.currentTime || 0;
                  setCurrentTime(t);
                  if (trimEnd > 0 && t >= trimEnd && !videoRef.current?.paused) {
                    videoRef.current?.pause();
                    voAudioRef.current?.pause();
                    setIsPlaying(false);
                  }
                }}
                onEnded={() => {
                  setIsPlaying(false);
                  voAudioRef.current?.pause();
                }}
                className="max-h-full w-full object-contain"
              />

              {/* Overlaid Styled Captions */}
              {activeCaption && (
                <div className="pointer-events-none absolute bottom-6 inset-x-4 flex justify-center text-center">
                  <span className={activeCaptionStyleDef.previewClass}>
                    {activeCaption.text}
                  </span>
                </div>
              )}
            </div>

            {/* Playhead Scrubbing Bar */}
            <div className="vw-glass rounded-xl p-3 space-y-2.5 overflow-hidden">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={togglePlayBoth}
                  aria-label={isPlaying ? 'Pause video' : 'Play video'}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 transition-colors"
                >
                  {isPlaying ? (
                    <Pause className="size-4 fill-current" />
                  ) : (
                    <Play className="size-4 fill-current ml-0.5" />
                  )}
                </button>

                <span className="font-mono text-xs tabular-nums text-zinc-300 shrink-0 whitespace-nowrap">
                  {formatDuration(currentTime)} / {formatDuration(videoDuration)}
                </span>

                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, videoDuration)}
                  step={0.1}
                  value={currentTime}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  aria-label="Video timeline playhead"
                  className="h-1.5 flex-1 w-full min-w-0 cursor-pointer accent-white"
                />

                <button
                  type="button"
                  onClick={() => {
                    if (videoUrl) URL.revokeObjectURL(videoUrl);
                    setVideoFile(null);
                    setVideoUrl(null);
                  }}
                  title="Remove video"
                  aria-label="Remove video"
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#27272a] bg-[#09090b] text-zinc-300 hover:text-white transition-colors"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>

              {splitMarkers.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-300">
                  <span>Splits:</span>
                  {splitMarkers.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => handleSeek(s)}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#27272a] px-2 hover:text-white hover:border-white/40"
                    >
                      {formatDuration(s)}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Icon-First Compact Toolbar */}
            <div className="vw-glass flex flex-wrap items-center gap-2 rounded-xl p-2">
              <button
                type="button"
                title="Trim start and end handles"
                onClick={() => setActiveTool(activeTool === 'trim' ? 'none' : 'trim')}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  activeTool === 'trim'
                    ? 'bg-white text-black'
                    : 'bg-[#09090b] text-white border border-[#27272a] hover:border-white/30'
                }`}
              >
                <Sliders className="size-3.5" />
                Trim
              </button>

              <button
                type="button"
                title="Split timeline at playhead"
                onClick={handleSplitAtPlayhead}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] px-3.5 py-2 text-xs font-medium text-white hover:border-white/30 transition-colors"
              >
                <Scissors className="size-3.5" />
                Split
              </button>

              <button
                type="button"
                title="Mute original video audio and balance tracks"
                onClick={() => setActiveTool(activeTool === 'mix' ? 'none' : 'mix')}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  activeTool === 'mix'
                    ? 'bg-white text-black'
                    : 'bg-[#09090b] text-white border border-[#27272a] hover:border-white/30'
                }`}
              >
                {muteOriginalAudio ? (
                  <VolumeX className="size-3.5" />
                ) : (
                  <Volume2 className="size-3.5" />
                )}
                Audio Mix
              </button>

              <button
                type="button"
                title="Generate or attach AI Voiceover"
                onClick={() => setActiveTool(activeTool === 'voice' ? 'none' : 'voice')}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  activeTool === 'voice'
                    ? 'bg-white text-black'
                    : 'bg-[#09090b] text-white border border-[#27272a] hover:border-white/30'
                }`}
              >
                <Mic className="size-3.5" />
                Sync Voiceover
              </button>

              <button
                type="button"
                title="Generate and style video captions"
                onClick={() => setActiveTool(activeTool === 'captions' ? 'none' : 'captions')}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  activeTool === 'captions'
                    ? 'bg-white text-black'
                    : 'bg-[#09090b] text-white border border-[#27272a] hover:border-white/30'
                }`}
              >
                <Captions className="size-3.5" />
                Captions
              </button>
            </div>
          </div>

          {/* Draggable Internal Split Border (@[860px]+) */}
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Drag to resize video preview and tool panel"
            aria-valuemin={42}
            aria-valuemax={72}
            aria-valuenow={splitLeftPct}
            title="Drag to resize split · Double-click to reset"
            onPointerDown={(e) => {
              e.preventDefault();
              setIsSplitDragging(true);
            }}
            onDoubleClick={() => {
              setSplitLeftPct(60);
              try {
                localStorage.setItem('vw_video_split_pct', '60');
              } catch {
                // ignore
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setSplitLeftPct((p) => Math.max(42, p - 3));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                setSplitLeftPct((p) => Math.min(72, p + 3));
              }
            }}
            className="hidden @[860px]:flex relative w-4 shrink-0 cursor-col-resize items-center justify-center group select-none outline-none"
          >
            <div
              className={`h-full w-0.5 transition-colors ${
                isSplitDragging ? 'bg-white/75' : 'bg-white/10 group-hover:bg-white/40'
              }`}
            />
            <div
              className={`absolute flex h-10 w-3.5 items-center justify-center rounded-full border transition-all ${
                isSplitDragging
                  ? 'border-white/70 bg-white text-black shadow-lg'
                  : 'border-white/20 bg-[#141418]/95 text-zinc-400 group-hover:border-white/50 group-hover:text-white'
              }`}
            >
              <GripVertical className="size-3" />
            </div>
          </div>

          {/* Right: Contextual Tool Panel */}
          <div className="vw-glass flex-1 min-w-0 rounded-2xl p-5 space-y-4 self-start @[860px]:ml-1">
            {activeTool === 'trim' && (
              <div className="space-y-4">
                <h2 className="font-display text-sm font-semibold text-white">Trim Range</h2>
                <label className="flex flex-col gap-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#a1a1aa]">Start Time</span>
                    <span className="font-mono text-white">{formatDuration(trimStart)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, trimEnd - 0.5)}
                    step={0.1}
                    value={trimStart}
                    onChange={(e) => setTrimStart(Number(e.target.value))}
                    className="h-1.5 w-full min-w-0 cursor-pointer accent-white"
                  />
                </label>

                <label className="flex flex-col gap-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#a1a1aa]">End Time</span>
                    <span className="font-mono text-white">{formatDuration(trimEnd)}</span>
                  </div>
                  <input
                    type="range"
                    min={trimStart + 0.5}
                    max={Math.max(0.5, videoDuration)}
                    step={0.1}
                    value={trimEnd}
                    onChange={(e) => setTrimEnd(Number(e.target.value))}
                    className="h-1.5 w-full min-w-0 cursor-pointer accent-white"
                  />
                </label>
              </div>
            )}

            {activeTool === 'mix' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold text-white">Audio Mix</h2>
                  <button
                    type="button"
                    onClick={() => setMuteOriginalAudio((m) => !m)}
                    className="min-h-[44px] rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white hover:border-white/40"
                  >
                    {muteOriginalAudio ? 'Unmute Video' : 'Mute Original Audio'}
                  </button>
                </div>

                <label className="flex flex-col gap-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#a1a1aa]">Original Video Volume</span>
                    <span className="font-mono text-white">
                      {muteOriginalAudio ? 'Muted' : `${Math.round(videoVolume * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    disabled={muteOriginalAudio}
                    value={videoVolume}
                    onChange={(e) => setVideoVolume(Number(e.target.value))}
                    className="h-1.5 w-full min-w-0 cursor-pointer accent-white disabled:opacity-40"
                  />
                </label>

                <label className="flex flex-col gap-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#a1a1aa]">AI Voiceover Volume</span>
                    <span className="font-mono text-white">{Math.round(voiceoverVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={voiceoverVolume}
                    onChange={(e) => setVoiceoverVolume(Number(e.target.value))}
                    className="h-1.5 w-full min-w-0 cursor-pointer accent-white"
                  />
                </label>
              </div>
            )}

            {activeTool === 'voice' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold text-white">
                    Sync AI Voiceover
                  </h2>
                  {voLabel && (
                    <span className="font-mono text-xs text-zinc-300 truncate max-w-[160px]">
                      {voLabel}
                    </span>
                  )}
                </div>

                {libraryTracks.length > 0 && (
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-[#a1a1aa]">Or attach from Library</span>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) handleAttachLibraryTrack(e.target.value);
                      }}
                      className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white outline-none"
                    >
                      <option value="">Select saved track...</option>
                      {libraryTracks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({t.voice} · {formatDuration(t.durationSec)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-[#a1a1aa]">Voice</span>
                  <select
                    value={voVoice}
                    onChange={(e) => setVoVoice(e.target.value as GeminiVoice)}
                    className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white outline-none"
                  >
                    {VOICE_CATALOG.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.accent})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#a1a1aa]">Voiceover script</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={scriptFileInputRef}
                      type="file"
                      accept={SCRIPT_FILE_ACCEPT}
                      className="hidden"
                      onChange={(e) => {
                        const picked = e.target.files?.[0];
                        void handleImportVoScriptFile(picked);
                        e.currentTarget.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={isImportingScript}
                      onClick={() => scriptFileInputRef.current?.click()}
                      title="Import script from TXT, MD, Word, Docs, RTF, HTML, or PDF"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] px-3 text-xs font-medium text-zinc-200 hover:border-white/45 disabled:opacity-50 transition-colors"
                    >
                      {isImportingScript ? (
                        <LoadingWaveInline />
                      ) : (
                        <FileUp className="size-3.5" />
                      )}
                      Import
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoScript(SAMPLE_VIDEO_SCRIPT)}
                      title="Insert a sample voiceover script"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] px-3 text-xs font-medium text-zinc-200 hover:border-white/45 transition-colors"
                    >
                      <Sparkles className="size-3.5" />
                      Sample
                    </button>
                  </div>
                </div>

                <textarea
                  value={voScript}
                  onChange={(e) => setVoScript(e.target.value)}
                  rows={4}
                  placeholder="Write, paste, or import a script (TXT, MD, Word, Docs, PDF)..."
                  className="cadence-scroll w-full rounded-xl border border-[#27272a] bg-[#09090b] p-3 text-xs text-white placeholder:text-zinc-400 outline-none focus:border-white/40"
                />

                {voGenerating ? (
                  <div className="rounded-xl border border-white/12 bg-white/[0.03] px-3 py-2.5">
                    <LoadingWave size="sm" label={voStatus || 'Synthesizing voiceover...'} />
                  </div>
                ) : (
                  voStatus && <p className="text-xs text-zinc-300">{voStatus}</p>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={voGenerating}
                    onClick={handleGenerateVoiceover}
                    className="flex-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {voGenerating && <LoadingWaveInline tone="dark" />}
                    {voGenerating ? 'Synthesizing...' : 'Generate & Sync'}
                  </button>
                  <button
                    type="button"
                    onClick={handleAutoGenerateCaptions}
                    className="min-h-[44px] rounded-lg border border-[#27272a] bg-[#09090b] px-3.5 py-2 text-xs font-medium text-white hover:border-white/40 transition-colors whitespace-nowrap"
                  >
                    Auto Captions
                  </button>
                </div>
              </div>
            )}

            {(activeTool === 'captions' || activeTool === 'none') && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-semibold text-white">
                    Captions &amp; Styling
                  </h2>
                  <button
                    type="button"
                    onClick={handleAutoGenerateCaptions}
                    className="inline-flex min-h-[44px] items-center px-2 text-xs font-medium text-white hover:underline"
                  >
                    Generate Captions
                  </button>
                </div>

                {/* Caption Style Selector */}
                <div className="flex flex-wrap gap-1.5">
                  {CAPTION_STYLE_OPTIONS.map((styleOpt) => (
                    <button
                      key={styleOpt.value}
                      type="button"
                      onClick={() => setCaptionStyle(styleOpt.value)}
                      className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        captionStyle === styleOpt.value
                          ? 'bg-white text-black'
                          : 'border border-[#27272a] bg-[#09090b] text-zinc-300 hover:text-white'
                      }`}
                    >
                      {styleOpt.label}
                    </button>
                  ))}
                </div>

                {/* Editable Timed Caption Blocks */}
                {captions.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#27272a] p-4 text-center text-xs text-zinc-300">
                    Click Generate Captions above to auto-time blocks from your voiceover script.
                  </p>
                ) : (
                  <div className="cadence-scroll max-h-64 overflow-y-auto space-y-2 pr-1">
                    {captions.map((block, idx) => (
                      <div
                        key={block.id}
                        className="rounded-lg border border-[#27272a] bg-[#09090b] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-xs font-mono text-zinc-300">
                          <span>
                            {formatDuration(block.startSec)} → {formatDuration(block.endSec)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSeek(block.startSec)}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 hover:text-white"
                          >
                            Jump
                          </button>
                        </div>
                        <input
                          type="text"
                          value={block.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCaptions((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, text: val } : item))
                            );
                          }}
                          className="w-full bg-transparent text-xs text-white outline-none border-b border-transparent focus:border-[#27272a]"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
