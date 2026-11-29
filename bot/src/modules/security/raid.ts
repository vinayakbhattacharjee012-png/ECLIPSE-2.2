import type { Store } from '../../storage/store.ts';
import { compileSafe } from '../util.ts';

export type RaidAction = 'flag' | 'quarantine' | 'kick';
export interface RaidCfg { on: boolean; joins: number; windowSec: number; minAgeDays: number; scoreAt: number; action: RaidAction; patterns: string[]; autoLock: boolean; active: boolean; since?: number; ageGate?: boolean }
export const freshRaid = (): RaidCfg => ({ on: false, joins: 8, windowSec: 10, minAgeDays: 7, scoreAt: 60, action: 'quarantine', patterns: ['^[a-z]+\\d{4,}$', 'free.?nitro', 'discord.?mod'], autoLock: true, active: false });
export const raidCfg = (s: Store, gid: string): RaidCfg => ({ ...freshRaid(), ...(s.get<RaidCfg>('cfg:antiraid', gid) ?? {}) });
export const saveRaid = (s: Store, gid: string, c: RaidCfg) => s.set('cfg:antiraid', gid, c);

export interface JoinFacts { ageDays: number; defaultAvatar: boolean; badges: number; username: string; duringRaid?: boolean }
/** Heuristic risk score 0-100+. Pure and explainable: every point has a reason string. */
export function scoreJoin(f: JoinFacts, cfg: Pick<RaidCfg, 'minAgeDays' | 'patterns'>): { score: number; reasons: string[] } {
  let score = 0; const reasons: string[] = [];
  if (f.ageDays < 1) { score += 60; reasons.push('account < 1 day old'); } else if (f.ageDays < cfg.minAgeDays) { score += 40; reasons.push(`account < ${cfg.minAgeDays} days old`); }
  if (f.defaultAvatar) { score += 15; reasons.push('default avatar'); }
  if (f.badges === 0) { score += 10; reasons.push('no profile badges'); }
  for (const p of cfg.patterns) { const re = compileSafe(p); if (typeof re !== 'string' && re.test(f.username)) { score += 30; reasons.push(`name matches /${p}/`); break; } }
  if (f.duringRaid) { score += 20; reasons.push('joined during raid mode'); }
  return { score, reasons };
}
export const surge = (arr: number[], now: number, cfg: Pick<RaidCfg, 'joins' | 'windowSec'>, push = (a: number[], n: number, w: number) => { while (a.length && a[0] <= n - w) a.shift(); a.push(n); return a.length; }) => push(arr, now, cfg.windowSec * 1000) >= cfg.joins;
