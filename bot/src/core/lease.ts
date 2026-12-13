import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import type { Store } from '../storage/store.ts';

// Only the copy holding the lease connects to Discord. Two connected copies answer every message, click and command twice.
const TTL_MS = 60_000; // a holder that stops renewing loses the lease after this long
const RENEW_MS = 20_000; // holders renew, and standby copies try to take over, this often
const TABLE = 'eclipse_store'; // the table the Store already uses, so a working Supabase store means a working lease
const KEY = 'instance_lease';

export interface LeaseBackend {
  readonly kind: 'supabase' | 'file' | 'memory';
  /** Take or renew the lease for `owner` until now + ttl, atomically. True only if `owner` holds it afterwards. */
  claim(owner: string, now: number, ttlMs: number): Promise<boolean>;
  release(owner: string): Promise<void>;
}

/** Shared across hosts. Each statement is atomic in Postgres, so two copies can never both win. */
export function supabaseLease(client: any): LeaseBackend {
  return {
    kind: 'supabase',
    async claim(owner, now, ttlMs) {
      const payload = { owner, expiresAt: now + ttlMs, host: hostname(), pid: process.pid };
      const updated_at = new Date(now).toISOString();
      const ins = await client.from(TABLE).upsert({ store_key: KEY, payload, updated_at }, { onConflict: 'store_key', ignoreDuplicates: true }).select('store_key');
      if (ins.error) throw ins.error;
      if (ins.data?.length) return true; // no lease row existed: created it as ours
      // Renew our own lease, or take one that has expired. expiresAt is a 13-digit ms timestamp (or 0), so text order is number order.
      const up = await client.from(TABLE).update({ payload, updated_at }).eq('store_key', KEY)
        .or(`payload->>owner.eq.${owner},payload->>expiresAt.lt.${now}`).select('store_key');
      if (up.error) throw up.error;
      return (up.data?.length ?? 0) > 0;
    },
    async release(owner) {
      await client.from(TABLE).update({ payload: { owner, expiresAt: 0 }, updated_at: new Date().toISOString() })
        .eq('store_key', KEY).filter('payload->>owner', 'eq', owner);
    },
  };
}

export function fileLease(path: string): LeaseBackend {
  const read = (): { owner?: string; expiresAt?: number; pid?: number } | null => {
    try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
  };
  return {
    kind: 'file',
    async claim(owner, now, ttlMs) {
      const cur = read();
      // An unreadable file may be another copy's lock half-written: respect it unless it is older than a full lease.
      if (!cur) {
        let fresh = false;
        try { fresh = statSync(path).mtimeMs >= now - ttlMs; } catch { /* no file: nothing to respect */ }
        if (fresh) return false;
      }
      if (cur && cur.owner !== owner && Number(cur.expiresAt) > now) {
        if (cur.pid && cur.pid !== process.pid) {
          try {
            process.kill(cur.pid, 0); // check if previous owner process is still alive
            return false;
          } catch {
            // Process is dead, stale lock
          }
        } else {
          return false;
        }
      }
      const mine = JSON.stringify({ owner, expiresAt: now + ttlMs, host: hostname(), pid: process.pid });
      try {
        writeFileSync(path, mine);
        return true;
      } catch {
        return false;
      }
    },
    async release(owner) {
      if (read()?.owner === owner) { try { unlinkSync(path); } catch { /* already gone */ } }
    },
  };
}

/** No data folder (tests, memory store): coordinates the copies that share this Store object. */
export function memoryLease(store: Store): LeaseBackend {
  return {
    kind: 'memory',
    async claim(owner, now, ttlMs) {
      const cur = store.get<{ owner: string; expiresAt: number }>('bot_state', KEY);
      if (cur && cur.owner !== owner && cur.expiresAt > now) return false;
      store.set('bot_state', KEY, { owner, expiresAt: now + ttlMs });
      return true;
    },
    async release(owner) {
      if (store.get<{ owner: string }>('bot_state', KEY)?.owner === owner) store.del('bot_state', KEY);
    },
  };
}

export function leaseBackendFor(store: Store): LeaseBackend {
  if (store.remoteClient) return supabaseLease(store.remoteClient);
  if (store.filePath) return fileLease(join(dirname(store.filePath), 'eclipse.lock'));
  return memoryLease(store);
}

export class InstanceLeaseManager {
  readonly owner = randomBytes(9).toString('hex'); // hex only: safe inside a PostgREST filter
  readonly backend: LeaseBackend;
  private held = false;
  private heldUntil = 0;
  private timer: NodeJS.Timeout | null = null;
  private busy: Promise<void> | null = null;
  private warned = false;
  private onTakeOver: () => Promise<void>;
  private onRelinquish: () => Promise<void>;

  constructor(store: Store, onTakeOver: () => Promise<void>, onRelinquish: () => Promise<void>, backend?: LeaseBackend) {
    this.onTakeOver = onTakeOver;
    this.onRelinquish = onRelinquish;
    this.backend = backend ?? leaseBackendFor(store);
  }

  get holding() { return this.held; }

  async start() {
    if (this.timer) return;
    console.log(`[lease] ${this.backend.kind === 'supabase'
      ? 'Shared lease in Supabase: only one ECLIPSE copy connects, on any host.'
      : this.backend.kind === 'file'
        ? 'Supabase is not connected: the lock file only stops a second copy on this machine. Copies on other hosts can still answer twice.'
        : 'In-memory lease.'}`);
    this.timer = setInterval(() => void this.tick(), RENEW_MS);
    this.timer.unref();
    await this.tick();
  }

  /** Claim or renew once. The takeover/standby callbacks run outside the claim, so a slow login never delays renewal. */
  async tick(): Promise<void> {
    if (this.busy) return this.busy;
    let change: 'took' | 'lost' | null = null;
    this.busy = this.claimOnce().then((c) => { change = c; }).finally(() => { this.busy = null; });
    await this.busy;
    if (change === 'took') await this.onTakeOver();
    else if (change === 'lost') await this.onRelinquish();
  }

  private async claimOnce(): Promise<'took' | 'lost' | null> {
    const now = Date.now();
    let ok: boolean;
    let renewed = false;
    try {
      ok = renewed = await this.backend.claim(this.owner, now, TTL_MS);
      this.warned = false;
    } catch (e) {
      // The lease record is unreachable. No other copy can take over before our lease expires, so a holder keeps running until then.
      ok = this.held && now < this.heldUntil;
      if (!this.warned) { this.warned = true; console.warn(`[lease] Could not reach the lease record: ${(e as Error).message}`); }
    }
    if (ok) {
      if (renewed) this.heldUntil = now + TTL_MS; // only a successful claim extends the lease
      if (this.held) return null;
      this.held = true;
      console.log(`[lease] This copy now runs the bot (${this.owner}).`);
      return 'took';
    }
    if (!this.held) return null;
    this.held = false;
    console.warn('[lease] Another ECLIPSE copy runs the bot now; this copy is on standby.');
    return 'lost';
  }

  /** Stop renewing and hand the lease back so a standby copy can take over at once. The caller does its own teardown. */
  async stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    await this.busy;
    if (!this.held) return;
    this.held = false;
    await this.backend.release(this.owner).catch(() => {});
  }
}
