import fs from 'node:fs';
import os from 'node:os';
import { version as djsVersion } from 'discord.js';
import { MODULE_NAMES } from '../../core/modules.ts';
import { schedule } from '../../core/scheduler.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { panel, rows } from '../../ui/componentsV2.ts';
import { bar, COLOR, toneFor } from '../../ui/theme.ts';
import { resetAutomodMemory } from '../automod.ts';
import { resetSecurityMemory } from '../security/index.ts';
import { flushPendingWrites } from '../../../../src/lib/db.js';

function detectRamBudgetMb(): number {
  const fromEnv = Number(process.env.RAM_BUDGET_MB);
  if (Number.isFinite(fromEnv) && fromEnv >= 128) return Math.round(fromEnv);
  const hostMb = Math.round(os.totalmem() / 1_048_576);
  for (const p of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    try {
      const raw = fs.readFileSync(p, 'utf8').trim();
      if (!raw || raw === 'max') continue;
      const bytes = Number(raw);
      if (Number.isFinite(bytes) && bytes > 0 && bytes < 1e15) {
        const mb = Math.round(bytes / 1_048_576);
        if (mb >= 128) return hostMb >= 128 ? Math.min(mb, hostMb) : mb;
      }
    } catch { /* ignore unavailable cgroup paths */ }
  }
  return hostMb >= 128 ? hostMb : 4096;
}

export const RAM_BUDGET_MB = detectRamBudgetMb(), DAY = 86_400_000, DAILY_RESET_MS = DAY, GIVEAWAY_KEEP_MS = 14 * DAY, GONE_KEEP_MS = 14 * DAY, AUDIT_KEEP_MS = 30 * DAY, INTERVAL_MS = 6 * 3_600_000, DB_BUDGET_MB = 500;
export interface CleanupReport { giveaways: number; tickets: number; expired: number; goneGuilds: number; goneRecords: number }
export interface DailyRamResetResult {
  ts: number;
  beforeRssMb: number;
  afterRssMb: number;
  beforeHeapMb: number;
  afterHeapMb: number;
  sweptMessages: number;
  sweptUsers: number;
  sweptMembers: number;
  clearedTransientEntries: number;
  staleRecordsRemoved: number;
  gcTriggered: boolean;
}
export const total = (r: CleanupReport) => r.giveaways + r.tickets + r.expired + r.goneRecords;

let lastDailyRamReset: DailyRamResetResult | null = null;
export const getLastDailyRamReset = () => lastDailyRamReset;

/**
 * Daily (every 24h) RAM reset: wipes transient module maps, aggressively sweeps Discord.js caches,
 * prunes stale store entries, flushes Supabase/local storage, and invokes V8 GC when available.
 */
export async function resetDailyRam(d: Partial<Pick<Deps, 'client' | 'store' | 'limiter'>> = {}): Promise<DailyRamResetResult> {
  const before = process.memoryUsage();
  let clearedTransientEntries = resetAutomodMemory() + resetSecurityMemory();
  if (d.limiter?.clear) clearedTransientEntries += d.limiter.clear();

  let sweptMessages = 0;
  let sweptUsers = 0;
  let sweptMembers = 0;

  const client = d.client;
  if (client) {
    const botId = client.user?.id;
    if (client.users?.cache) {
      sweptUsers += client.users.cache.sweep((u) => u.id !== botId);
    }
    if (client.guilds?.cache) {
      for (const guild of client.guilds.cache.values()) {
        if (guild.members?.cache) {
          sweptMembers += guild.members.cache.sweep((m) => m.id !== botId && m.id !== guild.ownerId);
        }
        if (guild.presences?.cache) {
          guild.presences.cache.clear();
        }
        if (guild.channels?.cache) {
          for (const ch of guild.channels.cache.values() as Iterable<any>) {
            if (ch?.messages?.cache?.size) {
              sweptMessages += ch.messages.cache.size;
              ch.messages.cache.clear();
            }
            if (ch?.threads?.cache?.size) {
              ch.threads.cache.clear();
            }
          }
        }
      }
    }
  }

  let staleRecordsRemoved = 0;
  if (d.client && d.store) {
    staleRecordsRemoved = total(runCleanup({ client: d.client, store: d.store }));
  }

  if (d.store) {
    await d.store.flushAsync().catch(() => {});
  }
  await flushPendingWrites().catch(() => {});

  const gcFn = (globalThis as { gc?: () => void }).gc;
  let gcTriggered = false;
  if (typeof gcFn === 'function') {
    gcFn();
    gcTriggered = true;
  }

  const after = process.memoryUsage();
  const result: DailyRamResetResult = {
    ts: Date.now(),
    beforeRssMb: Number((before.rss / 1_048_576).toFixed(1)),
    afterRssMb: Number((after.rss / 1_048_576).toFixed(1)),
    beforeHeapMb: Number((before.heapUsed / 1_048_576).toFixed(1)),
    afterHeapMb: Number((after.heapUsed / 1_048_576).toFixed(1)),
    sweptMessages,
    sweptUsers,
    sweptMembers,
    clearedTransientEntries,
    staleRecordsRemoved,
    gcTriggered,
  };
  lastDailyRamReset = result;
  return result;
}

/** Prune stale records. `dry` only counts. Guild data is purged only after the bot has been out of that guild for 14 days
 * (guildDelete marker), so a Discord outage or cache gap can never erase a live server's settings. */
