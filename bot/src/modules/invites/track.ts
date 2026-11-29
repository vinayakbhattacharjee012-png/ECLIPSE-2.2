/** Pure invite-attribution helpers (unit-tested without Discord). */
export interface InvSnap { uses: number; inviter: string | null }
export interface Stat { j: number; l: number; f: number; r: number } // joins, leaves, fake (left within 10 min), rejoins
export const PSEUDO = { vanity: '~v', unknown: '~u' } as const;

/** Which invite was used: the one whose use-count rose most; else the only invite that vanished (hit its max uses). */
export function diffInvites(before: Map<string, InvSnap>, after: { code: string; uses: number | null; inviter: string | null }[]): { code: string; inviter: string | null } | null {
  let best: { code: string; inviter: string | null; delta: number } | null = null;
  for (const i of after) { const delta = (i.uses ?? 0) - (before.get(i.code)?.uses ?? 0); if (delta > 0 && (!best || delta > best.delta)) best = { code: i.code, inviter: i.inviter, delta }; }
  if (best) return { code: best.code, inviter: best.inviter };
  const gone = [...before].filter(([code]) => !after.some((a) => a.code === code));
  return gone.length === 1 ? { code: gone[0][0], inviter: gone[0][1].inviter } : null;
}

/** Insert with an insertion-order cap so a record can never grow without bound. Re-inserting moves a key to the newest position. */
export function boundedSet<T>(rec: Record<string, T>, key: string, val: T, max: number) {
  delete rec[key]; rec[key] = val;
  const keys = Object.keys(rec); for (let i = 0; i < keys.length - max; i++) delete rec[keys[i]];
}
export function bump(stats: Record<string, Stat>, id: string, f: keyof Stat, max = 500) {
  const s = stats[id] ?? { j: 0, l: 0, f: 0, r: 0 }; s[f]++; stats[id] = s;
  const ids = Object.keys(stats); if (ids.length > max) { ids.sort((a, b) => stats[a].j - stats[b].j); for (const k of ids.slice(0, ids.length - max)) delete stats[k]; }
}
export const active = (s: Stat) => Math.max(0, s.j - s.l);
