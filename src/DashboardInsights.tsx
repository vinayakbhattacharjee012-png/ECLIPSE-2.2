// Analytics (charts, totals, giveaways, verification) and the searchable log viewer. Numbers come straight from the bot's records.
import { useEffect, useState } from 'react';
import { type Api, Field, btn, card, ghost, input, td, th } from './DashboardModules';
import { SleekSelect } from './components/SleekSelect';
import { download, toCsv } from './lib/csv';
import { EIcon } from './components/EIcon';

interface P { gid: string; api: Api; onError: (e: string) => void }
const CATS = ['moderation', 'security', 'members', 'messages', 'server'] as const;
const COLORS: Record<string, string> = { moderation: '#F59E0B', security: '#EF4444', members: '#10B981', messages: '#38BDF8', server: '#7C3AED' };
const Stat = ({ label, value, hint }: { label: string; value: number | string; hint?: string }) => (
  <div className="rounded-xl border border-[#1E2433] bg-[#0B0D12] p-4"><div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
    <div className="mt-1 font-mono text-2xl font-bold text-slate-100">{typeof value === 'number' ? value.toLocaleString() : value}</div>{hint && <div className="text-[11px] text-slate-500">{hint}</div>}</div>);

function Chart({ series }: { series: { date: string; total: number; byCat: Record<string, number> }[] }) {
  const max = Math.max(1, ...series.map((d) => d.total));
  return (
    <div>
      <div className="flex h-40 items-end gap-[3px]" role="img" aria-label={`Daily activity, peak ${max} actions in one day`}>
        {series.map((d) => (
          <div key={d.date} className="flex h-full flex-1 flex-col-reverse" title={`${d.date}: ${d.total} action(s)`}>
            {CATS.map((c) => d.byCat[c] ? <div key={c} style={{ height: `${(d.byCat[c] / max) * 100}%`, background: COLORS[c] }} className="w-full first:rounded-b-sm last:rounded-t-sm" /> : null)}
            {!d.total && <div className="h-[2px] w-full bg-white/[0.06]" />}
          </div>))}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10px] text-slate-500"><span>{series[0]?.date}</span><span>{series[series.length - 1]?.date}</span></div>
      <div className="mt-3 flex flex-wrap gap-3">{CATS.map((c) => <span key={c} className="flex items-center gap-1.5 text-xs text-slate-400"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[c] }} />{c}</span>)}</div>
    </div>
  );
}

