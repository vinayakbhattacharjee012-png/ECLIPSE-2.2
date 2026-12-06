// Winner engine: cryptographically secure weighted selection without replacement, plus the audit record of each draw.
import { createHash, randomInt } from 'node:crypto';
import type { Draw } from './model.ts';

/** Uniform float in [0, 1) from the OS random source. Never Math.random for anything that picks a winner. */
export const secureFloat = (): number => randomInt(0, 2 ** 47) / 2 ** 47;

/**
 * Weighted draw without replacement. Anyone in `exclude` is never picked, so a reroll cannot hand the prize back to a previous winner;
 * if too few other entrants exist, fewer than `n` winners come back instead of repeating someone.
 */
export function drawWinners(entries: string[] | Record<string, number>, n: number, r: () => number = secureFloat, exclude: string[] = []): string[] {
  const base = Array.isArray(entries) ? Object.fromEntries([...new Set(entries)].map((e) => [e, 1])) : { ...entries };
  const out = new Set(exclude), pool: Record<string, number> = {};
  for (const [k, w] of Object.entries(base)) if (!out.has(k) && w > 0) pool[k] = w;
  const picked: string[] = [];
  while (picked.length < n && Object.keys(pool).length) {
    const ids = Object.keys(pool), total = ids.reduce((s, k) => s + pool[k], 0);
    let x = r() * total, pick = ids[ids.length - 1];
    for (const k of ids) if ((x -= pool[k]) < 0) { pick = k; break; }
    picked.push(pick); delete pool[pick];
  }
  return picked;
}

export const digestOf = (entries: Record<string, number>): string =>
  createHash('sha256').update(Object.keys(entries).sort().map((k) => `${k}:${entries[k]}`).join('\n')).digest('hex').slice(0, 16);

/** One draw plus its audit record. `kept` is the already re-validated entry list; `dropped` counts entrants removed on the re-check. */
export function conduct(kept: Record<string, number>, o: { n: number; requested: number; kind: Draw['kind']; exclude: string[]; dropped: number; by: string; rng?: () => number; now?: number }): Draw {
  const winners = drawWinners(kept, o.requested, o.rng ?? secureFloat, o.exclude);
  const weights = Object.values(kept), uniform = weights.every((w) => w === weights[0]);
  return {
    n: o.n, ts: o.now ?? Date.now(), kind: o.kind, method: uniform ? 'secure-uniform' : 'secure-weighted', eligible: weights.length, weight: weights.reduce((s, w) => s + w, 0),
    dropped: o.dropped, requested: o.requested, winners, excluded: o.exclude.length, digest: digestOf(kept), by: o.by,
  };
}

/** Win chance for one entrant across `n` winners, from the live ticket counts. An estimate: it ignores later leavers. */
export function odds(weight: number, total: number, n: number): number {
  if (!weight || !total) return 0;
  return Number(Math.min(100, (1 - Math.pow(Math.max(0, 1 - weight / total), Math.max(1, n))) * 100).toFixed(1));
}
