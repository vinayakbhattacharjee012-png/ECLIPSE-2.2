import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eclipseRuntime } from './bot/src/runtime.ts';
import { commandsOverview } from './bot/src/modules/help/index.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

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

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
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

    const result = await eclipseRuntime.startBot({
      token,
      clientId,
      devGuildId,
      aiUrl,
      aiKey,
      aiModel,
    });

    if (!result.ok) {
      res.status(400).json({
        error: result.status.lastError || 'Failed to connect bot.',
        status: result.status,
      });
      return;
    }
    res.json({ ok: true, status: result.status });
  });

  app.post('/api/bot/disconnect', requireAuth, async (req, res) => {
    const clearRuntime = Boolean(req.body?.clearRuntime);
    await eclipseRuntime.stopBot(clearRuntime);
    res.json({ ok: true, status: eclipseRuntime.getStatus() });
  });

  app.post('/api/bot/deploy', requireAuth, async (req, res) => {
    const body = req.body ?? {};
    const token = typeof body.token === 'string' ? body.token.trim() : undefined;
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : undefined;
    const devGuildId = typeof body.devGuildId === 'string' ? body.devGuildId.trim() : undefined;

    try {
      const message = await eclipseRuntime.deployCommands({ token, clientId, devGuildId });
      res.json({ ok: true, message, status: eclipseRuntime.getStatus() });
    } catch (err) {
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

  await eclipseRuntime.getStore().load(); // pull saved data (Supabase, or the local file) before serving requests

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] Eclipse Bot Console listening on http://0.0.0.0:${PORT}`);
    void eclipseRuntime.initAutoStart();
  });

  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => {
      void eclipseRuntime.stopBot(false, `Host signal (${sig})`).finally(() => {
        server.close(() => process.exit(0));
      });
    });
  }
}

void startServer();
