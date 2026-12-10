// Staff tasks: a shared to-do list per server. Stored in the existing store, scoped by guild id.
import type { Store } from '../../storage/store.ts';

export interface Task { id: number; gid: string; title: string; assignee: string | null; status: 'open' | 'done'; by: string; ts: number; doneBy: string | null; doneAt: number | null }
export const MAX_TITLE = 120, MAX_OPEN = 200;

const key = (gid: string, id: number) => `${gid}:${id}`;
export const tasksOf = (s: Store, gid: string, f: { status?: 'open' | 'done'; assignee?: string } = {}): Task[] =>
  s.entries<Task>('stafftask', `${gid}:`).map(([, t]) => t)
    .filter((t) => (!f.status || t.status === f.status) && (!f.assignee || t.assignee === f.assignee))
    .sort((a, b) => b.id - a.id).slice(0, 50);
export const taskOf = (s: Store, gid: string, id: number) => s.get<Task>('stafftask', key(gid, id));

/** Add a task. The title is trimmed and capped; a server holds at most MAX_OPEN open tasks. */
export function add(s: Store, gid: string, by: string, title: string, assignee?: string | null): Task | string {
  const t = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
  if (!t) return 'A task needs a title.';
  if (tasksOf(s, gid, { status: 'open' }).length >= MAX_OPEN) return `This server already has ${MAX_OPEN} open tasks. Finish or remove some first.`;
  const id = s.upd<{ n: number }>('stafftaskn', gid, () => ({ n: 0 }), (v) => { v.n++; }).n;
  const task: Task = { id, gid, title: t, assignee: assignee ?? null, status: 'open', by, ts: Date.now(), doneBy: null, doneAt: null };
  s.set('stafftask', key(gid, id), task);
  return task;
}

/** Mark done. Idempotent: a finished task is returned unchanged, so a double click cannot change who finished it. */
export function complete(s: Store, gid: string, id: number, by: string): { task: Task; changed: boolean } | string {
  const t = taskOf(s, gid, id); if (!t) return `No task #${id}.`;
  if (t.status === 'done') return { task: t, changed: false };
  const next: Task = { ...t, status: 'done', doneBy: by, doneAt: Date.now() };
  s.set('stafftask', key(gid, id), next);
  return { task: next, changed: true };
}

export function remove(s: Store, gid: string, id: number): boolean {
  if (!taskOf(s, gid, id)) return false;
  s.del('stafftask', key(gid, id)); return true;
}
