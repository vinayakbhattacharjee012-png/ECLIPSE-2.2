// Activity behind giveaway requirements: human messages (no commands) per member, and valid invites from the invite tracker.
// Counts start from when this feature is deployed; messages before that were never stored.
import type { Store } from '../../storage/store.ts';

export const HOUR = 3_600_000, WEEK_HOURS = 168;
/** Lifetime total plus per-hour buckets for the last 7 days (at most 168 buckets, so storage per member stays bounded). */
export interface Activity { t: number; h: [number, number][] }
const k = (gid: string, uid: string) => `${gid}:${uid}`;

export function recordMessage(store: Store, gid: string, uid: string, now = Date.now()) {
  const a = store.get<Activity>('msgs', k(gid, uid)) ?? { t: 0, h: [] }, hr = Math.floor(now / HOUR);
  a.t++;
  a.h = a.h.filter(([x]) => x > hr - WEEK_HOURS);
  const last = a.h[a.h.length - 1];
  if (last && last[0] === hr) last[1]++; else a.h.push([hr, 1]);
  store.set('msgs', k(gid, uid), a);
}

/** Lifetime messages and messages in the rolling last 7 days. */
export function messageCounts(store: Store, gid: string, uid: string, now = Date.now()) {
  const a = store.get<Activity>('msgs', k(gid, uid)) ?? { t: 0, h: [] }, cutoff = Math.floor(now / HOUR) - WEEK_HOURS;
  return { total: a.t, week: a.h.filter(([x]) => x > cutoff).reduce((s, [, n]) => s + n, 0) };
}

/** Valid invites = people who joined through the member's invite and are still here. Leavers (including fake joins) are already subtracted. */
export const validInvites = (stat?: { j: number; l: number }) => Math.max(0, (stat?.j ?? 0) - (stat?.l ?? 0));

/** Bonus entries from activity. Each rule adds one entry per block, and the total is capped, so the bonus can never grow without limit. */
export const BONUS_CAP = 5;
export function bonusFrom(inv: number, total: number, week: number, every: { invites?: number; messages?: number; week?: number }) {
  const parts: [number, string][] = [
    [every.invites ? Math.floor(inv / every.invites) : 0, `for ${inv} valid invites`],
    [every.messages ? Math.floor(total / every.messages) : 0, `for ${total} messages`],
    [every.week ? Math.floor(week / every.week) : 0, `for ${week} messages this week`],
  ];
  const n = Math.min(BONUS_CAP, parts.reduce((x, [k]) => x + Math.min(BONUS_CAP, k), 0));
  return { n, lines: parts.filter(([k]) => k > 0).map(([k, why]) => `+${Math.min(BONUS_CAP, k)} ${why}`) };
}
