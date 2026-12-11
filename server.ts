import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eclipseRuntime } from './bot/src/runtime.ts';
import { reportError } from './bot/src/core/sentinel.ts';
import { commandsOverview } from './bot/src/modules/help/index.ts';
import { registerDashboard } from './dashboard-api.ts';
import * as sec5 from './bot/src/web/security5.ts';
import * as neb2 from './bot/src/web/nebula2.ts';
import { flushPendingWrites, initDb, isDbConnected, recordAction } from './src/lib/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const portFlagIdx = process.argv.indexOf('--port');
const cliPort = portFlagIdx !== -1 ? Number(process.argv[portFlagIdx + 1]) : NaN;
const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT || 3000);
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const KEEP_ALIVE_INTERVAL_MS = 3 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection (kept alive):', reason);
  void sentinelReport(reason, 'process.unhandledRejection');
});

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception (kept alive):', err);
  void sentinelReport(err, 'process.uncaughtException');
});

/** Records a process-level error for Sentinel. eclipseRuntime loads later, so this waits for it safely. */
const sentinelReport = (err: unknown, module: string) => { try { return reportError({ store: eclipseRuntime.getStore(), client: eclipseRuntime.liveClient }, err, module); } catch { return undefined; } };

interface StoredCredential {
  salt: string;
  hash: string;
  claimedAt: number;
}

interface SessionRecord {
  createdAt: number;
  expiresAt: number;
}

const sessions = new Map<string, SessionRecord>();

