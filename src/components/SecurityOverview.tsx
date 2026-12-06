import { useState } from 'react';
import { Empty, Head, Notice, Skeleton, Stat, ago, box, btn, useLoad } from './AdminPanels';
import { toast } from './Toast';

type Api = (url: string, init?: RequestInit) => Promise<any>;
const tone = (n: number) => (n >= 80 ? 'text-emerald-300' : n >= 50 ? 'text-amber-300' : 'text-rose-300');

/** Read-only security summary: every figure comes from the Anti-Nuke, Anti-Raid, AutoMod and Doomsday records. */
function IncidentCenter({ gid, api, onError }: { gid: string; api: Api; onError: (m: string) => void }) {
  const [d, load] = useLoad<any>(gid, api, 'incidents', onError);
  const [q, setQ] = useState(''), [guard, setGuard] = useState(''), [st, setSt] = useState(''), [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [note, setNote] = useState(''), [ev, setEv] = useState({ url: '', description: '' }), [err, setErr] = useState('');
  if (!d) return <Skeleton />;
  const k = q.trim().toLowerCase(), items = d.items.filter((x: any) => (!guard || x.guard === guard) && (!st || (st === 'fp' ? x.fp : !x.fp)) && (!k || `${x.name ?? ''} ${x.by} ${x.note} ${x.label}`.toLowerCase().includes(k)));
  const cur = d.items.find((x: any) => x.id === open);
  const act = async (kind: string, body: object, done?: () => void) => {
    setBusy(true); setErr('');
    try { await api(`/api/dash/guild/${gid}/incidents/${encodeURIComponent(open!)}/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); done?.(); toast('ok', 'Saved.'); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const field = 'rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <input aria-label="Search incidents" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search actor, guard or note" className={`${field} min-w-[220px] flex-1`} />
        <select aria-label="Guard" value={guard} onChange={(e) => setGuard(e.target.value)} className={field}><option value="">All guards</option>{d.guards.map((g: any) => <option key={g.key} value={g.key}>{g.label}</option>)}</select>
        <select aria-label="Review status" value={st} onChange={(e) => setSt(e.target.value)} className={field}><option value="">All</option><option value="fp">False positives</option><option value="real">Not marked</option></select>
      </div>
      {!items.length ? <Empty t={d.items.length ? 'No incidents match.' : 'No incidents recorded.'} /> : (
        <div className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['When', 'Guard', 'Actor', 'Review', 'Evidence'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>{items.map((x: any) => <tr key={x.id} tabIndex={0} onClick={() => setOpen(x.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(x.id)} className="cursor-pointer border-t border-white/[0.06] text-slate-200 hover:bg-white/[0.03]"><td className="px-4 py-3 whitespace-nowrap">{ago(x.ts)}</td><td className="px-4 py-3">{x.label}</td><td className="px-4 py-3">{x.name ?? x.by}</td><td className="px-4 py-3">{x.fp ? 'False positive' : '—'}</td><td className="px-4 py-3">{x.evidence.length || '—'}</td></tr>)}</tbody></table></div>)}
      {cur && (
        <div role="dialog" aria-label="Incident details" className={`${box} space-y-4 p-5`}>
          <div className="flex items-start justify-between"><h3 className="text-lg font-semibold text-white">{cur.label}</h3><button className={btn} onClick={() => setOpen(null)}>Close</button></div>
          <div className="grid gap-2 text-sm text-slate-300 sm:grid-cols-2"><div>Actor: <b className="text-white">{cur.name ?? cur.by}</b> <span className="font-mono text-xs text-slate-500">{cur.by}</span></div><div>Detected: {new Date(cur.ts).toLocaleString()}</div></div>
          <div className="text-sm text-slate-300"><div className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">What was recorded</div>{cur.note || 'No details were recorded.'}</div>
          {cur.fp && <Notice kind="ok">Marked a false positive by {cur.fp.name ?? cur.fp.by}{cur.fp.note ? `: ${cur.fp.note}` : ''}. Consider raising this guard's limit or adding the actor to the trusted list.</Notice>}
          <div><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Evidence</div>
            {cur.evidence.length ? <ul className="space-y-1 text-sm">{cur.evidence.map((e: any) => <li key={e.ts}><a href={e.url} target="_blank" rel="noreferrer noopener" className="break-all text-violet-300 underline">{e.url}</a> {e.desc && <span className="text-slate-400">— {e.desc}</span>}<div className="text-xs text-slate-500">{e.name ?? e.by} · {ago(e.ts)}</div></li>)}</ul> : <div className="text-sm text-slate-500">No evidence attached. The bot keeps the guard, actor and time only.</div>}</div>
          {d.canOperate ? (
            <div className="space-y-3 border-t border-white/[0.06] pt-4">
              {err && <Notice kind="err">{err}</Notice>}
              <div className="flex flex-wrap gap-2"><input aria-label="Evidence link" value={ev.url} onChange={(e) => setEv({ ...ev, url: e.target.value })} placeholder="https://…" className={`${field} min-w-[200px] flex-1`} /><input aria-label="Evidence description" maxLength={200} value={ev.description} onChange={(e) => setEv({ ...ev, description: e.target.value })} placeholder="Description" className={`${field} min-w-[140px] flex-1`} /><button className={btn} disabled={busy || !ev.url.trim()} onClick={() => act('evidence', ev, () => setEv({ url: '', description: '' }))}>Attach evidence</button></div>
              <div className="flex flex-wrap gap-2"><input aria-label="False positive note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why was this a false positive? (optional)" className={`${field} min-w-[220px] flex-1`} />
                {cur.fp ? <button className={btn} disabled={busy} onClick={() => act('fp', { clear: true })}>Clear false-positive mark</button> : <button className={btn} disabled={busy} onClick={() => act('fp', { note }, () => setNote(''))}>Mark as false positive</button>}</div>
            </div>) : <p className="text-xs text-slate-500">Only the owner or a trusted operator can review incidents.</p>}
        </div>)}
    </div>
  );
}

export function SecurityOverview({ gid, api, onError, go }: { gid: string; api: Api; onError: (m: string) => void; go: (t: string) => void }) {
  const [d] = useLoad<any>(gid, api, 'secoverview', onError), [tab, setTab] = useState<'overview' | 'incidents'>('overview');
  if (!d) return <div className="space-y-6"><Head t="Security Overview" s="Protection coverage and incidents." /><Skeleton /></div>;
  const missing = d.perms.filter((p: any) => !p.has);
  return (
    <div className="space-y-6">
      <Head t="Security Center" s="What is protecting this server, what is not, and what has been caught." />
      <div role="tablist" className="flex gap-1 border-b border-white/10">{([['overview', 'Overview'], ['incidents', 'Incident Center']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-4 py-2 text-sm ${tab === k ? 'border-b-2 border-violet-400 text-white' : 'text-slate-400 hover:text-white'}`}>{l}</button>)}</div>
      {tab === 'incidents' ? <IncidentCenter gid={gid} api={api} onError={onError} /> : <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat l="Security score" v={<span className={tone(d.score)}>{d.score}/100</span>} />
        <Stat l="Incidents (7 days)" v={d.incidents.d7} warn={d.incidents.d7 > 0} onClick={() => go('shield')} />
        <Stat l="Incidents (30 days)" v={d.incidents.d30} onClick={() => go('shield')} />
        <Stat l="Doomsday level" v={['Normal', 'Alert', 'Defcon', 'Doomsday'][d.doomsday]} warn={d.doomsday > 0} onClick={() => go('doomsday')} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${box} p-5`} aria-label="Score breakdown"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">How the score is made</h3>
          <ul className="space-y-2 text-sm">{d.parts.map((p: any) => <li key={p.label} className="flex items-center justify-between gap-3 text-slate-300"><span><span aria-hidden>{p.ok ? '✅' : '⬜'}</span> {p.label}</span><span className="text-xs text-slate-500">{p.ok ? `+${p.weight}` : `0 of ${p.weight}`}</span></li>)}</ul>
          <p className="mt-3 text-xs text-slate-500">A checklist of what is switched on. It does not predict attacks.</p></section>
        <section className={`${box} p-5`} aria-label="Bot permissions"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Discord permissions the bot has</h3>
          <ul className="grid grid-cols-2 gap-2 text-sm">{d.perms.map((p: any) => <li key={p.name} className={p.has ? 'text-slate-300' : 'text-rose-300'}><span aria-hidden>{p.has ? '✅' : '❌'}</span> {p.name}</li>)}</ul>
          {missing.length > 0 && <p className="mt-3 text-xs text-amber-300">Missing: {missing.map((p: any) => p.name).join(', ')}. Protections that need them cannot act until the bot role has them.</p>}</section>
      </div>
      <section className={`${box} overflow-x-auto`} aria-label="Protection coverage"><div className="px-5 pt-5 text-xs font-semibold uppercase tracking-wider text-slate-500">Protection coverage · {d.config.on ? 'Anti-Nuke armed' : 'Anti-Nuke paused'} · punishment: {d.config.punish}</div>
        <table className="mt-3 w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Guard', 'Severity', 'Trips at', 'Hits (30d)'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>{d.guards.map((g: any) => <tr key={g.key} className="border-t border-white/[0.06] text-slate-200"><td className="px-4 py-2.5">{g.label}</td><td className="px-4 py-2.5">{g.severity}</td><td className="px-4 py-2.5 text-slate-400">{g.immediate ? 'first occurrence' : `>${g.limit} in ${g.windowSec}s`}</td><td className="px-4 py-2.5">{g.hits30d}</td></tr>)}</tbody></table></section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${box} p-5`} aria-label="Repeat actors"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Repeat actors (30 days)</h3>
          {d.incidents.repeat.length ? <ul className="space-y-1 text-sm text-slate-300">{d.incidents.repeat.map((r: any) => <li key={r.id} className="flex justify-between"><span>{r.name}</span><span className="text-slate-500">{r.n} incidents</span></li>)}</ul> : <div className="text-sm text-slate-500">No one has tripped a guard more than once.</div>}</section>
        <section className={`${box} p-5`} aria-label="Recent incidents"><h3 className="mb-3 flex justify-between text-xs font-semibold uppercase tracking-wider text-slate-500"><span>Recent incidents</span><button className="normal-case text-violet-300 hover:underline" onClick={() => go('shield')}>Full feed & trusted list</button></h3>
          {d.incidents.recent.length ? <ul className="space-y-2 text-sm text-slate-300">{d.incidents.recent.map((x: any, i: number) => <li key={i}>{x.guard} · {x.by}<div className="text-xs text-slate-500">{ago(x.ts)}{x.note ? ` · ${x.note}` : ''}</div></li>)}</ul> : <Empty t="No incidents recorded." />}</section>
      </div>
      </>}
    </div>
  );
}
