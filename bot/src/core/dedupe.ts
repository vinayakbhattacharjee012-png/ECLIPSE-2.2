// One Discord event, one handler: a repeated interaction or message id is ignored for `ttlMs`.
const seen = new Map<string, number>();

/** true the first time `id` is seen in this process within `ttlMs`; false for any repeat. */
export function firstTime(id: string, ttlMs = 60_000): boolean {
  const now = Date.now();
  if (seen.size > 5000) for (const [k, t] of seen) if (now - t > ttlMs) seen.delete(k);
  const at = seen.get(id);
  if (at !== undefined && now - at <= ttlMs) return false;
  seen.set(id, now);
  return true;
}
