import { useEffect, useState, type ReactNode } from 'react';

const SNOWFLAKES = Array.from({ length: 26 }, (_, i) => ({
  id: i,
  left: (i * 37 + 11) % 100,
  delay: -((i * 13) % 19),
  duration: 13 + ((i * 7) % 12),
  size: 8 + ((i * 5) % 9),
  drift: ((i * 17) % 90) - 45,
}));

export function ChristmasMode({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(() => {
    try { return window.localStorage.getItem('eclipse-christmas-mode') === 'on'; }
    catch { return false; }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('eclipse-christmas', enabled);
    try { window.localStorage.setItem('eclipse-christmas-mode', enabled ? 'on' : 'off'); } catch { /* storage is optional */ }
    return () => document.documentElement.classList.remove('eclipse-christmas');
  }, [enabled]);

  return (
    <>
      {children}
      {enabled && (
        <div className="ecl-snowfall" aria-hidden="true">
          {SNOWFLAKES.map((flake) => (
            <span key={flake.id} style={{
              left: `${flake.left}%`,
              animationDelay: `${flake.delay}s`,
              animationDuration: `${flake.duration}s`,
              fontSize: `${flake.size}px`,
              '--snow-drift': `${flake.drift}px`,
            } as React.CSSProperties}>✦</span>
          ))}
        </div>
      )}
      <button
        type="button"
        className={`ecl-christmas-toggle ${enabled ? 'is-active' : ''}`}
        aria-pressed={enabled}
        aria-label={enabled ? 'Turn Christmas mode off' : 'Turn Christmas mode on'}
        onClick={() => setEnabled((value) => !value)}
      >
        <span aria-hidden="true">{enabled ? '🎄' : '❄️'}</span>
        <span>{enabled ? 'Christmas on' : 'Christmas mode'}</span>
      </button>
    </>
  );
}
