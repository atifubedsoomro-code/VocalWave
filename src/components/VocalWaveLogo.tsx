interface VocalWaveLogoProps {
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
  className?: string;
}

export function VocalWaveLogo({
  size = 'sm',
  active = false,
  className = '',
}: VocalWaveLogoProps) {
  const dimensions =
    size === 'lg' ? 'size-14' : size === 'md' ? 'size-9' : 'size-7';

  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={`${dimensions} shrink-0 ${active ? 'vw-eq-active' : ''} ${className}`}
    >
      <rect
        x="1"
        y="1"
        width="34"
        height="34"
        rx="9"
        fill="#121215"
        stroke="#27272a"
        strokeWidth="1.2"
      />
      <rect className="vw-eq-bar" x="7" y="12" width="2.5" height="14" rx="1.25" fill="#ffffff" />
      <rect className="vw-eq-bar" x="11.5" y="8" width="2.5" height="18" rx="1.25" fill="#ffffff" />
      <rect className="vw-eq-bar" x="16" y="6" width="2.5" height="20" rx="1.25" fill="#ffffff" />
      <rect className="vw-eq-bar" x="20.5" y="9" width="2.5" height="17" rx="1.25" fill="#ffffff" />
      <rect className="vw-eq-bar" x="25" y="13" width="2.5" height="13" rx="1.25" fill="#ffffff" />
    </svg>
  );
}
