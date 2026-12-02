import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import { HELP_ACCENT, sig } from '../../ui/theme.ts';
import { ROOT_DESC } from '../../core/commands.ts';
import { getEnv } from '../../core/env.ts';
import { gate, refuse } from '../../core/guard.ts';
import type { Handler, Module } from '../../core/types.ts';
import { catalog } from '../../registry/defs.ts';
import { edit, panel, rows, THEME } from '../../ui/componentsV2.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';

export interface Cat { id: string; label: string; emoji: string; blurb: string; roots: string[] }
/** Help categories (Home is implicit). A command group not listed here lands in "Utility" (a test checks that none is orphaned). */
export const CATS: Cat[] = [
  { id: 'mod', label: 'Moderation', emoji: '🔨', blurb: 'Bans, timeouts, warnings, cases, jail, roles & appeals', roots: ['mod', 'kick', 'ban', 'unban', 'timeout', 'clear', 'purge', 'warn', 'warnings', 'jail', 'unjail', 'role', 'appeal'] },
  { id: 'automod', label: 'AutoMod', emoji: '🤖', blurb: 'Spam, link, invite & scam filters with strikes', roots: ['automod', 'antiscam', 'honeypot', 'firewall'] },
  { id: 'sec', label: 'Anti-Nuke', emoji: '🛡️', blurb: 'Nuke, raid & bot protection, backups and access control', roots: ['dashboard', 'antinuke', 'antiraid', 'webhookguard', 'botguard', 'quarantine', 'unquarantine', 'backup', 'staff', 'trust', 'access'] },
  { id: 'ver', label: 'Verification', emoji: '✅', blurb: 'Captcha gate, join gate & invite tracking', roots: ['verify', 'joingate', 'welcome', 'invites', 'invite-leaderboard', 'invitelog'] },
  { id: 'tickets', label: 'Tickets', emoji: '🎫', blurb: 'Ticket panels, topic routing, claims & transcripts', roots: ['ticket'] },
  { id: 'giveaway', label: 'Giveaways', emoji: '🎁', blurb: 'Giveaways with requirements, auto-draw & rerolls', roots: ['giveaway'] },
  { id: 'ar', label: 'AutoResponder', emoji: '🔔', blurb: 'Keyword auto-replies, sticky messages & auto-slowmode', roots: ['autoresponder', 'sticky', 'autoslowmode'] },
  { id: 'self', label: 'SelfRoles', emoji: '🏷️', blurb: 'Role buttons, select menus & reaction roles', roots: ['panel', 'reactionrole'] },
  { id: 'fun', label: 'Fun & Music', emoji: '🎮', blurb: 'Music, games, economy, levels & profiles', roots: ['music', 'game', 'akinator', 'economy', 'shop', 'level', 'profile', 'cointoss', '8ball', 'rps'] },
  { id: 'util', label: 'Utility', emoji: '✨', blurb: 'Command book, prefix, AFK, polls, logs & info', roots: ['commands', 'help', 'prefix', 'tag', 'announce', 'temprole', 'afk', 'poll', 'info', 'userinfo', 'botstats', 'ping', 'embed', 'starboard', 'logs', 'setup', 'eclipse'] },
];
export const PER_PAGE = 6;
const FALLBACK = CATS[CATS.length - 1];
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

const countOf = (cat: Cat) => catalog.bases.filter((b) => categoryOf(b.root).id === cat.id).length;
/** Description pages for one category: every command group with its sub-commands, packed under ~3500 characters. */
export function catPages(cat: Cat): string[] {
  const pages: string[] = []; let cur = '';
  for (const r of rootsIn(cat)) {
    const subs = subsOf(r), line = `**/${r}** — ${ROOT_DESC[r] ?? ''}${subs.length ? `\n› ${subs.join(' · ')}`.slice(0, 420) : ''}\n\n`;
    if (cur.length + line.length > 3500) { pages.push(cur.trimEnd()); cur = ''; } cur += line;
  }
  if (cur.trim()) pages.push(cur.trimEnd()); return pages.length ? pages : ['No commands here yet.'];
}
/** Eclipse Atlas: one embed plus category buttons ("Home" + every category). */
export function helpView(who: string, id: string, page: number, prefix: string, links: { invite?: string; support?: string } = { invite: inviteUrl(), support: supportUrl() }) {
  const cat = CATS.find((c) => c.id === id), e = new EmbedBuilder().setColor(HELP_ACCENT).setFooter({ text: sig(`Atlas · prefix ${prefix} · opened by ${who}`) }).setTimestamp();
  let nav: ActionRowBuilder<ButtonBuilder> | undefined;
  if (!cat) e.setTitle(`${EM.system.eclipse} Eclipse Atlas`).setDescription(`Welcome, **${who}**. Every command lives in one of these wings: tap a button to open it, or type \`${prefix}help <command>\` for a single command.\n\n` +
    CATS.map((c) => `${c.emoji} **${c.label}** · \`${countOf(c)}\`\n-# ${c.blurb}`).join('\n'));
  else {
    const pages = catPages(cat), p = Math.min(Math.max(0, page), pages.length - 1);
    e.setTitle(`${cat.emoji} ${cat.label}`).setDescription(pages[p]).setFooter({ text: sig(`Atlas · prefix ${prefix}${pages.length > 1 ? ` · page ${p + 1}/${pages.length}` : ''}`) });
    if (pages.length > 1) nav = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`help:c:${cat.id}:${p - 1}`).setLabel('◀ Prev').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
      new ButtonBuilder().setCustomId(`help:c:${cat.id}:${p + 1}`).setLabel('Next ▶').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages.length - 1));
  }
  const btn = (cid: string, label: string, emoji: string, on: boolean) => new ButtonBuilder().setCustomId(cid).setLabel(label).setEmoji(emoji).setStyle(on ? ButtonStyle.Primary : ButtonStyle.Secondary);
  const all = [btn('help:home', 'Home', '🏠', !cat), ...CATS.map((c) => btn(`help:c:${c.id}:0`, c.label, c.emoji, cat?.id === c.id))];
  const rows: ActionRowBuilder<ButtonBuilder>[] = []; for (let i = 0; i < all.length; i += 4) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(all.slice(i, i + 4)));
  const link = [links.support && new ButtonBuilder().setLabel('Support').setStyle(ButtonStyle.Link).setURL(links.support), links.invite && new ButtonBuilder().setLabel('Invite Eclipse').setStyle(ButtonStyle.Link).setURL(links.invite)].filter(Boolean) as ButtonBuilder[];
  const extra = [nav, link.length ? new ActionRowBuilder<ButtonBuilder>().addComponents(link) : undefined].filter(Boolean) as ActionRowBuilder<ButtonBuilder>[];
  return { embeds: [e], components: [...rows, ...extra].slice(0, 5), flags: MessageFlags.Ephemeral as 64 };
}

