import { useEffect, useState } from 'react';
import { Empty, Head, Stat, box, btn, ago, useLoad } from './AdminPanels';

type Api = (url: string, init?: RequestInit) => Promise<any>;
type Props = { gid: string; api: Api; onError: (msg: string) => void };

const TONE: Record<string, string> = { open: 'bg-emerald-400/15 text-emerald-300', live: 'bg-violet-400/20 text-violet-200', done: 'bg-white/10 text-slate-300', cancelled: 'bg-red-400/15 text-red-300',
  warn: 'bg-amber-400/15 text-amber-300', ban: 'bg-red-400/15 text-red-300', timeout: 'bg-amber-400/15 text-amber-300', jail: 'bg-orange-400/15 text-orange-300', approved: 'bg-emerald-400/15 text-emerald-300', denied: 'bg-red-400/15 text-red-300' };
const Pill = ({ s }: { s: string }) => <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${TONE[s] ?? 'bg-white/10 text-slate-300'}`}>{s}</span>;
const Tabs = ({ tabs, v, set }: { tabs: [string, string][]; v: string; set: (t: string) => void }) => (
  <div className="flex gap-1 overflow-x-auto border-b border-white/[0.08]" role="tablist">{tabs.map(([id, l]) => <button key={id} role="tab" aria-selected={v === id} onClick={() => set(id)} className={`whitespace-nowrap px-4 py-2.5 text-sm ${v === id ? 'border-b-2 border-violet-400 font-medium text-white' : 'text-slate-400 hover:text-white'}`}>{l}</button>)}</div>
);
const when = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const Bars = ({ rows }: { rows: [string, number][] }) => { const mx = Math.max(1, ...rows.map((r) => r[1])); return rows.length ? <ul className="space-y-2">{rows.map(([k, n]) => <li key={k} className="text-sm"><div className="mb-1 flex justify-between text-slate-300"><span>{k}</span><span className="text-slate-500">{n}</span></div><div className="h-1.5 rounded-full bg-white/10"><div className="h-1.5 rounded-full bg-violet-500" style={{ width: `${(n / mx) * 100}%` }} /></div></li>)}</ul> : <div className="text-sm text-slate-500">No data yet.</div>; };

/** Event Command Center: read-only view of the same records the /event commands manage. Hosting actions stay in Discord. */
export function EventCenter({ gid, api, onError }: Props) {
  const [d] = useLoad<any>(gid, api, 'events', onError);
  const [tab, setTab] = useState('overview'), [sel, setSel] = useState<number | null>(null);
  const ev = d?.events.find((e: any) => e.n === sel) ?? d?.events[0];
  return (
    <div className="space-y-6">
      <Head t="Event Command Center" s="Registrations, attendance, results and analytics. Create and host events in Discord with /event." />
      <Tabs v={tab} set={setTab} tabs={[['overview', 'Overview'], ['details', 'Event details'], ['analytics', 'Analytics']]} />
      {!d ? <div className="text-sm text-slate-500">Loading…</div> : tab === 'overview' ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4"><Stat l="Active events" v={d.stats.active} /><Stat l="Completed" v={d.stats.completed} /><Stat l="Cancelled" v={d.stats.cancelled} /><Stat l="Registrations" v={d.stats.registrations} /></div>
          {d.events.length === 0 ? <Empty t="No events yet. Use /event setup then /event create in Discord." /> : (
            <div className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm">
              <thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Event', 'Category', 'Starts', 'Registered', 'Checked in', 'Status'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>{d.events.map((e: any) => <tr key={e.n} onClick={() => { setSel(e.n); setTab('details'); }} className="cursor-pointer border-t border-white/[0.06] text-slate-200 hover:bg-white/[0.03]">
                <td className="px-4 py-3.5">{e.title}</td><td className="px-4 py-3.5">{e.cat}</td><td className="px-4 py-3.5">{when(e.start)}</td><td className="px-4 py-3.5">{e.going.length}/{e.cap || '∞'}</td><td className="px-4 py-3.5">{e.here}</td><td className="px-4 py-3.5"><Pill s={e.status} /></td></tr>)}</tbody></table></div>)}
        </>
      ) : tab === 'details' ? (!ev ? <Empty t="No events yet." /> : (
        <div className="space-y-4">
          <select aria-label="Event" value={ev.n} onChange={(e) => setSel(Number(e.target.value))} className="rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white">{d.events.map((e: any) => <option key={e.n} value={e.n}>#{e.n} · {e.title}</option>)}</select>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4"><Stat l="Status" v={<Pill s={ev.status} />} /><Stat l="Registered" v={`${ev.going.length}/${ev.cap || '∞'}`} /><Stat l="Waitlist" v={ev.wait.length} /><Stat l="Attendance" v={ev.status === 'done' && ev.going.length ? `${Math.round((ev.here / ev.going.length) * 100)}%` : `${ev.here} in`} /></div>
          <div className="text-sm text-slate-400">Host {ev.hostName ?? ev.host} · {when(ev.start)} · {ev.cat}{ev.role ? ' · role-restricted' : ''}{ev.noShows !== null ? ` · ${ev.noShows} no-shows` : ''}</div>
          {ev.res && <div className={`${box} p-4 text-sm text-slate-200`}>🏆 Results: {[['🥇', ev.res.first], ['🥈', ev.res.second], ['🥉', ev.res.third]].filter((x) => x[1]).map((x) => `${x[0]} ${d.events.flatMap((e: any) => e.going).find((p: any) => p.uid === x[1])?.name ?? x[1]}`).join(' · ')}{ev.res.note ? ` — ${ev.res.note}` : ''}</div>}
          <div className="grid gap-4 lg:grid-cols-2">
            {[['Participants', ev.going], ['Waitlist', ev.wait]].map(([t, l]: any) => <div key={t} className={`${box} p-4`}><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{t} ({l.length})</div>
              {l.length ? <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm">{l.map((p: any) => <li key={p.uid} className="flex justify-between text-slate-200"><span>{p.name ?? p.uid}</span><span className={p.here ? 'text-emerald-300' : 'text-slate-500'}>{p.here ? 'present' : '—'}</span></li>)}</ul> : <div className="text-sm text-slate-500">Nobody.</div>}</div>)}
          </div>
        </div>)) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4"><Stat l="Total events" v={d.stats.total} /><Stat l="Registrations" v={d.stats.registrations} /><Stat l="Average attendance" v={d.stats.avgAttendance === null ? 'n/a' : `${d.stats.avgAttendance}%`} /><Stat l="Completed" v={d.stats.completed} /></div>
          <div className="grid gap-4 lg:grid-cols-2"><div className={`${box} p-5`}><div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Popular categories</div><Bars rows={d.stats.categories} /></div>
            <div className={`${box} p-5`}><div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Events hosted (by host)</div><Bars rows={d.stats.hosts.map(([k, n]: [string, number]) => [d.events.find((e: any) => e.host === k)?.hostName ?? k, n])} /></div></div>
        </div>)}
    </div>
  );
}

/** Case Management: browse and inspect the moderation cases the bot records, with the member's history and appeals. */
export function CaseManagement({ gid, api, onError }: Props) {
  const [tab, setTab] = useState('cases'), [f, setF] = useState({ search: '', type: '', mod: '', status: '', page: 1 }), [q, setQ] = useState('');
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [ver, setVer] = useState(0), [note, setNote] = useState(''), [ev, setEv] = useState({ url: '', description: '' }), [who, setWho] = useState('');
  const [d, setD] = useState<any>(null), [open, setOpen] = useState<number | null>(null), [det, setDet] = useState<any>(null);
  const [staff, setStaff] = useState<any>(null);
  useEffect(() => { const t = setTimeout(() => api(`/api/dash/guild/${gid}/cases?${new URLSearchParams({ search: f.search, type: f.type, mod: f.mod, status: f.status, page: String(f.page) })}`).then(setD).catch((e) => onError((e as Error).message)), 200); return () => clearTimeout(t); }, [gid, f, ver]);
  useEffect(() => { if (open === null) return setDet(null); setDet(null); api(`/api/dash/guild/${gid}/cases/${open}`).then(setDet).catch((e) => onError((e as Error).message)); }, [open, ver]);
  useEffect(() => { if (tab === 'staff' && !staff) api(`/api/dash/guild/${gid}/staffstats`).then(setStaff).catch((e) => onError((e as Error).message)); }, [tab]);
  const act = async (kind: string, body: object, done?: () => void) => { setBusy(true); setErr(''); try { await api(`/api/dash/guild/${gid}/cases/${open}/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); done?.(); setVer((v) => v + 1); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const mx = Math.max(1, ...(staff?.trend ?? []).map((x: any) => x[1]));
  return (
    <div className="space-y-6">
      <Head t="Case Management" s="Every moderation case the bot has recorded, with member history and appeals." />
      {d && <div className="grid grid-cols-2 gap-4 lg:grid-cols-4"><Stat l="Total cases" v={d.stats.all} /><Stat l="Last 7 days" v={d.stats.last7d} /><Stat l="Open appeals" v={d.stats.openAppeals} warn={d.stats.openAppeals > 0} /><Stat l="Case types" v={d.stats.byType.length} /></div>}
      <Tabs v={tab} set={setTab} tabs={[['cases', 'Case explorer'], ['staff', 'Staff activity']]} />
      {tab === 'cases' ? (
        <>
          <form className="flex flex-wrap gap-3" onSubmit={(e) => { e.preventDefault(); setF({ ...f, search: q, page: 1 }); }}>
            <input aria-label="Search cases" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search case #, member, user ID or reason" className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white outline-none focus:border-violet-400" />
            <select aria-label="Action type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, page: 1 })} className="rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white"><option value="">All actions</option>{d?.types.map((t: string) => <option key={t}>{t}</option>)}</select>
            <select aria-label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })} className="rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white"><option value="">All statuses</option>{['open', 'review', 'escalated', 'resolved'].map((t) => <option key={t}>{t}</option>)}</select>
            <select aria-label="Moderator" value={f.mod} onChange={(e) => setF({ ...f, mod: e.target.value, page: 1 })} className="rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white"><option value="">All moderators</option>{d?.mods.map((m: any) => <option key={m.id} value={m.id}>{m.name ?? m.id}</option>)}</select>
            <button className={btn}>Search</button>
          </form>
          {!d ? <div className="text-sm text-slate-500">Loading…</div> : d.items.length === 0 ? <Empty t="No cases match." /> : (
            <div className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm">
              <thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Case', 'Member', 'Action', 'Status', 'Assigned', 'Moderator', 'Date', 'Reason'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>{d.items.map((c: any) => <tr key={c.n} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(c.n)} onClick={() => setOpen(c.n)} className="cursor-pointer border-t border-white/[0.06] text-slate-200 hover:bg-white/[0.03]">
                <td className="px-4 py-3.5 font-mono">#{c.n}</td><td className="px-4 py-3.5">{c.user ?? c.userId}</td><td className="px-4 py-3.5"><Pill s={c.type} /></td><td className="px-4 py-3.5"><Pill s={c.status} /></td><td className="px-4 py-3.5">{c.assigneeName ?? c.assignee ?? '—'}</td><td className="px-4 py-3.5">{c.mod ?? c.modId}</td><td className="px-4 py-3.5 whitespace-nowrap">{ago(c.ts)}</td><td className="max-w-[260px] truncate px-4 py-3.5 text-slate-400">{c.reason || '—'}</td></tr>)}</tbody></table></div>)}
          {d && d.pages > 1 && <div className="flex items-center justify-between text-sm text-slate-400"><button className={btn} disabled={d.page <= 1} onClick={() => setF({ ...f, page: d.page - 1 })}>Previous</button><span>Page {d.page} of {d.pages} · {d.total} cases</span><button className={btn} disabled={d.page >= d.pages} onClick={() => setF({ ...f, page: d.page + 1 })}>Next</button></div>}
          {open !== null && (
            <div role="dialog" aria-label={`Case ${open}`} className={`${box} space-y-4 p-5`}>
              <div className="flex items-start justify-between"><h3 className="text-lg font-semibold text-white">Case #{open}</h3><button className={btn} onClick={() => setOpen(null)}>Close</button></div>
              {!det ? <div className="text-sm text-slate-500">Loading…</div> : (
                <>
                  <div className="grid gap-3 text-sm text-slate-300 sm:grid-cols-2"><div>Member: <b className="text-white">{det.case.user ?? det.case.userId}</b> <span className="font-mono text-xs text-slate-500">{det.case.userId}</span></div><div>Moderator: <b className="text-white">{det.case.mod ?? det.case.modId}</b></div><div>Action: <Pill s={det.case.type} /></div><div>Created: {new Date(det.case.ts).toLocaleString()}</div></div>
                  <div className="text-sm text-slate-300"><div className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Original reason</div>{det.case.reason || 'No reason recorded.'}</div>
                  <div><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Member history · {det.previous} previous case{det.previous === 1 ? '' : 's'}</div>
                    <ol className="space-y-2 border-l border-white/10 pl-4">{det.history.map((h: any) => <li key={h.n} className={`text-sm ${h.n === det.case.n ? 'text-white' : 'text-slate-400'}`}><span className="font-mono">#{h.n}</span> <Pill s={h.type} /> <span className="text-xs text-slate-500">{when(h.ts)}</span><div className="truncate">{h.reason || '—'}</div></li>)}</ol></div>
                  <div><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Appeals by this member</div>
                    {det.appeals.length ? <ul className="space-y-2">{det.appeals.map((a: any) => <li key={a.n} className="rounded-lg border border-white/[0.06] p-3 text-sm text-slate-300"><div className="flex items-center gap-2">Appeal #{a.n} · {a.type} <Pill s={a.status === 'open' ? 'warn' : a.status} /></div><div className="mt-1 text-slate-400">{a.reason}</div>{a.note && <div className="mt-1 text-xs text-slate-500">Decision note: {a.note}</div>}</li>)}</ul> : <div className="text-sm text-slate-500">No appeals.</div>}</div>
                  <div className="space-y-4 border-t border-white/[0.06] pt-4">
                    <div className="flex flex-wrap items-center gap-3 text-sm text-slate-300"><span>Status</span>
                      <select aria-label="Case status" disabled={busy} value={det.extra.status} onChange={(e) => act('status', { status: e.target.value })} className="rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white">{['open', 'review', 'escalated', 'resolved'].map((t) => <option key={t}>{t}</option>)}</select>
                      <span>Assigned to <b className="text-white">{det.extra.assigneeName ?? 'nobody'}</b></span>
                      <input aria-label="Staff user ID" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Staff user ID" className="w-44 rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white" />
                      <button className={btn} disabled={busy || !who.trim()} onClick={() => act('assign', { staff: who.trim() }, () => setWho(''))}>Assign</button>
                      {det.extra.assignee && <button className={btn} disabled={busy} onClick={() => act('assign', { staff: null })}>Unassign</button>}</div>
                    {err && <div role="alert" className="text-sm text-rose-400">{err}</div>}
                    <div><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Internal notes · staff only</div>
                      {det.extra.notes.length ? <ul className="mb-2 space-y-2">{det.extra.notes.map((x: any) => <li key={x.ts} className="rounded-lg border border-white/[0.06] p-3 text-sm text-slate-300">{x.t}<div className="mt-1 text-xs text-slate-500">{x.name ?? x.by} · {when(x.ts)}</div></li>)}</ul> : <div className="mb-2 text-sm text-slate-500">No notes.</div>}
                      <div className="flex gap-2"><input aria-label="Add note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add an internal note" className="flex-1 rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white" /><button className={btn} disabled={busy || !note.trim()} onClick={() => act('note', { text: note }, () => setNote(''))}>Add note</button></div></div>
                    <div><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Evidence</div>
                      {det.extra.evidence.length ? <ul className="mb-2 space-y-2">{det.extra.evidence.map((x: any) => <li key={x.ts} className="text-sm text-slate-300"><a href={x.url} target="_blank" rel="noreferrer noopener" className="break-all text-violet-300 underline">{x.url}</a> {x.desc && <span className="text-slate-400">— {x.desc}</span>}<div className="text-xs text-slate-500">{x.name ?? x.by} · {when(x.ts)}</div></li>)}</ul> : <div className="mb-2 text-sm text-slate-500">No evidence attached.</div>}
                      <div className="flex flex-wrap gap-2"><input aria-label="Evidence link" value={ev.url} onChange={(e) => setEv({ ...ev, url: e.target.value })} placeholder="https://…" className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white" /><input aria-label="Evidence description" maxLength={200} value={ev.description} onChange={(e) => setEv({ ...ev, description: e.target.value })} placeholder="Description" className="min-w-[160px] flex-1 rounded-lg border border-white/10 bg-[#090d17] px-3 py-2 text-sm text-white" /><button className={btn} disabled={busy || !ev.url.trim()} onClick={() => act('evidence', ev, () => setEv({ url: '', description: '' }))}>Attach</button></div></div>
                    <div><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Change log</div>
                      {det.extra.log.length ? <ol className="space-y-1 border-l border-white/10 pl-4 text-sm text-slate-400">{[...det.extra.log].reverse().map((l: any, i: number) => <li key={i}>{l.what}{l.toName ? ` → ${l.toName}` : ''} <span className="text-xs text-slate-500">by {l.name ?? l.by} · {when(l.ts)}</span></li>)}</ol> : <div className="text-sm text-slate-500">No changes yet.</div>}</div>
                  </div>
                </>)}
            </div>)}
        </>
      ) : !staff ? <div className="text-sm text-slate-500">Loading…</div> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4"><Stat l="Resolved" v={staff.resolved} /><Stat l="Escalated now" v={staff.escalated} warn={staff.escalated > 0} /><Stat l="Unassigned open" v={staff.unassignedOpen} /><Stat l="Avg resolution" v={staff.avgResolutionHours === null ? '—' : `${staff.avgResolutionHours}h`} /></div>
          <div className={`${box} p-5`}><div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Cases per day (last 14 days)</div>
            {staff.trend.length ? <div className="flex h-32 items-end gap-2">{staff.trend.map(([k, n]: [string, number]) => <div key={k} className="flex flex-1 flex-col items-center gap-1"><div className="w-full rounded-t bg-violet-500" style={{ height: `${(n / mx) * 100}%` }} title={`${n} cases`} /><span className="text-[10px] text-slate-500">{k}</span></div>)}</div> : <div className="text-sm text-slate-500">No cases in the last 14 days.</div>}</div>
          <div className={`${box} overflow-x-auto`}><table className="w-full text-left text-sm"><thead className="bg-[#101018] text-xs text-slate-400"><tr>{['Moderator', 'Cases recorded', 'Assigned open', 'Breakdown', 'Last active'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>{staff.staff.map((s: any) => <tr key={s.id} className="border-t border-white/[0.06] text-slate-200"><td className="px-4 py-3.5">{s.name ?? s.id}</td><td className="px-4 py-3.5">{s.cases}</td><td className="px-4 py-3.5">{s.pending}</td><td className="px-4 py-3.5 text-slate-400">{Object.entries(s.types).map(([k, n]) => `${k} ${n}`).join(', ')}</td><td className="px-4 py-3.5">{ago(s.last)}</td></tr>)}</tbody></table></div>
          <p className="text-xs text-slate-500">Listed alphabetically, not ranked: the number of actions says nothing about quality. Resolution times come only from cases resolved through the case workflow.</p>
        </div>)}
    </div>
  );
}
