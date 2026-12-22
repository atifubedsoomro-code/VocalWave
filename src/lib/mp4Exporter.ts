import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { CaptionBlock, CaptionStylePreset } from '../types/briefing';

export interface Mp4ExportOptions {
  videoEl: HTMLVideoElement;
  videoFile: File | null;
  voiceoverBlob: Blob | null;
  muteOriginalAudio: boolean;
  videoVolume: number;
  voiceoverVolume: number;
  trimStart: number;
  trimEnd: number;
  captions: CaptionBlock[];
  captionStyle: CaptionStylePreset;
  onProgress?: (pct: number, label: string) => void;
}

export function isWebCodecsMp4Supported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { VideoEncoder?: unknown }).VideoEncoder !== 'undefined' &&
    typeof (window as unknown as { VideoFrame?: unknown }).VideoFrame !== 'undefined'
  );
}

function drawCaptionOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cap: CaptionBlock,
  captionStyle: CaptionStylePreset
): void {
  const fontSize = Math.max(18, Math.round(height * 0.044));
  ctx.save();
  ctx.font =
    captionStyle === 'bold-pop'
      ? `800 ${Math.round(fontSize * 1.1)}px sans-serif`
      : `600 ${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const displayText = captionStyle === 'bold-pop' ? cap.text.toUpperCase() : cap.text;
  const maxWidth = width - 48;
  const measured = ctx.measureText(displayText).width;
  const boxW = Math.min(width - 32, measured + 32);
  const boxH = Math.round(fontSize * 1.85);
  const bx = (width - boxW) / 2;
  const by = height - boxH - Math.round(height * 0.05);

  if (captionStyle === 'karaoke') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.fillStyle = '#09090b';
    ctx.fillText(displayText, width / 2, by + boxH / 2, maxWidth);
  } else if (captionStyle === 'neon-outline') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, boxW, boxH);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(displayText, width / 2, by + boxH / 2, maxWidth);
  } else if (captionStyle === 'bold-pop') {
    ctx.shadowColor = 'rgba(0,0,0,0.95)';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(displayText, width / 2, by + boxH / 2, maxWidth);
  } else {
    ctx.fillStyle = 'rgba(9, 9, 11, 0.82)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(displayText, width / 2, by + boxH / 2, maxWidth);
  }
  ctx.restore();
}

async function seekVideoTo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  if (Math.abs(video.currentTime - timeSec) < 0.015) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 1200);
    const onSeeked = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.currentTime = timeSec;
  });
}

async function encodeMixedAudioTrack(
  muxer: Muxer<ArrayBufferTarget>,
  opts: Mp4ExportOptions,
  durationSec: number
): Promise<boolean> {
  if (
    typeof (window as unknown as { AudioEncoder?: unknown }).AudioEncoder === 'undefined' ||
    typeof (window as unknown as { AudioData?: unknown }).AudioData === 'undefined'
  ) {
    return false;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  const sampleRate = 48000;
  const channels = 2;

  // Check browser AAC encoder support
  const audioSupport = await AudioEncoder.isConfigSupported({
    codec: 'mp4a.40.2',
    sampleRate,
    numberOfChannels: channels,
    bitrate: 128_000,
  }).catch(() => ({ supported: false }));

  if (!audioSupport.supported) return false;

  const decodeCtx = new AudioCtx();
  try {
    const offline = new OfflineAudioContext(
      channels,
      Math.max(1024, Math.ceil(durationSec * sampleRate)),
      sampleRate
    );
    let hasAnySource = false;

    if (opts.videoFile && !opts.muteOriginalAudio && opts.videoVolume > 0.01) {
      try {
        const vidArr = await opts.videoFile.arrayBuffer();
        const vidAudio = await decodeCtx.decodeAudioData(vidArr.slice(0));
        const src = offline.createBufferSource();
        src.buffer = vidAudio;
        const gain = offline.createGain();
        gain.gain.value = opts.videoVolume;
        src.connect(gain).connect(offline.destination);
        src.start(0, opts.trimStart, Math.min(durationSec, Math.max(0.1, vidAudio.duration - opts.trimStart)));
        hasAnySource = true;
      } catch {
        // Video might have no audio track or unsupported container audio codec
      }
    }

    if (opts.voiceoverBlob && opts.voiceoverVolume > 0.01) {
      try {
        const voArr = await opts.voiceoverBlob.arrayBuffer();
        const voAudio = await decodeCtx.decodeAudioData(voArr.slice(0));
        const src = offline.createBufferSource();
        src.buffer = voAudio;
        const gain = offline.createGain();
        gain.gain.value = opts.voiceoverVolume;
        src.connect(gain).connect(offline.destination);
        src.start(0, 0, Math.min(durationSec, voAudio.duration));
        hasAnySource = true;
      } catch {
        // skip unreadable voiceover audio
      }
    }

    if (!hasAnySource) return false;

    const mixed = await offline.startRendering();
    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => console.warn('AudioEncoder warning:', err),
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels: channels,
      bitrate: 128_000,
    });

    const chunkFrames = 1024;
    const ch0 = mixed.getChannelData(0);
    const ch1 = mixed.numberOfChannels > 1 ? mixed.getChannelData(1) : ch0;

    for (let offset = 0; offset < mixed.length; offset += chunkFrames) {
      const frameCount = Math.min(chunkFrames, mixed.length - offset);
      const planar = new Float32Array(frameCount * channels);
      planar.set(ch0.subarray(offset, offset + frameCount), 0);
      planar.set(ch1.subarray(offset, offset + frameCount), frameCount);

      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: frameCount,
        numberOfChannels: channels,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();
    }

    await audioEncoder.flush();
    audioEncoder.close();
    return true;
  } catch {
    return false;
  } finally {
    await decodeCtx.close().catch(() => {});
  }
}

/**
 * Renders the trimmed video with burned-in captions and mixed audio into a
 * true H.264/AAC MP4 file using WebCodecs + mp4-muxer.
 * Returns null if WebCodecs H.264 encoding is unsupported in the current browser.
 */
export async function exportVideoToMp4(opts: Mp4ExportOptions): Promise<Blob | null> {
  if (!isWebCodecsMp4Supported()) return null;

  const vid = opts.videoEl;
  // Ensure even dimensions required by H.264 encoders
  const rawW = vid.videoWidth || 1280;
  const rawH = vid.videoHeight || 720;
  const scale = Math.min(1, 1280 / rawW);
  const width = Math.max(2, Math.floor((rawW * scale) / 2) * 2);
  const height = Math.max(2, Math.floor((rawH * scale) / 2) * 2);
  const fps = 30;

  const videoSupport = await VideoEncoder.isConfigSupported({
    codec: 'avc1.42001f',
    width,
    height,
    bitrate: 3_000_000,
    framerate: fps,
  }).catch(() => ({ supported: false }));

  if (!videoSupport.supported) return null;

  const startSec = Math.max(0, opts.trimStart || 0);
  const endSec = opts.trimEnd > startSec ? opts.trimEnd : vid.duration || startSec + 1;
  const durationSec = Math.max(0.5, endSec - startSec);
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));

  // Pre-probe AAC availability so muxer header matches encoded streams
  const hasAac =
    typeof (window as unknown as { AudioEncoder?: unknown }).AudioEncoder !== 'undefined' &&
    Boolean(opts.voiceoverBlob || (opts.videoFile && !opts.muteOriginalAudio)) &&
    (
      await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 128_000,
      }).catch(() => ({ supported: false }))
    ).supported;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: 'avc',
      width,
      height,
    },
    ...(hasAac
      ? {
          audio: {
            codec: 'aac' as const,
            numberOfChannels: 2,
            sampleRate: 48000,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let encoderFailed = false;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: () => {
      encoderFailed = true;
    },
  });

  videoEncoder.configure({
    codec: 'avc1.42001f',
    width,
    height,
    bitrate: 3_000_000,
    framerate: fps,
  });

  const prevTime = vid.currentTime;
  vid.pause();

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (encoderFailed) return null;
      const t = startSec + i / fps;
      await seekVideoTo(vid, Math.min(endSec, t));

      ctx.drawImage(vid, 0, 0, width, height);
      const activeCap = opts.captions.find((c) => t >= c.startSec && t <= c.endSec);
      if (activeCap) {
        drawCaptionOverlay(ctx, width, height, activeCap, opts.captionStyle);
      }

      const timestampUs = Math.round((i / fps) * 1_000_000);
      const frame = new VideoFrame(canvas, { timestamp: timestampUs });
      videoEncoder.encode(frame, { keyFrame: i % 60 === 0 });
      frame.close();

      if (i % 5 === 0 || i === totalFrames - 1) {
        opts.onProgress?.(
          Math.round(((i + 1) / totalFrames) * (hasAac ? 85 : 98)),
          `Encoding MP4 frame ${i + 1}/${totalFrames}...`
        );
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();

    if (hasAac) {
      opts.onProgress?.(90, 'Mixing voiceover & original audio...');
      await encodeMixedAudioTrack(muxer, opts, durationSec);
    }

    opts.onProgress?.(98, 'Finalizing MP4 container...');
    muxer.finalize();
    const { buffer } = muxer.target;
    return new Blob([buffer], { type: 'video/mp4' });
  } catch (err) {
    console.warn('WebCodecs MP4 export failed, will fall back to WebM:', err);
    return null;
  } finally {
    await seekVideoTo(vid, prevTime).catch(() => {});
  }
}
