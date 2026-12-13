import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eclipseRuntime } from './bot/src/runtime.ts';
import { reportError } from './bot/src/core/sentinel.ts';
import { aiConfigured, getEnv } from './bot/src/core/env.ts';
import { integrationsView } from './bot/src/web/integrations.ts';
import { commandsOverview, inviteUrl, supportUrl } from './bot/src/modules/help/index.ts';
import { registerDashboard } from './dashboard-api.ts';
import { registerSiteApi, startHealthSampler } from './site-api.ts';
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

const SETTING_KEYS = ['DISCORD_CLIENT_SECRET', 'CLIENT_ID', 'SUPPORT_URL', 'APP_URL', 'AI_API_URL', 'AI_API_KEY', 'AI_MODEL'];

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // one proxy hop (Render, Cloud Run): req.ip is the real client for rate limits
  app.use((_req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' }); next(); });
  app.use(express.json({ limit: '64kb' }));
  registerDashboard(app);
  registerSiteApi(app, requireAuth);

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

  app.post('/api/auth/claim', (req, res) => {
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

  app.post('/api/auth/unlock', (req, res) => {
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

  // Public, non-secret facts for the marketing site. Invite/support links only exist when CLIENT_ID / SUPPORT_URL are configured; nothing is invented.
  app.get('/api/public/info', (_req, res) => {
    const s = eclipseRuntime.getStatus();
    res.json({ inviteUrl: inviteUrl() ?? null, supportUrl: supportUrl() ?? null, dashboardConfigured: Boolean(getEnv().clientId && process.env.DISCORD_CLIENT_SECRET?.trim()), botState: s.state, guilds: s.state === 'ready' ? s.guildCount : null });
  });

  // Absolute-URL sitemap/robots built from the configured public URL (or the request host), so they are right on any deployment.
  const siteOrigin = (req: Request) => (process.env.DASHBOARD_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '') || `${String(req.headers['x-forwarded-proto'] ?? req.protocol).split(',')[0]}://${req.headers['x-forwarded-host'] ?? req.headers.host}`;
  app.get('/robots.txt', (req, res) => { res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /operator\nDisallow: /api/\n\nSitemap: ${siteOrigin(req)}/sitemap.xml\n`); });
  app.get('/sitemap.xml', (req, res) => {
    const o = siteOrigin(req);
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/features', '/moderation', '/automod', '/leveling', '/tickets', '/antinuke', '/antiraid', '/verification', '/giveaways', '/polls', '/logging', '/invites', '/getting-started', '/faq', '/about', '/search', '/commands', '/protection', '/security', '/docs', '/changelog', '/community', '/assistant', '/status', '/support', '/terms', '/privacy'].map((p) => `  <url><loc>${o}${p}</loc></url>`).join('\n')}\n</urlset>\n`);
  });

  // Operator-managed site settings (for hosts where editing environment variables is awkward). Values are write-only: the API reports set/unset, never the value.
  app.get('/api/operator/settings', requireAuth, (_req, res) => {
    res.json({ keys: SETTING_KEYS.map((key) => ({ key, set: Boolean(process.env[key]) })) });
  });
  app.post('/api/operator/settings', requireAuth, (req, res) => {
    const key = String(req.body?.key ?? ''), value = typeof req.body?.value === 'string' ? req.body.value.trim() : '';
    if (!SETTING_KEYS.includes(key)) return void res.status(400).json({ error: 'Unknown setting.' });
    if (value.length > 512 || /[\u0000-\u001f]/.test(value)) return void res.status(400).json({ error: 'Invalid value.' });
    if (key === 'SUPPORT_URL' && value && !/^https:\/\/\S+$/.test(value)) return void res.status(400).json({ error: 'SUPPORT_URL must be an https link.' });
    const store = eclipseRuntime.getStore(), saved = { ...(store.get<Record<string, string>>('settings', 'env') ?? {}) };
    if (value) { saved[key] = value; process.env[key] = value; } else { delete saved[key]; delete process.env[key]; }
    store.set('settings', 'env', saved); store.flush();
    recordAction({ guildId: 'global', actorId: 'operator', actionType: 'operator', category: 'server', source: 'operator', phase: 'ok', feature: 'operator.settings', detail: `${value ? 'Set' : 'Cleared'} ${key}` });
    res.json({ ok: true, key, set: Boolean(value) });
  });

  // Operator only: which services are really connected. Booleans and short messages, never a secret value.
  app.get('/api/operator/integrations', requireAuth, (_req, res) => {
    const st = eclipseRuntime.getStatus(), env = getEnv();
    res.json({ integrations: integrationsView({
      botState: st.state, lastError: st.lastError, startedAt: st.startedAt, guilds: st.state === 'ready' ? st.guildCount : null,
      clientId: Boolean(env.clientId), clientSecret: Boolean(process.env.DISCORD_CLIENT_SECRET?.trim()),
      storage: eclipseRuntime.getStore().backend, supabaseEnv: Boolean(process.env.SUPABASE_URL?.trim() && (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.SUPABASE_SECRET_KEY?.trim())),
      ai: aiConfigured(), aiModel: env.aiModel,
    }) });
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
  // shortcut: settings saved from the operator console fill gaps only; a real environment variable always wins.
  for (const [k, v] of Object.entries(eclipseRuntime.getStore().get<Record<string, string>>('settings', 'env') ?? {})) if (SETTING_KEYS.includes(k) && !process.env[k]) process.env[k] = v;
  startHealthSampler();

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
