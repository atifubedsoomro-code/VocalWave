import { useEffect, useRef } from 'react';

interface LoadingWaveProps {
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  subtle?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { height: 42, bars: 28, amp: 11 },
  md: { height: 72, bars: 44, amp: 18 },
  lg: { height: 108, bars: 56, amp: 26 },
};

/**
 * Genuine 60fps acoustic harmonic loading wave drawn on HiDPI canvas.
 * Layers frequency bars with dual phase-shifted sine ribbons inside a smooth bell envelope.
 */
export function LoadingWave({
  size = 'md',
  label,
  subtle = false,
  className = '',
}: LoadingWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const config = SIZE_MAP[size];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(120, canvas.clientWidth || 280);
      const height = config.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    let rafId = 0;
    const startedAt = performance.now();

    const drawFrame = (now: number) => {
      const t = prefersReducedMotion ? 0.8 : (now - startedAt) / 1000;
      const w = Math.max(120, canvas.clientWidth || 280);
      const h = config.height;
      const midY = h / 2;
      const baseAlpha = subtle ? 0.45 : 1;

      ctx.clearRect(0, 0, w, h);

      // Soft traveling pulse envelope
      const pulseCenter = 0.5 + Math.sin(t * 1.45) * 0.22;

      // 1. Acoustic micro-bars riding a harmonic wave envelope
      const barCount = config.bars;
      const stepX = w / (barCount + 1);
      ctx.lineCap = 'round';
      for (let i = 1; i <= barCount; i++) {
        const u = i / (barCount + 1);
        const x = i * stepX;
        const edgeEnv = Math.sin(u * Math.PI);
        const focus = Math.exp(-Math.pow((u - pulseCenter) / 0.28, 2));
        const harm =
          Math.abs(Math.sin(u * Math.PI * 5 - t * 3.8)) * 0.55 +
          Math.abs(Math.cos(u * Math.PI * 9 + t * 2.4)) * 0.45;
        const barH = Math.max(
          2,
          (4 + harm * config.amp * (0.55 + focus * 0.9)) * edgeEnv
        );
        const alpha = (0.14 + edgeEnv * (0.28 + focus * 0.42)) * baseAlpha;

        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
        ctx.lineWidth = size === 'sm' ? 1.5 : 2;
        ctx.beginPath();
        ctx.moveTo(x, midY - barH * 0.5);
        ctx.lineTo(x, midY + barH * 0.5);
        ctx.stroke();
      }

      // 2. Dual crisp harmonic sine ribbons
      const ribbons = [
        { freq: 0.028, speed: 4.1, ampScale: 0.72, alpha: 0.8 * baseAlpha, width: 1.5 },
        { freq: 0.044, speed: -2.9, ampScale: 0.44, alpha: 0.34 * baseAlpha, width: 1 },
      ];

      for (const r of ribbons) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 3) {
          const u = x / w;
          const env = Math.sin(u * Math.PI);
          const focus = 0.65 + 0.55 * Math.exp(-Math.pow((u - pulseCenter) / 0.3, 2));
          const y =
            midY +
            Math.sin(x * r.freq - t * r.speed) * config.amp * r.ampScale * env * focus;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(255, 255, 255, ${r.alpha.toFixed(3)})`;
        ctx.lineWidth = r.width;
        ctx.stroke();
      }

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [config.amp, config.bars, config.height, size, subtle]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label || 'Loading'}
      className={`flex w-full flex-col items-center justify-center gap-2 ${className}`}
    >
      <canvas
        ref={canvasRef}
        style={{ height: `${config.height}px` }}
        className="block w-full"
        aria-hidden="true"
      />
      {label && (
        <span className="font-mono text-[11px] tracking-wide text-zinc-400">
          {label}
        </span>
      )}
    </div>
  );
}

interface LoadingWaveInlineProps {
  tone?: 'dark' | 'light';
  className?: string;
}

/**
 * Compact 4-bar acoustic wave for buttons and inline busy indicators.
 */
export function LoadingWaveInline({ tone = 'light', className = '' }: LoadingWaveInlineProps) {
  const barColor = tone === 'dark' ? 'bg-black' : 'bg-white';
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-3.5 items-center gap-[2px] vw-eq-active ${className}`}
    >
      <span className={`vw-eq-bar w-[2px] h-2 rounded-full ${barColor}`} />
      <span className={`vw-eq-bar w-[2px] h-3.5 rounded-full ${barColor}`} />
      <span className={`vw-eq-bar w-[2px] h-2.5 rounded-full ${barColor}`} />
      <span className={`vw-eq-bar w-[2px] h-1.5 rounded-full ${barColor}`} />
    </span>
  );
}
