// Giveaway storage. Everything here is synchronous, so a read-check-write never interleaves with another interaction.
import type { Store } from '../../storage/store.ts';
import { saveWallet, wallet } from '../util.ts';
import { DEFAULT_SETTINGS, newId, type AuditRec, type Claim, type Entry, type Giveaway, type GwSettings, type Status } from './model.ts';
import { qualifies, tickets, type Facts } from './rules.ts';

const G = 'gw3', M = 'gw3m', CFG = 'cfg:gw3';
const E = (id: string) => `gw3e:${id}`, C = (id: string) => `gw3c:${id}`, A = (id: string) => `gw3a:${id}`;

export const getG = (s: Store, id: string) => s.get<Giveaway>(G, id);
export const saveG = (s: Store, g: Giveaway) => { g.updated = Date.now(); s.set(G, g.id, g); if (g.msg) s.set(M, g.msg, g.id); return g; };
export const freshId = (s: Store) => newId((id) => !!s.get(G, id));
export const listG = (s: Store, gid: string) => s.entries<Giveaway>(G).map(([, g]) => g).filter((g) => g.gid === gid);
export const allG = (s: Store) => s.entries<Giveaway>(G).map(([, g]) => g);
export const byMsg = (s: Store, msg: string) => { const id = s.get<string>(M, msg); return id ? getG(s, id) : undefined; };
export const settingsOf = (s: Store, gid: string): GwSettings => ({ ...DEFAULT_SETTINGS, ...(s.get<Partial<GwSettings>>(CFG, gid) ?? {}) });
export const saveSettings = (s: Store, gid: string, v: GwSettings) => s.set(CFG, gid, v);

/** A giveaway from its ID, its message ID or link, or (with nothing given) the newest one in the wanted state. */
export function resolveId(s: Store, gid: string, raw: unknown, want: 'live' | 'done' | 'any' = 'live'): Giveaway | undefined {
  const text = String(raw ?? '').trim();
  const mine = (g?: Giveaway) => (g && g.gid === gid ? g : undefined);
  if (text) {
    const direct = mine(getG(s, text.toLowerCase()));
    if (direct) return direct;
    const ids = text.match(/\d{15,22}/g);
    if (ids) return mine(byMsg(s, ids[ids.length - 1]));
    return undefined;
  }
  const ok = (g: Giveaway) => (want === 'any' ? true : want === 'live' ? ['active', 'paused', 'scheduled', 'draft'].includes(g.status) : ['completed', 'pending_verification'].includes(g.status));
  return listG(s, gid).filter(ok).sort((a, b) => b.created - a.created)[0];
}

export const entriesOf = (s: Store, id: string): Entry[] => s.entries<Entry>(E(id)).map(([, e]) => e);
export const entryOf = (s: Store, id: string, uid: string) => s.get<Entry>(E(id), uid);
export const weightsOf = (s: Store, id: string): Record<string, number> => Object.fromEntries(s.entries<Entry>(E(id)).map(([k, e]) => [k, e.w]));
export const claimsOf = (s: Store, id: string): Claim[] => s.entries<Claim>(C(id)).map(([, c]) => c);
export const claimOf = (s: Store, id: string, uid: string) => s.get<Claim>(C(id), uid);
export const saveClaim = (s: Store, id: string, c: Claim) => s.set(C(id), c.uid, c);
export const dropClaim = (s: Store, id: string, uid: string) => s.del(C(id), uid);

export function note(s: Store, id: string, by: string, act: string, detail = ''): void {
  const ts = Date.now();
  s.set(A(id), `${ts}:${Math.random().toString(36).slice(2, 6)}`, { ts, by, act, detail: detail.slice(0, 300) } satisfies AuditRec);
}
export const trail = (s: Store, id: string): AuditRec[] => s.entries<AuditRec>(A(id)).map(([, r]) => r).sort((a, b) => a.ts - b.ts);

export type EnterResult = { ok: true; entry: Entry; g: Giveaway } | { ok: false; reason: string; already?: Entry; kind: 'closed' | 'full' | 'rules' | 'cost' | 'dup' | 'missing' };

/**
 * The only way in. One row per member, so repeated clicks change nothing; the member's tickets come from rules the server evaluates.
 * Charging, counting and saving happen in this one synchronous step, so two clicks at once cannot both pass the cap or the balance.
 */
export function enter(s: Store, id: string, f: Facts): EnterResult {
  const g = getG(s, id);
  if (!g) return { ok: false, reason: 'This giveaway no longer exists.', kind: 'missing' };
  if (g.status === 'paused') return { ok: false, reason: 'This giveaway is paused by staff for now.', kind: 'closed' };
  if (g.status !== 'active' || f.now >= g.endAt) return { ok: false, reason: 'This giveaway has ended.', kind: 'closed' };
  const had = entryOf(s, id, f.uid);
  if (had) return { ok: false, reason: 'You are already entered.', already: had, kind: 'dup' };
  if (g.maxEntries && g.count >= g.maxEntries) return { ok: false, reason: `This giveaway is full (**${g.maxEntries}** entrants).`, kind: 'full' };
  const v = qualifies(g, f);
  if (!v.ok) return { ok: false, reason: `**Requirements not met**\n${v.reasons.map((r) => `> ❌ ${r}`).join('\n')}`, kind: 'rules' };
  const w = wallet(s, g.gid, f.uid);
  if (g.entryCost && w.coins < g.entryCost) return { ok: false, reason: `Entry costs **${g.entryCost.toLocaleString()}** coins (you have ${w.coins.toLocaleString()}).`, kind: 'cost' };
  const t = tickets(g, f), entry: Entry = { uid: f.uid, w: t.weight, ts: f.now, lines: t.lines, ...(g.entryCost ? { paid: g.entryCost } : {}) };
  if (g.entryCost) { w.coins -= g.entryCost; saveWallet(s, g.gid, f.uid, w); }
  s.set(E(id), f.uid, entry); g.count++; g.weight += entry.w; saveG(s, g);
  return { ok: true, entry, g };
}

/** Takes a member out and refunds exactly what they paid. Returns the removed entry. */
export function leave(s: Store, id: string, uid: string): Entry | undefined {
  const g = getG(s, id), e = entryOf(s, id, uid);
  if (!g || !e) return undefined;
  if (e.paid) { const w = wallet(s, g.gid, uid); w.coins += e.paid; saveWallet(s, g.gid, uid, w); }
  s.del(E(id), uid); g.count = Math.max(0, g.count - 1); g.weight = Math.max(0, g.weight - e.w); saveG(s, g);
  return e;
}
/** Drops entries without a refund prompt (member left the server or stopped qualifying at draw time). Refunds paid tickets. */
export const dropEntry = (s: Store, id: string, uid: string) => leave(s, id, uid);

export function refundAll(s: Store, id: string): number {
  const g = getG(s, id); if (!g) return 0;
  let n = 0;
  for (const e of entriesOf(s, id)) if (e.paid) { const w = wallet(s, g.gid, e.uid); w.coins += e.paid; saveWallet(s, g.gid, e.uid, w); n++; }
  return n;
}

export const setStatus = (s: Store, id: string, st: Status) => { const g = getG(s, id); if (g) { g.status = st; saveG(s, g); } };
