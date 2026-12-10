// Dashboard side of settings history. Same rules as /backup config-*: admins save and compare, only the owner rolls back.
import { PermissionFlagsBits as P, type Guild, type GuildMember } from 'discord.js';
import type { Deps } from '../core/types.ts';
import { audit } from '../core/audit.ts';
import * as CH from '../modules/backups/confighist.ts';

type D = Pick<Deps, 'store' | 'client'>;
type R<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };
const fail = (error: string): R<never> => ({ ok: false, error });
const nm = (g: Guild, id: string) => g.members.cache.get(id)?.user.tag ?? id;

export const list = (d: D, g: Guild) => ({
  keep: CH.KEEP,
  revisions: CH.revs(d.store, g.id).map((r) => ({ id: r.id, ts: r.ts, by: r.by, byName: nm(g, r.by), note: r.note, groups: Object.keys(r.data).map(CH.label) })),
});

export function save(d: D, g: Guild, m: GuildMember, note: unknown): R<{ id: number; created: boolean }> {
  if (!m.permissions.has(P.Administrator)) return fail('Only administrators can save settings revisions.');
  const r = CH.save(d.store, g.id, m.id, typeof note === 'string' ? note : ''); if ('error' in r) return fail(r.error);
  if (r.created) audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: 'backups.config.save', phase: 'ok', detail: `#${r.rev.id}`, source: 'dashboard' });
  return { ok: true, data: { id: r.rev.id, created: r.created } };
}

export function compare(d: D, g: Guild, id: number): R<{ id: number; changes: CH.Change[] }> {
  const r = Number.isInteger(id) ? CH.revOf(d.store, g.id, id) : undefined; if (!r) return fail('No such settings revision.');
  return { ok: true, data: { id, changes: CH.compare(CH.capture(d.store, g.id), r.data).map((c) => ({ ...c, collection: CH.label(c.collection) })) } };
}

export function restore(d: D, g: Guild, m: GuildMember, id: number, confirm: unknown): R<{ changed: number; undo: number }> {
  if (m.id !== g.ownerId) return fail('Only the server owner can roll settings back.');
  if (confirm !== true) return fail('Confirm the rollback first.');
  if (!Number.isInteger(id)) return fail('No such settings revision.');
  const r = CH.restore(d.store, g.id, id, m.id);
  if ('error' in r) { audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: 'backups.config.restore', phase: 'fail', detail: r.error, source: 'dashboard' }); return fail(r.error); }
  audit(d.store, d.client, { guildId: g.id, userId: m.id, feature: 'backups.config.restore', phase: 'ok', detail: `to #${id}, ${r.applied.length} groups, undo with #${r.safety}`, source: 'dashboard' });
  return { ok: true, data: { changed: r.applied.length, undo: r.safety } };
}
