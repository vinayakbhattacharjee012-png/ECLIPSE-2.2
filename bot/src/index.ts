import { keepNav } from './ui/nav.ts';
import { auditV2 } from './ui/componentsV2.ts';
import { ActivityType, Client, GatewayIntentBits as G, MessageFlags, Options, Partials, Status } from 'discord.js';
import { createServer } from 'node:http';
import { getEnv } from './core/env.ts';
import { Store } from './storage/store.ts';
import { Limiter } from './core/limiter.ts';
import { catalog } from './registry/defs.ts';
import { HOOK_MODULES, loadModule } from './core/modules.ts';
import { autoDefer, direct, exec, findEntry, guardAnswer, respond, resolveRun } from './core/dispatch.ts';
import { startScheduler, stopScheduler } from './core/scheduler.ts';
import type { Deps } from './core/types.ts';
import { registerCommands } from './core/register.ts';
import { moduleOff, scopedClient } from './core/scope.ts';
import { initPresenceManager } from './core/presence.ts';
import { flushPendingWrites, initDb, isDbConnected } from '../../src/lib/db.js';
import { DAILY_RESET_MS, getLastDailyRamReset, resetDailyRam } from './modules/cleanup/index.ts';
import { InstanceLeaseManager } from './core/lease.ts';
import { firstTime } from './core/dedupe.ts';

process.on('unhandledRejection', (reason) => console.error('[eclipse] unhandledRejection:', reason));
process.on('uncaughtException', (err) => console.error('[eclipse] uncaughtException:', err));

const env = getEnv();
if (!env.token) { console.error('DISCORD_TOKEN is not set. Copy .env.example to .env and fill it in.'); process.exit(1); }

const HEARTBEAT_MS = 5 * 60_000;
const PORT = Number(process.env.PORT || 3000);
const FATAL_CLOSE_CODES = new Set([4004, 4013, 4014]);

const client = new Client({
  // MessageContent + GuildMembers are privileged intents: enable them in the Developer Portal.
  intents: [G.Guilds, G.GuildMembers, G.GuildMessages, G.DirectMessages, G.MessageContent, G.GuildModeration, G.GuildWebhooks, G.GuildMessageReactions, G.GuildVoiceStates, G.GuildInvites],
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
const deps: Deps = { client, store: new Store(`${env.dataDir}/eclipse.json`), limiter: new Limiter() };

let shuttingDown = false;
let reconnecting = false;
// Only the instance holding the lease logs in; a standby copy stays idle so no event is answered twice.
let leased = false;
let unhealthyChecks = 0;

// Built-in lightweight HTTP health server for uptime monitors & container probes.
const healthServer = createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  if (path !== '/' && path !== '/health') { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"ok":false}'); return; }
  const rssMb = Number((process.memoryUsage().rss / 1_048_576).toFixed(1));
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({
    ok: true,
    status: client.isReady() ? 'ready' : 'connecting',
    wsStatus: Status[client.ws.status] ?? client.ws.status,
    uptimeSec: Math.floor(process.uptime()),
    guilds: client.guilds.cache.size,
    pingMs: Math.round(client.ws.ping),
    rssMb,
    storage: deps.store.backend,
    dbConnected: isDbConnected(),
    lastDailyRamReset: getLastDailyRamReset(),
  }));
});
healthServer.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') console.warn(`[health] Port ${PORT} already in use; continuing without health listener.`);
  else console.error('[health] HTTP server error:', err.message);
});
healthServer.listen(PORT, '0.0.0.0', () => console.log(`[health] Listening on http://0.0.0.0:${PORT} (/ and /health)`));

initPresenceManager(client);

