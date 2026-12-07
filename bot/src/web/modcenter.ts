// Dashboard side of the Moderation Center. Same rules as /modcenter; names come from the live guild, never invented.
import { PermissionFlagsBits as P, type Guild, type GuildMember } from 'discord.js';
import type { Deps } from '../core/types.ts';
import { cancel, cfgOf, decide, KINDS, reqs, saveCfg, TTL } from '../modules/modcenter/approval.ts';
import { riskOf } from '../modules/modcenter/risk.ts';
import { extraOf } from '../modules/casework/index.ts';
import { userCases, type Case } from '../modules/util.ts';

type D = Pick<Deps, 'store' | 'client'>;
type R<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };
const fail = (error: string): R<never> => ({ ok: false, error });
const nm = (g: Guild, id?: string | null) => (id ? g.members.cache.get(id)?.user.tag ?? id : null);

export function overview(d: D, g: Guild, now = Date.now()) {
  const all = reqs(d.store, g.id), item = (r: (typeof all)[number]) => ({ id: r.id, kind: r.kind, userId: r.userId, user: nm(g, r.userId), reason: r.reason, by: r.by, byName: nm(g, r.by), ts: r.ts, status: r.status === 'pending' && now - r.ts > TTL ? 'expired' : r.status, decidedBy: nm(g, r.decidedBy), decidedAt: r.decidedAt ?? null, note: r.note ?? null, caseN: r.caseN ?? null, hours: r.hours ?? null });
  const rows = all.slice(0, 60).map(item);
  return { config: { ...cfgOf(d.store, g.id), kinds: [...KINDS] }, pending: rows.filter((r) => r.status === 'pending'), recent: rows.filter((r) => r.status !== 'pending').slice(0, 20), ttlHours: TTL / 3600_000 };
}
export function configure(d: D, g: Guild, m: GuildMember, b: { on?: unknown; actions?: unknown }): R {
  if (!m.permissions.has(P.Administrator)) return fail('Only administrators can change approval rules.'); const e = saveCfg(d.store, g.id, b ?? {}); return e ? fail(e) : { ok: true };
}
export async function decideReq(d: D, g: Guild, m: GuildMember, id: number, approve: boolean, note: unknown): Promise<R<{ status: string; note: string | null; caseN: number | null }>> {
  if (!Number.isInteger(id)) return fail('Bad request id.'); const r = await decide(d, g, id, m, approve, typeof note === 'string' ? note : '');
  return r.ok ? { ok: true, data: { status: r.req.status, note: r.req.note ?? null, caseN: r.req.caseN ?? null } } : fail(r.error);
}
export const cancelReq = (d: D, g: Guild, m: GuildMember, id: number): R => { const e = cancel(d.store, g.id, id, m.id); return e ? fail(e) : { ok: true }; };
/** Risk profile plus the member's recent cases. `q` is a user id or an exact tag/username in the server. */
export async function member(d: D, g: Guild, q: string): Promise<R<any>> {
  const s = q.trim().replace(/[<@!>]/g, '').slice(0, 64); if (!s) return fail('Enter a user ID or username.');
  const m = /^\d{15,22}$/.test(s) ? await g.members.fetch(s).catch(() => null) : g.members.cache.find((x) => x.user.tag.toLowerCase() === s.toLowerCase() || x.user.username.toLowerCase() === s.toLowerCase()) ?? null;
  const id = m?.id ?? (/^\d{15,22}$/.test(s) ? s : null); if (!id) return fail('No member with that name. Use their user ID.');
  const cs = userCases(d.store, g.id, id).sort((a, b) => b.ts - a.ts), risk = riskOf(d.store, g.id, id, { accountAgeDays: m ? (Date.now() - m.user.createdTimestamp) / 86_400_000 : undefined, timedOut: !!m && (m.communicationDisabledUntilTimestamp ?? 0) > Date.now() });
  return { ok: true, data: { id, tag: m?.user.tag ?? null, inServer: !!m, joined: m?.joinedTimestamp ?? null, risk, cases: cs.slice(0, 25).map((c: Case) => ({ n: c.n, type: c.type, reason: c.reason, ts: c.ts, mod: nm(g, c.modId), status: extraOf(d.store, g.id, c.n).status })) } };
}
