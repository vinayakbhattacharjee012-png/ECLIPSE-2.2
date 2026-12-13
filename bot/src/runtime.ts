import { keepNav } from './ui/nav.ts';
import { auditV2 } from './ui/componentsV2.ts';
import { ActivityType, Client, GatewayIntentBits as G, MessageFlags, Options, Partials, Status } from 'discord.js';
import {
  aiConfigured,
  clearRuntimeEnv,
  getEnv,
  hasEnvToken,
  hasRuntimeToken,
  setRuntimeEnv,
  type BotRuntimeConfig,
} from './core/env.ts';
import path from 'node:path';
import { Store } from './storage/store.ts';
import { SqliteBackupManager } from './storage/sqlite-backup.ts';
import { Limiter } from './core/limiter.ts';
import { catalog } from './registry/defs.ts';
import { HOOK_MODULES, MODULE_NAMES, loadModule } from './core/modules.ts';
import { STALE, autoDefer, direct, exec, findEntry, friendlyError, guardAnswer, respond, resolveRun, unanswerable } from './core/dispatch.ts';
import { statusCard } from './ui/cards.ts';
import { startScheduler, stopScheduler } from './core/scheduler.ts';
import { InstanceLeaseManager } from './core/lease.ts';
import { firstTime } from './core/dedupe.ts';
import { buildCommands } from './core/commands.ts';
import { buildInviteUrl, registerCommands } from './core/register.ts';
import { presenceLine } from './core/presence.ts';
import { moduleOff, scopedClient } from './core/scope.ts';
import type { AuditRec } from './core/audit.ts';
import type { Deps } from './core/types.ts';
import {
  defaultWarnCfg,
  normalizeWarnConfig,
  saveWarnCfg,
  warnCfg,
  type WarnConfig,
  type WarnRecord,
} from './modules/warnings.ts';
import { activeJails, jailCfg } from './modules/jail/index.ts';
import {
  flushPendingWrites,
  getPendingWriteCount,
  initDb,
  isDbConnected,
  listActions,
  recordAction,
  upsertBotState,
  upsertGuildConfig,
  type ActionListFilters,
} from '../../src/lib/db.js';
import {
  DAILY_RESET_MS,
  getLastDailyRamReset,
  resetDailyRam,
} from './modules/cleanup/index.ts';

export type BotState = 'awaiting_token' | 'connecting' | 'ready' | 'error' | 'stopped' | 'standby';

export interface LogEntry {
  ts: number;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface UptimeSession {
  startedAt: number;
  stoppedAt: number | null;
  durationMs: number;
  reason: string | null;
}

interface PersistedUptimeState {
  firstTrackedAt: number | null;
  cumulativeOnlineMs: number;
  longestStreakMs: number;
  totalStops: number;
  lastStoppedAt: number | null;
  lastStopReason: string | null;
  activeSessionStart: number | null;
  lastHeartbeatAt: number | null;
  sessions: UptimeSession[];
}

const DEFAULT_UPTIME_STATE: PersistedUptimeState = {
  firstTrackedAt: null,
  cumulativeOnlineMs: 0,
  longestStreakMs: 0,
  totalStops: 0,
  lastStoppedAt: null,
  lastStopReason: null,
  activeSessionStart: null,
  lastHeartbeatAt: null,
  sessions: [],
};

class EclipseRuntime {
  private storeInstance: Store | null = null;
  private backupManager: SqliteBackupManager | null = null;
  private client: Client | null = null;
  private deps: Deps | null = null;
  private state: BotState = 'awaiting_token';
  private startedAt: number | null = null;
  private lastError: string | null = null;
  private logs: LogEntry[] = [];
  private commandCount = buildCommands().length;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private dailyRamTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private manualStop = false;
  private lastDisconnectedAt: number | null = null;
  private lastFatalAuthError = false;
  private unhealthyHeartbeats = 0;
  private ramWatchdogTimer: NodeJS.Timeout | null = null;

  private startRamWatchdog() {
    if (this.ramWatchdogTimer) return;
    this.ramWatchdogTimer = setInterval(() => {
      const mem = process.memoryUsage();
      const rssMb = mem.rss / 1_048_576;
      if (rssMb >= 3850) {
        this.log('warn', `[ram-watchdog] RSS memory reached ${rssMb.toFixed(1)} MB (approaching 3900 MB limit). Triggering automatic RAM reset to reclaim memory...`);
        void this.runDailyRamReset();
      }
    }, 20_000);
    this.ramWatchdogTimer.unref();
  }

  private stopRamWatchdog() {
    if (this.ramWatchdogTimer) {
      clearInterval(this.ramWatchdogTimer);
      this.ramWatchdogTimer = null;
    }
  }

  private readUptimeState(): PersistedUptimeState {
    const raw = this.getStore().get<Partial<PersistedUptimeState>>('uptime', 'bot');
    return {
      ...DEFAULT_UPTIME_STATE,
      ...(raw ?? {}),
      sessions: Array.isArray(raw?.sessions) ? raw.sessions : [],
    };
  }

  private saveUptimeState(next: PersistedUptimeState) {
    this.getStore().set('uptime', 'bot', next);
  }

  private recordOnlineStart(now = Date.now()) {
    const u = this.readUptimeState();
    if (u.activeSessionStart && u.activeSessionStart < now) {
      this.closeOpenSession(u, u.lastHeartbeatAt ?? now, 'Host restarted');
    }
    if (!u.firstTrackedAt) u.firstTrackedAt = now;
    u.activeSessionStart = now;
    u.lastHeartbeatAt = now;
    this.saveUptimeState(u);
    this.startHeartbeat();
  }

  private closeOpenSession(u: PersistedUptimeState, stoppedAt: number, reason: string) {
    if (!u.activeSessionStart) return;
    const endTs = Math.max(u.activeSessionStart, stoppedAt);
    const durationMs = endTs - u.activeSessionStart;
    u.cumulativeOnlineMs += durationMs;
    u.longestStreakMs = Math.max(u.longestStreakMs, durationMs);
    u.totalStops += 1;
    u.lastStoppedAt = endTs;
    u.lastStopReason = reason;
    u.sessions = [
      { startedAt: u.activeSessionStart, stoppedAt: endTs, durationMs, reason },
      ...u.sessions,
    ].slice(0, 12);
    u.activeSessionStart = null;
    u.lastHeartbeatAt = null;
  }

