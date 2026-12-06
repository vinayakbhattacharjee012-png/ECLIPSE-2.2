// One-way, non-destructive migration from the old giveaway records (collection `giveaway`, keyed by message ID) into the 3.0 model.
// The old records are never deleted or rewritten except for one marker field, and the old scheduled jobs are replaced by the new single job.
import type { Lite } from '../../core/types.ts';
import { blank, type Bonus, type Claim, type Entry, type Giveaway, type Req } from './model.ts';
import { freshId, getG, note, saveClaim, saveG, byMsg } from './repo.ts';
import { arm } from './engine.ts';

/** The old record shape, as it was stored. Every field except the core ones may be missing. */
export interface LegacyGw {
  gid: string; ch: string; prize: string; host: string; end: number; startedAt?: number; winners: number; role?: string; excludedRole?: string; bypassRole?: string; minLevel?: number;
  reqMode?: 'all' | 'any'; minInvites?: number; minMsgs?: number; minWeekMsgs?: number; bonusInv?: number; bonusMsg?: number; bonusWeek?: number; buttonText?: string;
  minAgeDays?: number; minServerDays?: number; minCoins?: number; entryCost?: number; bonusRole?: string; bonusN?: number; maxEntries?: number; claimH?: number; claimCh?: string;
  sponsor?: string; description?: string; accentColor?: number; imageUrl?: string; pingRole?: string; dmWinner?: boolean; paused?: boolean; remainingMs?: number;
  entries?: Record<string, number>; ended?: boolean; cancelled?: boolean; won?: string[]; migrated?: string;
}

/** Convert one old record. Pure: no storage, no Discord. */
export function convert(l: LegacyGw, id: string, msg: string, now = Date.now()): { g: Giveaway; entries: Entry[]; claims: Claim[] } {
  const reqs: Req[] = [], act: Req[] = [], bonuses: Bonus[] = [];
  if (l.role) reqs.push({ t: 'role', role: l.role });
  if (l.excludedRole) reqs.push({ t: 'no_role', role: l.excludedRole });
  if (l.minLevel) reqs.push({ t: 'level', n: l.minLevel });
  if (l.minAgeDays) reqs.push({ t: 'acct_days', n: l.minAgeDays });
  if (l.minServerDays) reqs.push({ t: 'server_days', n: l.minServerDays });
  if (l.minCoins) reqs.push({ t: 'coins', n: l.minCoins });
  if (l.minInvites) act.push({ t: 'invites', n: l.minInvites });
  if (l.minMsgs) act.push({ t: 'msgs', n: l.minMsgs });
  if (l.minWeekMsgs) act.push({ t: 'week_msgs', n: l.minWeekMsgs });
  if (l.bonusRole) bonuses.push({ t: 'role', role: l.bonusRole, n: l.bonusN ?? 1 });
  if (l.bonusInv) bonuses.push({ t: 'invites', per: l.bonusInv });
  if (l.bonusMsg) bonuses.push({ t: 'msgs', per: l.bonusMsg });
  if (l.bonusWeek) bonuses.push({ t: 'week', per: l.bonusWeek });
  const start = l.startedAt ?? Math.min(l.end, now), done = !!l.ended || !!l.cancelled;
  const status = l.cancelled ? 'cancelled' : l.ended ? 'completed' : l.paused ? 'paused' : 'active';
  const g = blank({ id, gid: l.gid, prize: l.prize, host: l.host, ch: l.ch }, start);
  const entries: Entry[] = Object.entries(l.entries ?? {}).map(([uid, w]) => ({ uid, w: Number(w) || 1, ts: start, lines: ['carried over from the previous giveaway system'], ...(l.entryCost && !done ? { paid: l.entryCost } : {}) }));
  Object.assign(g, {
    status, msg, startAt: start, endAt: l.end, durMs: Math.max(10_000, l.end - start), winners: l.winners || 1, description: l.description, imageUrl: l.imageUrl, sponsor: l.sponsor, pingRole: l.pingRole,
    kind: l.sponsor ? 'sponsored' : l.winners > 1 ? 'multi' : 'standard', reqs, activity: { mode: l.reqMode === 'any' ? 'any' : 'all', reqs: act }, bypassRoles: l.bypassRole ? [l.bypassRole] : [], bonuses,
    maxEntries: l.maxEntries, entryCost: l.entryCost, claim: { hours: l.claimH ?? 0, ch: l.claimCh, review: false }, style: { accent: l.accentColor, button: l.buttonText }, dmWinner: l.dmWinner !== false,
    count: entries.length, weight: entries.reduce((s, e) => s + e.w, 0), won: l.won ?? [], legacy: msg, remainingMs: l.paused ? l.remainingMs : undefined, endedAt: done ? l.end : undefined,
    // history that ended before the upgrade: nothing to announce again, and no fabricated draw record
    fired: done ? { done: true, soon: true, upcoming: true, spawned: true } : {},
  });
  const claims: Claim[] = [];
  return { g, entries, claims };
}

/** Migrate everything not yet migrated. Idempotent: a marker on the old record and the message index stop repeats. Returns how many were copied. */
export function migrateAll(d: Lite): { migrated: number; skipped: number } {
  let migrated = 0, skipped = 0;
  for (const [msg, l] of d.store.entries<LegacyGw>('giveaway')) {
    if (!l || typeof l !== 'object' || !l.gid || !l.prize) { skipped++; continue; }
    if (l.migrated || byMsg(d.store, msg)) { skipped++; continue; }
    migrateOne(d, msg, l); migrated++;
  }
  return { migrated, skipped };
}

export function migrateOne(d: Lite, msg: string, l: LegacyGw): Giveaway {
  const id = freshId(d.store), { g, entries } = convert(l, id, msg);
  saveG(d.store, g);
  for (const e of entries) d.store.set(`gw3e:${id}`, e.uid, e);
  if (g.status === 'completed' && g.claim.hours && g.won.length) for (const w of g.won) saveClaim(d.store, id, { uid: w, status: 'approved', ts: g.endAt, by: 'migration' });
  // The old scheduler jobs for this giveaway would race the new one. Remove them; the new job is armed below.
  for (const [jid, j] of d.store.entries<any>('jobs')) if (j?.module === 'giveaways' && (j.kind === 'gwend' || j.kind === 'gwclaim') && j.data?.id === msg) d.store.del('jobs', jid);
  note(d.store, id, 'migration', 'migrated', `from message ${msg} (${entries.length} entries, ${l.ended ? 'finished' : 'live'})`);
  d.store.set('giveaway', msg, { ...l, migrated: id });
  if (g.status === 'active' || g.status === 'paused') arm(d, id);
  return getG(d.store, id)!;
}

/** Rollback aid: the new giveaways that exist only in 3.0 and would be invisible to the previous version. */
export const newOnly = (d: Lite) => d.store.entries<Giveaway>('gw3').filter(([, g]) => !g.legacy).map(([, g]) => ({ id: g.id, gid: g.gid, prize: g.prize, status: g.status }));
