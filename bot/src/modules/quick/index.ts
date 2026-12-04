import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type Client } from 'discord.js';
import { loadModule } from '../../core/modules.ts';
import { catalog } from '../../registry/defs.ts';
import type { HCtx, Handler, Module } from '../../core/types.ts';
import { gate, refuse } from '../../core/guard.ts';
import { panel, rows } from '../../ui/componentsV2.ts';
import { ALIASES } from './aliases.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { getGuildPrefix } from '../prefix/index.ts';
import { helpView, inviteUrl, supportUrl } from '../help/index.ts';

/** The six feature tiles of the home card and the help module each one opens. */
export const FEATURES = [
  { id: 'mod', label: 'Moderation', emoji: EM.security.shield, line: 'Kick, ban, timeout · AutoMod · anti-raid and spam' },
  { id: 'automation', label: 'Automation', emoji: EM.information.settings, line: 'Auto replies, welcome cards · self roles and more' },
  { id: 'util', label: 'Utility & Fun', emoji: EM.community.giveaway, line: 'Polls, giveaways · XP and levels · fun commands' },
  { id: 'logging', label: 'Logs & Audits', emoji: EM.information.logs, line: 'Complete logs · action tracking · server insights' },
  { id: 'dash', label: 'Dashboard', emoji: EM.information.server, line: 'Manage everything from one in-server panel' },
  { id: 'tickets', label: 'Extra Features', emoji: EM.community.ticket, line: 'Tickets, suggestions · embed builder and more' },
] as const;
const upFor = (sec: number) => { const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
const pingWord = (ms: number) => (ms < 0 ? 'starting' : ms < 150 ? '🟢 Excellent' : ms < 300 ? '🟢 Good' : ms < 600 ? '🟡 Slow' : '🔴 Lagging');

/** Home card, shown when the bot is mentioned: who Eclipse is, the six feature areas as buttons, live stats and links. Every number is live. */
export const introCard = (client: Client, prefix = 'e.') => {
  const ms = Math.round(client.ws.ping), tiles = FEATURES.map((f) => new ButtonBuilder().setCustomId(`quick:home:${f.id}`).setLabel(f.label).setEmoji(f.emoji).setStyle(f.id === 'dash' ? ButtonStyle.Primary : ButtonStyle.Secondary));
  const links = [new ButtonBuilder().setCustomId('quick:home:all').setLabel('All Commands').setEmoji(EM.information.spellbook).setStyle(ButtonStyle.Primary),
    ...[supportUrl() && new ButtonBuilder().setLabel('Support').setStyle(ButtonStyle.Link).setURL(supportUrl()!), inviteUrl() && new ButtonBuilder().setLabel('Invite').setStyle(ButtonStyle.Link).setURL(inviteUrl()!)].filter(Boolean) as ButtonBuilder[]];
  return panel({ title: `Hi, I'm ${client.user?.username ?? 'Eclipse'}!`, badge: `-# ✦ ECLIPSE 2.2 · 🟢 Online\n*Your all-in-one Discord companion!*`, icon: 'shield', thumbnail: true, accent: COLOR.brand, dividers: true,
    body: [
      `I'm your server's **moderation**, automation, utility and fun bot. Run commands with \`/\` or the prefix \`${prefix}\` (change it with \`/prefix set\`).`,
      `**✦ Core features** · tap one to open it\n${FEATURES.map((f) => `${f.emoji} **${f.label}** — ${f.line}`).join('\n')}`,
      rows([['Latency', `${ms < 0 ? '—' : `${ms} ms`} · ${pingWord(ms)}`], ['Servers', client.guilds.cache.size], ['Up for', upFor(process.uptime())]]),
    ],
    controls: [new ActionRowBuilder<ButtonBuilder>().addComponents(tiles.slice(0, 3)), new ActionRowBuilder<ButtonBuilder>().addComponents(tiles.slice(3)), new ActionRowBuilder<ButtonBuilder>().addComponents(links)],
    footer: `${sig('Security v2.0')} · built for our community · use \`/commands\` or \`${prefix}help\` for everything` });
};

export const H: Record<string, Handler> = {
  'ping.ping': async (c: HCtx) => panel({ title: '🏓 Pong!', icon: 'shield', accent: 0x10b981, body: [rows([['Latency', `${c.client.ws.ping} ms`], ['Servers', c.client.guilds.cache.size]])] }),
  'commands.commands': async () => (await import('../help/index.ts')).allView(0),
};
for (const a of ALIASES) H[`${a.root}.${a.name}`] = async (c) => {
  const h = (await loadModule(a.to[0])).H[a.to[1]];
  return h ? h(c) : '⚠️ Feature not wired.';
};

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m) => {
    if (!m.inGuild() || m.author.bot || !d.client.user || !m.mentions.has(d.client.user)) return;
    if (d.limiter.cooldown(`mention:${m.channelId}`, 10_000)) return;
    await m.reply({ ...introCard(d.client, getGuildPrefix(d.store, m.guildId)), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
  });
};

/** Home card buttons: each opens its area privately for whoever pressed it. The dashboard keeps its staff-rank check. */
export const component: Module['component'] = async (i, d) => {
  const [, kind, target] = String(i.customId).split(':'); if (kind !== 'home') return;
  const prefix = getGuildPrefix(d.store, i.guildId), who = i.member?.displayName ?? i.user.username;
  if (target === 'dash') {
    const why = gate(d, i, { feature: 'dashboard.open', module: 'security', tier: 1, ms: 1500 }); if (why) return void refuse(i, why);
    const { render } = await import('../security/dashboard.ts'), { staffTier } = await import('../staff/tiers.ts');
    return void i.reply(render('overview', d, i.guild, staffTier(d.store, i.guild, i.member)));
  }
  const view = helpView(who, target === 'all' ? 'home' : target, 0, prefix);
  return void i.reply({ ...view, flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
};
