import { Client, GatewayIntentBits as G } from 'discord.js';
import { Store } from '../storage/store.ts';
import { getEnv } from './env.ts';
import { upsertBotState, getBotState } from '../../../src/lib/db.js';

const LEASE_KEY = 'instance_lease';
const LEASE_DURATION_MS = 60_000;
const RENEW_INTERVAL_MS = 20_000;
const CHECK_INTERVAL_MS = 30_000;

export class InstanceLeaseManager {
  private ownerId = Math.random().toString(36).slice(2);
  private renewTimer: NodeJS.Timeout | null = null;
  private checkTimer: NodeJS.Timeout | null = null;
  private isOwner = false;
  private onTakeOver: () => Promise<void>;
  private onRelinquish: () => Promise<void>;
  private store: Store;

  constructor(store: Store, onTakeOver: () => Promise<void>, onRelinquish: () => Promise<void>) {
    this.store = store;
    this.onTakeOver = onTakeOver;
    this.onRelinquish = onRelinquish;
  }

  async start() {
    await this.tryAcquire();
    this.checkTimer = setInterval(() => {
      void this.tryAcquire();
    }, CHECK_INTERVAL_MS);
    this.checkTimer.unref();
  }

  private async tryAcquire() {
    const now = Date.now();
    // The shared record wins over this copy's local one: a local copy can be stale or belong to another host.
    let current = this.store.get<{ owner: string; expiresAt: number }>('bot_state', LEASE_KEY);
    try {
      const fetched = await getBotState(LEASE_KEY);
      if (fetched && typeof fetched === 'object') {
        current = fetched as { owner: string; expiresAt: number };
        this.store.set('bot_state', LEASE_KEY, current);
      }
    } catch {}

    const hasValidActiveLease = current && current.owner !== this.ownerId && current.expiresAt > now;

    if (hasValidActiveLease) {
      if (this.isOwner) {
        console.warn('[lease] Another instance took over lease. Relinquishing...');
        this.isOwner = false;
        this.stopRenewal();
        await this.onRelinquish();
      } else {
        console.warn(`[lease] Another instance is active (${current?.owner}); this copy stays idle.`);
      }
      return;
    }

    if (!this.isOwner) {
      this.isOwner = true;
      // Take lease
      const nextLease = { owner: this.ownerId, expiresAt: now + LEASE_DURATION_MS };
      this.store.set('bot_state', LEASE_KEY, nextLease);
      this.store.flush();
      try {
        await upsertBotState(LEASE_KEY, nextLease, { immediate: true });
      } catch {}

      console.log(`[lease] Lease acquired by owner ${this.ownerId}. Starting bot service...`);
      this.startRenewal();
      await this.onTakeOver();
    }
  }

  private startRenewal() {
    this.stopRenewal();
    this.renewTimer = setInterval(async () => {
      if (!this.isOwner) return;
      const now = Date.now();
      const nextLease = { owner: this.ownerId, expiresAt: now + LEASE_DURATION_MS };
      this.store.set('bot_state', LEASE_KEY, nextLease);
      this.store.flush();
      try {
        await upsertBotState(LEASE_KEY, nextLease, { immediate: true });
      } catch {
        this.isOwner = false;
        this.stopRenewal();
        await this.onRelinquish();
      }
    }, RENEW_INTERVAL_MS);
    this.renewTimer.unref();
  }

  private stopRenewal() {
    if (this.renewTimer) {
      clearInterval(this.renewTimer);
      this.renewTimer = null;
    }
  }

  async stop() {
    this.stopRenewal();
    if (this.checkTimer) {
      clearInterval(this.checkTimer);
      this.checkTimer = null;
    }
    if (this.isOwner) {
      this.isOwner = false;
      const current = this.store.get<{ owner: string; expiresAt: number }>('bot_state', LEASE_KEY);
      if (current?.owner === this.ownerId) {
        this.store.set('bot_state', LEASE_KEY, { owner: this.ownerId, expiresAt: 0 });
        this.store.flush();
        try {
          await upsertBotState(LEASE_KEY, { owner: this.ownerId, expiresAt: 0 }, { immediate: true });
        } catch {}
      }
      await this.onRelinquish();
    }
  }
}
