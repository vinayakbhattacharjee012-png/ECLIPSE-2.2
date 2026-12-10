import { useEffect, useState } from 'react';

type Health = { ok: boolean; status: string; botState: string; uptimeSec: number; guilds: number | null; pingMs: number | null; rssMb: number };
const card = 'rounded-2xl border border-white/[0.075] bg-[var(--ecl-panel)] p-5';
const fmtUptime = (s: number) => `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h ${Math.floor((s % 3600) / 60)}m`;

/** Live numbers from the public health endpoint. Refreshes every 30 seconds and stops when the page is left. */
export default function SystemHealth() {
  const [h, setH] = useState<Health | null>(null), [err, setErr] = useState(false);
  const load = () => fetch('/health', { cache: 'no-store' }).then((r) => r.json()).then((j) => { setH(j); setErr(false); }).catch(() => setErr(true));
  useEffect(() => { void load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, []);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[.16em] text-violet-300">System / Health</div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">System health</h2>
          <p className="mt-1 text-sm text-slate-400">Live status of the bot and the web service. Checked every 30 seconds.</p>
        </div>
        <button type="button" onClick={() => void load()} className="rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08]">↻ Check now</button>
      </header>
      {err && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">Could not reach the health endpoint.</p>}
      {!h && !err && <div className={card}><p className="text-sm text-slate-400">Checking…</p></div>}
      {h && (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {[
            ['Bot', h.botState === 'ready' ? 'Online' : h.botState],
            ['Web service', h.ok ? 'Responding' : 'Error'],
            ['Uptime since last start', fmtUptime(h.uptimeSec)],
            ['Servers the bot is in', h.guilds ?? '—'],
            ['Gateway ping', h.pingMs == null ? '—' : `${h.pingMs} ms`],
            ['Memory in use', `${h.rssMb} MB`],
          ].map(([k, v]) => (
            <div key={String(k)} className="rounded-xl border border-white/[0.07] p-4"><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-2 text-lg font-semibold text-white">{v}</dd></div>
          ))}
        </dl>
      )}
    </div>
  );
}
