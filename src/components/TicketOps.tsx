import { useEffect, useState } from 'react';
import { Empty, Head, Skeleton, Stat, box, btn, useLoad } from './AdminPanels';
import { toast } from './Toast';

type Api = (url: string, init?: RequestInit) => Promise<any>;
const P = ['urgent', 'high', 'normal', 'low'] as const;
const PILL: Record<string, string> = { urgent: 'bg-rose-500/15 text-rose-300', high: 'bg-amber-500/15 text-amber-300', normal: 'bg-violet-500/15 text-violet-200', low: 'bg-emerald-500/15 text-emerald-300' };
const SLA: Record<string, [string, string]> = { ok: ['On track', 'text-emerald-300'], first_due: ['First reply overdue', 'text-amber-300'], resolve_due: ['Resolution overdue', 'text-rose-300'], off: ['—', 'text-slate-500'] };
const left = (t: number | null) => { if (t === null) return '—'; const m = Math.round((t - Date.now()) / 60000), a = Math.abs(m), s = a < 60 ? `${a}m` : a < 1440 ? `${Math.round(a / 60)}h` : `${Math.round(a / 1440)}d`; return m < 0 ? `${s} late` : `in ${s}`; };
const field = 'rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white';

/** Ticket operations: live queue, SLA policy and staff performance, all from the bot's ticket records. */
export function TicketOps({ gid, api, onError }: { gid: string; api: Api; onError: (m: string) => void }) {
  const [d, load] = useLoad<any>(gid, api, 'ticketops', onError);
  const [tab, setTab] = useState<'queue' | 'sla' | 'flow' | 'staff'>('queue'), [pf, setPf] = useState(''), [only, setOnly] = useState(false), [q, setQ] = useState('');
  const [sla, setSla] = useState<any>(null), [busy, setBusy] = useState(false);
  useEffect(() => { if (d) setSla(structuredClone(d.sla)); }, [d]);
  useEffect(() => { const t = setInterval(() => void load(), 60_000); return () => clearInterval(t); }, [gid]);
  const [tk, setTk] = useState<any>(null), [note, setNote] = useState(''), [moves, setMoves] = useState<any>(null);
  useEffect(() => { if (d) setMoves(structuredClone(d.moves)); }, [d]);
  const base = `/api/dash/guild/${gid}/ticketops`, post = (path: string, body: object, method = 'POST') => api(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const openTicket = async (n: number) => { try { setTk(await api(`${base}/ticket/${n}`)); setNote(''); } catch (e) { onError((e as Error).message); } };
  const act = async (kind: string, body: object) => { setBusy(true); try { await post(`/ticket/${tk.n}/${kind}`, body); toast('ok', kind === 'note' ? 'Private note saved.' : 'Stage updated.'); setNote(''); await openTicket(tk.n); await load(); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); } };
  const saveFlow = async () => { setBusy(true); try { await post('/flow', { moves }, 'PUT'); toast('ok', 'Workflow saved.'); await load(); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); } };
  if (!d || !sla) return <div className="space-y-6"><Head t="Ticket Operations" s="Live queue, SLA and staff performance." /><Skeleton /></div>;
  const k = q.trim().toLowerCase(), rows = d.queue.filter((t: any) => (!pf || t.priority === pf) && (!only || t.sla === 'first_due' || t.sla === 'resolve_due') && (!k || `${t.n} ${t.owner} ${t.claimed ?? ''} ${t.type}`.toLowerCase().includes(k)));
  const dirty = JSON.stringify(sla) !== JSON.stringify(d.sla);
  const save = async () => { setBusy(true); try { await api(`/api/dash/guild/${gid}/ticketops/sla`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sla) }); toast('ok', 'SLA saved.'); await load(); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="space-y-6">
      <Head t="Ticket Operations" s="Live queue, SLA targets and staff performance from your ticket records." />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat l="Open tickets" v={d.totals.open} /><Stat l="Unclaimed" v={d.totals.unclaimed} warn={d.totals.unclaimed > 0} />
        <Stat l="SLA overdue" v={d.sla.on ? d.totals.overdue : 'SLA off'} warn={d.sla.on && d.totals.overdue > 0} onClick={() => { setTab('queue'); setOnly(true); }} />
        <Stat l="Avg rating" v={d.totals.rating ? `${d.totals.rating.avg}/5 (${d.totals.rating.n})` : '—'} />
      </div>
      <div role="tablist" className="flex gap-1 border-b border-white/10">{([['queue', 'Live queue'], ['sla', 'SLA policy'], ['flow', 'Workflow'], ['staff', 'Staff performance']] as const).map(([v, l]) => <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)} className={`px-4 py-2 text-sm ${tab === v ? 'border-b-2 border-violet-400 text-white' : 'text-slate-400 hover:text-white'}`}>{l}</button>)}</div>

      {tab === 'queue' && <>
        <div className="flex flex-wrap items-center gap-3">
          <input aria-label="Search tickets" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search number, member, staff or type" className={`${field} min-w-[220px] flex-1`} />
          <select aria-label="Priority" value={pf} onChange={(e) => setPf(e.target.value)} className={field}><option value="">All priorities</option>{P.map((p) => <option key={p}>{p}</option>)}</select>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Overdue only</label>
        </div>
        {!rows.length ? <Empty t={d.queue.length ? 'No tickets match.' : 'No open tickets.'} /> : (
          <div className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Ticket', 'Priority', 'Member', 'Claimed by', 'First reply', 'SLA', 'Due', ''].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>{rows.map((t: any) => <tr key={t.ch} className="border-t border-white/[0.06] text-slate-200"><td className="px-4 py-3 font-mono">#{t.n} <span className="font-sans text-xs text-slate-500">{t.type}</span> <span className="rounded-md bg-white/10 px-1.5 py-0.5 font-sans text-[11px] text-slate-300">{String(t.stage).replace('_', ' ')}</span></td><td className="px-4 py-3"><span className={`rounded-md px-2 py-0.5 text-xs ${PILL[t.priority] ?? ''}`}>{t.priority}</span></td><td className="px-4 py-3">{t.owner}</td><td className="px-4 py-3">{t.claimed ?? <span className="text-amber-300">Unclaimed</span>}</td><td className="px-4 py-3">{t.replied ? 'Yes' : 'Waiting'}</td><td className={`px-4 py-3 ${SLA[t.sla][1]}`}>{SLA[t.sla][0]}</td><td className="px-4 py-3 whitespace-nowrap">{left(t.due)}</td>
              <td className="px-4 py-3"><button className="mr-3 text-violet-300 hover:underline" onClick={() => void openTicket(t.n)}>Details</button><a className="text-violet-300 hover:underline" href={`https://discord.com/channels/${gid}/${t.ch}`} target="_blank" rel="noreferrer noopener">Open in Discord</a></td></tr>)}</tbody></table></div>)}
      </>}

      {tab === 'queue' && tk && (
        <section aria-label={`Ticket ${tk.n} staff panel`} className={`${box} space-y-4 p-5`}>
          <div className="flex flex-wrap items-center gap-3"><h3 className="text-sm font-semibold text-white">Ticket #{tk.n}</h3><span className="rounded-md bg-violet-500/15 px-2 py-0.5 text-xs text-violet-200">{String(tk.stage).replace('_', ' ')}</span><span className="text-xs text-slate-500">Staff only. The ticket opener never sees notes or stages.</span><button className={`${btn} ml-auto`} onClick={() => setTk(null)}>Close panel</button></div>
          <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-400">Move to</span>{tk.next.length ? tk.next.map((st: string) => <button key={st} className={btn} disabled={busy} onClick={() => void act('stage', { stage: st })}>{st.replace('_', ' ')}</button>) : <span className="text-xs text-slate-500">No moves allowed from here.</span>}</div>
          <div className="space-y-2"><div className="text-xs font-semibold text-slate-300">Private notes ({tk.notes.length})</div>{tk.notes.length === 0 && <div className="text-sm text-slate-500">No notes yet.</div>}{tk.notes.slice(-10).map((x: any, i: number) => <div key={i} className="rounded-lg bg-white/[0.04] px-3 py-2 text-sm text-slate-200">{x.t}<span className="ml-2 text-xs text-slate-500">{x.by} · {new Date(x.ts).toLocaleString()}</span></div>)}
            <div className="flex gap-2"><input aria-label="Private note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Add a private note" className={`${field} flex-1`} /><button className={btn} disabled={busy || !note.trim()} onClick={() => void act('note', { text: note })}>Save note</button></div></div>
          {tk.log.length > 0 && <div className="text-xs text-slate-500">{tk.log.slice(-5).map((x: any) => `${x.from} → ${x.to} (${x.by})`).join(' · ')}</div>}
        </section>)}

      {tab === 'flow' && moves && (
        <div className={`${box} space-y-4 p-5`}>
          <p className="text-sm text-slate-300">Choose which stage a ticket may move to next. Closing a ticket stays the Close button and is always allowed.</p>
          <div className="overflow-x-auto"><table className="text-left text-sm"><thead className="text-xs text-slate-400"><tr><th className="py-2 pr-4 font-medium">From \ To</th>{d.stages.map((to: string) => <th key={to} className="px-3 py-2 font-medium">{to.replace('_', ' ')}</th>)}</tr></thead>
            <tbody>{d.stages.map((from: string) => <tr key={from}><td className="py-2 pr-4 text-white">{from.replace('_', ' ')}</td>{d.stages.map((to: string) => <td key={to} className="px-3 py-2 text-center">{from === to ? '—' : <input type="checkbox" aria-label={`${from} to ${to}`} checked={moves[from].includes(to)} onChange={(e) => setMoves({ ...moves, [from]: e.target.checked ? [...moves[from], to] : moves[from].filter((x: string) => x !== to) })} />}</td>)}</tr>)}</tbody></table></div>
          <div className="flex gap-2"><button className={btn} disabled={busy || JSON.stringify(moves) === JSON.stringify(d.moves)} onClick={() => void saveFlow()}>{busy ? 'Saving…' : 'Save workflow'}</button><button className={btn} disabled={busy} onClick={() => setMoves(structuredClone(d.moves))}>Reset changes</button></div>
        </div>)}

      {tab === 'sla' && (
        <div className={`${box} space-y-4 p-5`}>
          <label className="flex items-center gap-2 text-sm text-white"><input type="checkbox" checked={sla.on} onChange={(e) => setSla({ ...sla, on: e.target.checked })} /> SLA tracking and overdue alerts on</label>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-400"><tr><th className="py-2 pr-4 font-medium">Priority</th><th className="py-2 pr-4 font-medium">First response (min)</th><th className="py-2 font-medium">Resolution (min)</th></tr></thead>
            <tbody>{P.map((p) => <tr key={p}><td className="py-2 pr-4"><span className={`rounded-md px-2 py-0.5 text-xs ${PILL[p]}`}>{p}</span></td>{(['first', 'resolve'] as const).map((k2) => <td key={k2} className="py-2 pr-4"><input aria-label={`${p} ${k2} minutes`} type="number" min={1} max={43200} value={sla[k2][p]} onChange={(e) => setSla({ ...sla, [k2]: { ...sla[k2], [p]: Number(e.target.value) } })} className={`${field} w-32`} /></td>)}</tr>)}</tbody></table></div>
          <p className="text-xs text-slate-500">Alerts go to the ticket log channel (set with /ticket setup), once per ticket per stage. Checked every 5 minutes.</p>
          <div className="flex gap-2"><button className={btn} disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'Saving…' : 'Save SLA'}</button>{dirty && <button className={btn} disabled={busy} onClick={() => setSla(structuredClone(d.sla))}>Discard changes</button>}</div>
        </div>)}

      {tab === 'staff' && (d.staff.length ? (
        <div className="space-y-3">
          <div className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Staff', 'Closed (claimed)', 'Open now', 'Avg first reply', 'Avg resolution', 'Rating'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>{d.staff.map((s: any) => <tr key={s.id} className="border-t border-white/[0.06] text-slate-200"><td className="px-4 py-3">{s.name}</td><td className="px-4 py-3">{s.handled}</td><td className="px-4 py-3">{s.open}</td><td className="px-4 py-3">{s.avgFirstMin === null ? '—' : `${s.avgFirstMin} min`}</td><td className="px-4 py-3">{s.avgResolveHours === null ? '—' : `${s.avgResolveHours} h`}</td><td className="px-4 py-3">{s.rating ? `${s.rating.avg}/5 (${s.rating.n})` : '—'}</td></tr>)}</tbody></table></div>
          <p className="text-xs text-slate-500">Alphabetical, not ranked. Volume alone says nothing about quality; read it next to response time and ratings. Server-wide: avg first reply {d.totals.avgFirstMin ?? '—'} min · avg resolution {d.totals.avgResolveHours ?? '—'} h · {d.totals.closed} closed.</p>
        </div>) : <Empty t="No claimed tickets have been closed yet." />)}
    </div>
  );
}
