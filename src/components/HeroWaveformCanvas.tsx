import { useEffect, useRef } from 'react';

interface HeroWaveformCanvasProps {
  active?: boolean;
}

export function HeroWaveformCanvas({ active = false }: HeroWaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let phase = 0;

    const renderFrame = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.floor(rect.width * dpr));
      const height = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      ctx.clearRect(0, 0, width, height);

      const waveCount = 3;
      const midY = height * 0.56;
      const speedFactor = active ? 0.045 : 0.018;
      phase += prefersReducedMotion ? 0 : speedFactor;

      for (let w = 0; w < waveCount; w++) {
        ctx.beginPath();
        const opacity = w === 0 ? 0.16 : w === 1 ? 0.09 : 0.05;
        ctx.strokeStyle = `rgba(255, 255, 255, ${opacity})`;
        ctx.lineWidth = (w === 0 ? 1.5 : 1) * dpr;

        const freq = 0.006 + w * 0.0025;
        const amp = (height * (active ? 0.24 : 0.15)) / (w + 1);

        for (let x = 0; x <= width; x += 6 * dpr) {
          const envelope = Math.sin((x / width) * Math.PI);
          const y =
            midY +
            Math.sin(x * freq + phase + w * 1.4) * amp * envelope +
            Math.cos(x * freq * 0.5 - phase * 0.8) * (amp * 0.35) * envelope;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-90"
    />
  );
}
