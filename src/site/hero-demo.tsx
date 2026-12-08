import { useEffect, useMemo, useState } from 'react';
import { FEATURES } from './data';
import { Container, useCommands } from './ui';

const PICKS = ['/antiraid panic', '/antinuke lockdown', '/antinuke recover', '/joingate enable', '/backup diff', '/backup restore', '/modcenter queue', '/giveaway create', '/logs autosetup'];

/** A looping console that types real commands and shows each one's real description from the bot's registry. Nothing here is invented. */
export function HeroDemo() {
  const { data } = useCommands();
  const lines = useMemo(() => {
    const desc = new Map<string, string>(); for (const c of data?.categories ?? []) for (const g of c.groups) for (const x of g.cmds) desc.set(x.name, x.desc);
    const known = new Set(FEATURES.flatMap((f) => f.commands));
    return PICKS.filter((p) => known.has(p) && desc.has(p)).map((p) => ({ cmd: p, desc: desc.get(p)! }));
  }, [data]);
  const [i, setI] = useState(0), [n, setN] = useState(0), [done, setDone] = useState(false);
  const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce), (update: none)').matches;
  useEffect(() => {
    if (!lines.length || still) return;
    const cmd = lines[i % lines.length].cmd; let t: number;
    if (n < cmd.length) t = window.setTimeout(() => setN(n + 1), 55);
    else if (!done) t = window.setTimeout(() => setDone(true), 250);
    else t = window.setTimeout(() => { setI(i + 1); setN(0); setDone(false); }, 2600);
    return () => clearTimeout(t);
  }, [lines, i, n, done, still]);
  if (!lines.length) return null;
  const cur = lines[i % lines.length], shown = still ? lines.slice(0, 3) : [{ cmd: cur.cmd.slice(0, n), desc: cur.desc }];
  return (
    <section aria-label="ECLIPSE command preview" className="relative z-10 -mt-6 pb-6"><Container>
      <div className="mx-auto max-w-2xl overflow-hidden rounded-2xl border border-[#8B5CF6]/30 bg-[#0C0B10]/90 shadow-[0_30px_80px_-30px_rgba(139,92,246,.55)] backdrop-blur">
        <div className="flex items-center gap-2 border-b border-[#272333] px-4 py-3"><span className="h-2.5 w-2.5 rounded-full bg-rose-400/70" /><span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" /><span className="ml-3 text-xs text-[#71717A]">#mod-commands</span></div>
        <div className="min-h-[9.5rem] space-y-4 px-5 py-5 text-left" aria-live="off">
          {shown.map((s) => (
            <div key={s.cmd + (still ? '' : i)}>
              <p className="font-mono text-sm text-[#C4B5FD]"><span className="text-[#71717A]">&gt; </span>{s.cmd}{!still && !done && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-[#D946EF]" />}</p>
              {(still || done) && <p className="pop-in mt-2 border-l-2 border-[#8B5CF6] pl-3 text-sm leading-relaxed text-[#A1A1AA]">{s.desc}</p>}
            </div>
          ))}
        </div>
      </div>
    </Container></section>
  );
}
