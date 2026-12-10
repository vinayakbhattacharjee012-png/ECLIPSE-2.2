// Web dashboard: "Log in with Discord", then manage any server you own or have Manage Server in.
import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { getEnv } from './bot/src/core/env.ts';
import { eclipseRuntime } from './bot/src/runtime.ts';
import * as auto from './bot/src/web/automation.ts';
import * as doom from './bot/src/modules/doomsday/index.ts';
import { applyPatch, canManage, readSettings } from './bot/src/web/dashboard.ts';
import * as mod from './bot/src/web/modules.ts';
import * as insights from './bot/src/web/insights.ts';
import * as ctl from './bot/src/web/control.ts';
import * as setup from './bot/src/web/setup.ts';
import * as modc from './bot/src/web/modcenter.ts';
import * as cfgh from './bot/src/web/confighist.ts';
import * as stasks from './bot/src/web/stafftasks.ts';
import * as cmdos from './bot/src/web/commandos.ts';
import * as dir from './bot/src/web/directory.ts';

interface Session { uid: string; name: string; avatar: string | null; exp: number; csrf: string }
// Sessions live in the store (survives restarts), keyed by a hash so a leaked snapshot can't be replayed as a cookie.
// shortcut: rate-limit hits stay in memory; storing them would flush the whole snapshot on every request.
const hits = new Map<string, number[]>();
const sidKey = (sid: string) => crypto.createHash('sha256').update(sid).digest('hex');
const sessions = {
  get: (sid: string) => (sid ? eclipseRuntime.getStore().get<Session>('dashSession', sidKey(sid)) : undefined),
  set: (sid: string, s: Session) => eclipseRuntime.getStore().set('dashSession', sidKey(sid), s),
  delete: (sid: string) => { if (sid) eclipseRuntime.getStore().del('dashSession', sidKey(sid)); },
};
const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const WEEK = 7 * 86_400_000, API = 'https://discord.com/api/v10';

