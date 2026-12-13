import { useCallback, useEffect, useState } from 'react';

type Status = 'connected' | 'connecting' | 'stopped' | 'not_configured' | 'error';
type Item = { id: string; name: string; description: string; status: Status; detail: string; permissions: string[]; since: number | null; error: string | null; manageTab: 'credentials' | null };

const card = 'rounded-2xl border border-white/[0.075] bg-[var(--ecl-panel)] p-5';
const BADGE: Record<Status, [string, string]> = {
  connected: ['Connected', 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'],
  connecting: ['Connecting', 'border-amber-500/30 bg-amber-500/10 text-amber-300'],
  stopped: ['Stopped', 'border-amber-500/30 bg-amber-500/10 text-amber-300'],
  not_configured: ['Not configured', 'border-white/10 bg-white/[0.04] text-slate-300'],
  error: ['Error', 'border-red-500/30 bg-red-500/10 text-red-300'],
};

/** Operator-only. Shows the services this deployment really uses; nothing here is a secret, and nothing is listed that is not wired in. */
export function Integrations({ sessionToken, onManage }: { sessionToken: string | null; onManage: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null), [err, setErr] = useState('');
  const load = useCallback(() => {
    if (!sessionToken) return;
    fetch('/api/operator/integrations', { headers: { Authorization: `Bearer ${sessionToken}` }, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Request failed (${r.status})`))))
      .then((d) => { setItems(d.integrations); setErr(''); })
      .catch((e: Error) => setErr(e.message));
  }, [sessionToken]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[.16em] text-violet-300">Operator / Integrations</div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">Integrations</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">The services this deployment uses and whether each one is working. Only services built into ECLIPSE are listed, and no keys or tokens are shown here.</p>
        </div>
        <button type="button" onClick={load} className="rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08]">↻ Refresh</button>
      </header>
      {err && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">Could not load integrations: {err}</p>}
      {!items && !err && <div className={card} aria-busy="true"><p className="text-sm text-slate-400">Loading…</p></div>}
      {items && (
        <ul className="grid gap-4 lg:grid-cols-2">
          {items.map((i) => {
            const [label, tone] = BADGE[i.status];
            return (
              <li key={i.id} className={card}>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-semibold text-white">{i.name}</h3>
                  <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium ${tone}`}>{label}</span>
                </div>
                <p className="mt-1 text-sm text-slate-400">{i.description}</p>
                <p className="mt-3 text-sm text-slate-200">{i.detail}</p>
                {i.since && <p className="mt-1 text-xs text-slate-500">Healthy since {new Date(i.since).toLocaleString()}</p>}
                {i.error && <p role="alert" className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{i.error}</p>}
                <div className="mt-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Access</div>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-slate-400">{i.permissions.map((p) => <li key={p}>{p}</li>)}</ul>
                </div>
                {i.manageTab ? <button type="button" onClick={onManage} className="mt-4 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.08]">Open Secrets &amp; Connect</button>
                  : <p className="mt-4 text-xs text-slate-500">Set in the host’s environment variables, not in this console.</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