export function Analytics({ gid, api, onError }: P) {
  const [days, setDays] = useState(30), [a, setA] = useState<any>(null), [gw, setGw] = useState<any>(null), [uid, setUid] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { setA(null); api(`/api/dash/guild/${gid}/analytics?days=${days}`).then(setA).catch((e) => onError(e.message)); }, [gid, days]);
  useEffect(() => { api(`/api/dash/guild/${gid}/giveaways/history`).then(setGw).catch((e) => onError(e.message)); }, [gid]);
  const exportCsv = () => download(`eclipse-analytics-${days}d.csv`, toCsv(a.series.map((d: any) => ({ date: d.date, total: d.total, ...Object.fromEntries(CATS.map((c) => [c, d.byCat[c] ?? 0])) }))));
  const reverify = async () => {
    if (!confirm('Remove their verified role so they have to verify again?')) return; setBusy(true); onError('');
    try { await api(`/api/dash/guild/${gid}/verify/${uid.trim()}/reverify`, { method: 'POST' }); setUid(''); alert('Done. They have to verify again.'); } catch (x) { onError((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold text-slate-100">📈 Server activity</h2>
          <div className="flex items-center gap-2">{[7, 30, 90].map((n) => <button key={n} onClick={() => setDays(n)} aria-pressed={days === n} className={`${ghost} ${days === n ? 'border-[#7C3AED] text-white' : ''}`}>{n} days</button>)}
            <button className={ghost} disabled={!a?.series} onClick={exportCsv}>Export CSV</button></div></div>
        {!a ? <p className="text-sm text-slate-500">Loading…</p> : <>
          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4"><Stat label="Today" value={a.totals.today} /><Stat label="Last 7 days" value={a.totals.week} /><Stat label="Last 30 days" value={a.totals.month} /><Stat label="Blocked attempts" value={a.denied} hint="actions refused by permission checks" /></div>
          {a.totals.month || a.totals.week ? <Chart series={a.series} /> : <p className="text-sm text-slate-500">No logged actions in this period yet. Activity appears here as the bot moderates and people use commands.</p>}
          {a.capped && <p className="mt-2 text-[11px] text-amber-400">Showing the latest 5,000 actions only.</p>}
          {!!a.top.length && <><h3 className="mt-5 mb-2 text-sm font-semibold text-slate-100">Most frequent actions</h3>
            <ul className="grid gap-1 sm:grid-cols-2">{a.top.map((t: any) => <li key={t.feature} className="flex justify-between rounded-lg bg-[#0B0D12] px-3 py-1.5 text-xs"><span className="font-mono text-slate-300">{t.feature}</span><span className="text-slate-400">{t.n}</span></li>)}</ul></>}
        </>}
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={card}><h2 className="mb-3 font-semibold text-slate-100"><EIcon n="approved" /> Verification</h2>
          {!a ? <p className="text-sm text-slate-500">Loading…</p> : !a.verify.setup ? <p className="text-sm text-slate-400">Verification isn't set up. Run <code className="font-mono">/verify setup</code> in Discord.</p> : <>
            <div className="grid grid-cols-2 gap-3"><Stat label="Verified" value={a.verify.pass} /><Stat label="Failed attempts" value={a.verify.fail} /><Stat label="Auto-kicked" value={a.verify.kicked} /><Stat label="Waiting now" value={a.verify.waiting} /></div>
            <div className="mt-4 flex items-end gap-2"><div className="flex-1"><Field label="Re-verify a member" hint="Paste their user ID. They lose the verified role and must pass the gate again."><input className={`${input} font-mono`} value={uid} placeholder="User ID" onChange={(e) => setUid(e.target.value)} /></Field></div>
              <button className={btn} disabled={busy || !/^\d{15,22}$/.test(uid.trim())} onClick={reverify}>Re-verify</button></div></>}
        </section>
        <section className={card}><h2 className="mb-3 font-semibold text-slate-100">🎁 Giveaway history</h2>
          {!gw ? <p className="text-sm text-slate-500">Loading…</p> : <>
            <div className="mb-4 grid grid-cols-3 gap-3"><Stat label="Running" value={gw.stats.active} /><Stat label="Finished" value={gw.stats.finished} hint="last 14 days" /><Stat label="Avg entrants" value={gw.stats.avg} /></div>
            {!gw.history.length ? <p className="text-sm text-slate-500">No finished giveaways in the last 14 days.</p> : (
              <div className="max-h-72 overflow-auto sleek-scrollbar"><table className="w-full"><thead className="border-b border-[#1E2433]"><tr><th className={th}>Prize</th><th className={th}>Ended</th><th className={th}>Entrants</th><th className={th}>Winners</th></tr></thead>
                <tbody>{gw.history.map((h: any) => <tr key={h.id} className="border-b border-[#1E2433]/60"><td className={td}>{h.prize}{h.cancelled && <span className="ml-1 text-[10px] text-red-400">cancelled</span>}</td>
                  <td className={`${td} text-xs`}>{new Date(h.end).toLocaleDateString()}</td><td className={`${td} font-mono`}>{h.entrants}</td><td className={`${td} text-xs`}>{h.winners.map((w: any) => w.name).join(', ') || '—'}</td></tr>)}</tbody></table></div>)}
          </>}
        </section>
      </div>
    </div>
  );
}

export function Logs({ gid, api, onError }: P) {
  const [f, setF] = useState({ q: '', category: '', user: '' }), [items, setItems] = useState<any[] | null>(null), [more, setMore] = useState(false), [busy, setBusy] = useState(false);
  const url = (before?: string) => `/api/dash/guild/${gid}/logs?${new URLSearchParams(Object.entries({ ...f, before: before ?? '' }).filter(([, v]) => v))}`;
  const load = async (before?: string) => {
    setBusy(true); onError('');
    try { const j = await api(url(before)); setItems((old) => (before ? [...(old ?? []), ...j.items] : j.items)); setMore(j.items.length === 100); } catch (x) { onError((x as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { const t = setTimeout(() => void load(), 300); return () => clearTimeout(t); }, [gid, f.q, f.category, f.user]);
  const exportCsv = () => download('eclipse-logs.csv', toCsv((items ?? []).map((r) => ({ time: r.at, category: r.category, result: r.phase, action: r.feature, by: r.actorTag ?? r.actor, target: r.target ?? '', detail: r.detail ?? '' }))));
  return (
    <section className={card}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold text-slate-100">📜 Logs</h2><button className={ghost} disabled={!items?.length} onClick={exportCsv}>Export CSV</button></div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Search"><input className={input} placeholder="Action, detail or user tag" value={f.q} maxLength={80} onChange={(e) => setF({ ...f, q: e.target.value })} /></Field>
        <Field label="Category"><SleekSelect ariaLabel="Category" value={f.category} onChange={(v) => setF({ ...f, category: v })} placeholder="All categories" options={[{ value: '', label: 'All categories' }, ...CATS.map((c) => ({ value: c, label: c }))]} /></Field>
        <Field label="By user ID"><input className={`${input} font-mono`} placeholder="Any user" value={f.user} onChange={(e) => setF({ ...f, user: e.target.value.replace(/\D/g, '') })} /></Field>
      </div>
      {!items ? <p className="text-sm text-slate-500">Loading…</p> : !items.length ? <p className="text-sm text-slate-500">No matching log entries.</p> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[720px]"><thead className="border-b border-[#1E2433]"><tr><th className={th}>Time</th><th className={th}>Action</th><th className={th}>By</th><th className={th}>Detail</th></tr></thead>
          <tbody>{items.map((r) => <tr key={`${r.id}-${r.at}`} className="border-b border-[#1E2433]/60 align-top">
            <td className={`${td} whitespace-nowrap font-mono text-xs`}>{new Date(r.at).toLocaleString()}</td>
            <td className={td}><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: COLORS[r.category] ?? '#64748B' }} /><span className="font-mono text-xs">{r.feature}</span>{r.phase !== 'ok' && <span className={`ml-1.5 text-[10px] ${r.phase === 'fail' || r.phase === 'deny' ? 'text-red-400' : 'text-slate-500'}`}>{r.phase}</span>}</td>
            <td className={`${td} text-xs`}>{r.actorTag ?? <span className="font-mono">{r.actor}</span>}</td><td className={`${td} text-xs text-slate-400`}>{r.detail ?? '—'}</td></tr>)}</tbody></table>
          {more && <button className={`${ghost} mt-3`} disabled={busy} onClick={() => load(items[items.length - 1].at)}>Load older</button>}</div>)}
    </section>
  );
}