const shutdown = async (signal: string, exitCode = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[eclipse] Shutting down (${signal})...`);
  clearInterval(heartbeat);
  clearInterval(dailyRamResetTimer);
  stopScheduler();
  try { await lease.stop(); } catch { /* lease not created yet: startup was interrupted */ }
  try { await deps.store.flushAsync(); } catch (e) { console.error('[eclipse] Final store flush failed:', e); }
  try { await flushPendingWrites(); } catch (e) { console.error('[eclipse] Final Supabase flush failed:', e); }
  try { await client.destroy(); } catch { /* ignore */ }
  await new Promise<void>((resolve) => healthServer.listening ? healthServer.close(() => resolve()) : resolve());
  process.exit(exitCode);
};

const reconnectGateway = async (reason: string) => {
  if (shuttingDown || reconnecting || !leased) return;
  reconnecting = true;
  console.warn(`[gateway] Attempting clean reconnect (${reason})...`);
  try {
    await client.login(env.token);
    unhealthyChecks = 0;
  } catch (err) {
    console.error('[gateway] Reconnect failed; exiting so host auto-restart creates a fresh session:', (err as Error).message);
    await shutdown('reconnect-failed', 1);
  } finally {
    reconnecting = false;
  }
};

// Runs on every login (a copy can lose the lease and take it back). Hooks attach once per client, or every event fires twice.
let hooked = false;
let registered = false;
client.on('clientReady', async () => {
  unhealthyChecks = 0;
  if (!registered) { // once per process: re-sending every command on a timer only hits Discord's rate limits
    registered = true;
    try {
      console.log(await registerCommands({ applicationId: client.user!.id, guildIds: new Set(client.guilds.cache.keys()) }));
    } catch (e: any) {
      console.warn(`[commands] Initial registration notice: ${e.message}`);
    }
  }
  if (!hooked) {
    hooked = true;
    for (const m of HOOK_MODULES) (await loadModule(m)).hook?.({ ...deps, client: scopedClient(client, m, deps.store) });
  }
  startScheduler(deps);
  console.log(`Eclipse ready as ${client.user!.tag} · ${catalog.size.toLocaleString()} indexed entries · ${catalog.bases.length} handlers`);
});

client.on('error', (err) => console.error('[gateway] client error:', err.message));
client.on('shardError', (err, id) => console.error(`[gateway] shard #${id} error:`, err.message));
client.on('shardReconnecting', (id) => console.warn(`[gateway] shard #${id} reconnecting...`));
client.on('shardResume', (id, replayed) => { unhealthyChecks = 0; console.log(`[gateway] shard #${id} resumed (${replayed} replayed).`); });
client.on('shardDisconnect', (event, id) => {
  console.warn(`[gateway] shard #${id} disconnected (code ${event.code}).`);
  if (!shuttingDown && !FATAL_CLOSE_CODES.has(event.code)) void reconnectGateway(`shardDisconnect ${event.code}`);
});

// 5-minute .ref() heartbeat keeps the event loop alive 24/7 when idle and watches gateway health.
const heartbeat = setInterval(() => {
  if (!leased) return; // standby copy: nothing to watch
  const ready = client.isReady();
  const wsStatus = client.ws.status;
  const rssMb = (process.memoryUsage().rss / 1_048_576).toFixed(1);
  console.log(`[heartbeat] ready=${ready} ws=${Status[wsStatus] ?? wsStatus} ping=${Math.round(client.ws.ping)}ms guilds=${client.guilds.cache.size} rss=${rssMb}MB storage=${deps.store.backend}`);
  if (ready && wsStatus === Status.Ready) { unhealthyChecks = 0; return; }
  unhealthyChecks += 1;
  if (unhealthyChecks === 3) void reconnectGateway(`unresponsive for ${unhealthyChecks} checks`);
  else if (unhealthyChecks > 3) void shutdown('gateway-unresponsive', 1);
}, HEARTBEAT_MS);
heartbeat.ref();

// Daily (every 24h) RAM reset: clears transient caches/maps, flushes storage, and triggers V8 GC.
const dailyRamResetTimer = setInterval(() => {
  void resetDailyRam(deps).then((res) => {
    console.log(`[ram-reset] 24h reset complete: RSS ${res.beforeRssMb}MB -> ${res.afterRssMb}MB (heap ${res.beforeHeapMb}MB -> ${res.afterHeapMb}MB, gc=${res.gcTriggered})`);
    if (process.env.DAILY_PROCESS_RESTART === '1') {
      void shutdown('daily-ram-reset', 0);
    }
  });
}, DAILY_RESET_MS);
dailyRamResetTimer.unref();

client.on('interactionCreate', async (i) => {
  if (!firstTime(i.id)) return;
  try {
    if (i.isAutocomplete()) {
      const q = i.options.getFocused();
      return void i.respond(catalog.search(q, 25).map((e) => ({ name: e.name.slice(0, 100), value: i.options.getFocused(true).name === 'query' ? e.name.slice(0, 100) : String(e.id) }))).catch(() => {});
    }
    if (i.isChatInputCommand() || i.isContextMenuCommand()) {
      if (!i.inCachedGuild()) return void i.reply({ content: 'Use this in a server.', flags: MessageFlags.Ephemeral });
      const sub = i.isChatInputCommand() ? i.options.getSubcommand(false) : null;
      let base = i.isChatInputCommand() 
        ? (catalog.base(i.commandName, sub ?? i.commandName) || catalog.search(i.commandName, 1)[0]?.base) 
        : catalog.bases.find((b) => b.ctx?.label === i.commandName);
      
      if (!base) {
        const matches = catalog.search(i.commandName, 1);
        if (matches.length > 0) {
          base = matches[0].base;
        } else {
          return void i.reply({ content: `⚠️ Command \`/${i.commandName}\` is syncing or unrecognized. Use \`/eclipse search\` to find available commands instantly.`, flags: MessageFlags.Ephemeral });
        }
      }
      const a: Record<string, any> = {};
      if (i.isChatInputCommand()) for (const s of base.opts) {
        const o = i.options.get(s.n); if (!o) continue;
        a[s.n] = s.t === 'u' ? o.user : s.t === 'r' ? o.role : s.t === 'c' ? o.channel : s.t === 'a' ? o.attachment : o.value;
      } else if (i.isUserContextMenuCommand()) { const s = base.opts.find((x) => x.t === 'u'); if (s) a[s.n] = i.targetUser; }
      else if (i.isMessageContextMenuCommand()) { const s = base.opts.find((x) => x.t === 's'); if (s) a[s.n] = i.targetMessage.content.slice(0, 4000); a._msg = i.targetMessage; }
      let entry = direct(base), args = a;
      if (base.handlerKey === 'core.eclipse.run') { // `eclipse run` → execute any registry entry/preset
        const e = findEntry(String(a.feature));
        if (!e) return void i.reply({ content: 'No such registry entry. Use `/eclipse search`.', flags: MessageFlags.Ephemeral });
        entry = e; args = await resolveRun(i.guild, e.base, e.vars, { user: a.user?.id, role: a.role?.id, channel: a.channel?.id, text: a.text, number: a.number, flag: a.flag });
      }
      const stop = autoDefer(i, !!entry.base.eph);
      const r = await exec(deps, { guild: i.guild, actor: i.member, channel: i.channel as any, interaction: i, depth: base.handlerKey === 'core.eclipse.run' ? 1 : 0 }, entry, args);
      stop(); return void (await respond(i, r));
    }
    if (i.isMessageComponent() || i.isModalSubmit()) {
      const guard = guardAnswer(i); // before any await, so the confirm prompt's own answer is seen too
      const m = i.customId.split(':')[0];
      if (m === 'cf') return; // the confirm prompt's collector answers this click; the guard acknowledges a late one
      const mod = await loadModule(m).catch(() => null);
      if (i.guildId && moduleOff(deps.store, i.guildId, m)) return void i.reply({ content: `⛔ Module \`${m}\` is disabled on this server.`, flags: MessageFlags.Ephemeral });
      keepNav(i, (top) => !auditV2(top).problems.length); // Control Center row survives a panel's own redraw
      await mod?.component?.(i, deps);
      return void guard.settle();
    }
  } catch (e: any) {
    if (e?.code === 10062 || /unknown interaction/i.test(e?.message)) return;
    console.error('[interaction]', e);
    if (i.isRepliable()) { const p = { content: '⚠️ Something went wrong.', flags: MessageFlags.Ephemeral } as const; (i.deferred || i.replied ? i.followUp(p) : i.reply(p)).catch(() => {}); }
  }
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void shutdown(sig, 0));
initDb();
await deps.store.load(); // saved data must be in memory before the bot handles anything
const lease = new InstanceLeaseManager(
  deps.store,
  async () => {
    leased = true;
    await client.login(env.token).catch((err) => { console.error('[eclipse] Initial login failed:', (err as Error).message); void shutdown('login-failed', 1); });
  },
  async () => {
    leased = false;
    stopScheduler(); // a standby copy must not run (and so consume) scheduled jobs
    await client.destroy().catch(() => {});
    console.warn('[eclipse] Another ECLIPSE copy took over the bot; this copy is on standby.');
  },
);
void lease.start();
