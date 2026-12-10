import { useEffect, useState } from 'react';
import { Confirm } from './Confirm';
import { Head, Notice, Skeleton, box, btn } from './AdminPanels';
import { toast } from './Toast';

type Api = (url: string, init?: RequestInit) => Promise<any>;
type Task = { id: number; title: string; status: 'open' | 'done'; assignee: string | null; assigneeName: string | null; by: string | null; ts: number; doneBy: string | null; doneAt: number | null };
const primary = 'rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 active:scale-[.98] disabled:opacity-50 motion-reduce:transition-none';
const when = (t: number) => new Date(t).toLocaleString();

/** Staff tasks: a shared to-do list for Trusted Mods and above. Every change goes through the same checks as /staff task-*. */
export default function StaffTasks({ gid, api, onError }: { gid: string; api: Api; onError: (m: string) => void }) {
  const base = `/api/dash/guild/${gid}/staff/tasks`, post = (p: string, b: object = {}) => api(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const [tasks, setTasks] = useState<Task[] | null>(null), [title, setTitle] = useState(''), [assignee, setAssignee] = useState(''), [busy, setBusy] = useState(false), [ask, setAsk] = useState<Task | null>(null), [view, setView] = useState<'open' | 'done'>('open');
  const load = () => api(base).then((r) => setTasks(r.tasks)).catch((e) => onError(e.message));
  useEffect(() => { setTasks(null); load(); }, [gid]);
  const add = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); try { await post('', { title, assignee: assignee.trim() || undefined }); toast('ok', 'Task added.'); setTitle(''); setAssignee(''); load(); } catch (x) { toast('err', (x as Error).message); } finally { setBusy(false); } };
  const done = async (t: Task) => { setBusy(true); try { await post(`/${t.id}/done`); toast('ok', 'Marked done.'); load(); } catch (x) { toast('err', (x as Error).message); } finally { setBusy(false); } };
  const remove = async () => { if (!ask) return; setBusy(true); try { await post(`/${ask.id}/remove`); toast('ok', 'Task removed.'); load(); } catch (x) { toast('err', (x as Error).message); } finally { setBusy(false); setAsk(null); } };
  if (!tasks) return <div className="space-y-6"><Head t="Staff Tasks" s="Shared to-do list for staff." /><Skeleton /></div>;
  const shown = tasks.filter((t) => t.status === view);
  return (
    <div className="space-y-6">
      <Head t="Staff Tasks" s="A shared to-do list for Trusted Mods and above. Assign a task to a staff member by their user ID." />
      <form onSubmit={add} className="grid gap-2 sm:grid-cols-[1fr_200px_auto]">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required aria-label="Task title" placeholder="What needs doing?" className="rounded-lg border border-white/10 bg-[var(--ecl-sidebar)] px-3 py-2 text-sm text-white outline-none focus:border-violet-400" />
        <input value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Assignee user ID" placeholder="Assignee ID (optional)" inputMode="numeric" className="rounded-lg border border-white/10 bg-[var(--ecl-sidebar)] px-3 py-2 text-sm text-white outline-none focus:border-violet-400" />
        <button className={primary} disabled={busy || !title.trim()}>Add task</button>
      </form>
      <div role="tablist" className="flex gap-1 border-b border-white/10">{(['open', 'done'] as const).map((v) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`px-3 py-2 text-sm ${view === v ? 'border-b-2 border-violet-400 text-white' : 'text-slate-400 hover:text-white'}`}>{v === 'open' ? `Open (${tasks.filter((t) => t.status === 'open').length})` : `Done (${tasks.filter((t) => t.status === 'done').length})`}</button>)}</div>
      <section aria-label={`${view} tasks`} className={`${box} divide-y divide-white/5`}>
        {shown.length === 0 && <div className="p-4 text-sm text-slate-500">{view === 'open' ? 'No open tasks.' : 'Nothing finished yet.'}</div>}
        {shown.map((t) => <div key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
          <span className={`${t.status === 'done' ? 'text-slate-500 line-through' : 'text-white'}`}>#{t.id} {t.title}</span>
          <span className="text-xs text-slate-500">{t.assigneeName ? `for ${t.assigneeName}` : 'unassigned'} · added by {t.by ?? 'unknown'} · {when(t.ts)}{t.status === 'done' && t.doneAt ? ` · done by ${t.doneBy ?? 'unknown'} · ${when(t.doneAt)}` : ''}</span>
          <span className="ml-auto flex gap-2">{t.status === 'open' && <button className={btn} disabled={busy} onClick={() => done(t)}>Mark done</button>}<button className={btn} disabled={busy} onClick={() => setAsk(t)}>Remove</button></span>
        </div>)}
      </section>
      {ask && <Confirm title={`Remove task #${ask.id}?`} confirm="Remove" danger busy={busy} onCancel={() => setAsk(null)} onConfirm={remove}>"{ask.title}" will be deleted. This is recorded in the audit log.</Confirm>}
    </div>
  );
}
