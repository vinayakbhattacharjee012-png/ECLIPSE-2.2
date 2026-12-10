// Member directory: searchable, paged list of server members with recorded case counts and risk. Trusted Mods and above only.
// Members come from the bot's member cache, so a very large server may show only the members it has loaded.
import type { Guild, GuildMember } from 'discord.js';
import type { Deps } from '../core/types.ts';
import { staffTier, TIER_NAMES } from '../modules/staff/tiers.ts';
import { riskOf } from '../modules/modcenter/risk.ts';
import type { Case } from '../modules/util.ts';

type D = Pick<Deps, 'store' | 'client'>;
type R<X = unknown> = { ok: true; data?: X } | { ok: false; error: string };
export const PAGE = 25;

export function list(d: D, g: Guild, m: GuildMember, o: { q?: unknown; page?: unknown }): R<any> {
  if (staffTier(d.store, g, m) > 2) return { ok: false, error: 'Trusted Mods and above can open the member directory.' };
  const q = String(o.q ?? '').trim().toLowerCase().slice(0, 64), page = Math.max(1, Math.floor(Number(o.page) || 1));
  const counts = new Map<string, { n: number; last: number }>();
  for (const [, c] of d.store.entries<Case>('cases', `${g.id}:`)) { const x = counts.get(c.userId) ?? { n: 0, last: 0 }; x.n++; x.last = Math.max(x.last, c.ts); counts.set(c.userId, x); }
  const all = [...g.members.cache.values()].filter((x) => !x.user.bot && (!q || x.user.tag.toLowerCase().includes(q) || x.user.username.toLowerCase().includes(q) || (x.displayName ?? '').toLowerCase().includes(q) || x.id === q))
    .sort((a, b) => (counts.get(b.id)?.n ?? 0) - (counts.get(a.id)?.n ?? 0) || a.user.username.localeCompare(b.user.username));
  const pages = Math.max(1, Math.ceil(all.length / PAGE)), p = Math.min(page, pages);
  const rows = all.slice((p - 1) * PAGE, p * PAGE).map((x) => {
    const risk = riskOf(d.store, g.id, x.id, { accountAgeDays: (Date.now() - x.user.createdTimestamp) / 86_400_000, timedOut: (x.communicationDisabledUntilTimestamp ?? 0) > Date.now() });
    return { id: x.id, tag: x.user.tag, name: x.displayName, joined: x.joinedTimestamp ?? null, cases: counts.get(x.id)?.n ?? 0, lastCase: counts.get(x.id)?.last ?? null, tier: TIER_NAMES[staffTier(d.store, g, x)], risk: { score: risk.score, level: risk.level } };
  });
  return { ok: true, data: { rows, page: p, pages, total: all.length, cached: g.memberCount > g.members.cache.size ? g.memberCount : null } };
}
