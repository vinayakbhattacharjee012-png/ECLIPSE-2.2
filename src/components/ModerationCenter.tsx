import { useEffect, useState } from 'react';
import { Confirm } from './Confirm';
import { Head, Notice, Skeleton, box, btn } from './AdminPanels';
import { toast } from './Toast';

type Api = (url: string, init?: RequestInit) => Promise<any>;
const TABS: [string, string][] = [['approvals', 'Approval queue'], ['member', 'Member risk'], ['settings', 'Rules']];
const primary = 'rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 active:scale-[.98] disabled:opacity-50 motion-reduce:transition-none';
const TONE: Record<string, string> = { pending: 'bg-amber-500/15 text-amber-300', approved: 'bg-emerald-500/15 text-emerald-300', denied: 'bg-slate-500/15 text-slate-300', failed: 'bg-rose-500/15 text-rose-300', expired: 'bg-slate-500/15 text-slate-400', cancelled: 'bg-slate-500/15 text-slate-400' };
const LEVEL: Record<string, string> = { low: 'text-emerald-300', medium: 'text-amber-300', high: 'text-orange-300', critical: 'text-rose-300' };
const Chip = ({ s }: { s: string }) => <span className={`rounded-md px-2 py-0.5 text-xs ${TONE[s] ?? 'bg-white/10'}`}>{s}</span>;
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

