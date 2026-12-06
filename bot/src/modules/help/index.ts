import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits as P, PermissionsBitField, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } from 'discord.js';
import type { Base } from '../../registry/catalog.ts';
import { TIER_NAMES } from '../staff/tiers.ts';
import { COLOR } from '../../ui/theme.ts';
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
  { id: 'jail', label: 'Jail', emoji: EM.security.lock, blurb: 'Jail, quarantine and release members', roots: ['jail', 'unjail', 'quarantine', 'unquarantine'] },
  { id: 'mod', label: 'Moderation', emoji: EM.moderation.gavel, blurb: 'Bans, kicks, timeouts, warnings, cases, roles and appeals', roots: ['mod', 'ban', 'kick', 'timeout', 'warn', 'warnings', 'clear', 'purge', 'role', 'temprole', 'appeal', 'manage', 'aimod'] },
  { id: 'sec', label: 'Security', emoji: EM.security.shield, blurb: 'Anti-nuke, anti-raid, backups, staff ranks and access', roots: ['dashboard', 'antinuke', 'antiraid', 'webhookguard', 'botguard', 'backup', 'staff', 'trust', 'access', 'admin'] },
  { id: 'automod', label: 'AutoMod', emoji: EM.security.battleShield, blurb: 'Spam, link, invite and scam filters with strikes', roots: ['automod', 'antiscam', 'honeypot'] },
  { id: 'ver', label: 'Verification', emoji: EM.security.verifyShield, blurb: 'Verification gate, join gate and onboarding', roots: ['verify', 'joingate', 'onboard'] },
  { id: 'tickets', label: 'Tickets', emoji: EM.community.ticket, blurb: 'Ticket panels, topics, claims and transcripts', roots: ['ticket'] },
  { id: 'giveaway', label: 'Giveaways', emoji: EM.community.giveaway, blurb: 'Giveaways with requirements, bonus entries and rerolls', roots: ['giveaway'] },
  { id: 'feedback', label: 'Feedback', emoji: EM.community.announce, blurb: 'Suggestions, polls and the starboard', roots: ['suggest', 'poll', 'starboard'] },
  { id: 'automation', label: 'Automation', emoji: EM.community.ai, blurb: 'Auto replies, sticky messages, role panels, welcome cards and workflows', roots: ['autoresponder', 'sticky', 'autoslowmode', 'trigger', 'workflow', 'tag', 'announce', 'embed', 'remind', 'panel', 'reactionrole', 'welcome'] },
  { id: 'logging', label: 'Logging', emoji: EM.information.logs, blurb: 'Log channels, invite tracking and leaderboards', roots: ['logs', 'invitelog', 'invites', 'invite-leaderboard'] },
  { id: 'settings', label: 'Settings', emoji: EM.information.settings, blurb: 'Prefix, setup, cleanup and the command book', roots: ['setup', 'prefix', 'eclipse', 'commands', 'cleanup-stale'] },
  { id: 'util', label: 'Utilities', emoji: EM.information.compass, blurb: 'Info, AFK, music, games, economy, levels and more', roots: ['help', 'info', 'userinfo', 'botstats', 'ping', 'invite', 'afk', 'ai', 'music', 'game', 'akinator', 'economy', 'shop', 'level', 'profile', 'cointoss', 'eightball', 'rps'] },
];
/** How the directory groups the modules on the home page. */
export const GROUPS: [string, string[]][] = [['Protection & moderation', ['jail', 'mod', 'sec', 'automod', 'ver']], ['Community', ['tickets', 'giveaway', 'feedback', 'automation']], ['Server tools', ['logging', 'settings', 'util']]];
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
/** Command Directory: the home page groups every module with its command count; picking a module shows its commands. */
export function helpView(_who: string, id: string, page: number, prefix: string, links: { invite?: string; support?: string } = { invite: inviteUrl(), support: supportUrl() }) {
  const cat = CATS.find((c) => c.id === id);
  const pick = new StringSelectMenuBuilder().setCustomId('help:pick').setPlaceholder('Choose a module').addOptions(
    new StringSelectMenuOptionBuilder().setLabel('Home').setValue('home').setDescription('Back to the command directory').setEmoji(EM.information.spellbook).setDefault(!cat),
    ...CATS.map((c) => new StringSelectMenuOptionBuilder().setLabel(c.label).setValue(c.id).setDescription(c.blurb.slice(0, 100)).setEmoji(c.emoji).setDefault(cat?.id === c.id)));
  const link = [links.invite && new ButtonBuilder().setLabel('Invite').setStyle(ButtonStyle.Link).setURL(links.invite), links.support && new ButtonBuilder().setLabel('Support').setStyle(ButtonStyle.Link).setURL(links.support)].filter(Boolean) as ButtonBuilder[];
  const controls: ActionRowBuilder<any>[] = [];
  let title: string, badge: string, body: string[];
  if (!cat) {
    title = `${EM.information.spellbook} Command Directory`;
    badge = `Choose a module to see its commands, usage and required permissions.\n-# Server prefix: \`${prefix}\` · ${catalog.bases.length} commands in the directory`;
    body = GROUPS.map(([name, ids]) => `**${name}**\n${ids.map((x) => { const c = catById(x); return `${c.emoji} ${c.label} · ${countOf(c)}`; }).join('\n')}${name === 'Protection & moderation' ? '\nAnti-nuke · `/antinuke`\nAnti-raid · `/antiraid`' : ''}`);
  } else {
    const pages = catPages(cat), p = Math.min(Math.max(0, page), pages.length - 1);
    title = `${cat.emoji} ${cat.label}`;
    badge = `${cat.blurb}\n-# Server prefix: \`${prefix}\` · ${countOf(cat)} commands${pages.length > 1 ? ` · page ${p + 1}/${pages.length}` : ''}`;
    body = [pages[p]];
    if (pages.length > 1) controls.push(new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`help:c:${cat.id}:${p - 1}`).setLabel('◀ Prev').setStyle(ButtonStyle.Secondary).setDisabled(p === 0),
      new ButtonBuilder().setCustomId(`help:c:${cat.id}:${p + 1}`).setLabel('Next ▶').setStyle(ButtonStyle.Secondary).setDisabled(p >= pages.length - 1)));
  }
  controls.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(pick));
  if (link.length) controls.push(new ActionRowBuilder<ButtonBuilder>().addComponents(link));
  return panel({ title, badge, body, controls, dividers: true, thumbnail: false, accent: COLOR.brand, ephemeral: true, footer: `${EM.system.eclipse} Powered by Eclipse` });
}

