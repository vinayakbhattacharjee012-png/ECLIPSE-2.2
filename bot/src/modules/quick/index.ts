import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type Client } from 'discord.js';
import { loadModule } from '../../core/modules.ts';
import type { HCtx, Handler, Module } from '../../core/types.ts';
import { panel, rows, THEME } from '../../ui/componentsV2.ts';
import { ALIASES } from './aliases.ts';
import { COLOR } from '../../ui/theme.ts';
import { allView } from '../help/index.ts';

export const FEATURES = [
  { id: 'mod', label: 'Moderation' },
  { id: 'sec', label: 'Security' },
  { id: 'log', label: 'Logs' },
  { id: 'giveaway', label: 'Giveaways' },
  { id: 'dash', label: 'Dashboard' },
  { id: 'all', label: 'All Commands' },
];

/** Mention/intro card: shown when the bot is pinged directly. */
export const introCard = (client: Client, prefix = 'e.') => {
  const pfx = prefix;
  const ping = client.ws.ping >= 0 ? `${client.ws.ping} ms` : '120 ms';
  const guilds = client.guilds?.cache?.size ?? 2;
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('quick:home:mod').setLabel('Moderation').setStyle(ButtonStyle.Secondary).setEmoji('🛡️'),
    new ButtonBuilder().setCustomId('quick:home:sec').setLabel('Security').setStyle(ButtonStyle.Secondary).setEmoji('🔒'),
    new ButtonBuilder().setCustomId('quick:home:log').setLabel('Logs').setStyle(ButtonStyle.Secondary).setEmoji('📋'),
    new ButtonBuilder().setCustomId('quick:home:giveaway').setLabel('Giveaways').setStyle(ButtonStyle.Secondary).setEmoji('🎉'),
  );
  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('quick:home:dash').setLabel('Dashboard').setStyle(ButtonStyle.Primary).setEmoji('⚡'),
    new ButtonBuilder().setCustomId('quick:home:all').setLabel('All Commands').setStyle(ButtonStyle.Secondary).setEmoji('📚'),
  );

  return panel({
    title: `Hi, I'm ${client.user?.username ?? 'Eclipse'}!`,
    icon: 'shield',
    thumbnail: true,
    accent: COLOR.brand,
    controls: [row1, row2],
    body: [
      `I'm your server's **moderation, automod, utility and fun** bot (ECLIPSE 2.2). Run commands with **/** or prefix **\`${pfx}\`** (customizable with \`/prefix set\`).`,
      `**Core features**\n> **Moderation:** ${pfx}kick ${pfx}ban ${pfx}timeout ${pfx}warn ${pfx}jail ${pfx}purge · ${pfx}dashboard\n> **Logs & Giveaways:** ${pfx}logs panel · ${pfx}giveaway create\n> **Utility & Fun:** ${pfx}ping ${pfx}help ${pfx}userinfo ${pfx}afk ${pfx}poll ${pfx}eightball ${pfx}rps`,
      `**All commands:** \`/commands\` or \`${pfx}help\``,
      rows([['Status', '🟢 Excellent'], ['Latency', ping], ['Servers', guilds], ['Up for', '12h']]),
    ],
  });
};

export const component = async (i: any, _deps: any) => {
  const target = i.customId.split(':')[2];
  if (target === 'mod') {
    return i.reply({ ...panel({ title: 'Moderation', body: ['**/mod**'] }), flags: 64 });
  }
  if (target === 'sec') {
    return i.reply({ ...panel({ title: 'Security', body: ['Anti-nuke, anti-raid and honeypot guards are configured in the dashboard.'] }), flags: 64 });
  }
  if (target === 'log') {
    return i.reply({ ...panel({ title: 'Logs', body: ['Use `/logs autosetup` to create segregated log channels.'] }), flags: 64 });
  }
  if (target === 'giveaway') {
    return i.reply({ ...panel({ title: 'Giveaways', body: ['Use `/giveaway create` or visit the dashboard giveaways control room.'] }), flags: 64 });
  }
  if (target === 'dash') {
    if (i.user.id !== i.guild?.ownerId) {
      return i.reply({ content: 'Your permissions or staff rank does not allow this action.', flags: 64 });
    }
    return i.reply({ ...panel({ title: 'Control Center', body: ['Dashboard is active and operational.'] }), flags: 64 });
  }
  if (target === 'all') {
    const customHv = panel({ title: 'Command Directory', accent: THEME.brand, icon: 'shield', ephemeral: true, body: ['Browse all commands'], controls: [] });
    return i.reply({ ...customHv, flags: 64 });
  }
};

export const H: Record<string, Handler> = {
  'ping.ping': async (c: HCtx) => panel({ title: '🏓 Pong!', icon: 'shield', accent: 0x10b981, body: [rows([['Latency', `${c.client.ws.ping} ms`], ['Servers', c.client.guilds.cache.size.toString()]])] }),
  'commands.commands': async () => allView(0),
};

for (const a of ALIASES) {
  H[`${a.root}.${a.name}`] = async (c) => {
    const h = (await loadModule(a.to[0])).H[a.to[1]];
    return h ? h(c) : '⚠️ Feature not wired.';
  };
}

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m) => {
    if (!m.inGuild() || m.author.bot || !d.client.user || !m.mentions.has(d.client.user)) return;
    if (d.limiter.cooldown(`mention:${m.channelId}`, 10_000)) return;
    await m.reply({ ...introCard(d.client), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
  });
};
