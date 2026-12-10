// Dashboard side of staff tasks. Same rules as /staff task-*: Trusted Mod and above (tier <= 2) may use them.
import type { Guild, GuildMember } from 'discord.js';
import type { Deps } from '../core/types.ts';
import { audit } from '../core/audit.ts';
import { staffTier } from '../modules/staff/tiers.ts';
import * as T from '../modules/staff/tasks.ts';

type D = Pick<Deps, 'store' | 'client'>;
type R<X = unknown> = { ok: true; data?: X } | { ok: false; error: string };
const fail = (error: string): R<never> => ({ ok: false, error });
const nm = (g: Guild, id: string | null) => (id ? g.members.cache.get(id)?.user.tag ?? id : null);
const allowed = (d: D, g: Guild, m: GuildMember) => staffTier(d.store, g, m) <= 2;

export function list(d: D, g: Guild, m: GuildMember): R<{ tasks: any[] }> {
  if (!allowed(d, g, m)) return fail('Trusted Mods and above can view staff tasks.');
  return { ok: true, data: { tasks: T.tasksOf(d.store, g.id).map((t) => ({ id: t.id, title: t.title, status: t.status, assignee: t.assignee, assigneeName: nm(g, t.assignee), by: nm(g, t.by), ts: t.ts, doneBy: nm(g, t.doneBy), doneAt: t.doneAt })) } };
}

export function add(d: D, g: Guild, m: GuildMember, b: { title?: unknown; assignee?: unknown }): R<{ id: number }> {
  if (!allowed(d, g, m)) return fail('Trusted Mods and above can add staff tasks.');
  const assignee = typeof b.assignee === 'string' && /^\d{15,22}$/.test(b.assignee) ? b.assignee : null;
  const r = T.add(d.store, g.id, m.id, typeof b.title === 'string' ? b.title : '', assignee); if (typeof r === 'string') return fail(r);
  audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: 'staff.task.add', phase: 'ok', detail: `#${r.id} ${r.title}`.slice(0, 200), source: 'dashboard' });
  return { ok: true, data: { id: r.id } };
}

export function finish(d: D, g: Guild, m: GuildMember, id: number): R<{ changed: boolean }> {
  if (!allowed(d, g, m)) return fail('Trusted Mods and above can finish staff tasks.');
  if (!Number.isInteger(id)) return fail('No such task.');
  const r = T.complete(d.store, g.id, id, m.id); if (typeof r === 'string') return fail(r);
  if (r.changed) audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: 'staff.task.done', phase: 'ok', detail: `#${id}`, source: 'dashboard' });
  return { ok: true, data: { changed: r.changed } };
}

export function drop(d: D, g: Guild, m: GuildMember, id: number): R {
  if (!allowed(d, g, m)) return fail('Trusted Mods and above can remove staff tasks.');
  if (!Number.isInteger(id) || !T.remove(d.store, g.id, id)) return fail('No such task.');
  audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: 'staff.task.remove', phase: 'ok', detail: `#${id}`, source: 'dashboard' });
  return { ok: true };
}
