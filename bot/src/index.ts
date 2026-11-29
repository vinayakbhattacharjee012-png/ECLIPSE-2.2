import { ActivityType, Client, GatewayIntentBits as G, Options, Partials, MessageFlags } from 'discord.js';
import { getEnv } from './core/env.ts';
import { Store } from './storage/store.ts';
import { Limiter } from './core/limiter.ts';
import { catalog } from './registry/defs.ts';
import { HOOK_MODULES, loadModule } from './core/modules.ts';
import { autoDefer, direct, exec, findEntry, respond, resolveRun } from './core/dispatch.ts';
import { startScheduler } from './core/scheduler.ts';
import type { Deps } from './core/types.ts';
import { registerCommands } from './core/register.ts';
import { createServer } from 'node:http';
import { moduleOff, scopedClient } from './core/scope.ts';

const env = getEnv();
if (!env.token) { console.error('DISCORD_TOKEN is not set. Copy .env.example to .env and fill it in.'); process.exit(1); }

const client = new Client({
  // MessageContent + GuildMembers are privileged intents: enable them in the Developer Portal.
  intents: [G.Guilds, G.GuildMembers, G.GuildMessages, G.MessageContent, G.GuildModeration, G.GuildWebhooks, G.GuildMessageReactions, G.GuildVoiceStates, G.GuildInvites],
  partials: [Partials.Message, Partials.Reaction, Partials.Channel],
  makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 50, PresenceManager: 0, ReactionManager: 0, GuildScheduledEventManager: 0, VoiceStateManager: 0, GuildInviteManager: 0, GuildEmojiManager: 0, GuildStickerManager: 0, StageInstanceManager: 0, ThreadManager: 0, ThreadMemberManager: 0, ReactionUserManager: 0 }),
  sweepers: {
    ...Options.DefaultSweeperSettings,
    messages: { interval: 300, lifetime: 600 },
    // Hourly: forget cached users and members (never the bot or the owner). Features fetch what they need on demand.
    users: { interval: 3600, filter: () => (u) => u.id !== u.client.user?.id },
    guildMembers: { interval: 3600, filter: () => (m) => m.id !== m.client.user?.id && m.id !== m.guild.ownerId },
  },
});
const deps: Deps = { client, store: new Store(`${env.dataDir}/eclipse.json`), limiter: new Limiter() };

// Web hosts (e.g. Render free web service) need an open port and a URL for an uptime pinger.
if (process.env.PORT) createServer((_, r) => r.end('eclipse ok')).listen(Number(process.env.PORT));

const syncPresence = () => {
  const n = client.guilds.cache.size;
  client.user?.setPresence({
    status: 'online',
    activities: [{ name: `${n.toLocaleString()} ${n === 1 ? 'server' : 'servers'} · /help`, type: ActivityType.Watching }],
  });
};

client.once('clientReady', async () => {
  syncPresence();
  if (process.env.AUTO_REGISTER_COMMANDS === '1') console.log(await registerCommands().catch((e) => `command registration failed: ${e.message}`));
  for (const m of HOOK_MODULES) (await loadModule(m)).hook?.({ ...deps, client: scopedClient(client, m, deps.store) });
  startScheduler(deps);
  console.log(`Eclipse ready as ${client.user!.tag} · ${catalog.size.toLocaleString()} indexed entries · ${catalog.bases.length} handlers`);
});

client.on('guildCreate', syncPresence);
client.on('guildDelete', syncPresence);

client.on('interactionCreate', async (i) => {
  try {
    if (i.isAutocomplete()) {
      const q = i.options.getFocused();
      return void i.respond(catalog.search(q, 25).map((e) => ({ name: e.name.slice(0, 100), value: i.options.getFocused(true).name === 'query' ? e.name.slice(0, 100) : String(e.id) }))).catch(() => {});
    }
    if (i.isChatInputCommand() || i.isContextMenuCommand()) {
      if (!i.inCachedGuild()) return void i.reply({ content: 'Use this in a server.', flags: MessageFlags.Ephemeral });
      let base = i.isChatInputCommand() ? catalog.base(i.commandName, i.options.getSubcommand(false) ?? i.commandName) : catalog.bases.find((b) => b.ctx?.label === i.commandName);
      if (!base) return void i.reply({ content: 'Unknown command (re-run `npm run deploy`).', flags: MessageFlags.Ephemeral });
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
      const m = i.customId.split(':')[0];
      if (m === 'cf') return; // confirmation buttons are awaited inline
      const mod = await loadModule(m).catch(() => null);
      if (i.guildId && moduleOff(deps.store, i.guildId, m)) return void i.reply({ content: `⛔ Module \`${m}\` is disabled on this server.`, flags: MessageFlags.Ephemeral });
      return void (await mod?.component?.(i, deps));
    }
  } catch (e) {
    console.error('[interaction]', e);
    if (i.isRepliable()) { const p = { content: '⚠️ Something went wrong.', flags: MessageFlags.Ephemeral } as const; (i.deferred || i.replied ? i.followUp(p) : i.reply(p)).catch(() => {}); }
  }
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { await deps.store.flushAsync(); void client.destroy(); process.exit(0); });
await deps.store.load(); // saved data must be in memory before the bot handles anything
void client.login(env.token);
