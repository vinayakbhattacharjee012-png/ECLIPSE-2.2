import { useEffect, useState } from 'react';
import { Confirm } from './Confirm';
import { Head, Notice, Skeleton, box, btn } from './AdminPanels';
import { toast } from './Toast';

type Api = (url: string, init?: RequestInit) => Promise<any>;
type Change = { collection: string; kind: 'added' | 'removed' | 'changed'; fields: string[] };
const primary = 'rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 active:scale-[.98] disabled:opacity-50 motion-reduce:transition-none';
const KIND: Record<Change['kind'], [string, string]> = { added: ['Comes back', 'text-emerald-300'], removed: ['Removed', 'text-rose-300'], changed: ['Changes', 'text-amber-300'] };
const when = (t: number) => new Date(t).toLocaleString();

/** Settings history: save revisions of ECLIPSE's settings, compare one with now, and roll back (owner only, undoable). */
export default function SettingsHistory({ gid, api, onError }: { gid: string; api: Api; onError: (m: string) => void }) {
  const base = `/api/dash/guild/${gid}/config/revisions`, post = (p: string, b: object) => api(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const [list, setList] = useState<any>(null), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<null | { id: number; changes: Change[] | null; err?: string }>(null), [ask, setAsk] = useState<number | null>(null);
  const load = () => api(base).then(setList).catch((e) => onError(e.message));
  useEffect(() => { setList(null); setOpen(null); load(); }, [gid]);
  const save = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); try { const r = await post('', { note }); toast('ok', r.created ? `Saved revision #${r.id}.` : `Nothing changed since revision #${r.id}.`); setNote(''); load(); } catch (x) { toast('err', (x as Error).message); } finally { setBusy(false); } };
  const view = async (id: number) => { setOpen({ id, changes: null }); try { setOpen({ id, changes: (await api(`${base}/${id}/diff`)).changes }); } catch (x) { setOpen({ id, changes: [], err: (x as Error).message }); } };
  const restore = async () => { if (ask == null) return; setBusy(true); try { const r = await post(`/${ask}/restore`, { confirm: true }); toast('ok', `Rolled back (${r.changed} groups). To undo, restore #${r.undo}.`); setOpen(null); load(); } catch (x) { toast('err', (x as Error).message); } finally { setBusy(false); setAsk(null); } };
  if (!list) return <div className="space-y-6"><Head t="Settings History" s="Revisions of ECLIPSE's settings." /><Skeleton /></div>;
  return (
    <div className="space-y-6">
      <Head t="Settings History" s="Save ECLIPSE's settings for this server, see what changed, and roll back. Discord roles and channels are covered by Backups instead." />
      <form onSubmit={save} className="flex flex-wrap gap-2"><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} aria-label="Note for this revision" placeholder="Note (optional), e.g. before raid settings" className="w-full max-w-sm rounded-lg border border-white/10 bg-[var(--ecl-sidebar)] px-3 py-2 text-sm text-white outline-none focus:border-violet-400" /><button className={primary} disabled={busy}>Save revision</button></form>
      <section aria-label="Revisions"><h3 className="mb-2 text-sm font-semibold text-white">Revisions ({list.revisions.length}/{list.keep})</h3>
        <div className={`${box} divide-y divide-white/5`}>{list.revisions.length === 0 && <div className="p-4 text-sm text-slate-500">No revisions yet. Save one before you change settings.</div>}
          {list.revisions.map((r: any) => { const o = open?.id === r.id ? open : null; return <div key={r.id} className="px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-3"><span className="text-white">#{r.id}</span><span className="text-xs text-slate-500">{when(r.ts)} · by {r.byName} · {r.groups.length} groups</span>{r.note && <span className="text-xs text-slate-400">{r.note}</span>}
              <span className="ml-auto flex gap-2"><button className={btn} aria-expanded={open?.id === r.id} onClick={() => (open?.id === r.id ? setOpen(null) : view(r.id))}>{open?.id === r.id ? 'Hide' : 'Compare with now'}</button></span></div>
            {o && <div className="mt-3 space-y-3">
              {o.err && <Notice kind="err">{o.err}</Notice>}
              {!o.err && o.changes === null && <Skeleton />}
              {o.changes && !o.err && (o.changes.length === 0 ? <div className="text-xs text-slate-500">Current settings already match this revision.</div> : <>
                <ul className="space-y-1 text-xs">{o.changes.map((c) => <li key={c.collection}><span className={KIND[c.kind][1]}>{KIND[c.kind][0]}</span> <span className="text-slate-200">{c.collection}</span>{c.fields.length > 0 && <span className="text-slate-500"> · {c.fields.join(', ')}</span>}</li>)}</ul>
                <button className={btn} onClick={() => setAsk(r.id)}>Roll back to #{r.id}</button></>)}
            </div>}
          </div>; })}</div></section>
      {ask != null && <Confirm title={`Roll settings back to #${ask}?`} confirm="Roll back" danger busy={busy} onCancel={() => setAsk(null)} onConfirm={restore}>Only the server owner can do this. Your current settings are saved as a new revision first, so you can undo it. Discord roles and channels are not touched.</Confirm>}
    </div>
  );
}