/** Every command group with all of its sub-commands, packed into pages of at most ~3300 characters. */
export function allPages(): string[] {
  const roots = [...new Set(catalog.bases.map((b) => b.root))].sort((a, b) => CATS.findIndex((c) => c.id === categoryOf(a).id) - CATS.findIndex((c) => c.id === categoryOf(b).id) || a.localeCompare(b));
  const pages: string[] = []; let cur = '', last = '';
  for (const r of roots) {
    const cat = categoryOf(r), subs = subsOf(r), head = cat.id !== last ? `${cur ? '\n' : ''}**${cat.emoji} ${cat.label}**\n` : '';
    const line = `${head}\`/${r}\`${subs.length ? ` › ${subs.join(' · ')}` : ''}`.slice(0, 380) + '\n';
    if (cur.length + line.length > 3300) { pages.push(cur); cur = line.replace(/^\n/, ''); } else cur += line; last = cat.id;
  }
  if (cur) pages.push(cur); return pages;
}
export function allView(page: number) {
  const pages = allPages(), p = Math.min(Math.max(0, page), pages.length - 1);
  const nav = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`help:all:${p - 1}`).setLabel('◀ Prev').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
    new ButtonBuilder().setCustomId('help:noop').setLabel(`Page ${p + 1}/${pages.length}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId(`help:all:${p + 1}`).setLabel('Next ▶').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages.length - 1),
    new ButtonBuilder().setCustomId('help:home').setLabel('Help').setEmoji('🏠').setStyle(ButtonStyle.Primary));
  return panel({ title: 'All Commands', badge: `📖 ${new Set(catalog.bases.map((b) => b.root)).size} command groups · every one also works with the prefix`, accent: THEME.brand, icon: 'shield', ephemeral: true, body: [pages[p]], controls: [nav] });
}

export const H: Record<string, Handler> = {
  'help.help': async (c) => {
    const prefix = c.store.get<string>('cfg:prefix', c.guild.id) ?? 'e.';
    const query = c.a.command ? String(c.a.command).toLowerCase().replace(/^[/!]+/, '').trim() : '';
    if (!query) return helpView(c.actor.displayName, 'home', 0, prefix);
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
  const prefix = d.store.get<string>('cfg:prefix', i.guildId) ?? 'e.', parts = i.customId.split(':'), who = i.member?.displayName ?? i.user.username;
  const show = (v: any) => i.update({ embeds: v.embeds, components: v.components });
  if (parts[1] === 'all') return void i.update(edit(allView(Number(parts[2]) || 0)));
  if (parts[1] === 'home') return void show(helpView(who, 'home', 0, prefix));
  if (parts[1] === 'c') return void show(helpView(who, parts[2], Number(parts[3]) || 0, prefix));
  return void i.deferUpdate().catch(() => {});
};

/** Public command reference for the website: every category → command group → sub-commands with options and required rank. */
export function commandsOverview() {
  const bases = catalog.bases;
  return {
    total: bases.length,
    categories: CATS.map((c) => ({
      id: c.id, label: c.label, emoji: c.emoji, blurb: c.blurb,
      groups: rootsIn(c).map((root) => ({
        root, desc: ROOT_DESC[root] ?? '',
        cmds: bases.filter((b) => b.root === root).map((b) => ({
          name: b.root === b.name ? `/${b.root}` : `/${b.root} ${b.name}`, desc: b.desc,
          args: b.opts.map((o) => (o.req ? `<${o.n}>` : `[${o.n}]`)).join(' '),
          who: b.tier === 0 ? 'Server owner' : b.tier === 1 ? 'Owner / Extra Owner' : b.grant !== undefined || b.perms ? 'Moderators' : 'Everyone',
        })),
      })),
    })),
  };
}
