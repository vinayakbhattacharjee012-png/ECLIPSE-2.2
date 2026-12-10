import { useEffect, useState } from 'react';

type Props = { gid: string; api: (url: string, init?: RequestInit) => Promise<any>; meta?: unknown; onError: (msg: string) => void };
type Analytics = {
  series: { date: string; total: number }[];
  totals: { today: number; week: number; month: number };
  top: { feature: string; n: number }[];
  capped: boolean;
};
const card = 'rounded-2xl border border-white/[0.075] bg-[var(--ecl-panel)] p-5';
const stat = 'rounded-xl border border-white/[0.07] p-4';

/** Bot activity from the server's action log (commands, moderation and automation). It does not count chat messages, because the bot does not store them. */
export default function MessageTrackerPanel({ gid, api, onError }: Props) {
  const [a, setA] = useState<Analytics | null>(null);
  const load = () => api(`/api/dash/guild/${gid}/analytics?days=30`).then(setA).catch((e) => onError(e.message));
  useEffect(() => { void load(); }, [gid]);

  if (!a) return <div className={card}><p className="text-sm text-slate-400">Loading activity…</p></div>;
  const peak = Math.max(1, ...a.series.map((s) => s.total));
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[.16em] text-violet-300">Overview / Bot activity</div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">Bot activity</h2>
          <p className="mt-1 text-sm text-slate-400">Actions ECLIPSE took or ran on this server over the last 30 days. Chat messages are not stored, so they are not counted here.</p>
        </div>
        <button type="button" onClick={() => void load()} className="rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08]">↻ Refresh</button>
      </header>

      <div className="grid grid-cols-3 gap-3">
        <div className={stat}><div className="text-xs text-slate-500">Today</div><div className="mt-2 text-2xl font-semibold text-white">{a.totals.today}</div></div>
        <div className={stat}><div className="text-xs text-slate-500">Last 7 days</div><div className="mt-2 text-2xl font-semibold text-white">{a.totals.week}</div></div>
        <div className={stat}><div className="text-xs text-slate-500">Last 30 days</div><div className="mt-2 text-2xl font-semibold text-white">{a.totals.month}</div></div>
      </div>
      {a.capped && <p className="text-xs text-amber-300">Showing the most recent 5,000 actions only.</p>}

      <section className={card}>
        <h3 className="mb-4 font-semibold text-white">Actions per day</h3>
        <div className="flex h-40 items-end gap-1" role="img" aria-label="Bar chart of bot actions per day for the last 30 days">
          {a.series.map((s) => (
            <div key={s.date} title={`${s.date}: ${s.total}`} className="flex-1 rounded-t bg-violet-500/70" style={{ height: `${(s.total / peak) * 100}%`, minHeight: s.total ? 3 : 0 }} />
          ))}
        </div>
      </section>

      <section className={card}>
        <h3 className="mb-4 font-semibold text-white">Most used features</h3>
        {!a.top.length ? <p className="text-sm text-slate-400">No activity in the last 30 days.</p> : (
          <ul className="divide-y divide-white/[0.06]">
            {a.top.map((t) => <li key={t.feature} className="flex justify-between py-2.5 text-sm"><span className="font-mono text-slate-200">{t.feature}</span><span className="font-mono text-slate-400">{t.n}</span></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
