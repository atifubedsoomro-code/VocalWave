import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ArrowRight, Check } from 'lucide-react';

interface SplitActionButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string;
  icon: ReactNode;
  success?: boolean;
  variant?: 'primary' | 'glass' | 'subtle';
}

/**
 * Button 1 — Chris-style Split-Slide Action Button:
 * Label slides out left while the right icon zone smoothly expands across the entire button with elastic overshoot.
 */
export function SplitActionButton({
  label,
  icon,
  success = false,
  variant = 'primary',
  className = '',
  ...props
}: SplitActionButtonProps) {
  const surface =
    variant === 'primary'
      ? 'bg-white text-black hover:bg-zinc-100'
      : variant === 'glass'
        ? 'vw-glass-subtle text-white hover:border-white/35'
        : 'border border-white/15 bg-white/[0.06] text-white hover:border-white/40';

  const successStyle = success ? '!bg-emerald-500 !text-black !border-emerald-400 is-success' : '';

  return (
    <button
      type="button"
      data-no-wave="true"
      className={`vw-btn-split min-h-[44px] rounded-lg pl-4 pr-2 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-40 ${surface} ${successStyle} ${className}`}
      {...props}
    >
      <span className="vw-btn-split-label">{label}</span>
      <span className="vw-btn-split-icon" aria-hidden="true">
        {success ? <Check className="size-4" /> : icon}
      </span>
    </button>
  );
}

interface InteractiveCtaButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string;
  hoverLabel?: string;
  icon?: ReactNode;
  variant?: 'light' | 'dark';
}

/**
 * Button 2 — Dribbble Book-a-Call Smooth Interactive Capsule CTA:
 * Leading magnetic icon orb + kinetic dual-track vertical text roll + diagonal light sheen sweep.
 */
export function InteractiveCtaButton({
  label,
  hoverLabel,
  icon,
  variant = 'light',
  className = '',
  ...props
}: InteractiveCtaButtonProps) {
  const surface =
    variant === 'light'
      ? 'bg-white text-black border border-white'
      : 'vw-glass-stage text-white border border-white/25 hover:border-white/50';

  const orbSurface =
    variant === 'light'
      ? 'bg-black text-white'
      : 'bg-white text-black';

  return (
    <button
      type="button"
      data-no-wave="true"
      className={`vw-btn-cta min-h-[44px] py-2 pl-2 pr-4 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-40 ${surface} ${className}`}
      {...props}
    >
      <span className={`vw-cta-orb size-7 shrink-0 ${orbSurface}`} aria-hidden="true">
        {icon || <ArrowRight className="size-3.5" />}
      </span>
      <span className="vw-cta-text-track">
        <span className="vw-cta-text-inner">
          <span>{label}</span>
          <span aria-hidden="true">{hoverLabel || label}</span>
        </span>
      </span>
    </button>
  );
}
