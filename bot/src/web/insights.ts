// Dashboard insights: analytics, log search, giveaway history and verification stats. All numbers come from real records.
import type { Guild, GuildMember } from 'discord.js';
import { PermissionFlagsBits as P } from 'discord.js';
import { actionsSince, listActions } from '../../../src/lib/db.js';
import { audit } from '../core/audit.ts';
import { checkTarget } from '../core/hierarchy.ts';
import type { Deps } from '../core/types.ts';
import { listG as gwList } from '../modules/giveaways/repo.ts';
import { cfgOf as verifyCfg } from '../modules/verification/index.ts';

type D = Pick<Deps, 'store' | 'client'>;
type Row = { created_at: string; category: string; phase: string; feature: string; actor_id?: string };
const DAY = 86_400_000;
const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Buckets rows into one entry per day (oldest first) plus today / 7-day / 30-day totals. Pure, exported for tests. */
export function summarize(rows: Row[], now: number, days = 30) {
  const start = now - (days - 1) * DAY, series = new Map<string, { date: string; total: number; byCat: Record<string, number> }>();
  for (let t = start; t <= now; t += DAY) series.set(dayKey(t), { date: dayKey(t), total: 0, byCat: {} });
  const byCategory: Record<string, number> = {}, byFeature: Record<string, number> = {}, actors = new Set<string>();
  let today = 0, week = 0, month = 0, denied = 0;
  for (const r of rows) {
    const t = Date.parse(r.created_at), age = now - t; if (!(age >= 0 && age < days * DAY)) continue;
    const b = series.get(dayKey(t)); if (b) { b.total++; b.byCat[r.category] = (b.byCat[r.category] ?? 0) + 1; }
    byCategory[r.category] = (byCategory[r.category] ?? 0) + 1; byFeature[r.feature] = (byFeature[r.feature] ?? 0) + 1;
    if (r.actor_id) actors.add(r.actor_id); if (r.phase === 'deny') denied++;
    if (dayKey(t) === dayKey(now)) today++; if (age < 7 * DAY) week++; if (age < 30 * DAY) month++;
  }
  const top = Object.entries(byFeature).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([feature, n]) => ({ feature, n }));
  return { series: [...series.values()], totals: { today, week, month }, byCategory, top, actors: actors.size, denied };
}

/** Every finished or cancelled giveaway on record (3.0 keeps its history), with the real entry counts. */
export function giveawayHistory(d: D, g: Guild) {
  const all = gwList(d.store, g.id), fin = (x: { status: string }) => ['completed', 'pending_verification', 'cancelled'].includes(x.status);
  const done = all.filter(fin).sort((a, b) => (b.endedAt ?? b.endAt) - (a.endedAt ?? a.endAt)).map((gw) => ({
    id: gw.id, prize: gw.prize, end: gw.endedAt ?? gw.endAt, cancelled: gw.status === 'cancelled', entrants: gw.count, entries: gw.weight,
    winners: gw.won.map((uid) => ({ id: uid, name: g.members.cache.get(uid)?.displayName ?? uid })),
  }));
  const entrants = done.reduce((s, x) => s + x.entrants, 0);
  return { history: done, stats: { active: all.filter((x) => !fin(x) && x.status !== 'draft' && x.status !== 'failed').length, finished: done.length, entrants, avg: done.length ? Math.round(entrants / done.length) : 0 } };
}

export async function analytics(d: D, g: Guild, days: number) {
  const n = [7, 30, 90].includes(days) ? days : 30, now = Date.now();
  const rows = await actionsSince(g.id, new Date(now - n * DAY).toISOString());
  const v = d.store.get<Record<string, number>>('vstat', g.id) ?? { pass: 0, fail: 0, kicked: 0 };
  return { days: n, capped: rows.length >= 5000, ...summarize(rows, now, n), giveaways: giveawayHistory(d, g).stats,
    verify: { setup: !!verifyCfg(d.store, g.id), pass: v.pass ?? 0, fail: v.fail ?? 0, kicked: v.kicked ?? 0, waiting: d.store.entries('vjoin', `${g.id}:`).length } };
}

export async function searchLogs(g: Guild, q: Record<string, unknown>) {
  const s = (k: string) => (typeof q[k] === 'string' && q[k] ? String(q[k]) : undefined);
  const items = await listActions({ guildId: g.id, category: s('category'), actorId: s('user'), q: s('q'), before: s('before'), limit: 100 });
  return { items: items.map((r) => ({ id: r.id, at: r.created_at, category: r.category, phase: r.phase, feature: r.feature, detail: r.detail, actor: r.actor_id, actorTag: r.actor_tag, target: r.target_id })) };
}

/** Takes the verified role away (and gives the unverified role back) so the member has to pass the gate again. */
export async function reverify(d: D, g: Guild, m: GuildMember, uid: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!m.permissions.has(P.ManageRoles)) return { ok: false, error: 'You need Manage Roles to re-verify members.' };
  const cfg = verifyCfg(d.store, g.id); if (!cfg?.role) return { ok: false, error: 'Verification is not set up. Run /verify setup first.' };
  const t = await g.members.fetch(String(uid)).catch(() => null); if (!t) return { ok: false, error: 'That member is not in the server.' };
  const e = checkTarget(g as any, m as any, t as any); if (e) return { ok: false, error: e };
  if (!t.roles.cache.has(cfg.role)) return { ok: false, error: 'They are not verified right now.' };
  try {
    await t.roles.remove(cfg.role, `Re-verify requested by ${m.user.tag} (dashboard)`);
    if (cfg.unverified) await t.roles.add(cfg.unverified, 'awaiting verification').catch(() => {});
  } catch { return { ok: false, error: 'I could not change their roles. Move my role above the verified role.' }; }
  d.store.set('vjoin', `${g.id}:${t.id}`, Date.now());
  audit(d.store, d.client as any, { guildId: g.id, userId: m.id, targetId: t.id, feature: 'verify.reverify', phase: 'ok', detail: `Re-verify for ${t.user.tag} from the dashboard` });
  return { ok: true };
}
