import { useEffect, useState } from 'react';

type Props = { gid: string; api: (url: string, init?: RequestInit) => Promise<any>; meta?: unknown; onError: (msg: string) => void };
type Honeypot = {
  on: boolean; channel: string | null; channelName: string | null; action: string; quarantineSet: boolean;
  total: number; recent: { ts: number; by: string; name: string | null; note: string }[];
};
const ACTION: Record<string, string> = { ban: 'Ban and delete messages', kick: 'Kick', strip: 'Remove roles', quarantine: 'Quarantine' };
const card = 'rounded-2xl border border-white/[0.075] bg-[var(--ecl-panel)] p-5';

/** Real honeypot state and detections. Setup stays in Discord (/honeypot setup, /honeypot action, /honeypot disable) so every change is audited there. */
export default function HoneypotPanel({ gid, api, onError }: Props) {
  const [d, setD] = useState<Honeypot | null>(null);
  useEffect(() => {
    let live = true;
    api(`/api/dash/guild/${gid}/honeypot`).then((r) => live && setD(r)).catch((e) => onError(e.message));
    return () => { live = false; };
  }, [gid]);

  if (!d) return <div className={card}><p className="text-sm text-slate-400">Loading honeypot…</p></div>;
  return (
    <div className="space-y-6">
      <header>
        <div className="text-xs font-semibold uppercase tracking-[.16em] text-amber-400">Protection / Honeypot</div>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">Honeypot trap</h2>
        <p className="mt-1 text-sm text-slate-400">A hidden channel that punishes anyone who posts in it. Staff and whitelisted members are exempt.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h3 className="mb-4 font-semibold text-white">Current setup</h3>
          <dl className="divide-y divide-white/[0.06] text-sm">
            <div className="flex justify-between py-3"><dt className="text-slate-400">Status</dt><dd className={d.on ? 'text-emerald-400' : 'text-slate-300'}>{d.on ? 'On' : 'Off'}</dd></div>
            <div className="flex justify-between py-3"><dt className="text-slate-400">Trap channel</dt><dd className="text-white">{d.channelName ? `#${d.channelName}` : d.channel ? 'Channel no longer exists' : 'Not set'}</dd></div>
            <div className="flex justify-between py-3"><dt className="text-slate-400">Punishment</dt><dd className="text-white">{ACTION[d.action] ?? d.action}</dd></div>
            <div className="flex justify-between py-3"><dt className="text-slate-400">Detections recorded</dt><dd className="font-mono text-white">{d.total}</dd></div>
          </dl>
          {d.action === 'quarantine' && !d.quarantineSet && <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">No quarantine role is set, so offenders will only be flagged. Set one in Quarantine.</p>}
          <p className="mt-4 text-xs text-slate-500">To change the setup, use <code className="text-violet-300">/honeypot setup</code>, <code className="text-violet-300">/honeypot action</code> or <code className="text-violet-300">/honeypot disable</code> in Discord.</p>
        </section>

        <section className={card}>
          <h3 className="mb-1 font-semibold text-white">Recent detections</h3>
          <p className="mb-4 text-xs text-slate-500">Recorded in the security incident log. The newest 25 are shown.</p>
          {!d.recent.length ? <p className="text-sm text-slate-400">No one has triggered the trap.</p> : (
            <ul className="space-y-2.5">
              {d.recent.map((r, i) => (
                <li key={i} className="rounded-xl border border-white/[0.06] p-3.5 text-xs">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-medium text-white">{r.name ?? r.by}</span>
                    <time className="text-slate-500">{new Date(r.ts).toLocaleString()}</time>
                  </div>
                  <p className="text-slate-400">{r.note}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
