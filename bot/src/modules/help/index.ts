import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits as P, StringSelectMenuBuilder } from 'discord.js';
import { ROOT_DESC } from '../../core/commands.ts';
import { getEnv } from '../../core/env.ts';
import { gate, refuse } from '../../core/guard.ts';
import type { Handler, Module } from '../../core/types.ts';
import { catalog } from '../../registry/defs.ts';
import { edit, panel, rows, THEME } from '../../ui/componentsV2.ts';

export interface Cat { id: string; label: string; emoji: string; blurb: string; roots: string[] }
/** Help categories. A command group not listed here lands in "Tickets & Utility" (a test checks that none is orphaned). */
export const CATS: Cat[] = [
  { id: 'sec', label: 'Security & Anti-Nuke', emoji: '🛡️', blurb: 'Raid, nuke, scam and bot protection', roots: ['dashboard', 'antinuke', 'antiraid', 'honeypot', 'antiscam', 'webhookguard', 'botguard', 'quarantine', 'unquarantine', 'backup', 'staff', 'trust', 'logs'] },
  { id: 'mod', label: 'Moderation & Cases', emoji: '🔨', blurb: 'Bans, timeouts, warnings and cases', roots: ['mod', 'kick', 'ban', 'timeout', 'purge', 'warn', 'warnings', 'jail', 'unjail', 'automod'] },
  { id: 'ver', label: 'Verification & Join Gate', emoji: '✅', blurb: 'Who gets in, and who invited them', roots: ['verify', 'joingate', 'welcome', 'invites', 'invite-leaderboard', 'invitelog'] },
  { id: 'util', label: 'Tickets & Utility', emoji: '🎫', blurb: 'Tickets, panels, embeds and server tools', roots: ['ticket', 'panel', 'reactionrole', 'embed', 'sticky', 'autoslowmode', 'poll', 'afk', 'starboard', 'info', 'userinfo', 'botstats', 'ping', 'prefix', 'help', 'commands', 'cleanup-stale', 'admin', 'invite', 'eclipse', 'remind', 'trigger', 'workflow', 'ai'] },
  { id: 'eng', label: 'Voice & Engagement', emoji: '🎵', blurb: 'Music, games, economy and giveaways', roots: ['music', 'giveaway', 'game', 'akinator', 'economy', 'shop', 'level', 'profile', 'cointoss', '8ball', 'rps'] },
];
export const PER_PAGE = 6;
const FALLBACK = CATS[3];
export const categoryOf = (root: string): Cat => CATS.find((c) => c.roots.includes(root)) ?? FALLBACK;
export const catById = (id: string): Cat => CATS.find((c) => c.id === id) ?? CATS[0];
export const pagesFor = (n: number) => Math.max(1, Math.ceil(n / PER_PAGE));

