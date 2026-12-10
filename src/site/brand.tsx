import { useId } from 'react';

/**
 * The ECLIPSE mark: a thin orbit ring, a dark disc and a violet crescent with a soft glow.
 * Animation is CSS-only (see site.css, `.em-*`) and is turned off for reduced motion.
 * Pass `animate` only where it is the hero; the navigation uses the still mark.
 */
export function EclipseMark({ size = 40, animate = false, className }: { size?: number; animate?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const g = `em-g-${uid}`, m = `em-m-${uid}`, f = `em-f-${uid}`;
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={className} role="img" aria-label="ECLIPSE" focusable="false">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#C4B5FD" />
          <stop offset=".5" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#E879F9" />
        </linearGradient>
        <mask id={m}>
          <rect width="200" height="200" fill="#fff" />
          <circle cx="132" cy="86" r="66" fill="#000" />
        </mask>
        <filter id={f} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>
      <circle className={animate ? 'em-ring' : undefined} cx="100" cy="100" r="92" fill="none" stroke="#A78BFA" strokeOpacity=".4" strokeWidth="1.6" />
      <circle cx="100" cy="100" r="62" fill="#0B0A12" />
      <g className={animate ? 'em-cres' : undefined}>
        <circle className={animate ? 'em-glow' : undefined} cx="100" cy="100" r="70" fill={`url(#${g})`} mask={`url(#${m})`} filter={`url(#${f})`} opacity=".45" />
        <circle cx="100" cy="100" r="70" fill={`url(#${g})`} mask={`url(#${m})`} />
      </g>
    </svg>
  );
}

/** Mark plus the spaced ECLIPSE wordmark. In `animate` mode the letters reveal one after another. */
export function EclipseLogo({ size = 96, animate = false, className }: { size?: number; animate?: boolean; className?: string }) {
  const letters = 'ECLIPSE'.split('');
  return (
    <div className={['flex flex-col items-center gap-4', className].filter(Boolean).join(' ')}>
      <EclipseMark size={size} animate={animate} />
      <div aria-hidden className="font-display text-sm font-semibold tracking-[.32em] text-white sm:text-base" style={{ paddingLeft: '.32em' }}>
        {letters.map((l, i) => (
          <span key={i} className={animate ? 'em-letter' : undefined} style={animate ? { animationDelay: `${1000 + i * 80}ms` } : undefined}>{l}</span>
        ))}
      </div>
    </div>
  );
}
