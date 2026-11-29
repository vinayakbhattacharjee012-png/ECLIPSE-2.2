import type { Client } from 'discord.js';
import { loadModule } from '../../core/modules.ts';
import { catalog } from '../../registry/defs.ts';
import type { HCtx, Handler, Module } from '../../core/types.ts';
import { panel, rows } from '../../ui/componentsV2.ts';
import { ALIASES } from './aliases.ts';

/** Mention/intro card: shown when the bot is pinged directly. */
export const introCard = (client: Client) => panel({ title: `Hi, I'm ${client.user?.username ?? 'Eclipse'}!`, icon: 'shield', thumbnail: true, accent: 0x5865f2,
  body: [
    "I'm your server's **moderation, automod, utility and fun** bot. Run commands with **/** or prefix **e.** (customizable with `/prefix set`).",
    '**Core features**\n> **Moderation:** e.kick e.ban e.timeout e.warn e.jail e.purge · e.dashboard\n> **Logs & Giveaways:** e.logs panel · e.giveaway start\n> **Utility & Fun:** e.ping e.help e.userinfo e.afk e.poll e.8ball e.rps',
    '**All commands:** `/commands` or `e.help`',
    rows([['Latency', `${client.ws.ping} ms`], ['Servers', client.guilds.cache.size]]),
  ] });

export const H: Record<string, Handler> = {
  'ping.ping': async (c: HCtx) => panel({ title: '🏓 Pong!', icon: 'shield', accent: 0x57f287, body: [rows([['Latency', `${c.client.ws.ping} ms`], ['Servers', c.client.guilds.cache.size]])] }),
  'commands.commands': async () => {
    const roots = [...new Set(catalog.bases.map((b) => b.root))].sort();
    return panel({ title: 'Commands', icon: 'shield', body: [roots.map((r) => `\`/${r}\``).join(' · ') + '\n-# Use `/` or prefix `e.` · run `e.help <cmd>` for usage.'] });
  },
};
for (const a of ALIASES) H[`${a.root}.${a.name}`] = async (c) => {
  const h = (await loadModule(a.to[0])).H[a.to[1]];
  return h ? h(c) : '⚠️ Feature not wired.';
};

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m) => {
    if (!m.inGuild() || m.author.bot || !d.client.user || !m.mentions.has(d.client.user)) return;
    if (d.limiter.cooldown(`mention:${m.channelId}`, 10_000)) return;
    await m.reply({ ...introCard(d.client), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
  });
};
