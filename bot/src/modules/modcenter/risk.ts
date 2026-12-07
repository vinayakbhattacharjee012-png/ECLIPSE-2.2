// Member risk profile: every point comes from a recorded fact and is listed, so a moderator can see why a score is what it is.
import type { Store } from '../../storage/store.ts';
import { activePoints } from '../warnings.ts';
import { userCases, type Case } from '../util.ts';

const DAY = 86_400_000;
export const WEIGHT: Record<string, number> = { ban: 30, tempban: 25, softban: 20, kick: 20, jail: 15, timeout: 10, warn: 5, automod: 3 };
export interface Signal { id: string; label: string; points: number }
export interface Risk { score: number; level: 'low' | 'medium' | 'high' | 'critical'; signals: Signal[]; cases: number; recent30d: number; activeWarnPoints: number; notes: number; openAppeals: number }
export const levelOf = (n: number): Risk['level'] => (n >= 70 ? 'critical' : n >= 40 ? 'high' : n >= 15 ? 'medium' : 'low');

/** facts the caller knows from Discord (not stored): account age and timeout state. */
export function riskOf(s: Store, gid: string, uid: string, f: { accountAgeDays?: number; timedOut?: boolean } = {}, now = Date.now()): Risk {
  const cs = userCases(s, gid, uid), recent = cs.filter((c: Case) => now - c.ts < 30 * DAY), signals: Signal[] = [];
  const add = (id: string, label: string, points: number) => { if (points > 0) signals.push({ id, label, points }); };
  for (const [type, w] of Object.entries(WEIGHT)) { const n = recent.filter((c) => c.type === type).length; if (n) add(`case.${type}`, `${n} ${type} case${n > 1 ? 's' : ''} in 30 days`, Math.min(40, n * w)); }
  const wp = activePoints(s, gid, uid, now); add('warn', `${wp} active warning point${wp === 1 ? '' : 's'}`, Math.min(25, wp * 5));
  if (recent.filter((c) => now - c.ts < 7 * DAY).length >= 3) add('repeat', 'Three or more actions in 7 days (repeat offender)', 10);
  if (f.timedOut) add('timeout', 'Currently timed out', 5);
  if (f.accountAgeDays !== undefined && f.accountAgeDays < 7) add('young', `Account is ${Math.floor(f.accountAgeDays)} day(s) old`, 10);
  const score = Math.min(100, signals.reduce((a, x) => a + x.points, 0)), appeals = (s.entries<any>('appeals', `${gid}:`) as [string, any][]).map(([, v]) => v).filter((a) => a.userId === uid && a.status === 'open').length;
  return { score, level: levelOf(score), signals, cases: cs.length, recent30d: recent.length, activeWarnPoints: wp, notes: (s.get<any[]>('mnotes', `${gid}:${uid}`) ?? []).length, openAppeals: appeals };
}