function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashSecret(secret: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifySecretHash(secret: string, stored: StoredCredential): boolean {
  const derived = crypto.scryptSync(secret, stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function getEnvAdminSecret(): string {
  return (process.env.ECLIPSE_ADMIN_SECRET || '').trim();
}

function getStoredCredential(): StoredCredential | undefined {
  return eclipseRuntime.getStore().get<StoredCredential>('auth', 'admin');
}

function createSession(): string {
  const now = Date.now();
  for (const [k, s] of sessions.entries()) {
    if (s.expiresAt <= now) sessions.delete(k);
  }
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { createdAt: now, expiresAt: now + SESSION_TTL_MS });
  return token;
}

function extractBearer(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

function isAuthenticated(req: Request): boolean {
  const token = extractBearer(req);
  if (!token) return false;
  const rec = sessions.get(token);
  if (!rec) return false;
  if (rec.expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!isAuthenticated(req)) {
    res.status(401).json({ error: 'Operator session required. Unlock with your secret key first.' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  registerDashboard(app);

  const healthPayload = () => {
    eclipseRuntime.ensureOnline();
    const s = eclipseRuntime.getStatus();
    return {
      ok: true,
      status: s.state === 'ready' ? 'ready' : s.state,
      botState: s.state,
      uptimeSec: Math.floor(process.uptime()),
      guilds: s.guildCount,
      pingMs: s.pingMs,
      rssMb: Number((process.memoryUsage().rss / 1_048_576).toFixed(1)),
      storage: eclipseRuntime.getStore().backend,
      dbConnected: isDbConnected(),
      lease: eclipseRuntime.getLeaseInfo(),
      lastDailyRamReset: eclipseRuntime.getLastDailyRamReset(),
    };
  };

  app.get('/health', (_req, res) => {
    res.status(200).json(healthPayload());
  });

  app.get('/ping', (_req, res) => {
    eclipseRuntime.ensureOnline();
    res.status(200).send('pong');
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json(healthPayload());
  });

  app.get('/api/auth/status', (req, res) => {
    const envConfigured = Boolean(getEnvAdminSecret());
    const claimed = Boolean(getStoredCredential());
    res.json({
      envConfigured,
      claimed,
      authenticated: isAuthenticated(req),
    });
  });

  const authHits = new Map<string, number[]>();
  const authRateLimit = (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const recent = (authHits.get(ip) ?? []).filter((t) => t > now - 60_000);
    recent.push(now);
    authHits.set(ip, recent);
    if (recent.length > 15) {
      res.status(429).json({ error: 'Too many authentication attempts. Wait a minute before retrying.' });
      return;
    }
    next();
  };

  app.post('/api/auth/claim', authRateLimit, (req, res) => {
    if (getEnvAdminSecret()) {
      res.status(409).json({
        error: 'ECLIPSE_ADMIN_SECRET is configured in environment secrets. Use it to unlock.',
      });
      return;
    }
    if (getStoredCredential()) {
      res.status(409).json({ error: 'Operator secret key has already been claimed. Use Unlock instead.' });
      return;
    }
    const secretKey = typeof req.body?.secretKey === 'string' ? req.body.secretKey.trim() : '';
    if (secretKey.length < 8 || secretKey.length > 256) {
      res.status(400).json({ error: 'Choose an operator secret key between 8 and 256 characters.' });
      return;
    }

    const { salt, hash } = hashSecret(secretKey);
    const store = eclipseRuntime.getStore();
    store.set<StoredCredential>('auth', 'admin', {
      salt,
      hash,
      claimedAt: Date.now(),
    });
    store.flush();

    const sessionToken = createSession();
    res.json({ ok: true, sessionToken });
  });

  app.post('/api/auth/unlock', authRateLimit, (req, res) => {
    const secretKey = typeof req.body?.secretKey === 'string' ? req.body.secretKey.trim() : '';
    if (!secretKey) {
      res.status(400).json({ error: 'Enter your operator secret key.' });
      return;
    }

    const envSecret = getEnvAdminSecret();
    if (envSecret) {
      if (!timingSafeEqualString(secretKey, envSecret)) {
        res.status(401).json({ error: 'Invalid operator secret key.' });
        return;
      }
      const sessionToken = createSession();
      res.json({ ok: true, sessionToken });
      return;
    }

    const stored = getStoredCredential();
    if (!stored) {
      res.status(400).json({ error: 'No operator secret key is claimed yet. Create one first.' });
      return;
    }
    if (!verifySecretHash(secretKey, stored)) {
      res.status(401).json({ error: 'Invalid operator secret key.' });
      return;
    }

    const sessionToken = createSession();
    res.json({ ok: true, sessionToken });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearer(req);
    if (token) sessions.delete(token);
    res.json({ ok: true });
  });

  app.get('/api/bot/status', (req, res) => {
    const full = eclipseRuntime.getStatus();
    if (isAuthenticated(req)) {
      res.json(full);
      return;
    }
    res.json({
      ...full,
      guilds: [],
      logs: [],
      devGuildId: '',
      fullClientId: '',
      inviteUrl: null,
    });
  });

  app.get('/api/bot/commands', (_req, res) => {
    res.json(commandsOverview());
  });

  app.get('/api/bot/catalog', (_req, res) => {
    res.json(eclipseRuntime.getCatalogOverview());
  });

  app.get('/api/bot/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
    const limitRaw = Number(req.query.limit ?? 30);
    const limit = Number.isFinite(limitRaw) ? Math.min(80, Math.max(1, limitRaw)) : 30;
    res.json({ items: eclipseRuntime.searchCatalog(q, limit) });
  });

  app.get('/api/bot/audit', requireAuth, (_req, res) => {
    res.json({ items: eclipseRuntime.getRecentAudit(60) });
  });

  app.get('/api/bot/actions', requireAuth, async (req, res) => {
    const guildId = typeof req.query.guildId === 'string' ? req.query.guildId.trim() : undefined;
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId.trim() : undefined;
    const targetId = typeof req.query.targetId === 'string' ? req.query.targetId.trim() : undefined;
    const actionType = typeof req.query.actionType === 'string' ? req.query.actionType.trim() : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : undefined;
    const before = typeof req.query.before === 'string' ? req.query.before.trim() : undefined;
    const limitRaw = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.round(limitRaw))) : 50;
    const items = await eclipseRuntime.getActionHistory({
      guildId,
      actorId,
      targetId,
      actionType,
      category,
      before,
      limit,
    });
    res.json({ items, dbConnected: isDbConnected() });
  });

  app.get('/api/bot/warnings/config', requireAuth, (req, res) => {
    const guildId = typeof req.query.guildId === 'string' ? req.query.guildId : undefined;
    res.json(eclipseRuntime.getWarningPanelData(guildId));
  });

  app.put('/api/bot/warnings/config', requireAuth, (req, res) => {
    const body = req.body ?? {};
    const result = eclipseRuntime.updateWarningConfig(body.guildId, body.config);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true, data: result.data });
  });

  app.post('/api/bot/warnings/reset', requireAuth, (req, res) => {
    const body = req.body ?? {};
    const result = eclipseRuntime.resetWarningConfig(body.guildId);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true, data: result.data });
  });

  app.post('/api/bot/connect', requireAuth, async (req, res) => {
    const body = req.body ?? {};
    const token = typeof body.token === 'string' ? body.token.trim() : undefined;
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : undefined;
    const devGuildId = typeof body.devGuildId === 'string' ? body.devGuildId.trim() : undefined;
    const aiUrl = typeof body.aiUrl === 'string' ? body.aiUrl.trim() : undefined;
    const aiKey = typeof body.aiKey === 'string' ? body.aiKey.trim() : undefined;
    const aiModel = typeof body.aiModel === 'string' ? body.aiModel.trim() : undefined;

    if (token !== undefined && token.length > 0 && token.length < 20) {
      res.status(400).json({ error: 'Discord bot token format looks too short.' });
      return;
    }

    if (aiUrl) {
      try {
        const parsed = new URL(aiUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          res.status(400).json({ error: 'AI_API_URL must use http or https.' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'AI_API_URL is not a valid URL.' });
        return;
      }
    }

    if (typeof body.autoRecover === 'boolean') {
      eclipseRuntime.getStore().set('runtime', 'autoRecover', body.autoRecover);
      eclipseRuntime.getStore().flush();
    }

    const result = await eclipseRuntime.startBot({
      token,
      clientId,
      devGuildId,
      aiUrl,
      aiKey,
      aiModel,
    });

    if (!result.ok) {
      recordAction({
        guildId: 'global',
        actorId: 'operator',
        actionType: 'operator',
        category: 'server',
        source: 'operator',
        phase: 'fail',
        feature: 'operator.connect',
        detail: result.status.lastError || 'Failed to connect bot.',
      });
      res.status(400).json({
        error: result.status.lastError || 'Failed to connect bot.',
        status: result.status,
      });
      return;
    }
    recordAction({
      guildId: 'global',
      actorId: 'operator',
      actionType: 'operator',
      category: 'server',
      source: 'operator',
      phase: 'ok',
      feature: 'operator.connect',
      detail: 'Bot connected via Operator Console',
    });
    res.json({ ok: true, status: result.status });
  });

  app.post('/api/bot/disconnect', requireAuth, async (req, res) => {
    const clearRuntime = Boolean(req.body?.clearRuntime);
    recordAction({
      guildId: 'global',
      actorId: 'operator',
      actionType: 'operator',
      category: 'server',
      source: 'operator',
      phase: 'ok',
      feature: 'operator.disconnect',
      detail: clearRuntime ? 'Bot disconnected and runtime token cleared' : 'Bot disconnected',
      metadata: { clearRuntime },
    });
    await eclipseRuntime.stopBot(clearRuntime);
    res.json({ ok: true, status: eclipseRuntime.getStatus() });
  });

  app.post('/api/bot/auto-recover', requireAuth, (req, res) => {
    if (typeof req.body?.enabled !== 'boolean') {
      res.status(400).json({ error: 'Expected boolean "enabled" field.' });
      return;
    }
    eclipseRuntime.setAutoRecover(req.body.enabled);
    res.json({
      ok: true,
      autoRecover: eclipseRuntime.getAutoRecover(),
      status: eclipseRuntime.getStatus(),
    });
  });

  app.post('/api/bot/daily-restart-config', requireAuth, (req, res) => {
    if (typeof req.body?.enabled !== 'boolean') {
      res.status(400).json({ error: 'Expected boolean "enabled" field.' });
      return;
    }
    eclipseRuntime.setDailyProcessRestart(req.body.enabled);
    res.json({
      ok: true,
      dailyProcessRestart: eclipseRuntime.getDailyProcessRestart(),
      status: eclipseRuntime.getStatus(),
    });
  });

  app.post('/api/bot/restart', requireAuth, async (_req, res) => {
    res.json({ ok: true, message: 'Initiating force restart / cold-start...' });
    await eclipseRuntime.forceRestart();
  });

  app.get('/api/tickets/config', requireAuth, async (_req, res) => {
    const store = eclipseRuntime.getStore();
    const config = store.get<any>('ticket_panel', 'global') || {
      title: 'Support & Assistance Hub',
      description: 'Select a category from the dropdown menu below to open a private ticket with our support staff.',
      categories: [],
    };
    res.json({ ok: true, config });
  });

  app.post('/api/tickets/config', requireAuth, async (req, res) => {
    const store = eclipseRuntime.getStore();
    const cfg = req.body ?? {};
    store.set('ticket_panel', 'global', cfg);
    store.flush();
    res.json({ ok: true });
  });

  app.post('/api/tickets/deploy', requireAuth, async (req, res) => {
    const store = eclipseRuntime.getStore();
    const cfg = req.body ?? {};
    store.set('ticket_panel', 'global', cfg);
    store.flush();
    res.json({ ok: true, message: 'Ticket panel configuration deployed.' });
  });

  app.get('/api/tickets/records', requireAuth, async (_req, res) => {
    const store = eclipseRuntime.getStore();
    const items = store.entries<any>('ticket_record').map(([, v]) => v);
    res.json({ ok: true, items });
  });

  app.post('/api/tickets/action', requireAuth, async (req, res) => {
    const { ticketId, action } = req.body ?? {};
    const store = eclipseRuntime.getStore();
    const rec = store.get<any>('ticket_record', ticketId);
    if (!rec) {
      res.status(404).json({ error: 'Ticket record not found.' });
      return;
    }
    if (action === 'claim') {
      rec.claimed_by = 'operator';
      store.set('ticket_record', ticketId, rec);
      store.flush();
    } else if (action === 'close') {
      rec.status = 'closed';
      store.set('ticket_record', ticketId, rec);
      store.flush();
    }
    res.json({ ok: true, record: rec });
  });

  app.post('/api/reload', requireAuth, async (_req, res) => {
    res.json({ ok: true, message: 'Reloading runtime...' });
    await eclipseRuntime.forceRestart();
  });

  app.post('/api/logs/purge', requireAuth, async (_req, res) => {
    res.json({ ok: true, message: 'Audit logs purged.' });
  });

  app.post('/api/bot/deploy', requireAuth, async (req, res) => {
    const body = req.body ?? {};
    const token = typeof body.token === 'string' ? body.token.trim() : undefined;
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : undefined;
    const devGuildId = typeof body.devGuildId === 'string' ? body.devGuildId.trim() : undefined;

    try {
      const message = await eclipseRuntime.deployCommands({ token, clientId, devGuildId });
      recordAction({
        guildId: devGuildId || 'global',
        actorId: 'operator',
        actionType: 'operator',
        category: 'server',
        source: 'operator',
        phase: 'ok',
        feature: 'operator.deploy',
        detail: message,
      });
      res.json({ ok: true, message, status: eclipseRuntime.getStatus() });
    } catch (err) {
      recordAction({
        guildId: devGuildId || 'global',
        actorId: 'operator',
        actionType: 'operator',
        category: 'server',
        source: 'operator',
        phase: 'fail',
        feature: 'operator.deploy',
        detail: (err as Error).message || 'Command registration failed.',
      });
      res.status(400).json({
        error: (err as Error).message || 'Command registration failed.',
        status: eclipseRuntime.getStatus(),
      });
    }
  });

  const nebulaHits = new Map<string, number[]>();
  const nebulaRateLimit = (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const recent = (nebulaHits.get(ip) ?? []).filter((t) => t > now - 60_000);
    recent.push(now);
    nebulaHits.set(ip, recent);
    if (recent.length > 90) {
      res.status(429).json({ error: 'Rate limit exceeded for NEBULA operations. Try again shortly.' });
      return;
    }
    next();
  };

  app.get('/api/nebula/overview', requireAuth, nebulaRateLimit, (_req, res) => {
    try {
      res.json(eclipseRuntime.getInfrastructureOverview());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to read infrastructure overview.' });
    }
  });

  app.get('/api/nebula/explorer/collections', requireAuth, nebulaRateLimit, (_req, res) => {
    const diag = eclipseRuntime.getStore().getSqliteDiagnostics();
    res.json({ collections: diag.collections });
  });

  app.get('/api/nebula/explorer/records', requireAuth, nebulaRateLimit, (req, res) => {
    const collection = typeof req.query.collection === 'string' ? req.query.collection.trim().slice(0, 64) : '';
    if (!collection) {
      res.status(400).json({ error: 'Query parameter "collection" is required.' });
      return;
    }
    const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '';
    const page = Number(req.query.page ?? 1);
    const pageSize = Number(req.query.pageSize ?? 20);
    const data = eclipseRuntime.getStore().browseCollection(collection, {
      search,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 20,
    });
    res.json(data);
  });

  app.get('/api/nebula/backups/overview', requireAuth, nebulaRateLimit, (_req, res) => {
    try {
      const mgr = eclipseRuntime.getBackupManager();
      res.json(mgr.getOverview());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to read backup overview.' });
    }
  });

  app.get('/api/nebula/backups/settings', requireAuth, nebulaRateLimit, (_req, res) => {
    try {
      const mgr = eclipseRuntime.getBackupManager();
      res.json({
        settings: mgr.getSettings(),
        retentionPreview: mgr.previewRetentionCleanup(),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to read backup settings.' });
    }
  });

  app.put('/api/nebula/backups/settings', requireAuth, nebulaRateLimit, (req, res) => {
    try {
      const mgr = eclipseRuntime.getBackupManager();
      const settings = mgr.updateSettings(req.body ?? {}, 'operator');
      res.json({
        ok: true,
        settings,
        retentionPreview: mgr.previewRetentionCleanup(),
        overview: mgr.getOverview(),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'Failed to update backup settings.' });
    }
  });

  app.post('/api/nebula/backups/retention/preview', requireAuth, nebulaRateLimit, (req, res) => {
    try {
      const mgr = eclipseRuntime.getBackupManager();
      res.json({ ok: true, preview: mgr.previewRetentionCleanup(req.body ?? {}) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'Failed to preview retention cleanup.' });
    }
  });

  app.post('/api/nebula/backups/retention/run', requireAuth, nebulaRateLimit, (req, res) => {
    if (req.body?.confirmed !== true) {
      res.status(400).json({ error: 'Explicit confirmation ("confirmed": true) is required to run retention cleanup.' });
      return;
    }
    try {
      const mgr = eclipseRuntime.getBackupManager();
      const result = mgr.runRetentionCleanup('operator');
      res.json({ ok: true, result, overview: mgr.getOverview() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'Retention cleanup failed.' });
    }
  });

  app.get('/api/nebula/backups/audit', requireAuth, nebulaRateLimit, (req, res) => {
    try {
      const limitRaw = Number(req.query.limit ?? 60);
      const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.round(limitRaw))) : 60;
      const mgr = eclipseRuntime.getBackupManager();
      res.json({ items: mgr.getAudit(limit) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to load backup audit log.' });
    }
  });

  app.get('/api/nebula/backups', requireAuth, nebulaRateLimit, (req, res) => {
    try {
      const mgr = eclipseRuntime.getBackupManager();
      const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '';
      const type = typeof req.query.type === 'string' ? req.query.type.slice(0, 24) : 'all';
      const integrity = typeof req.query.integrity === 'string' ? req.query.integrity.slice(0, 24) : 'all';
      const label = typeof req.query.label === 'string' ? req.query.label.slice(0, 32) : '';
      const page = Number(req.query.page ?? 1);
      const pageSize = Number(req.query.pageSize ?? 20);
      const list = mgr.listBackups({
        search,
        type,
        integrity,
        label,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 20,
      });
      res.json({ overview: mgr.getOverview(), ...list });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to list SQLite backups.' });
    }
  });

  app.post('/api/nebula/backups', requireAuth, nebulaRateLimit, async (req, res) => {
    try {
      const body = req.body ?? {};
      const mgr = eclipseRuntime.getBackupManager();
      const backup = await mgr.createBackup({
        type: 'manual',
        customName: typeof body.customName === 'string' ? body.customName : undefined,
        note: typeof body.note === 'string' ? body.note : undefined,
        labels: Array.isArray(body.labels) ? body.labels : undefined,
        createdBy: 'operator',
      });
      res.status(201).json({ ok: true, backup, overview: mgr.getOverview() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'Backup creation failed.' });
    }
  });

  app.get('/api/nebula/backups/:id', requireAuth, nebulaRateLimit, (req, res) => {
    const id = String(req.params.id || '').trim();
    const mgr = eclipseRuntime.getBackupManager();
    const backup = mgr.getBackup(id);
    if (!backup) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    res.json({ backup });
  });

  app.patch('/api/nebula/backups/:id', requireAuth, nebulaRateLimit, (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const body = req.body ?? {};
      const mgr = eclipseRuntime.getBackupManager();
      const backup = mgr.updateBackup(
        id,
        {
          filename: typeof body.filename === 'string' ? body.filename : undefined,
          note: typeof body.note === 'string' ? body.note : undefined,
          labels: Array.isArray(body.labels) ? body.labels : undefined,
        },
        'operator',
      );
      res.json({ ok: true, backup });
    } catch (err) {
      const msg = (err as Error).message || 'Failed to update backup.';
      res.status(/not found/i.test(msg) ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/nebula/backups/:id/verify', requireAuth, nebulaRateLimit, (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const mgr = eclipseRuntime.getBackupManager();
      const backup = mgr.verifyBackup(id, 'operator');
      res.json({ ok: true, backup });
    } catch (err) {
      const msg = (err as Error).message || 'Backup verification failed.';
      res.status(/not found/i.test(msg) ? 404 : 400).json({ error: msg });
    }
  });

  app.get('/api/nebula/backups/:id/download', requireAuth, nebulaRateLimit, (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const mgr = eclipseRuntime.getBackupManager();
      const info = mgr.getDownloadInfo(id, 'operator');
      const safeName = info.filename.replace(/["\\\r\n]/g, '_');
      res.setHeader('Content-Type', 'application/vnd.sqlite3');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('Content-Length', String(info.sizeBytes));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      if (info.sha256) res.setHeader('X-Backup-SHA256', info.sha256);
      const stream = fs.createReadStream(info.filePath);
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).json({ error: 'Unable to stream backup file.' });
        else res.end();
      });
      stream.pipe(res);
    } catch (err) {
      const msg = (err as Error).message || 'Backup download failed.';
      res.status(/not found|missing/i.test(msg) ? 404 : 400).json({ error: msg });
    }
  });

  app.get('/api/nebula/backups/:id/restore-preview', requireAuth, nebulaRateLimit, (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const mgr = eclipseRuntime.getBackupManager();
      res.json({ ok: true, preview: mgr.previewRestore(id) });
    } catch (err) {
      const msg = (err as Error).message || 'Failed to inspect restore preview.';
      res.status(/not found|missing/i.test(msg) ? 404 : 400).json({ error: msg });
    }
  });

  app.post('/api/nebula/backups/:id/restore', requireAuth, nebulaRateLimit, async (req, res) => {
    const body = req.body ?? {};
    if (body.confirmed !== true) {
      res.status(400).json({ error: 'Explicit confirmation ("confirmed": true) is required before restoring.' });
      return;
    }
    try {
      const id = String(req.params.id || '').trim();
      const mgr = eclipseRuntime.getBackupManager();
      const result = await mgr.restoreBackup(id, {
        confirmed: true,
        confirmText: typeof body.confirmText === 'string' ? body.confirmText : undefined,
        actor: 'operator',
      });
      res.json(result);
    } catch (err) {
      const msg = (err as Error).message || 'Database restore failed.';
      res.status(/not found|missing/i.test(msg) ? 404 : 400).json({ error: msg });
    }
  });

  app.delete('/api/nebula/backups/:id', requireAuth, nebulaRateLimit, (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const mgr = eclipseRuntime.getBackupManager();
      const result = mgr.deleteBackup(id, 'operator');
      res.json({ ok: true, ...result });
    } catch (err) {
      const msg = (err as Error).message || 'Failed to delete backup.';
      res.status(/not found/i.test(msg) ? 404 : 400).json({ error: msg });
    }
  });

  // ── Operator Console Security 5.0 API (Bearer-authenticated + rate-limited) ──
  const sec5Route = (
    method: 'get' | 'post' | 'put' | 'delete',
    subpath: string,
    fn: (d: sec5.Sec5Deps, gid: string, req: Request) => Promise<any> | any,
  ) => {
    (app as any)[method](`/api/nebula/security5/:gid${subpath}`, requireAuth, nebulaRateLimit, async (req: Request, res: Response) => {
      const gid = String(req.params.gid ?? '').trim();
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(gid)) {
        res.status(400).json({ error: 'Invalid workspace/guild ID.' });
        return;
      }
      try {
        const result = await fn({ store: eclipseRuntime.getStore(), client: eclipseRuntime.getClient() }, gid, req);
        if (result && result.ok === false) {
          res.status(400).json({ error: result.error });
          return;
        }
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message || 'Security 5.0 operation failed.' });
      }
    });
  };

  sec5Route('get', '/overview', (d, gid) => sec5.security5Overview(d, gid));
  sec5Route('get', '/automod', (d, gid) => sec5.getAutoMod5State(d, gid));
  sec5Route('put', '/automod', (d, gid, req) => sec5.updateAutoMod5State(d, gid, 'operator', req.body ?? {}));
  sec5Route('post', '/automod/rules', (d, gid, req) => sec5.upsertCustomRule5(d, gid, 'operator', req.body ?? {}));
  sec5Route('put', '/automod/rules/:rid', (d, gid, req) => sec5.upsertCustomRule5(d, gid, 'operator', req.body ?? {}, String(req.params.rid)));
  sec5Route('post', '/automod/rules/:rid/duplicate', (d, gid, req) => sec5.duplicateCustomRule5(d, gid, 'operator', String(req.params.rid)));
  sec5Route('delete', '/automod/rules/:rid', (d, gid, req) => sec5.deleteCustomRule5(d, gid, 'operator', String(req.params.rid)));
  sec5Route('post', '/automod/rules/test', (d, gid, req) => sec5.testRules5(d, gid, req.body ?? {}));
  sec5Route('post', '/automod/ai/analyze', (d, gid, req) => sec5.runAiAnalyze5(d, gid, String(req.body?.content ?? '')));
  sec5Route('get', '/automod/cases', (d, gid) => sec5.listModerationCases5(d, gid));
  sec5Route('get', '/automod/false-positives', (d, gid) => sec5.listFalsePositives5(d, gid));
  sec5Route('post', '/automod/logs/:lid/review', (d, gid, req) => sec5.reviewLogItem5(d, gid, 'operator', String(req.params.lid), req.body?.decision, req.body?.note));
  sec5Route('get', '/automod/appeals', (d, gid) => sec5.listAppeals5(d, gid));
  sec5Route('post', '/automod/appeals/:num/decide', (d, gid, req) => sec5.decideAppeal5(d, gid, 'operator', Number(req.params.num), req.body?.decision, req.body?.note));
  sec5Route('get', '/automod/analytics', (d, gid) => sec5.computeAutoMod5Analytics(d.store, gid));
  sec5Route('get', '/automod/logs', (d, gid) => ({ items: sec5.getAutoMod5Logs(d.store, gid) }));

  sec5Route('get', '/antinuke', (d, gid) => sec5.getAntiNuke5State(d, gid));
  sec5Route('put', '/antinuke', (d, gid, req) => sec5.updateAntiNuke5State(d, gid, 'operator', req.body ?? {}));
  sec5Route('post', '/antinuke/protected', (d, gid, req) => sec5.updateProtectedAccess5(d, gid, 'operator', req.body ?? {}));
  sec5Route('post', '/antinuke/emergency', (d, gid, req) => sec5.handleEmergency5(d, gid, 'operator', req.body ?? {}));
  sec5Route('post', '/antinuke/incidents/:iid/action', (d, gid, req) => sec5.handleIncidentAction5(d, gid, 'operator', String(req.params.iid), req.body ?? {}));
  sec5Route('post', '/antinuke/approvals/:aid', (d, gid, req) => sec5.handleApprovalDecision5(d, gid, 'operator', String(req.params.aid), req.body ?? {}));
  sec5Route('post', '/antinuke/simulate', (d, gid, req) => sec5.simulateAntiNukeDrill5(d, gid, 'operator', req.body?.category ?? 'channel'));

  // ── Operator Console Progression 2.0 & Moderation 2.0 APIs (Bearer-auth + rate-limited) ──
  const neb2Route = (
    namespace: 'prog2' | 'mod2',
    method: 'get' | 'post' | 'put' | 'delete',
    subpath: string,
    fn: (d: neb2.Nebula2Deps, gid: string, req: Request) => Promise<any> | any,
  ) => {
    (app as any)[method](`/api/nebula/${namespace}/:gid${subpath}`, requireAuth, nebulaRateLimit, async (req: Request, res: Response) => {
      const gid = String(req.params.gid ?? '').trim();
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(gid)) {
        res.status(400).json({ error: 'Invalid workspace/guild ID.' });
        return;
      }
      try {
        const result = await fn({ store: eclipseRuntime.getStore(), client: eclipseRuntime.getClient() }, gid, req);
        if (result && (result.ok === false || (result.error && result.status))) {
          res.status(Number(result.status) || 400).json({ error: result.error });
          return;
        }
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message || 'Operation failed.' });
      }
    });
  };

  neb2Route('prog2', 'get', '/overview', (d, gid) => neb2.prog2Overview(d, gid));
  neb2Route('prog2', 'get', '/config', (d, gid) => neb2.prog2GetConfig(d, gid));
  neb2Route('prog2', 'put', '/config', (d, gid, req) => neb2.prog2UpdateConfig(d, gid, 'operator', req.body ?? {}));
  neb2Route('prog2', 'get', '/leaderboards', (d, gid, req) => neb2.prog2Leaderboards(d, gid, req.query));
  neb2Route('prog2', 'get', '/member/:uid', (d, gid, req) => neb2.prog2MemberProfile(d, gid, String(req.params.uid)));
  neb2Route('prog2', 'post', '/xp/adjust', (d, gid, req) => neb2.prog2AdjustXp(d, gid, 'operator', req.body ?? {}));
  neb2Route('prog2', 'post', '/prestige/:uid', (d, gid, req) => neb2.prog2PrestigeMember(d, gid, String(req.params.uid), 'operator'));
  neb2Route('prog2', 'get', '/economy', (d, gid) => neb2.prog2GetEconomy(d, gid));
  neb2Route('prog2', 'put', '/economy', (d, gid, req) => neb2.prog2UpdateEconomy(d, gid, req.body ?? {}));
  neb2Route('prog2', 'post', '/economy/adjust', (d, gid, req) => neb2.prog2AdjustBalance(d, gid, 'operator', req.body ?? {}));
  neb2Route('prog2', 'post', '/economy/transfer', (d, gid, req) => neb2.prog2Transfer(d, gid, req.body ?? {}));
  neb2Route('prog2', 'get', '/economy/ledger', (d, gid, req) => neb2.prog2GetLedger(d, gid, req.query));
  neb2Route('prog2', 'get', '/shop', (d, gid) => neb2.prog2GetShop(d, gid));
  neb2Route('prog2', 'post', '/shop', (d, gid, req) => neb2.prog2UpsertShopItem(d, gid, req.body ?? {}));
  neb2Route('prog2', 'delete', '/shop/:iid', (d, gid, req) => neb2.prog2DeleteShopItem(d, gid, String(req.params.iid)));
  neb2Route('prog2', 'post', '/shop/refund', (d, gid, req) => neb2.prog2RefundPurchase(d, gid, 'operator', req.body ?? {}));
  neb2Route('prog2', 'get', '/engage', (d, gid) => neb2.prog2GetEngage(d, gid));
  neb2Route('prog2', 'put', '/engage', (d, gid, req) => neb2.prog2UpdateEngage(d, gid, req.body ?? {}));
  neb2Route('prog2', 'get', '/seasons', (d, gid) => neb2.prog2GetSeasons(d, gid));
  neb2Route('prog2', 'post', '/seasons', (d, gid, req) => neb2.prog2CreateSeason(d, gid, req.body ?? {}));
  neb2Route('prog2', 'post', '/seasons/:sid/:act', (d, gid, req) => neb2.prog2SeasonAction(d, gid, String(req.params.sid), 'operator', req.params.act === 'end' ? 'end' : 'start'));
  neb2Route('prog2', 'get', '/welcome', (d, gid) => neb2.prog2GetWelcome(d, gid));
  neb2Route('prog2', 'put', '/welcome', (d, gid, req) => neb2.prog2UpdateWelcome(d, gid, req.body ?? {}));
  neb2Route('prog2', 'post', '/welcome/preview', (d, gid, req) => neb2.prog2PreviewWelcome(d, gid, req.body ?? {}));
  neb2Route('prog2', 'post', '/rankcard/preview', (d, gid, req) => neb2.prog2PreviewRankCard(d, gid, req.body ?? {}));
  neb2Route('prog2', 'put', '/rankcard/:uid', (d, gid, req) => neb2.prog2SaveMemberRankCard(d, gid, String(req.params.uid), req.body ?? {}));
  neb2Route('prog2', 'get', '/integrity', (d, gid) => neb2.prog2Integrity(d, gid));
  neb2Route('prog2', 'post', '/migrate', (d, gid) => neb2.prog2Migrate(d, gid, 'operator'));
  neb2Route('prog2', 'get', '/export', (d, gid) => neb2.prog2Export(d, gid));
  neb2Route('prog2', 'post', '/import', (d, gid, req) => neb2.prog2Import(d, gid, 'operator', req.body ?? {}));

  neb2Route('mod2', 'get', '/overview', (d, gid) => neb2.mod2Overview(d, gid));
  neb2Route('mod2', 'get', '/config', (d, gid) => neb2.mod2GetConfig(d, gid));
  neb2Route('mod2', 'put', '/config', (d, gid, req) => neb2.mod2UpdateConfig(d, gid, 'operator', req.body ?? {}));
  neb2Route('mod2', 'put', '/warnings', (d, gid, req) => neb2.mod2UpdateWarnConfig(d, gid, req.body ?? {}));
  neb2Route('mod2', 'get', '/cases', (d, gid, req) => neb2.mod2ListCases(d, gid, req.query));
  neb2Route('mod2', 'get', '/cases/:num', (d, gid, req) => neb2.mod2GetCase(d, gid, Number(req.params.num)));
  neb2Route('mod2', 'post', '/cases/:num/reason', (d, gid, req) => neb2.mod2EditCaseReason(d, gid, Number(req.params.num), 'operator', req.body ?? {}));
  neb2Route('mod2', 'post', '/cases/:num/note', (d, gid, req) => neb2.mod2AddCaseNote(d, gid, Number(req.params.num), 'operator', req.body ?? {}));
  neb2Route('mod2', 'get', '/member/:uid', (d, gid, req) => neb2.mod2MemberHistory(d, gid, String(req.params.uid)));
  neb2Route('mod2', 'get', '/staff', (d, gid, req) => neb2.mod2StaffStats(d, gid, req.query));
  neb2Route('mod2', 'get', '/scheduled', (d, gid) => neb2.mod2Scheduled(d, gid));
  neb2Route('mod2', 'get', '/audit', (d, gid) => neb2.mod2Audit(d, gid));

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV === 'development') { // the Vite dev server costs ~60 MB of RAM; production hosts serve the built dist/ instead
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  initDb();
  await eclipseRuntime.getStore().load(); // pull saved data (Supabase, or the local file) before serving requests
  eclipseRuntime.getBackupManager();

  let keepAliveTimer: NodeJS.Timeout | null = null;
  let initialPingTimer: NodeJS.Timeout | null = null;
  const keepAliveTargets = (process.env.KEEP_ALIVE_URL || process.env.APP_URL || '')
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .filter((u) => /^https?:\/\//i.test(u) && !u.includes('MY_APP_URL'));
  const keepAliveEnabled = process.env.KEEP_ALIVE_PING !== '0' && keepAliveTargets.length > 0;

  const sendKeepAlive = () => {
    for (const base of keepAliveTargets) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8_000);
      fetch(`${base}/health`, { signal: controller.signal, headers: { 'user-agent': 'eclipse-keepalive/1.0' } })
        .catch(() => {})
        .finally(() => clearTimeout(timeout));
    }
  };

  const heartbeatTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, s] of sessions.entries()) {
      if (s.expiresAt <= now) sessions.delete(k);
    }
    eclipseRuntime.runHeartbeatCheck();
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.ref();

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] Eclipse Bot Console listening on http://0.0.0.0:${PORT}`);
    void eclipseRuntime.initAutoStart();

    if (keepAliveEnabled) {
      initialPingTimer = setTimeout(sendKeepAlive, 15_000);
      keepAliveTimer = setInterval(sendKeepAlive, KEEP_ALIVE_INTERVAL_MS);
      console.log(`[server] Keep-alive ping active (${keepAliveTargets.map((t) => `${t}/health`).join(', ')} every ${KEEP_ALIVE_INTERVAL_MS / 60_000}m)`);
    }
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[server] Port ${PORT} already in use; skipping duplicate HTTP listener.`);
    } else {
      console.error('[server] HTTP server error:', err.message);
    }
  });

  let shuttingDown = false;
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => {
      if (shuttingDown) return;
      shuttingDown = true;
      clearInterval(heartbeatTimer);
      if (initialPingTimer) clearTimeout(initialPingTimer);
      if (keepAliveTimer) clearInterval(keepAliveTimer);
      void eclipseRuntime
        .stopBot(false, `Host signal (${sig})`)
        .then(() => flushPendingWrites())
        .catch(() => {})
        .finally(() => {
          if (server.listening) server.close(() => process.exit(0));
          else process.exit(0);
        });
    });
  }
}

void startServer();
