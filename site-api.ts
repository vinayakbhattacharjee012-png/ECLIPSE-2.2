// Public website backend: health history, announcements, roadmap, feature requests and the docs assistant.
// Reuses the bot's Store and its existing OpenAI-compatible AI config; adds no new database, auth or AI credentials.
import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { aiConfigured } from './bot/src/core/env.ts';
import { callAI } from './bot/src/modules/ai.ts';
import { commandsOverview } from './bot/src/modules/help/index.ts';
import { eclipseRuntime } from './bot/src/runtime.ts';
import { isDbConnected } from './src/lib/db.js';

const store = () => eclipseRuntime.getStore();
const read = <T,>(key: string, fallback: T): T => store().get<T>('site', key) ?? fallback;
const write = (key: string, v: unknown) => { store().set('site', key, v); store().flush(); };
const id = () => crypto.randomBytes(5).toString('hex');
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '');

// shortcut: in-memory sliding window per IP+bucket, resets on restart; move to the store if abuse becomes a problem.
const hits = new Map<string, number[]>();
export function limit(bucket: string, max: number, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const k = `${bucket}:${req.ip}`, now = Date.now(), arr = (hits.get(k) ?? []).filter((t) => now - t < windowMs);
    if (arr.length >= max) return void res.status(429).json({ error: 'Too many requests. Please slow down.' });
    arr.push(now); hits.set(k, arr);
    if (hits.size > 5000) for (const [key, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(key);
    next();
  };
}

/* ───────── health sampling (real data only) ───────── */
interface Sample { t: number; bot: 0 | 1; db: 0 | 1; guilds: number | null; ping: number | null }
const SAMPLE_MS = 5 * 60_000, KEEP = 2016; // 7 days
export function startHealthSampler() {
  const take = () => {
    const s = eclipseRuntime.getStatus(), list = read<Sample[]>('health', []);
    list.push({ t: Date.now(), bot: s.state === 'ready' ? 1 : 0, db: isDbConnected() ? 1 : 0, guilds: s.state === 'ready' ? s.guildCount : null, ping: s.state === 'ready' ? s.pingMs : null });
    write('health', list.slice(-KEEP));
  };
  setTimeout(take, 15_000); // let the bot connect first so a normal boot is not recorded as an outage
  setInterval(take, SAMPLE_MS).unref();
}

export function history(days: number) {
  const now = Date.now(), from = now - days * 86_400_000, all = read<Sample[]>('health', []), list = all.filter((s) => s.t >= from);
  const since = all[0]?.t ?? null;
  // A gap longer than two intervals means the service itself was not running.
  const incidents: { start: number; end: number; kind: 'bot' | 'service' }[] = [];
  let open: { start: number; kind: 'bot' | 'service' } | null = null, down = 0;
  for (let i = 0; i < list.length; i++) {
    const s = list[i], prev = list[i - 1];
    if (prev && s.t - prev.t > SAMPLE_MS * 2.5) { incidents.push({ start: prev.t, end: s.t, kind: 'service' }); down += s.t - prev.t; }
    if (!s.bot && !open) open = { start: s.t, kind: 'bot' };
    if (s.bot && open) { incidents.push({ ...open, end: s.t }); down += s.t - open.start; open = null; }
  }
  if (open) { incidents.push({ ...open, end: now }); down += now - open.start; }
  const covered = since ? now - Math.max(since, from) : 0;
  const bucket = Math.max(1, Math.ceil(list.length / 120)), points: { t: number; bot: number; guilds: number | null; ping: number | null }[] = [];
  for (let i = 0; i < list.length; i += bucket) {
    const g = list.slice(i, i + bucket), up = g.filter((s) => s.bot), last = [...g].reverse().find((s) => s.guilds != null);
    points.push({ t: g[0].t, bot: up.length / g.length, guilds: last?.guilds ?? null, ping: up.length ? Math.round(up.reduce((n, s) => n + (s.ping ?? 0), 0) / up.length) : null });
  }
  return { since, samples: list.length, intervalMin: SAMPLE_MS / 60_000, uptimePct: covered > 0 ? Math.max(0, Math.round((1 - down / covered) * 1000) / 10) : null, incidents: incidents.slice(-20).reverse(), points };
}

/* ───────── community data ───────── */
interface Announcement { id: string; kind: 'announcement' | 'maintenance' | 'incident'; title: string; body: string; ts: number; resolvedAt?: number }
interface RoadmapItem { id: string; title: string; body: string; status: 'planned' | 'developing' | 'testing' | 'released'; ts: number }
interface FeatureRequest { id: string; title: string; body: string; ts: number; votes: string[]; owner: string }
const voter = (uid: string) => crypto.createHash('sha256').update('vote:' + uid).digest('hex').slice(0, 24); // votes and ownership are stored pseudonymised
const publicRequest = (r: FeatureRequest) => ({ id: r.id, title: r.title, body: r.body, ts: r.ts, votes: r.votes.length });

export const community = {
  list: () => read<FeatureRequest[]>('requests', []).map(publicRequest).sort((a, b) => b.votes - a.votes || b.ts - a.ts),
  mine: (uid: string) => read<FeatureRequest[]>('requests', []).filter((r) => r.votes.includes(voter(uid))).map((r) => r.id),
  add(uid: string, title: string, body: string): { ok: true; id: string } | { ok: false; error: string } {
    title = clean(title, 80); body = clean(body, 500);
    if (title.length < 4) return { ok: false, error: 'Give your request a title of at least 4 characters.' };
    const list = read<FeatureRequest[]>('requests', []), me = voter(uid), day = Date.now() - 86_400_000;
    if (list.filter((r) => r.owner === me && r.ts > day).length >= 3) return { ok: false, error: 'You can submit 3 requests per day.' };
    if (list.length >= 300) return { ok: false, error: 'The request board is full right now.' };
    if (list.some((r) => r.title.toLowerCase() === title.toLowerCase())) return { ok: false, error: 'A request with that title already exists. Vote for it instead.' };
    const r: FeatureRequest = { id: id(), title, body, ts: Date.now(), votes: [me], owner: me };
    write('requests', [...list, r]); return { ok: true, id: r.id };
  },
  vote(uid: string, rid: string): { ok: true; voted: boolean; votes: number } | { ok: false; error: string } {
    const list = read<FeatureRequest[]>('requests', []), r = list.find((x) => x.id === rid); if (!r) return { ok: false, error: 'Request not found.' };
    const me = voter(uid), has = r.votes.includes(me); r.votes = has ? r.votes.filter((v) => v !== me) : [...r.votes, me];
    write('requests', list); return { ok: true, voted: !has, votes: r.votes.length };
  },
};

/* ───────── assistant ───────── */
const SYSTEM = () => {
  const o = commandsOverview();
  const groups = o.categories.map((c) => `${c.label}: ${c.groups.map((g) => `/${g.root} (${g.desc})`).join('; ')}`).join('\n');
  return `You are the ECLIPSE website assistant for a Discord moderation, security and community bot. Answer only about ECLIPSE and its setup, using the command groups below. Be concise (under 150 words), give exact command names when you know them, and say plainly when you are unsure instead of guessing. You are read-only: you cannot run commands, change settings or access any server, so never claim you did. Never ask for or accept tokens, secrets or passwords; if a user shares one, tell them to reset it. Setup order: invite the bot, put its role above managed roles, /setup start, /logs autosetup, /antinuke panel, /backup create.\n\nCommand groups:\n${groups}`.slice(0, 9000);
};

/* ───────── server showcase: name, icon and member count only, minus servers the operator hid ───────── */
interface Showcase { id: string; name: string; icon: string | null; members: number }
const hiddenIds = () => read<string[]>('showcaseHidden', []);
function guildList(): Showcase[] {
  const c = eclipseRuntime.getClient(); if (!c?.isReady()) return [];
  return [...c.guilds.cache.values()].filter((g) => g.memberCount > 0).map((g) => ({ id: g.id, name: g.name.slice(0, 60), icon: g.iconURL({ size: 64, extension: 'png' }), members: g.memberCount })).sort((a, b) => b.members - a.members);
}
let showcaseMemo: { at: number; items: Omit<Showcase, 'id'>[] } | null = null;

export function registerSiteApi(app: Express, requireOperator: (req: Request, res: Response, next: NextFunction) => void) {
  app.get('/api/public/showcase', limit('show', 60), (_req, res) => {
    if (!showcaseMemo || Date.now() - showcaseMemo.at > 60_000) { const h = new Set(hiddenIds()); showcaseMemo = { at: Date.now(), items: guildList().filter((g) => !h.has(g.id)).slice(0, 30).map(({ id: _id, ...rest }) => rest) }; }
    res.setHeader('Cache-Control', 'public, max-age=300'); res.json({ items: showcaseMemo.items });
  });
  app.get('/api/operator/showcase', requireOperator, (_req, res) => { const h = new Set(hiddenIds()); res.json({ items: guildList().map((g) => ({ ...g, hidden: h.has(g.id) })) }); });
  app.post('/api/operator/showcase', requireOperator, (req, res) => {
    const gid = clean(req.body?.id, 30), hide = req.body?.hidden === true; if (!/^\d{5,25}$/.test(gid)) return void res.status(400).json({ error: 'Invalid server id.' });
    write('showcaseHidden', hide ? [...new Set([...hiddenIds(), gid])] : hiddenIds().filter((x) => x !== gid)); showcaseMemo = null; res.json({ ok: true });
  });
  app.get('/api/public/history', limit('hist', 60), (req, res) => { res.setHeader('Cache-Control', 'public, max-age=30'); res.json(history(Number(req.query.days) === 1 ? 1 : 7)); });
  app.get('/api/public/announcements', limit('ann', 60), (_req, res) => { res.setHeader('Cache-Control', 'public, max-age=30'); res.json({ items: read<Announcement[]>('announcements', []).sort((a, b) => b.ts - a.ts) }); });
  app.get('/api/public/community', limit('com', 60), (_req, res) => res.json({ requests: community.list(), roadmap: read<RoadmapItem[]>('roadmap', []).sort((a, b) => b.ts - a.ts) }));

  app.post('/api/public/assistant', limit('ai', 8), async (req, res) => {
    if (!aiConfigured()) return void res.status(503).json({ error: 'The assistant is not configured on this deployment.' });
    const q = clean(req.body?.message, 800); if (!q) return void res.status(400).json({ error: 'Ask a question first.' });
    const prior = Array.isArray(req.body?.history) ? req.body.history.slice(-4).map((m: any) => `${m?.role === 'assistant' ? 'Assistant' : 'User'}: ${clean(m?.text, 600)}`).join('\n') : '';
    const r = await callAI(SYSTEM(), `${prior ? prior + '\n' : ''}User: ${q}`);
    res.status(r.ok ? 200 : 502).json(r.ok ? { reply: r.text } : { error: 'The assistant could not answer right now. Try again shortly.' }); // upstream detail stays in the server
  });

  app.post('/api/public/client-error', limit('cerr', 10), (req, res) => { console.warn('[client-error]', clean(req.body?.route, 60), clean(req.body?.message, 200)); res.json({ ok: true }); });

  // Operator-only management (same secret-key session as the console).
  const op = '/api/operator';
  app.post(`${op}/announcements`, requireOperator, (req, res) => {
    const kind = ['announcement', 'maintenance', 'incident'].includes(req.body?.kind) ? req.body.kind : 'announcement', title = clean(req.body?.title, 100), body = clean(req.body?.body, 600);
    if (title.length < 3) return void res.status(400).json({ error: 'Title is too short.' });
    write('announcements', [...read<Announcement[]>('announcements', []), { id: id(), kind, title, body, ts: Date.now() }].slice(-100)); res.json({ ok: true });
  });
  app.post(`${op}/announcements/:id/resolve`, requireOperator, (req, res) => { const l = read<Announcement[]>('announcements', []); const a = l.find((x) => x.id === req.params.id); if (!a) return void res.status(404).json({ error: 'Not found.' }); a.resolvedAt = Date.now(); write('announcements', l); res.json({ ok: true }); });
  app.delete(`${op}/announcements/:id`, requireOperator, (req, res) => { write('announcements', read<Announcement[]>('announcements', []).filter((x) => x.id !== req.params.id)); res.json({ ok: true }); });
  app.post(`${op}/roadmap`, requireOperator, (req, res) => {
    const status = ['planned', 'developing', 'testing', 'released'].includes(req.body?.status) ? req.body.status : null, title = clean(req.body?.title, 100), body = clean(req.body?.body, 400);
    if (!status || title.length < 3) return void res.status(400).json({ error: 'A title and a valid status are required.' });
    const l = read<RoadmapItem[]>('roadmap', []), ex = l.find((x) => x.id === req.body?.id);
    if (ex) Object.assign(ex, { title, body, status }); else l.push({ id: id(), title, body, status, ts: Date.now() });
    write('roadmap', l.slice(-100)); res.json({ ok: true });
  });
  app.delete(`${op}/roadmap/:id`, requireOperator, (req, res) => { write('roadmap', read<RoadmapItem[]>('roadmap', []).filter((x) => x.id !== req.params.id)); res.json({ ok: true }); });
  app.delete(`${op}/requests/:id`, requireOperator, (req, res) => { write('requests', read<FeatureRequest[]>('requests', []).filter((x) => x.id !== req.params.id)); res.json({ ok: true }); });
}
