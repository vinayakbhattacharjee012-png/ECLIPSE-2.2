import { useEffect, useState } from 'react';

type Props = { gid: string; api: (url: string, init?: RequestInit) => Promise<any>; meta?: unknown; onError: (msg: string) => void };
type Invites = {
  on: boolean; logChannel: string | null;
  totals: { joins: number; left: number; fake: number; rejoins: number };
  vanity: number; unknown: number;
  top: { id: string; name: string | null; joins: number; active: number; left: number; fake: number; rejoins: number }[];
};
const card = 'rounded-2xl border border-white/[0.075] bg-[var(--ecl-panel)] p-5';
const stat = 'rounded-xl border border-white/[0.07] p-4';

/** Real invite tracking. Turned on and off with /invitelog in Discord; this page shows what has been recorded. */
export default function InvitesPanel({ gid, api, onError }: Props) {
  const [d, setD] = useState<Invites | null>(null);
  const load = () => api(`/api/dash/guild/${gid}/invites`).then(setD).catch((e) => onError(e.message));
  useEffect(() => { void load(); }, [gid]);

  if (!d) return <div className={card}><p className="text-sm text-slate-400">Loading invites…</p></div>;
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[.16em] text-violet-300">Community / Invites</div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">Invite tracking</h2>
          <p className="mt-1 text-sm text-slate-400">Who brought members in, how many stayed, and how many left quickly. Counts start from when tracking was turned on.</p>
        </div>
        <button type="button" onClick={() => void load()} className="rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08]">↻ Refresh</button>
      </header>

      {!d.on && <p className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 text-sm text-slate-300">Tracking is off. Turn it on in Discord with <code className="text-violet-300">/invitelog</code>.</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={stat}><div className="text-xs text-slate-500">Joins</div><div className="mt-2 text-2xl font-semibold text-white">{d.totals.joins}</div></div>
        <div className={stat}><div className="text-xs text-slate-500">Left</div><div className="mt-2 text-2xl font-semibold text-rose-400">{d.totals.left}</div></div>
        <div className={stat}><div className="text-xs text-slate-500">Left within 10 min</div><div className="mt-2 text-2xl font-semibold text-amber-400">{d.totals.fake}</div></div>
        <div className={stat}><div className="text-xs text-slate-500">Rejoins</div><div className="mt-2 text-2xl font-semibold text-slate-200">{d.totals.rejoins}</div></div>
      </div>
      <p className="text-xs text-slate-500">Joins via the vanity URL: {d.vanity} · Joins through an unknown invite: {d.unknown}</p>

      <section className={card}>
        <h3 className="mb-4 font-semibold text-white">Top inviters</h3>
        {!d.top.length ? <p className="text-sm text-slate-400">No invites recorded yet.</p> : (
          <ul className="divide-y divide-white/[0.06]">
            {d.top.map((t, i) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span className="text-white"><span className="mr-3 font-mono text-slate-500">{i + 1}.</span>{t.name ?? t.id}</span>
                <span className="font-mono text-xs text-slate-300">{t.active} active · {t.joins} joined · {t.left} left</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
