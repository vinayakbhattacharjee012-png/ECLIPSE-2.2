import { useCallback, useEffect, useState } from 'react';

interface Ann { id: string; kind: string; title: string; body: string; ts: number; resolvedAt?: number }
interface RM { id: string; title: string; body: string; status: string }
interface Rq { id: string; title: string; votes: number }
interface Srv { id: string; name: string; members: number; hidden: boolean }
const STATUSES = ['planned', 'developing', 'testing', 'released'];

/** Operator-only: publish announcements/incidents and manage the public roadmap and feature requests. */
export function SiteManager({ sessionToken }: { sessionToken: string | null }) {
  const [anns, setAnns] = useState<Ann[]>([]), [rm, setRm] = useState<RM[]>([]), [rq, setRq] = useState<Rq[]>([]), [msg, setMsg] = useState(''), [srv, setSrv] = useState<Srv[]>([]);
  const [a, setA] = useState({ kind: 'announcement', title: '', body: '' }), [r, setR] = useState({ title: '', body: '', status: 'planned' });
  const hdr = { Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' };
  const load = useCallback(() => {
    fetch('/api/public/announcements').then((x) => x.json()).then((d) => setAnns(d.items)).catch(() => {});
    fetch('/api/public/community').then((x) => x.json()).then((d) => { setRm(d.roadmap); setRq(d.requests); }).catch(() => {});
    if (sessionToken) fetch('/api/operator/showcase', { headers: { Authorization: `Bearer ${sessionToken}` } }).then((x) => x.json()).then((d) => setSrv(d.items ?? [])).catch(() => {});
  }, [sessionToken]);
  useEffect(load, [load]);
  if (!sessionToken) return null;
  const call = async (url: string, method: string, body?: unknown, ok = 'Done.') => {
    const res = await fetch(url, { method, headers: hdr, body: body ? JSON.stringify(body) : undefined }); const d = await res.json().catch(() => ({}));
    setMsg(res.ok ? ok : d.error || 'Failed.'); load(); return res.ok;
  };
  const inp = 'w-full border px-3 py-2 text-sm', btn = 'rounded-xl bg-violet-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40', del = 'rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-300 hover:text-red-400';
  return (
    <section className="mb-6 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-6">
      <h2 className="text-lg font-semibold text-slate-100">Website content</h2>
      <p className="mt-1 text-sm text-slate-400">Announcements, maintenance and incidents show on the Status and Community pages and in visitors’ notification bell. Roadmap items appear on the public roadmap. Only post what you are happy to publish.</p>
      <p className="mt-2 text-xs text-emerald-400" aria-live="polite">{msg}</p>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-200">Post an announcement</h3>
          <select value={a.kind} onChange={(e) => setA({ ...a, kind: e.target.value })} aria-label="Type" className={inp}><option value="announcement">Announcement</option><option value="maintenance">Maintenance</option><option value="incident">Incident</option></select>
          <input value={a.title} onChange={(e) => setA({ ...a, title: e.target.value })} maxLength={100} placeholder="Title" aria-label="Title" className={inp} />
          <textarea value={a.body} onChange={(e) => setA({ ...a, body: e.target.value })} maxLength={600} rows={2} placeholder="Details (optional)" aria-label="Details" className={inp} />
          <button className={btn} disabled={a.title.trim().length < 3} onClick={async () => { if (await call('/api/operator/announcements', 'POST', a, 'Published.')) setA({ ...a, title: '', body: '' }); }}>Publish</button>
          <ul className="space-y-2">{anns.map((x) => <li key={x.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] px-3 py-2 text-sm text-slate-200"><span className="min-w-0 truncate"><span className="mr-2 text-xs uppercase text-violet-300">{x.kind}</span>{x.title}{x.resolvedAt ? ' · resolved' : ''}</span><span className="flex shrink-0 gap-1.5">{x.kind !== 'announcement' && !x.resolvedAt && <button className={del} onClick={() => call(`/api/operator/announcements/${x.id}/resolve`, 'POST', undefined, 'Marked resolved.')}>Resolve</button>}<button className={del} onClick={() => call(`/api/operator/announcements/${x.id}`, 'DELETE', undefined, 'Deleted.')}>Delete</button></span></li>)}</ul>
        </div>
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-200">Roadmap</h3>
          <input value={r.title} onChange={(e) => setR({ ...r, title: e.target.value })} maxLength={100} placeholder="Item title" aria-label="Roadmap title" className={inp} />
          <textarea value={r.body} onChange={(e) => setR({ ...r, body: e.target.value })} maxLength={400} rows={2} placeholder="Short description (optional)" aria-label="Roadmap description" className={inp} />
          <div className="flex gap-2"><select value={r.status} onChange={(e) => setR({ ...r, status: e.target.value })} aria-label="Status" className={inp}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select><button className={btn} disabled={r.title.trim().length < 3} onClick={async () => { if (await call('/api/operator/roadmap', 'POST', r, 'Roadmap updated.')) setR({ ...r, title: '', body: '' }); }}>Add</button></div>
          <ul className="space-y-2">{rm.map((x) => <li key={x.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] px-3 py-2 text-sm text-slate-200"><span className="min-w-0 truncate">{x.title}</span><span className="flex shrink-0 items-center gap-1.5"><select value={x.status} aria-label={`Status of ${x.title}`} onChange={(e) => call('/api/operator/roadmap', 'POST', { ...x, status: e.target.value }, 'Moved.')} className="border px-2 py-1 text-xs">{STATUSES.map((s) => <option key={s}>{s}</option>)}</select><button className={del} onClick={() => call(`/api/operator/roadmap/${x.id}`, 'DELETE', undefined, 'Deleted.')}>Delete</button></span></li>)}</ul>
          <h3 className="pt-2 text-sm font-semibold text-slate-200">Feature requests</h3>
          <ul className="space-y-2">{rq.length ? rq.map((x) => <li key={x.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] px-3 py-2 text-sm text-slate-200"><span className="min-w-0 truncate">{x.title} <span className="text-xs text-slate-500">· {x.votes} votes</span></span><button className={del} onClick={() => confirm(`Delete “${x.title}”?`) && call(`/api/operator/requests/${x.id}`, 'DELETE', undefined, 'Deleted.')}>Delete</button></li>) : <li className="text-xs text-slate-500">No requests yet.</li>}</ul>
        </div>
      </div>
      <div className="mt-6 border-t border-white/[0.08] pt-4">
        <h3 className="text-sm font-semibold text-slate-200">Homepage server showcase</h3>
        <p className="mt-1 text-xs text-slate-400">The homepage strip shows each server’s public name, icon and member count, largest first. Untick a server to remove it. Changes appear within a minute.</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">{srv.length ? srv.map((x) => <li key={x.id}><label className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] px-3 py-2 text-sm text-slate-200"><span className="min-w-0 truncate">{x.name} <span className="text-xs text-slate-500">{x.members.toLocaleString()}</span></span><input type="checkbox" checked={!x.hidden} aria-label={`Show ${x.name}`} onChange={(e) => call('/api/operator/showcase', 'POST', { id: x.id, hidden: !e.target.checked }, 'Saved.')} /></label></li>) : <li className="text-xs text-slate-500">No servers yet. The bot must be online.</li>}</ul>
      </div>
    </section>
  );
}