const cookies = (req: Request) => Object.fromEntries((req.headers.cookie ?? '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; }));
const isHttps = (req: Request) => req.secure || String(req.headers['x-forwarded-proto'] ?? '').split(',')[0] === 'https';
const setCookie = (req: Request, res: Response, name: string, value: string, maxAgeSec: number) =>
  res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${isHttps(req) ? '; Secure' : ''}`);
const baseUrl = (req: Request) => (process.env.DASHBOARD_URL?.trim().replace(/\/+$/, '') || `${isHttps(req) ? 'https' : 'http'}://${req.headers['x-forwarded-host'] ?? req.headers.host}`);
const secret = () => process.env.DISCORD_CLIENT_SECRET?.trim() ?? '';
const session = (req: Request): Session | null => { const s = sessions.get(cookies(req).dash_sid ?? ''); if (!s || s.exp < Date.now()) return null; return s; };
/** 40 requests per 10 seconds per session is plenty for a person clicking toggles. */
const limited = (sid: string) => { const now = Date.now(), a = (hits.get(sid) ?? []).filter((t) => t > now - 10_000); a.push(now); hits.set(sid, a); return a.length > 40; };

async function memberFor(guildId: string, uid: string) {
  const c = eclipseRuntime.getClient(), g = c?.isReady() ? c.guilds.cache.get(guildId) : undefined; if (!g) return null;
  const m = g.members.cache.get(uid) ?? (await g.members.fetch(uid).catch(() => null)); return m && canManage(g, m) ? { g, m } : null;
}

export function registerDashboard(app: Express) {
  app.get('/api/dash/me', (req, res) => {
    const s = session(req); res.json({ configured: !!(getEnv().clientId && secret()), user: s ? { id: s.uid, name: s.name, avatar: s.avatar } : null, csrf: s?.csrf ?? null });
  });

  app.get('/api/dash/login', (req, res) => {
    const clientId = getEnv().clientId; if (!clientId || !secret()) return void res.status(503).send('Dashboard login is not set up: add CLIENT_ID and DISCORD_CLIENT_SECRET to the bot secrets.');
    const state = crypto.randomBytes(16).toString('hex'); setCookie(req, res, 'dash_state', state, 600);
    const q = new URLSearchParams({ client_id: clientId, redirect_uri: `${baseUrl(req)}/api/dash/callback`, response_type: 'code', scope: 'identify', state, prompt: 'none' });
    res.redirect(`https://discord.com/oauth2/authorize?${q}`);
  });

  app.get('/api/dash/callback', async (req, res) => {
    const state = String(req.query.state ?? ''), code = String(req.query.code ?? ''), want = cookies(req).dash_state;
    setCookie(req, res, 'dash_state', '', 0);
    if (!code || !state || !want || state.length !== want.length || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(want))) return void res.redirect('/#/dashboard?error=state');
    try {
      const tok = await fetch(`${API}/oauth2/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: getEnv().clientId ?? '', client_secret: secret(), grant_type: 'authorization_code', code, redirect_uri: `${baseUrl(req)}/api/dash/callback` }) });
      if (!tok.ok) return void res.redirect('/#/dashboard?error=login');
      const { access_token } = (await tok.json()) as { access_token: string };
      const me = await fetch(`${API}/users/@me`, { headers: { Authorization: `Bearer ${access_token}` } }); if (!me.ok) return void res.redirect('/#/dashboard?error=login');
      const u = (await me.json()) as { id: string; username: string; global_name?: string; avatar?: string };
      const sid = crypto.randomBytes(32).toString('base64url');
      sessions.set(sid, { uid: u.id, name: u.global_name || u.username, avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : null, exp: Date.now() + WEEK, csrf: crypto.randomBytes(24).toString('base64url') });
      setCookie(req, res, 'dash_sid', sid, WEEK / 1000); res.redirect('/#/dashboard');
    } catch { res.redirect('/#/dashboard?error=login'); }
  });

  app.post('/api/dash/logout', (req, res) => { sessions.delete(cookies(req).dash_sid ?? ''); setCookie(req, res, 'dash_sid', '', 0); res.json({ ok: true }); });

  // Everything below needs a logged-in person; permissions are re-checked through the bot on every call.
  app.use('/api/dash/', (req, res, next) => {
    const s = session(req); if (!s) return void res.status(401).json({ error: 'Log in first.' });
    if (limited(cookies(req).dash_sid)) return void res.status(429).json({ error: 'Too many requests. Slow down.' });
    if (req.method !== 'GET' && req.headers['x-eclipse-dash'] !== '1') return void res.status(403).json({ error: 'Missing dashboard header.' }); // blocks cross-site form posts
    if (req.method !== 'GET' && !same(String(req.headers['x-eclipse-csrf'] ?? ''), s.csrf ?? '')) return void res.status(403).json({ error: 'Session check failed. Reload the page.' });
    (res.locals as any).s = s; next();
  });

  app.get('/api/dash/guilds', async (_req, res) => {
    const c = eclipseRuntime.getClient(); if (!c?.isReady()) return void res.status(503).json({ error: 'The bot is offline right now.' });
    const uid = (res.locals as any).s.uid, out = [];
    for (const g of [...c.guilds.cache.values()].slice(0, 200)) {
      const m = g.members.cache.get(uid) ?? (await g.members.fetch(uid).catch(() => null));
      if (m && canManage(g, m)) out.push({ id: g.id, name: g.name, icon: g.iconURL({ size: 128 }), members: g.memberCount });
    }
    res.json({ guilds: out });
  });

  app.get('/api/dash/guild/:id', async (req, res) => {
    const x = await memberFor(req.params.id, (res.locals as any).s.uid); if (!x) return void res.status(404).json({ error: 'Server not found, or you cannot manage it.' });
    res.json(readSettings(eclipseRuntime.getStore(), x.g, x.m));
  });

  app.patch('/api/dash/guild/:id', async (req, res) => {
    const x = await memberFor(req.params.id, (res.locals as any).s.uid); if (!x) return void res.status(404).json({ error: 'Server not found, or you cannot manage it.' });
    const r = applyPatch(eclipseRuntime.getStore(), eclipseRuntime.getClient(), x.g, x.m, req.body);
    if (!r.ok) return void res.status(400).json({ error: r.error });
    res.json(readSettings(eclipseRuntime.getStore(), x.g, x.m));
  });

  // ── Modules: giveaways, leveling, jail, quarantine. Every call re-checks the member through the bot. ──
  type Ctx = { g: any; m: any; d: { store: any; client: any } };
  const route = (method: 'get' | 'post' | 'put', path: string, fn: (x: Ctx, req: Request) => Promise<any> | any) =>
    (app as any)[method](`/api/dash/guild/:id${path}`, async (req: Request, res: Response) => {
      const x = await memberFor(req.params.id, (res.locals as any).s.uid); if (!x) return void res.status(404).json({ error: 'Server not found, or you cannot manage it.' });
      try {
        const r = await fn({ ...x, d: { store: eclipseRuntime.getStore(), client: eclipseRuntime.getClient() } }, req);
        if (r && r.ok === false) return void res.status(400).json({ error: r.error });
        res.json(r && 'ok' in r ? (r.data ?? { ok: true }) : r);
      } catch (e) { console.error('[dashboard]', e); res.status(500).json({ error: 'Something went wrong. Try again.' }); }
    });
  route('get', '/meta', ({ g }) => mod.guildMeta(g));
  route('get', '/members', ({ g }, req) => mod.searchMembers(g, String(req.query.q ?? '')));
  route('get', '/modcenter', ({ d, g }) => modc.overview(d, g));
  route('post', '/modcenter/config', ({ d, g, m }, req) => modc.configure(d, g, m, req.body ?? {}));
  route('get', '/modcenter/member', ({ d, g }, req) => modc.member(d, g, String(req.query.q ?? '')));
  route('post', '/modcenter/requests/:id/:act', ({ d, g, m }, req) => req.params.act === 'cancel' ? modc.cancelReq(d, g, m, Number(req.params.id)) : req.params.act === 'approve' || req.params.act === 'deny' ? modc.decideReq(d, g, m, Number(req.params.id), req.params.act === 'approve', req.body?.note) : { ok: false, error: 'Unknown action.' });
  route('get', '/directory', ({ g, m, d }, req) => dir.list(d, g, m, { q: req.query.q, page: req.query.page }));
  route('get', '/command-os', ({ g, m, d }) => cmdos.overview(d, g, m));
  route('get', '/staff/tasks', ({ g, m, d }) => stasks.list(d, g, m));
  route('post', '/staff/tasks', ({ g, m, d }, req) => stasks.add(d, g, m, req.body ?? {}));
  route('post', '/staff/tasks/:id/done', ({ g, m, d }, req) => stasks.finish(d, g, m, Number(req.params.id)));
  route('post', '/staff/tasks/:id/remove', ({ g, m, d }, req) => stasks.drop(d, g, m, Number(req.params.id)));
  route('get', '/config/revisions', ({ d, g }) => cfgh.list(d, g));
  route('post', '/config/revisions', ({ d, g, m }, req) => cfgh.save(d, g, m, req.body?.note));
  route('get', '/config/revisions/:rev/diff', ({ d, g }, req) => cfgh.compare(d, g, Number(req.params.rev)));
  route('post', '/config/revisions/:rev/restore', ({ d, g, m }, req) => cfgh.restore(d, g, m, Number(req.params.rev), req.body?.confirm));
  route('get', '/setup', ({ d, g }) => setup.overview(d, g));
  route('post', '/setup/plan', ({ d, g }, req) => setup.plan(d, g, req.body?.preset, req.body?.modules));
  route('post', '/setup/run', ({ d, g, m }, req) => setup.run(d, g, m, req.body ?? {}));
  route('get', '/setup/runs', ({ d, g }) => setup.runs(d, g));
  route('get', '/setup/runs/:run', ({ d, g }, req) => setup.runById(d, g, String(req.params.run)));
  route('post', '/setup/runs/:run/cancel', ({ d, g, m }, req) => setup.cancel(d, g, m, String(req.params.run)));
  route('post', '/setup/runs/:run/undo', ({ d, g, m }, req) => setup.undo(d, g, m, String(req.params.run), req.body?.confirm));
  route('get', '/giveaways', ({ d, g }) => ({ giveaways: mod.listGiveaways(d, g) }));
  route('post', '/giveaways', ({ d, g, m }, req) => mod.createGiveaway(d, g, m, req.body));
  route('post', '/giveaways/:gw/end', ({ d, g, m }, req) => mod.endGiveaway(d, g, m, String(req.params.gw)));
  route('post', '/giveaways/:gw/:action', ({ d, g, m }, req) => mod.giveawayAction(d, g, m, String(req.params.gw), String(req.params.action)));
  route('get', '/giveaways-stats', ({ d, g }, req) => mod.giveawayStats(d, g, Number(req.query.days)));
  route('get', '/giveaways-export', ({ d, g }) => ({ csv: mod.giveawayCsv(d, g) }));
  route('get', '/giveaways/:gw/participants', ({ d, g }, req) => mod.participants(d, g, String(req.params.gw)));
  route('get', '/levels', ({ d, g }) => mod.levelBoard(d, g));
  route('put', '/levels', ({ d, g, m }, req) => mod.saveLevelSettings(d, g, m, req.body));
  route('put', '/levels/roles', ({ d, g, m }, req) => mod.setLevelRole(d, g, m, req.body));
  route('get', '/jail', ({ d, g }) => mod.jailList(d, g));
  route('post', '/jail', ({ d, g, m }, req) => mod.jailUser(d, g, m, req.body));
  route('post', '/jail/:uid/release', ({ d, g, m }, req) => mod.unjailUser(d, g, m, String(req.params.uid)));
  route('get', '/shield', ({ d, g, m }) => mod.shieldView(d, g, m));
  route('put', '/shield', ({ d, g, m }, req) => mod.saveShield(d, g, m, req.body));
  route('post', '/shield/whitelist', ({ d, g, m }, req) => mod.whitelistEdit(d, g, m, req.body));
  route('post', '/shield/sync', ({ d, g, m }) => mod.syncShield(d, g, m));
  // Read-only community view: events, polls and recruitment summaries (application answers are never sent to the browser).
  route('get', '/community', ({ d, g }) => {
    const rows = (c: string) => d.store.entries(c, `${g.id}:`).map(([, v]: any) => v);
    return {
      events: rows('event').map((e: any) => ({ n: e.n, title: e.title, start: e.start, cap: e.cap, going: e.going.length, wait: e.wait.length, here: e.here.length, status: e.status })).sort((a: any, b: any) => a.start - b.start),
      polls: rows('poll').map((p: any) => ({ id: p.id, q: p.q, mode: p.mode, status: p.status, end: p.end, votes: Object.keys(d.store.get('pollv', `${g.id}:${p.id}`) ?? {}).length })).sort((a: any, b: any) => b.id - a.id),
      apps: rows('app').map((a: any) => ({ id: a.id, pos: a.pos, status: a.status, ts: a.ts })).sort((a: any, b: any) => b.ts - a.ts),
    };
  });
  route('get', '/events', ({ d, g }) => ctl.eventsView(d, g));
  route('get', '/cases', ({ d, g }, req) => ctl.casesList(d, g, { search: String(req.query.search ?? ''), type: String(req.query.type ?? ''), mod: String(req.query.mod ?? ''), status: String(req.query.status ?? ''), page: Number(req.query.page) }));
  route('get', '/cases/:n', ({ d, g }, req) => ctl.caseDetail(d, g, Number(req.params.n)));
  route('post', '/cases/:n/:kind', ({ d, g, m }, req) => ctl.caseAction(d, g, m.id, Number(req.params.n), String(req.params.kind), req.body ?? {}));
  route('get', '/staffstats', ({ d, g }) => ctl.staffStats(d, g));
  route('put', '/doomsday/thresholds', ({ d, g, m }, req) => doom.webSaveThresholds(d, g, m, req.body));
  route('get', '/doomsday/report', ({ d, g, m }) => doom.webReport(d.store, g, m));
  route('get', '/doomsday', ({ d, g, m }) => doom.webView(d.store, g, m));
  route('post', '/doomsday/start', ({ d, g, m }, req) => doom.webStart(d, g, m, Number(req.body?.level), String(req.body?.reason ?? '')));
  route('post', '/doomsday/confirm', ({ d, g, m }, req) => doom.webConfirm(d, g, m, String(req.body?.nonce ?? ''), String(req.body?.typed ?? '')));
  route('get', '/incidents', ({ d, g, m }) => ctl.incidentList(d, g, m));
  route('post', '/incidents/:id/:kind', ({ d, g, m }, req) => ctl.incidentAction(d, g, m, decodeURIComponent(req.params.id), String(req.params.kind), req.body ?? {}));
  route('get', '/ticketops', ({ d, g }) => ctl.ticketOps(d, g));
  route('get', '/ticketops/ticket/:n', ({ d, g }, req) => ctl.ticketFlow(d, g, Number(req.params.n)));
  route('post', '/ticketops/ticket/:n/:kind', ({ d, g, m }, req) => ctl.ticketFlowAct(d, g, m.id, Number(req.params.n), String(req.params.kind), req.body ?? {}));
  route('put', '/ticketops/flow', ({ d, g, m }, req) => ctl.saveTicketFlow(d, g, m.id, req.body ?? {}));
  route('put', '/ticketops/sla', ({ d, g, m }, req) => ctl.saveTicketSla(d, g, m.id, req.body ?? {}));
  route('get', '/auto/catalog', () => auto.catalog());
  route('get', '/auto/overview', ({ d, g }) => auto.overview(d, g));
  route('get', '/auto/list', ({ d, g }) => auto.list(d, g));
  route('get', '/auto/history', ({ d, g }, req) => auto.history(d, g, { wf: String(req.query.wf ?? ''), status: String(req.query.status ?? ''), page: Number(req.query.page) || 1 }));
  route('get', '/auto/scheduled', ({ d, g }) => auto.scheduled(d, g));
  route('get', '/auto/settings', ({ d, g }) => auto.settings(d, g));
  route('put', '/auto/settings', ({ d, g, m }, req) => auto.saveSettings(d, g, m, req.body));
  route('get', '/auto/template/:id', ({}, req) => auto.templateDef(String(req.params.id)));
  route('post', '/auto/save', ({ d, g, m }, req) => auto.save(d, g, m, req.body));
  route('get', '/auto/wf/:wid', ({ d, g }, req) => auto.get(d, g, String(req.params.wid)));
  route('post', '/auto/wf/:wid/test', ({ d, g, m }, req) => auto.test(d, g, m, String(req.params.wid), req.body ?? {}));
  route('post', '/auto/wf/:wid/retry', ({ d, g, m }, req) => auto.retry(d, g, m, String(req.params.wid)));
  route('post', '/auto/wf/:wid/:kind', ({ d, g, m }, req) => auto.act(d, g, m, String(req.params.wid), String(req.params.kind)));
  route('get', '/secoverview', ({ d, g }) => ctl.securityOverview(d, g));
  route('get', '/control', ({ d, g }) => ctl.control(d, g));
  route('get', '/aimod', ({ d, g }) => ctl.aimodView(d, g));
  route('put', '/aimod', ({ d, g }, req) => ctl.saveAimod(d, g, req.body ?? {}));
  route('get', '/suspicious', ({ d, g }) => ctl.susList(d, g));
  route('put', '/suspicious', ({ d, g }, req) => ctl.saveSus(d, g, req.body ?? {}));
  route('post', '/suspicious/:uid/dismiss', ({ d, g }, req) => ctl.dismissSus(d, g, String(req.params.uid)));
  route('get', '/reports', ({ d, g }, req) => ctl.reports(d, g, String(req.query.period ?? 'weekly')));
  route('get', '/engage', ({ d, g }) => ctl.engage(d, g));
  route('get', '/onboarding', ({ d, g }) => ctl.onboardingView(d, g));
  route('get', '/analytics', ({ d, g }, req) => insights.analytics(d, g, Number(req.query.days)));
  route('get', '/logs', ({ g }, req) => insights.searchLogs(g, req.query as any));
  route('get', '/giveaways/history', ({ d, g }) => insights.giveawayHistory(d, g));
  route('post', '/verify/:uid/reverify', ({ d, g, m }, req) => insights.reverify(d, g, m, String(req.params.uid)));
  route('get', '/quarantine', ({ d, g }) => mod.quarantineView(d, g));
  route('put', '/quarantine', ({ d, g, m }, req) => mod.saveQuarantine(d, g, m, req.body, false));
  route('post', '/quarantine/post', ({ d, g, m }, req) => mod.saveQuarantine(d, g, m, req.body, true));
}
