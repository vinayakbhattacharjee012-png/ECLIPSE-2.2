import { useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { api } from './api';
import { Container } from './ui';

interface Srv { name: string; icon: string | null; members: number }
const CARD_W = 232, SPEED = 45; // px per card incl. gap, px per second

function Card({ s }: { s: Srv }) {
  const [bad, setBad] = useState(false);
  return (
    <li className="group flex h-14 w-[220px] shrink-0 items-center gap-3 rounded-xl border border-[#272333] bg-white/[0.03] px-3 transition-colors hover:border-[#8B5CF6]/60 hover:bg-[#8B5CF6]/10">
      {s.icon && !bad
        ? <img src={s.icon} alt="" width={36} height={36} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBad(true)} className="h-9 w-9 shrink-0 rounded-full bg-[#17171D] object-cover ring-1 ring-white/10 transition-transform group-hover:scale-105" />
        : <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#8B5CF6]/20 text-sm font-bold text-[#C4B5FD]">{[...s.name][0]?.toUpperCase() ?? '?'}</span>}
      <span className="min-w-0"><span className="block truncate text-sm font-medium text-white">{s.name}</span><span className="block text-xs text-[#A1A1AA]">{s.members.toLocaleString()} members</span></span>
    </li>
  );
}

/** Server showcase: real names, icons and member counts from the bot, largest first. Hidden when there is nothing real to show. */
export function ShowcaseMarquee() {
  const [items, setItems] = useState<Srv[] | null>(null), [paused, setPaused] = useState(false);
  useEffect(() => {
    const c = new AbortController(); let alive = true;
    const load = () => api<{ items: Srv[] }>('/api/public/showcase', { signal: c.signal, retries: 1 }).then((d) => alive && setItems((old) => JSON.stringify(old) === JSON.stringify(d.items) ? old : d.items)).catch(() => alive && setItems((old) => old ?? []));
    load(); const t = setInterval(load, 5 * 60_000);
    return () => { alive = false; c.abort(); clearInterval(t); };
  }, []);
  if (!items?.length) return items === null ? <div aria-hidden className="h-[104px]" /> : null; // reserve height while loading; render nothing if there is no real data
  const reps = Math.max(1, Math.ceil(1800 / (items.length * CARD_W))), list = Array.from({ length: reps }, () => items).flat(), dur = Math.round((list.length * CARD_W) / SPEED);
  const row = (hidden: boolean) => <ul aria-hidden={hidden || undefined} className="flex shrink-0 gap-3 pr-3">{list.map((s, i) => <Card key={i} s={s} />)}</ul>;
  return (
    <section aria-label="Servers protected by ECLIPSE" className="relative border-y border-[#272333] bg-[#0C0B10] py-6">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#8B5CF6] to-transparent opacity-70" />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_120%_at_50%_0%,rgba(139,92,246,.12),transparent)]" />
      <Container className="relative mb-3 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#A78BFA]">Trusted by communities</h2>
        <button type="button" onClick={() => setPaused((p) => !p)} aria-pressed={paused} aria-label={paused ? 'Play scrolling' : 'Pause scrolling'} className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-white/[0.07] hover:text-white">{paused ? <Play size={14} /> : <Pause size={14} />}</button>
      </Container>
      <div className="showcase relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]" data-paused={paused || undefined}>
        <div className="showcase-track flex w-max" style={{ ['--dur' as string]: `${dur}s` }}>{row(false)}{row(true)}</div>
      </div>
    </section>
  );
}