  private recordStop(reason: string, now = Date.now()) {
    this.stopHeartbeat();
    const u = this.readUptimeState();
    if (u.activeSessionStart) {
      this.closeOpenSession(u, now, reason);
      this.saveUptimeState(u);
      this.getStore().flush();
    } else if (this.startedAt) {
      const durationMs = Math.max(0, now - this.startedAt);
      if (!u.firstTrackedAt) u.firstTrackedAt = this.startedAt;
      u.cumulativeOnlineMs += durationMs;
      u.longestStreakMs = Math.max(u.longestStreakMs, durationMs);
      u.totalStops += 1;
      u.lastStoppedAt = now;
      u.lastStopReason = reason;
      u.sessions = [
        { startedAt: this.startedAt, stoppedAt: now, durationMs, reason },
        ...u.sessions,
      ].slice(0, 12);
      this.saveUptimeState(u);
      this.getStore().flush();
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.state !== 'ready' || !this.startedAt) return;
      const u = this.readUptimeState();
      if (u.activeSessionStart) {
        u.lastHeartbeatAt = Date.now();
        this.saveUptimeState(u);
      }
    }, 30_000);
    this.heartbeatTimer.unref();
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private isFatalAuthError(message: string, closeCode?: number): boolean {
    if (closeCode === 4004 || closeCode === 4013 || closeCode === 4014) return true;
    return /invalid token|improper token|disallowed intents/i.test(message);
  }

  private cancelReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  getAutoRecover(): boolean {
    const saved = this.getStore().get<boolean>('runtime', 'autoRecover');
    return saved !== false;
  }

  setAutoRecover(enabled: boolean) {
    this.getStore().set('runtime', 'autoRecover', enabled);
    this.getStore().flush();
    void upsertBotState('auto_recover', { enabled, updatedAt: Date.now() });
    recordAction({
      guildId: 'global',
      actorId: 'operator',
      actionType: 'config_change',
      category: 'server',
      source: 'operator',
      phase: 'ok',
      feature: 'runtime.auto_recover',
      detail: `Auto-Recover ${enabled ? 'enabled' : 'disabled'}`,
      metadata: { enabled },
    });
    if (!enabled) {
      this.cancelReconnect();
      this.stopWatchdog();
      this.reconnectAttempts = 0;
      this.log('info', 'Auto-Recover disabled by operator.');
      return;
    }
    this.manualStop = false;
    this.lastFatalAuthError = false;
    this.reconnectAttempts = 0;
    this.lastDisconnectedAt = null;
    this.startWatchdog();
    this.log('info', 'Auto-Recover enabled by operator.');
    if (getEnv().token && this.state !== 'connecting' && (!this.client || !this.client.isReady())) {
      this.log('info', 'Auto-Recover detected disconnected/error state — attempting immediate gateway reconnect...');
      void this.startBot();
    }
  }

  getDailyProcessRestart(): boolean {
    const saved = this.getStore().get<boolean>('runtime', 'dailyProcessRestart');
    if (saved !== undefined) return saved;
    return process.env.DAILY_PROCESS_RESTART === '1';
  }

  setDailyProcessRestart(enabled: boolean) {
    this.getStore().set('runtime', 'dailyProcessRestart', enabled);
    this.getStore().flush();
    process.env.DAILY_PROCESS_RESTART = enabled ? '1' : '0';
    void upsertBotState('daily_process_restart', { enabled, updatedAt: Date.now() });
    recordAction({
      guildId: 'global',
      actorId: 'operator',
      actionType: 'config_change',
      category: 'server',
      source: 'operator',
      phase: 'ok',
      feature: 'runtime.daily_process_restart',
      detail: `Daily Process Restart mode ${enabled ? 'enabled (DAILY_PROCESS_RESTART=1)' : 'disabled (DAILY_PROCESS_RESTART=0)'}`,
      metadata: { enabled },
    });
  }

  async forceRestart(): Promise<void> {
    this.log('info', 'Operator triggered Force Restart (clean exit & cold-start)...');
    recordAction({
      guildId: 'global',
      actorId: 'operator',
      actionType: 'operator',
      category: 'server',
      source: 'operator',
      phase: 'ok',
      feature: 'runtime.force_restart',
      detail: 'Operator triggered Force Restart',
    });
    await this.stopBot(false, 'Operator forced restart');
    await flushPendingWrites();
    setTimeout(() => {
      process.exit(0);
    }, 500);
  }