/** Moderation Center: second-staff approval for sensitive actions, and a member risk profile built only from recorded facts. */
export default function ModerationCenter({ gid, api, onError }: { gid: string; api: Api; onError: (m: string) => void }) {
  const base = `/api/dash/guild/${gid}/modcenter`, post = (p: string, b: object = {}) => api(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const [tab, setTab] = useState('approvals'), [ov, setOv] = useState<any>(null), [busy, setBusy] = useState(false), [ask, setAsk] = useState<null | { id: number; approve: boolean; kind: string; user: string }>(null), [note, setNote] = useState('');
  const [q, setQ] = useState(''), [mem, setMem] = useState<any>(null), [memErr, setMemErr] = useState('');
  const load = () => api(base).then(setOv).catch((e) => onError(e.message));
  useEffect(() => { setOv(null); setMem(null); load(); }, [gid]);
  const decide = async () => { if (!ask) return; setBusy(true); try { const r = await post(`/requests/${ask.id}/${ask.approve ? 'approve' : 'deny'}`, { note }); toast(r.status === 'approved' || r.status === 'denied' ? 'ok' : 'err', r.status === 'approved' ? `Done. Case #${r.caseN} recorded.` : r.status === 'denied' ? 'Request denied. Nothing changed.' : `Request ${r.status}${r.note ? `: ${r.note}` : ''}`); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); setAsk(null); setNote(''); load(); } };
  const save = async (b: object) => { setBusy(true); try { await post('/config', b); toast('ok', 'Saved.'); load(); } catch (e) { toast('err', (e as Error).message); } finally { setBusy(false); } };
  const lookup = async (e: React.FormEvent) => { e.preventDefault(); setMemErr(''); setMem(null); try { setMem(await api(`${base}/member?q=${encodeURIComponent(q)}`)); } catch (x) { setMemErr((x as Error).message); } };
  if (!ov) return <div className="space-y-6"><Head t="Moderation Center" s="Approvals and member risk." /><Skeleton /></div>;
  return (
    <div className="space-y-6">
      <Head t="Moderation Center" s="Sensitive actions can need a second staff member. Risk scores list the exact facts behind them." />
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-white/10">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-3 py-2 text-sm ${tab === k ? 'border-b-2 border-violet-400 text-white' : 'text-slate-400 hover:text-white'}`}>{l}{k === 'approvals' && ov.pending.length > 0 && <span className="ml-2 rounded-full bg-fuchsia-500/20 px-1.5 text-xs text-fuchsia-300">{ov.pending.length}</span>}</button>)}</div>
      {tab === 'approvals' && <div className="space-y-4">
        {!ov.config.on && <Notice kind="err">Approval is off, so bans and kicks run immediately. Turn it on under Rules.</Notice>}
        <section aria-label="Waiting for approval"><h3 className="mb-2 text-sm font-semibold text-white">Waiting ({ov.pending.length})</h3>
          <div className={`${box} divide-y divide-white/5`}>{ov.pending.length === 0 && <div className="p-4 text-sm text-slate-500">Nothing is waiting.</div>}
            {ov.pending.map((r: any) => <div key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm"><span className="text-white">#{r.id} · {r.kind}{r.hours ? ` ${r.hours}h` : ''} · {r.user}</span><span className="text-xs text-slate-500">by {r.byName} · {ago(r.ts)} · expires after {ov.ttlHours}h</span><span className="basis-full text-xs text-slate-400 sm:basis-auto">{r.reason}</span>
              <span className="ml-auto flex gap-2"><button className={btn} onClick={() => setAsk({ id: r.id, approve: false, kind: r.kind, user: r.user })}>Deny</button><button className={primary} onClick={() => setAsk({ id: r.id, approve: true, kind: r.kind, user: r.user })}>Approve</button></span></div>)}</div></section>
        <section aria-label="Recent decisions"><h3 className="mb-2 text-sm font-semibold text-white">Recent decisions</h3>
          <div className={`${box} divide-y divide-white/5`}>{ov.recent.length === 0 && <div className="p-4 text-sm text-slate-500">No decisions yet.</div>}{ov.recent.map((r: any) => <div key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm"><span className="text-slate-200">#{r.id} · {r.kind} · {r.user}</span><Chip s={r.status} /><span className="text-xs text-slate-500">{r.decidedBy ? `by ${r.decidedBy} · ` : ''}{r.caseN ? `case #${r.caseN} · ` : ''}{r.note ?? ''}</span></div>)}</div></section>
      </div>}
      {tab === 'member' && <div className="space-y-4">
        <form onSubmit={lookup} className="flex gap-2"><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="User ID or username" placeholder="User ID or exact username" className="w-full max-w-sm rounded-lg border border-white/10 bg-[var(--ecl-sidebar)] px-3 py-2 text-sm text-white outline-none focus:border-violet-400" /><button className={primary} disabled={!q.trim()}>Look up</button></form>
        {memErr && <Notice kind="err">{memErr}</Notice>}
        {mem && <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <div className={`${box} p-5`}><div className="text-sm text-slate-400">{mem.tag ?? mem.id}{!mem.inServer && ' · not in server'}</div>
            <div className={`mt-2 text-3xl font-semibold ${LEVEL[mem.risk.level]}`}>{mem.risk.score}<span className="text-base text-slate-500">/100</span></div><div className={`text-sm uppercase tracking-wide ${LEVEL[mem.risk.level]}`}>{mem.risk.level} risk</div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={mem.risk.score} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500" style={{ width: `${mem.risk.score}%` }} /></div>
            <ul className="mt-4 space-y-1 text-sm text-slate-300">{mem.risk.signals.map((s: any) => <li key={s.id}>• {s.label} <span className="text-slate-500">(+{s.points})</span></li>)}{!mem.risk.signals.length && <li className="text-slate-500">No risk signals recorded.</li>}</ul>
            <p className="mt-4 text-xs text-slate-500">{mem.risk.cases} cases · {mem.risk.activeWarnPoints} warn pts · {mem.risk.notes} notes · {mem.risk.openAppeals} open appeals. A score is a prompt to look closer, not a verdict.</p></div>
          <div className={`${box} divide-y divide-white/5`}>{mem.cases.length === 0 && <div className="p-4 text-sm text-slate-500">No cases for this member.</div>}{mem.cases.map((c: any) => <div key={c.n} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm"><span className="text-white">#{c.n} · {c.type}</span><Chip s={c.status === 'resolved' ? 'approved' : c.status === 'escalated' ? 'failed' : 'pending'} /><span className="text-xs text-slate-500">{c.mod} · {ago(c.ts)}</span><span className="basis-full text-xs text-slate-400">{c.reason}</span></div>)}</div>
        </div>}
      </div>}
      {tab === 'settings' && <div className={`${box} space-y-4 p-5`}>
        <label className="flex items-center gap-3 text-sm text-white"><input type="checkbox" className="accent-violet-500" checked={ov.config.on} disabled={busy} onChange={(e) => save({ on: e.target.checked })} />Require a second staff member to approve sensitive actions</label>
        <fieldset className="space-y-2"><legend className="text-sm font-semibold text-white">Actions that need approval</legend>{ov.config.kinds.map((k: string) => <label key={k} className="flex items-center gap-3 text-sm text-slate-300"><input type="checkbox" className="accent-violet-500" disabled={busy} checked={ov.config.actions.includes(k)} onChange={(e) => save({ actions: e.target.checked ? [...ov.config.actions, k] : ov.config.actions.filter((x: string) => x !== k) })} />{k}</label>)}</fieldset>
        <p className="text-xs text-slate-500">The requester can never approve their own request. Approvers need Ban or Kick Members, and the server owner can always act directly. Requests expire after {ov.ttlHours}h. Only administrators can change these rules.</p>
      </div>}
      {ask && <Confirm title={ask.approve ? `Approve ${ask.kind} of ${ask.user}?` : 'Deny this request?'} confirm={ask.approve ? 'Approve and run it' : 'Deny'} danger={ask.approve} busy={busy} onCancel={() => { setAsk(null); setNote(''); }} onConfirm={decide}>
        {ask.approve ? `ECLIPSE will carry out the ${ask.kind} now and record a case. It is only marked done if Discord accepts it.` : 'Nothing happens to the member.'}
        <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} aria-label="Optional note" placeholder="Optional note" className="mt-3 w-full rounded-lg border border-white/10 bg-[var(--ecl-sidebar)] px-3 py-2 text-sm text-white outline-none focus:border-violet-400" /></Confirm>}
    </div>
  );
}