export function runCleanup(d: Pick<Deps, 'client' | 'store'>, now = Date.now(), dry = false): CleanupReport {
  const rep: CleanupReport = { giveaways: 0, tickets: 0, expired: 0, goneGuilds: 0, goneRecords: 0 };
  const del = (c: string, k: string) => { if (!dry) d.store.del(c, k); };
  for (const [id, g] of d.store.entries<any>('giveaway')) if (g.migrated && (g.ended || g.cancelled) && (g.end ?? g.startedAt ?? 0) < now - GIVEAWAY_KEEP_MS) { rep.giveaways++; del('giveaway', id); }
  for (const [chId, t] of d.store.entries<any>('ticket')) { const g = d.client.guilds.cache.get(t.gid); if (g && g.channels.cache.size > 0 && !g.channels.cache.has(chId)) { rep.tickets++; del('ticket', chId); } }
  const names = new Set(d.store.names());
  for (const col of ['vchal', 'trade', 'actrade', 'aiq']) if (names.has(col)) for (const [k, v] of d.store.entries<any>(col)) if (v?.exp && v.exp < now) { rep.expired++; del(col, k); }
  for (const [k, v] of d.store.entries<any>('dashSession')) if (v?.exp < now) { rep.expired++; del('dashSession', k); }
  for (const [gid, l] of d.store.entries<any[]>('audit')) {
    const keep = (l ?? []).filter((r) => (r?.ts ?? 0) >= now - AUDIT_KEEP_MS), n = (l?.length ?? 0) - keep.length;
    if (n) { rep.expired += n; if (!dry) d.store.set('audit', gid, keep); }
  }
  for (const [gid, since] of d.store.entries<number>('guildGone')) {
    if (d.client.guilds.cache.has(gid)) { del('guildGone', gid); continue; } // the bot came back
    if (now - since < GONE_KEEP_MS) continue;
    for (const col of d.store.names()) {
      if (col === 'guildGone') continue;
      for (const [k, v] of d.store.entries<any>(col)) if (k === gid || k.startsWith(`${gid}:`) || v?.gid === gid || v?.guildId === gid) { rep.goneRecords++; del(col, k); }
    }
    rep.goneGuilds++; del('guildGone', gid);
  }
  return rep;
}

const uptime = (s: number) => `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
const lines = (r: CleanupReport) => `> Finished giveaways: **${r.giveaways}**\n> Orphaned tickets: **${r.tickets}**\n> Expired challenges, offers, sessions, 30+ day logs: **${r.expired}**\n> Servers the bot left (14+ days): **${r.goneGuilds}** (${r.goneRecords} records)`;

export const H: Record<string, Handler> = {
  async 'cleanup-stale.cleanup-stale'(c) {
    const before = runCleanup(c, Date.now(), true); if (!total(before)) return panel({ title: 'Cleanup', badge: '✅ Nothing to clean', accent: 0x10b981, ephemeral: true, body: ['> No stale records found.'] });
    if (!(await c.confirm(`Delete ${total(before)} stale records?\n${lines(before).replaceAll('> ', '')}`))) return;
    const size = c.store.approxBytes(), r = runCleanup(c); c.store.flush();
    return panel({ title: 'Cleanup done', badge: `${total(r)} records removed`, accent: 0x10b981, ephemeral: true, body: [lines(r), `-# Saved data: ${mb(size)} → ${mb(c.store.approxBytes())}`] });
  },
  async 'botstats.botstats'(c) {
    const cl = c.client, m = process.memoryUsage(), bytes = c.store.approxBytes(), off = (c.store.get<any>('cfg:cfg', c.guild.id)?.disabled ?? []).length;
    const members = cl.guilds.cache.reduce((n, g) => n + g.memberCount, 0);
    return panel({ title: 'Bot stats', accent: COLOR[toneFor(m.rss / 1048576 / RAM_BUDGET_MB)], ephemeral: true, body: [
      rows([['Servers', cl.guilds.cache.size.toLocaleString()], ['Members (all servers)', members.toLocaleString()], ['Modules', `${MODULE_NAMES.length} total · ${off} disabled here`], ['Uptime', uptime(process.uptime())], ['Latency', `${cl.ws.ping} ms`]]),
      rows([['RAM', bar(m.rss / 1048576, RAM_BUDGET_MB, 8, `${mb(m.rss)} / ${RAM_BUDGET_MB} MB`)], ['Heap', `${mb(m.heapUsed)} used · ${mb(m.heapTotal)} reserved · ${mb(m.external)} external`], ['Daily RAM Reset', lastDailyRamReset ? `<t:${Math.floor(lastDailyRamReset.ts / 1000)}:R> (${lastDailyRamReset.beforeRssMb}→${lastDailyRamReset.afterRssMb} MB)` : 'Every 24h (scheduled)'], ['Cached', `${cl.channels.cache.size} channels · ${cl.users.cache.size} users`], ['Storage', `${c.store.backend} · ${bar(bytes / 1048576, DB_BUDGET_MB, 8, `${mb(bytes)} / ${DB_BUDGET_MB} MB`)}`], ['Runtime', `Node ${process.version} · discord.js ${djsVersion}`]]),
    ] });
  },
};

export const jobs: Module['jobs'] = {
  async cleanup(_j, d) {
    try { const r = runCleanup(d); if (total(r)) console.log('[cleanup]', JSON.stringify(r)); }
    finally { schedule(d, { at: Date.now() + INTERVAL_MS, kind: 'cleanup', module: 'cleanup', guildId: '*', data: {} }); }
  },
};

export const hook: Module['hook'] = (d) => {
  d.client.on('guildDelete', (g) => { if (g.available !== false) d.store.set('guildGone', g.id, Date.now()); }); // outages (available=false) are ignored
  d.client.on('guildCreate', (g) => d.store.del('guildGone', g.id));
  if (!d.store.entries<any>('jobs').some(([, j]) => j.kind === 'cleanup')) schedule(d, { at: Date.now() + INTERVAL_MS, kind: 'cleanup', module: 'cleanup', guildId: '*', data: {} }); // one recurring job, survives restarts
};