/** Who can run a command: its Discord permission, staff rank, or everyone. Read from the registry, never typed by hand. */
const PERM_NAME: Record<string, string> = { ManageGuild: 'Manage Server', ModerateMembers: 'Timeout Members', ManageRoles: 'Manage Roles', ManageMessages: 'Manage Messages', ManageChannels: 'Manage Channels', BanMembers: 'Ban Members', KickMembers: 'Kick Members', Administrator: 'Administrator' };
export function needsOf(b: Pick<Base, 'perms' | 'tier' | 'grant'>): string {
  if (b.tier !== undefined) return `staff rank ${TIER_NAMES[b.tier]}${b.tier > 0 ? ' or higher' : ''}`;
  const perms = b.perms ? new PermissionsBitField(b.perms).toArray().map((x) => PERM_NAME[x] ?? x.replace(/([a-z])([A-Z])/g, '$1 $2')) : [];
  if (!perms.length) return 'everyone';
  return `${perms.join(', ')}${b.grant !== undefined ? ` (or staff rank ${TIER_NAMES[b.grant]}+)` : ''}`;
}
/** A filled-in example from the command's real options: required ones only, using allowed values where the registry lists them. */
const SAMPLE_BY_NAME: Record<string, string> = { reason: 'spamming', prize: 'Discord Nitro', duration: '1d', title: 'Roles', message: 'Hello!', idea: 'Add a memes channel', word: 'badword', label: 'Support', id: 'support', question: 'Pizza or pasta?' };
const SAMPLE_BY_TYPE: Record<string, string> = { u: '@member', r: '@role', c: '#channel', i: '10', b: 'true', a: '(attach a file)', s: 'text' };
export function exampleOf(b: Pick<Base, 'root' | 'name' | 'opts' | 'axes'>, prefix: string): string {
  const head = b.root === b.name ? `${prefix}${b.root}` : `${prefix}${b.root} ${b.name}`;
  const args = b.opts.filter((o) => o.req).map((o) => { const ax = b.axes.find(([n]) => n === o.n)?.[1]?.[0]; return ax !== undefined ? String(ax) : SAMPLE_BY_NAME[o.n] ?? SAMPLE_BY_TYPE[o.t] ?? o.n; });
  return [head, ...args].join(' ');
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
      return `> \`${head}${args ? ` ${args}` : ''}\` — ${b.desc}\n> -# Needs ${needsOf(b)} · e.g. \`${exampleOf(b, prefix)}\``;
    });
    return panel({ title: `Command Help · ${r}`, badge: `${categoryOf(r).emoji} ${categoryOf(r).label} · ${matches.length} command(s)`, accent: THEME.brand, icon: 'shield', ephemeral: true, body: [lines.join('\n')], footer: `Replace ${prefix} with / for slash commands.` });
  },
};

export const component: Module['component'] = async (i, d) => {
  const why = gate(d, i, { feature: 'help.browse', module: 'help', ms: 400 }); if (why) return void refuse(i, why);
  const prefix = d.store.get<string>('cfg:prefix', i.guildId) ?? 'e.', parts = i.customId.split(':'), who = i.member?.displayName ?? i.user.username;
  const show = (v: any) => i.update(edit(v));
  if (parts[1] === 'all') return void i.update(edit(allView(Number(parts[2]) || 0)));
  if (parts[1] === 'pick') return void show(helpView(who, i.values?.[0] ?? 'home', 0, prefix));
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