/** Command groups of a category: listed ones in the order above, then any unlisted ones alphabetically. */
export function rootsIn(cat: Cat): string[] {
  const all = [...new Set(catalog.bases.map((b) => b.root))].filter((r) => categoryOf(r).id === cat.id);
  const rank = (r: string) => { const i = cat.roots.indexOf(r); return i < 0 ? 1e6 : i; };
  return all.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
const subsOf = (root: string) => catalog.bases.filter((b) => b.root === root && b.name !== root).map((b) => b.name);

const INVITE_PERMS = P.ViewChannel | P.SendMessages | P.EmbedLinks | P.AttachFiles | P.ReadMessageHistory | P.AddReactions | P.UseExternalEmojis | P.ManageMessages | P.ManageRoles | P.ManageChannels | P.KickMembers | P.BanMembers | P.ModerateMembers | P.ManageWebhooks | P.ViewAuditLog | P.ManageGuild | P.CreateInstantInvite;
const https = (u?: string) => (u && /^https:\/\/[^\s]+$/.test(u.trim()) ? u.trim() : undefined);
/** INVITE_URL if set, otherwise built from the public CLIENT_ID. Never invented: no id → no link. */
export function inviteUrl(env: { clientId?: string } = getEnv(), override = process.env.INVITE_URL): string | undefined {
  return https(override) ?? (env.clientId && /^\d{15,25}$/.test(env.clientId) ? `https://discord.com/oauth2/authorize?client_id=${env.clientId}&permissions=${INVITE_PERMS}&scope=bot%20applications.commands` : undefined);
}
export const supportUrl = (override = process.env.SUPPORT_URL) => https(override);

export function helpView(cat: Cat, page: number, prefix: string, links: { invite?: string; support?: string } = { invite: inviteUrl(), support: supportUrl() }) {
  const roots = rootsIn(cat), pages = pagesFor(roots.length), p = Math.min(Math.max(0, page), pages - 1);
  const lines = roots.slice(p * PER_PAGE, p * PER_PAGE + PER_PAGE).map((r) => {
    const subs = subsOf(r);
    return `**/${r}** — ${ROOT_DESC[r] ?? ''}${subs.length ? `\n> › ${subs.slice(0, 6).join(' · ')}${subs.length > 6 ? ` +${subs.length - 6}` : ''}` : ''}`;
  });
  const select = new StringSelectMenuBuilder().setCustomId('help:cat').setPlaceholder('Browse a category').addOptions(CATS.map((c) => ({ label: c.label, value: c.id, emoji: c.emoji, description: `${rootsIn(c).length} commands · ${c.blurb}`.slice(0, 100), default: c.id === cat.id })));
  const nav = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`help:pg:${cat.id}:${p - 1}`).setLabel('◀ Prev').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
    new ButtonBuilder().setCustomId('help:noop').setLabel(`Page ${p + 1}/${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId(`help:pg:${cat.id}:${p + 1}`).setLabel('Next ▶').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages - 1));
  const link = [links.support && new ButtonBuilder().setLabel('Support').setStyle(ButtonStyle.Link).setURL(links.support), links.invite && new ButtonBuilder().setLabel('Invite Eclipse').setStyle(ButtonStyle.Link).setURL(links.invite)].filter(Boolean) as ButtonBuilder[];
  return panel({ title: 'Eclipse Help', badge: `${cat.emoji} ${cat.label} · ${roots.length} commands`, accent: THEME.brand, icon: 'shield', ephemeral: true,
    body: [rows([['Prefix', `\`${prefix}\``], ['Slash', 'every command also works with `/`'], ['Details', `\`${prefix}help <command>\``]]), lines.join('\n\n') || '> No commands here yet.'],
    controls: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select), nav, ...(link.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(link)] : [])] });
}

export const H: Record<string, Handler> = {
  'help.help': async (c) => {
    const prefix = c.store.get<string>('cfg:prefix', c.guild.id) ?? 'e.';
    const query = c.a.command ? String(c.a.command).toLowerCase().replace(/^[/!]+/, '').trim() : '';
    if (!query) return helpView(CATS[0], 0, prefix);
    const [r, sub] = query.split(/\s+/);
    const matches = catalog.bases.filter((b) => b.root === r && (!sub || b.name === sub));
    if (!matches.length) return `No command group found for \`${query}\`. Run \`${prefix}help\` to browse every command.`;
    const lines = matches.slice(0, 15).map((b) => {
      const head = b.root === b.name ? `${prefix}${b.root}` : `${prefix}${b.root} ${b.name}`, args = b.opts.map((o) => (o.req ? `<${o.n}>` : `[${o.n}]`)).join(' ');
      return `> \`${head}${args ? ` ${args}` : ''}\` — ${b.desc}`;
    });
    return panel({ title: `Command Help · ${r}`, badge: `${categoryOf(r).emoji} ${categoryOf(r).label} · ${matches.length} command(s)`, accent: THEME.brand, icon: 'shield', ephemeral: true, body: [lines.join('\n')], footer: `Replace ${prefix} with / for slash commands.` });
  },
};

export const component: Module['component'] = async (i, d) => {
  const why = gate(d, i, { feature: 'help.browse', module: 'help', ms: 400 }); if (why) return void refuse(i, why);
  const prefix = d.store.get<string>('cfg:prefix', i.guildId) ?? 'e.', parts = i.customId.split(':');
  if (parts[1] === 'cat' && i.isStringSelectMenu()) return void i.update(edit(helpView(catById(i.values[0]), 0, prefix)));
  if (parts[1] === 'pg') return void i.update(edit(helpView(catById(parts[2]), Number(parts[3]) || 0, prefix)));
  return void i.deferUpdate().catch(() => {});
};
