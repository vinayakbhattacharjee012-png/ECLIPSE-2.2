// Suspicious-activity detection for new members. Observation only: it scores joins from real Discord data and records them for staff to review
// in the dashboard. It never kicks, bans, mutes or messages anyone.
import type { Deps, Module } from '../../core/types.ts';

export interface SusCfg { off?: boolean; min?: number }
export interface SusRec { gid: string; uid: string; name: string; score: number; reasons: string[]; ts: number; status: 'open' | 'dismissed' }
export const DEFAULT_MIN = 50, BURST_N = 5, BURST_MS = 60_000, KEEP = 300;
const DAY = 86_400_000, LINKY = /(discord\.gg|discord(?:app)?\.com\/invite|https?:\/\/|www\.)/i;

/** Score a join from account age, avatar, name and how many others joined within a minute. Pure, exported for tests. */
export function score(x: { ageMs: number; noAvatar: boolean; name: string; recentJoins: number }): { score: number; reasons: string[] } {
  const reasons: string[] = []; let s = 0;
  if (x.ageMs < DAY) { s += 40; reasons.push('Account created less than a day ago'); } else if (x.ageMs < 7 * DAY) { s += 20; reasons.push('Account created less than a week ago'); }
  if (x.noAvatar) { s += 10; reasons.push('No profile picture'); }
  if (LINKY.test(x.name)) { s += 40; reasons.push('Link or invite in the username'); }
  if (x.recentJoins >= BURST_N) { s += 30; reasons.push(`${x.recentJoins} members joined within a minute`); }
  return { score: Math.min(100, s), reasons };
}

export const H: Module['H'] = {};
const joins = new Map<string, number[]>();
export const hook: Module['hook'] = (d: Deps) => {
  d.client.on('guildMemberAdd', (m) => {
    if (m.user.bot) return;
    const cfg = d.store.get<SusCfg>('cfg:sus', m.guild.id) ?? {};
    if (cfg.off) return;
    const now = Date.now(), recent = [...(joins.get(m.guild.id) ?? []).filter((t) => now - t < BURST_MS), now]; joins.set(m.guild.id, recent);
    const r = score({ ageMs: now - m.user.createdTimestamp, noAvatar: !m.user.avatar, name: `${m.user.username} ${m.user.globalName ?? ''}`, recentJoins: recent.length });
    if (r.score < (cfg.min ?? DEFAULT_MIN)) return;
    d.store.set('sus', `${m.guild.id}:${m.id}`, { gid: m.guild.id, uid: m.id, name: m.user.username, ts: now, status: 'open', ...r } satisfies SusRec);
    const all = d.store.entries<SusRec>('sus', `${m.guild.id}:`).sort((a, b) => b[1].ts - a[1].ts);
    for (const [k] of all.slice(KEEP)) d.store.del('sus', k);
  });
};
