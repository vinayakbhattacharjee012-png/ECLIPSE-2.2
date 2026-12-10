// Settings history: revisions of this server's ECLIPSE settings (every `cfg:*` collection), compare, and safe rollback.
// Complements backups (which snapshot Discord roles/channels); this snapshots the bot's own configuration.
import type { Store } from '../../storage/store.ts';

/** Collections that hold runtime state, not settings: restoring them would orphan or duplicate scheduled jobs. */
export const EXCLUDED = new Set(['cfg:backup', 'cfg:modreport']);
export const KEEP = 25; // shortcut: fixed retention per server, make it configurable if servers ask for more
export const MAX_BYTES = 512 * 1024;

export interface Rev { id: number; ts: number; by: string; note: string; data: Record<string, unknown> }
export interface Change { collection: string; kind: 'added' | 'removed' | 'changed'; fields: string[] }

const json = (v: unknown) => JSON.stringify(v ?? null);
const cfgNames = (s: Store) => s.names().filter((n) => n.startsWith('cfg:') && !EXCLUDED.has(n));

/** Current settings of one server: only that server's key in each collection, so nothing crosses servers. */
export function capture(s: Store, gid: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const n of cfgNames(s).sort()) { const v = s.get(n, gid); if (v !== undefined) out[n] = structuredClone(v); }
  return out;
}

export const revs = (s: Store, gid: string): Rev[] => s.entries<Rev>('cfgrev', `${gid}:`).map(([, v]) => v).sort((a, b) => b.id - a.id);
export const revOf = (s: Store, gid: string, id: number) => s.get<Rev>('cfgrev', `${gid}:${id}`);

/** Save a revision. Idempotent: identical settings to the latest revision return that revision instead of a duplicate. */
export function save(s: Store, gid: string, by: string, note = ''): { rev: Rev; created: boolean } | { error: string } {
  const data = capture(s, gid), last = revs(s, gid)[0];
  if (last && json(last.data) === json(data)) return { rev: last, created: false };
  if (Buffer.byteLength(json(data)) > MAX_BYTES) return { error: 'These settings are too large to keep a revision of.' };
  const id = s.upd<{ n: number }>('cfgrevn', gid, () => ({ n: 0 }), (v) => { v.n++; }).n;
  const rev: Rev = { id, ts: Date.now(), by, note: String(note).slice(0, 120), data };
  s.set('cfgrev', `${gid}:${id}`, rev);
  for (const old of revs(s, gid).slice(KEEP)) s.del('cfgrev', `${gid}:${old.id}`);
  return { rev, created: true };
}

/** What changes going from `a` to `b`, per collection, with the top-level fields that differ. */
export function compare(a: Record<string, unknown>, b: Record<string, unknown>): Change[] {
  const out: Change[] = [];
  for (const n of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!(n in a)) { out.push({ collection: n, kind: 'added', fields: [] }); continue; }
    if (!(n in b)) { out.push({ collection: n, kind: 'removed', fields: [] }); continue; }
    if (json(a[n]) === json(b[n])) continue;
    const x = (a[n] ?? {}) as Record<string, unknown>, y = (b[n] ?? {}) as Record<string, unknown>;
    const fields = typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)
      ? [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => json(x[k]) !== json(y[k])).sort() : [];
    out.push({ collection: n, kind: 'changed', fields });
  }
  return out;
}

/** Roll settings back to a revision. The current settings are saved first, so every rollback can itself be undone. */
export function restore(s: Store, gid: string, id: number, by: string): { applied: Change[]; safety: number } | { error: string } {
  const rev = revOf(s, gid, id); if (!rev) return { error: `No settings revision #${id}.` };
  const before = save(s, gid, by, `Before rollback to #${id}`); if ('error' in before) return { error: before.error };
  const now = capture(s, gid), applied = compare(now, rev.data);
  for (const ch of applied) {
    if (ch.kind === 'removed') s.del(ch.collection, gid); // did not exist at that revision
    else s.set(ch.collection, gid, structuredClone(rev.data[ch.collection]));
  }
  return { applied, safety: before.rev.id };
}

export const label = (n: string) => n.slice(4); // "cfg:automod" -> "automod"
export const describe = (c: Change) => `${c.kind === 'added' ? '+' : c.kind === 'removed' ? '−' : '~'} ${label(c.collection)}${c.fields.length ? ` (${c.fields.slice(0, 6).join(', ')}${c.fields.length > 6 ? ', …' : ''})` : ''}`;
