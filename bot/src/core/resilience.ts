// Retry with exponential backoff, and a circuit breaker so a failing service is not hammered.

/** Retries `fn` with doubling delays (baseMs, 2×, 4× … capped at maxMs). Gives up after `tries` attempts. */
export async function retry<T>(fn: () => Promise<T>, o: { tries?: number; baseMs?: number; maxMs?: number; retryable?: (e: unknown) => boolean; sleep?: (ms: number) => Promise<void> } = {}): Promise<T> {
  const tries = o.tries ?? 3, base = o.baseMs ?? 500, max = o.maxMs ?? 8000, sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 1; ; attempt++) {
    try { return await fn(); } catch (e) {
      if (attempt >= tries || (o.retryable && !o.retryable(e))) throw e;
      await sleep(Math.min(max, base * 2 ** (attempt - 1)));
    }
  }
}

/** Opens after `limit` failures in a row; after `cooldownMs` it lets one trial call through (half-open). */
export class Breaker {
  private fails = 0;
  private openedAt: number | null = null;
  private readonly limit: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  constructor(limit = 3, cooldownMs = 60_000, now: () => number = Date.now) { this.limit = limit; this.cooldownMs = cooldownMs; this.now = now; }
  get state(): 'closed' | 'open' | 'half-open' {
    if (this.openedAt === null) return 'closed';
    return this.now() - this.openedAt >= this.cooldownMs ? 'half-open' : 'open';
  }
  allow(): boolean { return this.state !== 'open'; }
  ok(): void { this.fails = 0; this.openedAt = null; }
  fail(): void { this.fails++; if (this.fails >= this.limit) this.openedAt = this.now(); }
}