  private scheduleReconnect(reason: string) {
    if (!this.getAutoRecover() || this.manualStop || this.lastFatalAuthError || this.reconnectTimer) return;
    if (!getEnv().token) return;
    const delayMs = Math.min(60_000, 5_000 * 2 ** Math.min(this.reconnectAttempts, 4));
    this.reconnectAttempts += 1;
    this.log('warn', `Auto-reconnect #${this.reconnectAttempts} scheduled in ${Math.round(delayMs / 1000)}s (${reason}).`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.getAutoRecover() || this.manualStop || this.lastFatalAuthError) return;
      void this.startBot();
    }, delayMs);
    this.reconnectTimer.unref();
  }

  private startWatchdog() {
    this.stopWatchdog();
    if (!this.getAutoRecover()) return;
    this.watchdogTimer = setInterval(() => {
      if (!this.getAutoRecover() || this.manualStop || this.lastFatalAuthError || this.reconnectTimer || this.state === 'connecting' || this.state === 'standby') return;
      if (!getEnv().token) return;
      if (this.client && this.client.isReady()) {
        this.lastDisconnectedAt = null;
        return;
      }
      const now = Date.now();
      if (!this.lastDisconnectedAt) {
        this.lastDisconnectedAt = now;
        return;
      }
      if (now - this.lastDisconnectedAt >= 60_000) {
        this.lastDisconnectedAt = now;
        this.scheduleReconnect('Watchdog detected offline gateway');
      }
    }, 30_000);
    this.watchdogTimer.unref();
  }

  private stopWatchdog() {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private log(level: LogEntry['level'], message: string) {
    this.logs.push({ ts: Date.now(), level, message });
    if (this.logs.length > 60) {
      this.logs.splice(0, this.logs.length - 60);
    }
    const prefix = '[eclipse]';
    if (level === 'error') console.error(prefix, message);
    else console.log(prefix, message);
  }

  private startDailyRamResetSchedule() {
    if (this.dailyRamTimer) return;
    this.dailyRamTimer = setInterval(() => {
      void this.runDailyRamReset();
    }, DAILY_RESET_MS);
    this.dailyRamTimer.unref();
  }

  async runDailyRamReset() {
    this.logs.length = 0;
    const res = await resetDailyRam({
      client: this.client ?? undefined,
      store: this.getStore(),
      limiter: this.deps?.limiter,
    });
    recordAction({
      guildId: 'global',
      actorId: 'system',
      actionType: 'maintenance',
      category: 'server',
      source: 'scheduler',
      phase: 'ok',
      feature: 'runtime.daily_ram_reset',
      detail: `RAM ${res.beforeRssMb}MB -> ${res.afterRssMb}MB (heap ${res.beforeHeapMb}MB -> ${res.afterHeapMb}MB, swept ${res.sweptMessages} msgs/${res.sweptUsers} users/${res.sweptMembers} members, gc=${res.gcTriggered})`,
      metadata: res as unknown as Record<string, unknown>,
    });
    this.log(
      'info',
      `Daily 24h RAM reset complete: RSS ${res.beforeRssMb}MB -> ${res.afterRssMb}MB, swept ${res.sweptMessages} msgs / ${res.sweptUsers} users / ${res.sweptMembers} members.`,
    );
    if (process.env.DAILY_PROCESS_RESTART === '1') {
      this.log('info', 'DAILY_PROCESS_RESTART=1 enabled — flushing and exiting cleanly for fresh host process restart.');
      await this.stopBot(false, 'Scheduled 24h RAM reset restart');
      process.exit(0);
    }
    return res;
  }

  getLastDailyRamReset() {
    return getLastDailyRamReset();
  }

  /** The live Discord client (null until logged in); used by the web dashboard. */
  getClient(): Client | null { return this.client; }

  /** The live Discord client, or null while the bot is offline. Used by Sentinel to post alerts. */
  get liveClient(): Client | null { return this.client; }

  getStore(): Store {
    if (!this.storeInstance) {
      const env = getEnv();
      this.storeInstance = new Store(`${env.dataDir}/eclipse.json`);
    }
    return this.storeInstance;
  }

  getBackupManager(): SqliteBackupManager {
    if (!this.backupManager) {
      const env = getEnv();
      const backupDir = (process.env.BACKUP_DIR || '').trim() || path.join(env.dataDir, 'sqlite-backups');
      this.backupManager = new SqliteBackupManager(this.getStore(), backupDir);
      this.backupManager.startSchedule();
    }
    return this.backupManager;
  }

  getInfrastructureOverview() {
    const store = this.getStore();
    const sqlite = store.getSqliteDiagnostics();
    const backups = this.getBackupManager().getOverview();
    const status = this.getStatus();
    const mem = process.memoryUsage();
    const supabaseConfigured = Boolean(
      (process.env.SUPABASE_URL || '').trim()
      && ((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() || (process.env.SUPABASE_SECRET_KEY || '').trim()),
    );
    const supabaseConnected = isDbConnected();

    return {
      generatedAt: Date.now(),
      version: 'NEBULA 3.0',
      storageBackend: store.backend,
      database: {
        id: this.getBackupManager().getDbId(),
        name: 'Eclipse Primary SQLite',
        engine: sqlite.engine,
        available: sqlite.available,
        sqliteVersion: sqlite.sqliteVersion,
        journalMode: sqlite.journalMode,
        pageSize: sqlite.pageSize,
        pageCount: sqlite.pageCount,
        fileSizeBytes: sqlite.fileSizeBytes,
        walSizeBytes: sqlite.walSizeBytes,
        approxMemoryBytes: sqlite.approxMemoryBytes,
        totalRecords: sqlite.totalRecords,
        tableCount: sqlite.tables.length,
        collectionCount: sqlite.collections.length,
        tables: sqlite.tables,
        collections: sqlite.collections,
      },
      backups,
      sync: {
        primaryBackend: store.backend,
        supabaseConfigured,
        supabaseConnected,
        pendingWrites: getPendingWriteCount(),
        mode: supabaseConnected ? 'sqlite+supabase-sync' : sqlite.available ? 'sqlite-local' : 'memory-only',
      },
      providers: [
        {
          id: 'sqlite',
          name: 'SQLite Embedded Engine',
          category: 'Database',
          supported: true,
          configured: sqlite.available,
          status: sqlite.available ? 'connected' : 'unavailable',
          detail: sqlite.available
            ? `SQLite ${sqlite.sqliteVersion ?? ''} · ${sqlite.totalRecords.toLocaleString()} KV records · ${sqlite.journalMode ?? 'default'} journal`
            : 'Running in memory-only mode',
        },
        {
          id: 'supabase',
          name: 'Supabase PostgreSQL Sync',
          category: 'Cloud Database',
          supported: true,
          configured: supabaseConfigured,
          status: supabaseConnected ? 'connected' : supabaseConfigured ? 'degraded' : 'unconfigured',
          detail: supabaseConnected
            ? 'Remote sync & action_logs active'
            : supabaseConfigured
              ? 'Credentials set, waiting for schema or connection'
              : 'Optional — set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to enable cloud sync',
        },
        {
          id: 'discord',
          name: 'Discord Gateway & REST',
          category: 'Bot Runtime',
          supported: true,
          configured: status.hasToken,
          status: status.state === 'ready' ? 'connected' : status.state === 'connecting' ? 'connecting' : status.state === 'error' ? 'error' : 'offline',
          detail: status.state === 'ready'
            ? `${status.tag ?? 'Online'} · ${status.guildCount} guild(s) · ${status.pingMs ?? 0}ms WS`
            : status.lastError || `State: ${status.state}`,
        },
        {
          id: 'ai',
          name: 'OpenAI-Compatible AI Endpoint',
          category: 'AI Inference',
          supported: true,
          configured: status.aiConfigured,
          status: status.aiConfigured ? 'configured' : 'unconfigured',
          detail: status.aiConfigured ? 'Configured via AI_API_URL / AI_MODEL' : 'Optional — configure AI_API_URL, AI_API_KEY, AI_MODEL',
        },
      ],
      monitoring: {
        processUptimeSec: Math.floor(process.uptime()),
        nodeVersion: process.version,
        rssMb: Number((mem.rss / 1_048_576).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / 1_048_576).toFixed(1)),
        heapTotalMb: Number((mem.heapTotal / 1_048_576).toFixed(1)),
        externalMb: Number((mem.external / 1_048_576).toFixed(1)),
        botState: status.state,
        wsPingMs: status.pingMs,
        guildCount: status.guildCount,
        moduleCount: status.moduleCount,
        commandCount: status.commandCount,
        lastDailyRamReset: this.getLastDailyRamReset(),
      },
    };
  }

  ensureOnline() {
    if (!this.getAutoRecover() || this.manualStop || this.lastFatalAuthError || this.reconnectTimer || this.state === 'connecting' || this.state === 'standby') return;
    if (!getEnv().token) return;
    if (this.client && this.client.isReady()) return;
    this.log('info', 'Health ping triggered bot wake-up reconnect...');
    void this.startBot();
  }

  /** Autonomous 5-minute self-healing & maintenance check: validates gateway, flushes storage, sweeps memory, and self-heals any disconnects. */
  async runHeartbeatCheck() {
    const c = this.client;
    const ready = Boolean(c && c.isReady());
    const wsStatus = c ? c.ws.status : Status.Disconnected;
    const ping = ready ? Math.round(c!.ws.ping) : -1;
    const guilds = ready ? c!.guilds.cache.size : 0;
    const rssMb = (process.memoryUsage().rss / 1_048_576).toFixed(1);
    const storage = this.getStore().backend;

    console.log(`[autonomous-maintenance] ready=${ready} ws=${Status[wsStatus] ?? wsStatus} ping=${ping}ms guilds=${guilds} rss=${rssMb}MB storage=${storage}`);

    try {
      await flushPendingWrites();
    } catch (err) {
      console.warn('[autonomous-maintenance] Storage flush warning:', (err as Error).message);
    }

    try {
      global.gc?.();
    } catch {}

    if (!getEnv().token || this.manualStop || this.lastFatalAuthError || !this.getAutoRecover()) {
      this.unhealthyHeartbeats = 0;
      return;
    }
    if (ready && wsStatus === Status.Ready) {
      this.unhealthyHeartbeats = 0;
      return;
    }
    this.unhealthyHeartbeats += 1;
    if (this.unhealthyHeartbeats > 2 && this.state !== 'connecting') {
      this.unhealthyHeartbeats = 0;
      this.log('warn', '[autonomous-maintenance] Gateway unresponsive for >2 checks — triggering autonomous self-heal reconnect...');
      recordAction({
        guildId: 'global',
        actorId: 'system',
        actionType: 'maintenance',
        category: 'server',
        source: 'system',
        phase: 'ok',
        feature: 'maintenance.auto_heal',
        detail: 'Autonomous self-heal triggered due to unresponsive gateway',
      });
      this.scheduleReconnect('Autonomous maintenance: gateway unresponsive');
    }
  }

  async initAutoStart() {
    initDb();
    this.startDailyRamResetSchedule();
    this.startRamWatchdog();
    const env = getEnv();
    const prev = this.readUptimeState();
    if (prev.activeSessionStart) {
      this.closeOpenSession(prev, prev.lastHeartbeatAt ?? Date.now(), 'Process restarted');
      this.saveUptimeState(prev);
    }
    const stats = catalog.stats();
    this.log(
      'info',
      `Catalog initialized: ${stats.total.toLocaleString()} indexed entries across ${stats.bases} handlers and ${MODULE_NAMES.length} modules.`,
    );
    if (env.token) {
      this.log('info', 'DISCORD_TOKEN detected in environment. Starting Eclipse bot...');
      if (this.getAutoRecover()) this.startWatchdog();
      await this.startBot();
    } else {
      this.state = 'awaiting_token';
      this.log('warn', 'DISCORD_TOKEN is not set yet. Waiting for environment secret or operator runtime connect.');
    }
  }

  private privilegedIntentsEnabled = true;

  private createClient(usePrivileged: boolean): Client {
    const intents = [
      G.Guilds,
      ...(usePrivileged ? [G.GuildMembers] : []),
      G.GuildMessages,
      G.DirectMessages,
      ...(usePrivileged ? [G.MessageContent] : []),
      G.GuildModeration,
      G.GuildWebhooks,
      G.GuildMessageReactions,
      G.GuildVoiceStates,
      G.GuildInvites,
    ];

    return new Client({
      intents,
      partials: [Partials.Message, Partials.Reaction, Partials.Channel],
      makeCache: Options.cacheWithLimits({
        ...Options.DefaultMakeCacheSettings,
        MessageManager: 20,
        GuildMemberManager: 100,
        UserManager: 100,
        PresenceManager: 0,
        ReactionManager: 0,
        GuildScheduledEventManager: 0,
        VoiceStateManager: 0,
        GuildInviteManager: 0,
        GuildEmojiManager: 0,
        GuildStickerManager: 0,
        StageInstanceManager: 0,
        ThreadManager: 0,
        ThreadMemberManager: 0,
        ReactionUserManager: 0,
        GuildBanManager: 0,
        AutoModerationRuleManager: 0,
      }),
      sweepers: {
        ...Options.DefaultSweeperSettings,
        messages: { interval: 180, lifetime: 300 },
        users: { interval: 600, filter: () => (u) => u.id !== u.client.user?.id },
        guildMembers: { interval: 600, filter: () => (m) => m.id !== m.client.user?.id && m.id !== m.guild.ownerId },
      },
    });
  }

  private syncPresence(client: Client) {
    client.user?.setPresence({
      status: 'online',
      activities: [{ name: presenceLine(client), type: ActivityType.Playing }],
    });
  }

  private wireClientEvents(client: Client, deps: Deps) {
    client.once('clientReady', async () => {
      // A client replaced while it was logging in must not stay connected: it would answer every event a second time.
      if (this.client !== client) { void client.destroy().catch(() => {}); return; }
      const now = Date.now();
      this.state = 'ready';
      this.startedAt = now;
      this.lastError = null;
      this.reconnectAttempts = 0;
      this.lastDisconnectedAt = null;
      this.lastFatalAuthError = false;
      this.cancelReconnect();
      this.recordOnlineStart(now);
      this.startWatchdog();
      this.syncPresence(client);
      this.log(
        'info',
        `Eclipse ready as ${client.user?.tag ?? 'unknown'} (${client.guilds.cache.size} guilds, ${catalog.size.toLocaleString()} entries${this.privilegedIntentsEnabled ? '' : ', standard intents mode'}).`,
      );
      recordAction({
        guildId: 'global',
        actorId: client.user?.id ?? 'system',
        actorTag: client.user?.tag ?? null,
        actionType: 'lifecycle',
        category: 'server',
        source: 'bot',
        phase: 'ok',
        feature: 'bot.ready',
        detail: `Connected to ${client.guilds.cache.size} guild(s)`,
        metadata: { guilds: client.guilds.cache.size, privilegedIntents: this.privilegedIntentsEnabled },
      });

      if (process.env.AUTO_REGISTER_COMMANDS === '1') {
        try {
          const appId = client.application?.id ?? client.user?.id;
          const guildIds = new Set(client.guilds.cache.keys());
          const msg = await registerCommands({ applicationId: appId, guildIds });
          this.log('info', msg);
        } catch (err) {
          this.log('warn', `Auto command registration failed: ${(err as Error).message}`);
        }
      }

      for (const m of HOOK_MODULES) {
        try {
          (await loadModule(m)).hook?.({ ...deps, client: scopedClient(client, m, deps.store) });
        } catch (err) {
          this.log('warn', `Failed to hook module ${m}: ${(err as Error).message}`);
        }
      }
      startScheduler(deps);
    });

    client.on('guildCreate', () => {
      if (this.client === client) this.syncPresence(client);
    });

    client.on('guildDelete', () => {
      if (this.client === client) this.syncPresence(client);
    });

    client.on('error', (err) => {
      this.log('warn', `Discord client error: ${err.message}`);
      this.lastError = err.message;
    });

    client.on('shardError', (err, id) => {
      this.log('warn', `Discord shard #${id} error: ${err.message}`);
      this.lastError = err.message;
    });

    client.on('shardReconnecting', () => {
      if (this.client !== client) return;
      this.lastDisconnectedAt ??= Date.now();
      this.log('warn', 'Discord gateway reconnecting...');
    });

    client.on('shardResume', () => {
      if (this.client !== client) return;
      this.reconnectAttempts = 0;
      this.lastDisconnectedAt = null;
      this.cancelReconnect();
      if (this.state !== 'ready') {
        const now = Date.now();
        this.state = 'ready';
        this.startedAt = now;
        this.recordOnlineStart(now);
      }
      this.syncPresence(client);
      this.log('info', 'Discord gateway session resumed.');
    });

    client.on('shardDisconnect', (event) => {
      if (this.client !== client) return;
      this.log('warn', `Discord gateway disconnected (code ${event.code}).`);
      this.lastDisconnectedAt = Date.now();
      if (this.state === 'ready') {
        this.recordStop(`Gateway disconnect (code ${event.code})`);
        this.startedAt = null;
        this.state = 'stopped';
      }
      if (this.isFatalAuthError('', event.code)) {
        this.lastFatalAuthError = true;
        this.state = 'error';
        this.lastError = `Discord closed the gateway with fatal code ${event.code}. Check your bot token and intents.`;
        return;
      }
      this.scheduleReconnect(`Gateway disconnect (code ${event.code})`);
    });

    client.on('invalidated', () => {
      if (this.client !== client) return;
      this.log('warn', 'Discord gateway session invalidated.');
      this.lastDisconnectedAt = Date.now();
      if (this.state === 'ready') {
        this.recordStop('Session invalidated');
        this.startedAt = null;
        this.state = 'stopped';
      }
      this.scheduleReconnect('Session invalidated');
    });

    client.on('interactionCreate', async (i) => {
      if (this.client !== client || !firstTime(i.id)) return;
      try {
        if (i.isAutocomplete()) {
          const q = i.options.getFocused();
          return void i
            .respond(
              catalog.search(q, 25).map((e) => ({
                name: e.name.slice(0, 100),
                value: i.options.getFocused(true).name === 'query' ? e.name.slice(0, 100) : String(e.id),
              })),
            )
            .catch(() => {});
        }
        if (i.isChatInputCommand() || i.isContextMenuCommand()) {
          if (!i.inCachedGuild()) {
            return void i.reply({ content: 'Use this in a server.', flags: MessageFlags.Ephemeral });
          }
          let base = i.isChatInputCommand()
            ? catalog.base(i.commandName, i.options.getSubcommand(false) ?? i.commandName)
            : catalog.bases.find((b) => b.ctx?.label === i.commandName);
          if (!base) {
            return void i.reply({
              content: 'Unknown command (re-run slash command registration).',
              flags: MessageFlags.Ephemeral,
            });
          }
          const a: Record<string, any> = {};
          if (i.isChatInputCommand()) {
            for (const s of base.opts) {
              const o = i.options.get(s.n);
              if (!o) continue;
              a[s.n] =
                s.t === 'u'
                  ? o.user
                  : s.t === 'r'
                    ? o.role
                    : s.t === 'c'
                      ? o.channel
                      : s.t === 'a'
                        ? o.attachment
                        : o.value;
            }
          } else if (i.isUserContextMenuCommand()) {
            const s = base.opts.find((x) => x.t === 'u');
            if (s) a[s.n] = i.targetUser;
          } else if (i.isMessageContextMenuCommand()) {
            const s = base.opts.find((x) => x.t === 's');
            if (s) a[s.n] = i.targetMessage.content.slice(0, 4000);
            a._msg = i.targetMessage;
          }
          let entry = direct(base);
          let args = a;
          if (base.handlerKey === 'core.eclipse.run') {
            const e = findEntry(String(a.feature));
            if (!e) {
              return void i.reply({
                content: 'No such registry entry. Use `/eclipse search`.',
                flags: MessageFlags.Ephemeral,
              });
            }
            entry = e;
            args = await resolveRun(i.guild, e.base, e.vars, {
              user: a.user?.id,
              role: a.role?.id,
              channel: a.channel?.id,
              text: a.text,
              number: a.number,
              flag: a.flag,
            });
          }
          const stop = autoDefer(i, !!entry.base.eph);
          const r = await exec(
            deps,
            {
              guild: i.guild,
              actor: i.member,
              channel: i.channel as any,
              interaction: i,
              depth: base.handlerKey === 'core.eclipse.run' ? 1 : 0,
            },
            entry,
            args,
          );
          stop();
          return void (await respond(i, r));
        }
        if (i.isMessageComponent() || i.isModalSubmit()) {
          const guard = guardAnswer(i); // before any await, so the confirm prompt's own answer is seen too
          const m = i.customId.split(':')[0];
          if (m === 'cf') return; // the confirm prompt's collector answers this click; the guard acknowledges a late one
          const mod = await loadModule(m).catch(() => null);
          if (i.guildId && moduleOff(deps.store, i.guildId, m)) {
            return void i.reply({
              content: `⛔ Module \`${m}\` is disabled on this server.`,
              flags: MessageFlags.Ephemeral,
            });
          }
          if (!mod?.component) return void (await i.reply(statusCard(STALE)!).catch(() => {}));
          keepNav(i, (top) => !auditV2(top).problems.length); // Control Center row survives a panel's own redraw
          await mod.component(i, deps);
          guard.settle();
          return;
        }
      } catch (e) {
        this.log('warn', `Interaction error: ${(e as Error).message}`);
        if (i.isRepliable() && !unanswerable(e)) {
          const p = statusCard(friendlyError(e))!;
          (i.deferred || i.replied ? i.followUp(p) : i.reply(p)).catch(() => {});
        }
      }
    });
  }

  private async tryLogin(token: string, usePrivileged: boolean): Promise<{ ok: true } | { ok: false; message: string; replaced?: boolean }> {
    const client = this.createClient(usePrivileged);
    const store = this.getStore();
    const deps: Deps = { client, store, limiter: new Limiter() };
    this.client = client;
    this.deps = deps;
    this.privilegedIntentsEnabled = usePrivileged;
    this.wireClientEvents(client, deps);

    try {
      await client.login(token);
      if (this.client !== client) {
        await client.destroy().catch(() => {});
        return { ok: false, message: 'This connection was replaced by a newer one.', replaced: true };
      }
      return { ok: true };
    } catch (err) {
      const message = (err as Error).message || 'Failed to log in to Discord.';
      try {
        await client.destroy();
      } catch {
        /* ignore */
      }
      if (this.client === client) {
        this.client = null;
        this.deps = null;
      }
      return { ok: false, message };
    }
  }

  async startBot(overrides?: BotRuntimeConfig): Promise<{ ok: boolean; status: ReturnType<EclipseRuntime['getStatus']> }> {
    if (overrides) {
      const sanitized: BotRuntimeConfig = {};
      if (overrides.token !== undefined && overrides.token.trim()) sanitized.token = overrides.token.trim();
      if (overrides.clientId !== undefined) sanitized.clientId = overrides.clientId.trim();
      if (overrides.devGuildId !== undefined) sanitized.devGuildId = overrides.devGuildId.trim();
      if (overrides.aiUrl !== undefined) sanitized.aiUrl = overrides.aiUrl.trim();
      if (overrides.aiKey !== undefined) sanitized.aiKey = overrides.aiKey.trim();
      if (overrides.aiModel !== undefined) sanitized.aiModel = overrides.aiModel.trim();
      if (overrides.audioUrl !== undefined) sanitized.audioUrl = overrides.audioUrl.trim();
      setRuntimeEnv(sanitized);
    }

    const env = getEnv();
    if (!env.token) {
      this.state = 'awaiting_token';
      this.lastError = 'DISCORD_TOKEN is not configured.';
      return { ok: false, status: this.getStatus() };
    }

    return this.claimLease();
  }

  private lease: InstanceLeaseManager | null = null;
  private leaseRunning = false;
  private leaseOwned = false;

  /** Which lease guards this copy ('supabase' covers every host; 'file' only this machine) and whether this copy holds it. */
  getLeaseInfo(): { kind: string | null; holding: boolean } {
    return { kind: this.lease?.backend.kind ?? null, holding: this.lease?.holding ?? false };
  }

  /** Only the instance holding the lease connects to Discord, so two copies never answer the same event twice. */
  private async claimLease(): Promise<{ ok: boolean; status: ReturnType<EclipseRuntime['getStatus']> }> {
    if (!this.lease) {
      this.lease = new InstanceLeaseManager(
        this.getStore(),
        async () => { this.leaseOwned = true; await this.connectNow(); },
        async () => { this.leaseOwned = false; await this.stopBot(false, 'Another ECLIPSE copy took over the bot', true); },
      );
    }
    // A free lease is taken, and the bot connects, inside start(). Afterwards, a held lease reconnects directly.
    if (!this.leaseRunning) { this.leaseRunning = true; await this.lease.start(); }
    else if (this.leaseOwned) await this.connectNow();
    if (!this.leaseOwned) {
      this.state = 'standby';
      this.lastError = 'Another ECLIPSE copy is running this bot. This copy takes over if that copy stops.';
      this.log('warn', this.lastError);
      return { ok: false, status: this.getStatus() };
    }
    return { ok: this.state === 'ready', status: this.getStatus() };
  }

  private connecting: Promise<{ ok: boolean; status: ReturnType<EclipseRuntime['getStatus']> }> | null = null;

  /** One connection attempt at a time: overlapping attempts each created a client, and the loser stayed online answering everything twice. */
  private connectNow(): Promise<{ ok: boolean; status: ReturnType<EclipseRuntime['getStatus']> }> {
    return (this.connecting ??= this.connectFresh().finally(() => { this.connecting = null; }));
  }

  private async connectFresh(): Promise<{ ok: boolean; status: ReturnType<EclipseRuntime['getStatus']> }> {
    const env = getEnv();
    await this.stopBot(false, 'Reconnecting', true);
    this.manualStop = false;
    this.lastFatalAuthError = false;
    this.cancelReconnect();
    this.state = 'connecting';
    this.lastError = null;
    this.startedAt = null;
    this.log('info', 'Connecting to Discord Gateway...');

    const firstAttempt = await this.tryLogin(env.token, true);
    if (firstAttempt.ok) {
      return { ok: true, status: this.getStatus() };
    }
    // Stopped or replaced while logging in: not a failure, so no error state and no reconnect that would tear down the live client.
    if (firstAttempt.replaced) { const status = this.getStatus(); return { ok: status.state === 'ready', status }; }

    if (/disallowed intents/i.test(firstAttempt.message)) {
      this.log(
        'warn',
        'Privileged intents (GuildMembers / MessageContent) are not enabled in Discord Developer Portal. Falling back to standard intents so slash commands still run.',
      );
      const fallbackAttempt = await this.tryLogin(env.token, false);
      if (fallbackAttempt.ok) {
        return { ok: true, status: this.getStatus() };
      }
      if (fallbackAttempt.replaced) { const status = this.getStatus(); return { ok: status.state === 'ready', status }; }
      this.state = 'error';
      this.lastError = this.formatLoginError(fallbackAttempt.message);
      this.lastFatalAuthError = this.isFatalAuthError(fallbackAttempt.message);
      this.log('warn', this.lastError);
      if (!this.lastFatalAuthError) this.scheduleReconnect('Fallback login failed');
      return { ok: false, status: this.getStatus() };
    }

    this.state = 'error';
    this.lastError = this.formatLoginError(firstAttempt.message);
    this.lastFatalAuthError = this.isFatalAuthError(firstAttempt.message);
    this.log('warn', this.lastError);
    if (!this.lastFatalAuthError) this.scheduleReconnect('Login failed');
    return { ok: false, status: this.getStatus() };
  }

  private formatLoginError(raw: string): string {
    if (/invalid token/i.test(raw)) {
      return 'Discord rejected the bot token ("An invalid token was provided"). Reset your Bot Token in Discord Developer Portal → Bot → Reset Token, then update DISCORD_TOKEN in Settings → Secrets or enter it in the Eclipse Console.';
    }
    return raw;
  }

  async stopBot(clearToken = false, reason = 'Manual disconnect', internal = false) {
    if (!internal) {
      this.leaseRunning = false;
      this.leaseOwned = false;
      await this.lease?.stop();
      this.manualStop = true;
      this.cancelReconnect();
      this.stopWatchdog();
      this.stopRamWatchdog();
      this.reconnectAttempts = 0;
    }
    stopScheduler();
    this.backupManager?.stopSchedule();
    if (this.startedAt || this.readUptimeState().activeSessionStart) {
      this.recordStop(reason);
    } else {
      this.stopHeartbeat();
    }
    if (this.storeInstance) {
      await this.storeInstance.flushAsync();
    }
    await flushPendingWrites();
    if (this.client) {
      const c = this.client;
      this.client = null;
      this.deps = null;
      try {
        await c.destroy();
      } catch {
        /* ignore */
      }
      this.log('info', 'Discord client disconnected.');
    }
    if (clearToken) {
      clearRuntimeEnv();
    }
    this.startedAt = null;
    this.state = getEnv().token ? 'stopped' : 'awaiting_token';
  }

  async deployCommands(overrides?: { token?: string; clientId?: string; devGuildId?: string }): Promise<string> {
    if (overrides) {
      const next: BotRuntimeConfig = {};
      if (overrides.token?.trim()) next.token = overrides.token.trim();
      if (overrides.clientId !== undefined) next.clientId = overrides.clientId.trim();
      if (overrides.devGuildId !== undefined) next.devGuildId = overrides.devGuildId.trim();
      setRuntimeEnv(next);
    }
    const c = this.client;
    const isReady = Boolean(c && c.isReady());
    const applicationId = isReady ? (c!.application?.id ?? c!.user?.id) : undefined;
    const guildIds = isReady ? new Set(c!.guilds.cache.keys()) : undefined;
    try {
      const result = await registerCommands({ applicationId, guildIds });
      this.log('info', result);
      return result;
    } catch (err) {
      this.log('warn', `Command deploy failed: ${(err as Error).message}`);
      throw err;
    }
  }

  getRecentAudit(limit = 50): AuditRec[] {
    const store = this.getStore();
    const all: AuditRec[] = [];
    for (const [, list] of store.entries<AuditRec[]>('audit')) {
      if (Array.isArray(list)) all.push(...list);
    }
    all.sort((a, b) => b.ts - a.ts);
    return all.slice(0, limit);
  }

  async getActionHistory(filters: ActionListFilters = {}) {
    return listActions(filters);
  }

  isSupabaseDbConnected(): boolean {
    return isDbConnected();
  }

  searchCatalog(query: string, limit = 30) {
    const entries = catalog.search(query, Math.min(100, Math.max(1, limit)));
    return entries.map((e) => ({
      id: e.id,
      name: e.name,
      path: e.path,
      module: e.module,
      handlerKey: e.handlerKey,
      desc: e.base.desc,
      cooldownMs: e.cooldownMs,
      risk: e.base.risk,
      vars: e.vars,
    }));
  }

  getCatalogOverview() {
    const stats = catalog.stats();
    return {
      totalEntries: stats.total,
      baseHandlers: stats.bases,
      commandCount: this.commandCount,
      perModule: stats.perModule,
      hookModules: HOOK_MODULES,
      allModules: MODULE_NAMES,
      commands: buildCommands().map((c: any) => ({
        name: c.name,
        description: c.description || 'Context menu command',
        subcommandCount: Array.isArray(c.options) ? c.options.filter((o: any) => o.type === 1).length : 0,
      })),
    };
  }

  getStatus() {
    const env = getEnv();
    const c = this.client;
    const isReady = Boolean(c && c.isReady());
    const guilds = isReady
      ? [...c!.guilds.cache.values()].map((g) => ({
          id: g.id,
          name: g.name,
          memberCount: g.memberCount,
        }))
      : [];

    const resolvedClientId = env.clientId || (isReady ? (c!.application?.id ?? c!.user?.id ?? '') : '');
    const inviteUrl = resolvedClientId ? buildInviteUrl(resolvedClientId) : null;

    const now = Date.now();
    const currentUptimeMs = isReady && this.startedAt ? Math.max(0, now - this.startedAt) : 0;
    const u = this.readUptimeState();
    const liveCumulativeMs = u.cumulativeOnlineMs + currentUptimeMs;
    const liveLongestMs = Math.max(u.longestStreakMs, currentUptimeMs);
    const totalWindowMs = u.firstTrackedAt ? Math.max(1, now - u.firstTrackedAt) : 0;
    const availabilityPct =
      u.firstTrackedAt && totalWindowMs > 0
        ? Math.min(100, Number(((liveCumulativeMs / totalWindowMs) * 100).toFixed(2)))
        : null;
    const recentSessions: UptimeSession[] = [
      ...(isReady && this.startedAt
        ? [{ startedAt: this.startedAt, stoppedAt: null, durationMs: currentUptimeMs, reason: null }]
        : []),
      ...u.sessions,
    ].slice(0, 10);

    return {
      state: isReady ? 'ready' : this.state,
      tag: isReady ? c!.user?.tag ?? null : null,
      userId: isReady ? c!.user?.id ?? null : null,
      avatarUrl: isReady ? c!.user?.displayAvatarURL({ size: 128 }) ?? null : null,
      pingMs: isReady ? Math.round(c!.ws.ping) : null,
      startedAt: this.startedAt,
      uptimeMs: isReady && this.startedAt ? currentUptimeMs : null,
      uptimeMonitor: {
        online: isReady,
        state: isReady ? 'ready' : this.state,
        onlineSince: isReady ? this.startedAt : null,
        currentUptimeMs,
        lastStoppedAt: u.lastStoppedAt,
        lastStopReason: u.lastStopReason,
        downtimeSinceStopMs: !isReady && u.lastStoppedAt ? Math.max(0, now - u.lastStoppedAt) : null,
        cumulativeOnlineMs: liveCumulativeMs,
        longestStreakMs: liveLongestMs,
        totalStops: u.totalStops,
        totalSessions: u.sessions.length + (isReady && this.startedAt ? 1 : 0),
        availabilityPct,
        firstTrackedAt: u.firstTrackedAt,
        recentSessions,
      },
      guildCount: guilds.length,
      guilds,
      entryCount: catalog.size,
      baseCount: catalog.bases.length,
      commandCount: this.commandCount,
      moduleCount: MODULE_NAMES.length,
      hasEnvToken: hasEnvToken(),
      hasRuntimeToken: hasRuntimeToken(),
      hasToken: Boolean(env.token),
      hasClientId: Boolean(resolvedClientId),
      clientId: resolvedClientId ? `${resolvedClientId.slice(0, 6)}…` : '',
      fullClientId: resolvedClientId,
      inviteUrl,
      devGuildId: env.devGuildId || '',
      aiConfigured: aiConfigured(),
      audioConfigured: Boolean(env.audioUrl),
      privilegedIntentsEnabled: this.privilegedIntentsEnabled,
      autoRecover: this.getAutoRecover(),
      dailyProcessRestart: this.getDailyProcessRestart(),
      autoRecoverPending: Boolean(this.reconnectTimer),
      reconnectAttempts: this.reconnectAttempts,
      lastError: this.lastError,
      logs: this.logs.slice(-40),
    };
  }

  private resolveWarningGuildId(requested?: string): string {
    const trimmed = String(requested ?? '').trim();
    if (trimmed === 'default' || /^\d{17,20}$/.test(trimmed)) return trimmed;
    const c = this.client;
    if (c && c.isReady() && c.guilds.cache.size > 0) {
      return [...c.guilds.cache.keys()][0];
    }
    const env = getEnv();
    if (env.devGuildId && /^\d{17,20}$/.test(env.devGuildId)) return env.devGuildId;
    return 'default';
  }

  getWarningPanelData(requestedGuildId?: string) {
    const store = this.getStore();
    const guildId = this.resolveWarningGuildId(requestedGuildId);
    const c = this.client;
    const isReady = Boolean(c && c.isReady());

    const guildMap = new Map<string, { id: string; name: string; connected: boolean }>();
    if (isReady) {
      for (const g of c!.guilds.cache.values()) {
        guildMap.set(g.id, { id: g.id, name: g.name, connected: true });
      }
    }
    for (const [k] of store.entries<WarnConfig>('cfg:warn')) {
      if (k !== 'default' && !guildMap.has(k)) {
        guildMap.set(k, { id: k, name: `Server ${k}`, connected: false });
      }
    }
    for (const [k] of store.entries<WarnRecord[]>('warns')) {
      const gid = k.split(':')[0];
      if (gid && gid !== 'default' && !guildMap.has(gid)) {
        guildMap.set(gid, { id: gid, name: `Server ${gid}`, connected: false });
      }
    }
    if (guildId !== 'default' && !guildMap.has(guildId)) {
      guildMap.set(guildId, { id: guildId, name: `Server ${guildId}`, connected: false });
    }

    const config = warnCfg(store, guildId);
    const isCustom = Boolean(store.get<WarnConfig>('cfg:warn', guildId));
    const cutoff = config.expireDays > 0 ? Date.now() - config.expireDays * 86_400_000 : 0;

    let trackedUsers = 0;
    let activeWarnings = 0;
    let totalWarnings = 0;
    if (guildId !== 'default') {
      for (const [, list] of store.entries<WarnRecord[]>('warns', `${guildId}:`)) {
        if (!Array.isArray(list) || list.length === 0) continue;
        trackedUsers++;
        totalWarnings += list.length;
        activeWarnings += list.filter((w) => w.active && (!cutoff || w.ts >= cutoff)).length;
      }
    }

    const jCfg = guildId !== 'default' ? jailCfg(store, guildId) : null;
    const jails = guildId !== 'default' ? activeJails(store, guildId).length : 0;

    return {
      guildId,
      guilds: [...guildMap.values()],
      config,
      isCustom,
      jailSummary: {
        configured: Boolean(jCfg?.roleId),
        roleId: jCfg?.roleId,
        channelId: jCfg?.channelId,
        activeJails: jails,
      },
      stats: {
        trackedUsers,
        activeWarnings,
        totalWarnings,
      },
    };
  }

  updateWarningConfig(requestedGuildId: unknown, rawConfig: unknown) {
    const guildId = String(requestedGuildId ?? '').trim();
    if (guildId !== 'default' && !/^\d{17,20}$/.test(guildId)) {
      return { ok: false as const, error: 'Select Default Policy or enter a valid 17–20 digit Discord Server ID.' };
    }
    const normalized = normalizeWarnConfig(rawConfig);
    if (!normalized.ok) {
      return { ok: false as const, error: normalized.error };
    }
    const store = this.getStore();
    saveWarnCfg(store, guildId, normalized.config);
    store.flush();
    void upsertGuildConfig(guildId, 'warnings', normalized.config);
    recordAction({
      guildId,
      actorId: 'operator',
      actionType: 'config_change',
      category: 'moderation',
      source: 'operator',
      phase: 'ok',
      feature: 'warnings.config.update',
      detail: `expireDays=${normalized.config.expireDays}, thresholds=${normalized.config.thresholds.length}`,
      metadata: { expireDays: normalized.config.expireDays, dmUser: normalized.config.dmUser, thresholds: normalized.config.thresholds.length },
    });
    return { ok: true as const, data: this.getWarningPanelData(guildId) };
  }

  resetWarningConfig(requestedGuildId: unknown) {
    const guildId = String(requestedGuildId ?? '').trim();
    if (guildId !== 'default' && !/^\d{17,20}$/.test(guildId)) {
      return { ok: false as const, error: 'Select Default Policy or enter a valid 17–20 digit Discord Server ID.' };
    }
    const store = this.getStore();
    if (guildId === 'default') {
      saveWarnCfg(store, 'default', defaultWarnCfg());
    } else {
      store.del('cfg:warn', guildId);
    }
    store.flush();
    void upsertGuildConfig(guildId, 'warnings', defaultWarnCfg());
    recordAction({
      guildId,
      actorId: 'operator',
      actionType: 'config_change',
      category: 'moderation',
      source: 'operator',
      phase: 'ok',
      feature: 'warnings.config.reset',
      detail: 'Reset warning policy to defaults',
    });
    return { ok: true as const, data: this.getWarningPanelData(guildId) };
  }
}

export const eclipseRuntime = new EclipseRuntime();
