import { ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder, type GuildMember } from 'discord.js';
import { catalog } from '../../registry/defs.ts';
import { direct, exec, respond } from '../../core/dispatch.ts';
import { refuse } from '../../core/guard.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { edit, panel, rows } from '../../ui/componentsV2.ts';
import { accessCfg } from '../access/grants.ts';

/** Quick actions: button key → the existing moderation command it runs, and what the form asks for. */
export const ACTIONS = {
  timeout: { label: 'Timeout', emoji: '🔇', root: 'mod', name: 'timeout', style: ButtonStyle.Primary, ask: 'Minutes (default 10)' },
  untimeout: { label: 'Untimeout', emoji: '🔊', root: 'mod', name: 'unmute', style: ButtonStyle.Secondary, ask: '' },
  warn: { label: 'Warn', emoji: '⚠️', root: 'mod', name: 'warn', style: ButtonStyle.Primary, ask: '' },
  kick: { label: 'Kick', emoji: '👢', root: 'mod', name: 'kick', style: ButtonStyle.Danger, ask: '' },
  ban: { label: 'Ban', emoji: '🔨', root: 'mod', name: 'ban', style: ButtonStyle.Danger, ask: '' },
  addrole: { label: '+ Role', emoji: '🏷️', root: 'role', name: 'add', style: ButtonStyle.Secondary, ask: 'Role ID' },
  removerole: { label: '− Role', emoji: '🏷️', root: 'role', name: 'remove', style: ButtonStyle.Secondary, ask: 'Role ID' },
} as const;
type Key = keyof typeof ACTIONS;
const isKey = (k: string): k is Key => k in ACTIONS;

/** The form's text → the arguments the chosen command expects. Pure, so it is unit-tested. */
export function argsFor(key: Key, value: string, reason: string): { reason?: string; minutes?: number; roleId?: string } {
  const out: { reason?: string; minutes?: number; roleId?: string } = { reason: reason.trim() || undefined };
  if (key === 'timeout') out.minutes = value.trim() ? Math.trunc(Number(value)) : 10;
  if (key === 'addrole' || key === 'removerole') out.roleId = value.trim();
  return out;
}

const button = (k: Key, userId: string) => new ButtonBuilder().setCustomId(`manage:act:${k}:${userId}`).setLabel(ACTIONS[k].label).setEmoji(ACTIONS[k].emoji).setStyle(ACTIONS[k].style);
/** The panel. Pick a member from the dropdown (scrolls, no IDs to type); the action buttons then apply to that member. */
export function managePanel(d: Pick<Deps, 'store'>, gid: string, userId?: string) {
  const keys = Object.keys(ACTIONS) as Key[], rowsOf = [['timeout', 'untimeout', 'warn'], ['kick', 'ban'], ['addrole', 'removerole']] as Key[][];
  const keyring = accessCfg(d.store, gid), people = Object.values(keyring).reduce((n, a) => n + a.users.length, 0), roles = Object.values(keyring).reduce((n, a) => n + a.roles.length, 0);
  const pick = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(new UserSelectMenuBuilder().setCustomId('manage:pick').setPlaceholder('👤 Choose a member…').setMinValues(1).setMaxValues(1));
  const buttons = userId ? rowsOf.map((r) => new ActionRowBuilder<ButtonBuilder>().addComponents(r.map((k) => button(k, userId)))) : [];
  return panel({
    title: '🛠️ Manage', badge: userId ? `Target: <@${userId}>` : 'Pick a member to manage', icon: 'shield', ephemeral: true,
    body: [userId ? `🔑 **Keyring:** ${roles} roles · ${people} people can also use these` : `🔑 **Keyring:** ${roles} roles · ${people} people can also use these\n-# Pick a member from the list above.`],
    controls: [pick, ...buttons],
    footer: '🌒 Eclipse · Manage',
  });
}

export const H: Record<string, Handler> = {
  async 'manage.panel'(c) { return managePanel(c, c.guild.id); },
};

export const component: Module['component'] = async (i, d) => {
  const [, kind, key, uid] = i.customId.split(':');
  if (kind === 'pick' && i.isUserSelectMenu()) return void (await i.update(edit(managePanel(d, i.guildId!, i.values[0]))));
  if (kind === 'act' && i.isButton() && isKey(key) && /^\d{15,22}$/.test(uid ?? '')) {
    const a = ACTIONS[key], fields = [a.ask ? new LabelBuilder().setLabel(a.ask).setTextInputComponent(new TextInputBuilder().setCustomId('value').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(40)) : null,
      new LabelBuilder().setLabel('Reason (optional)').setTextInputComponent(new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(300))].filter(Boolean) as LabelBuilder[];
    const m = new ModalBuilder().setCustomId(`manage:go:${key}:${uid}`).setTitle(`${a.emoji} ${a.label}`);
    for (const f of fields) m.addLabelComponents(f);
    return void (await i.showModal(m));
  }
  if (kind === 'go' && i.isModalSubmit() && isKey(key) && /^\d{15,22}$/.test(uid ?? '')) {
    const userId = uid;
    const base = catalog.base(ACTIONS[key].root, ACTIONS[key].name); if (!base) return void refuse(i, '⚠️ That action is not available.');
    const user = await i.client.users.fetch(userId).catch(() => null); if (!user) return void refuse(i, '⚠️ No user has that ID.');
    const value = (() => { try { return i.fields.getTextInputValue('value') ?? ''; } catch { return ''; } })();
    const args = argsFor(key, value, i.fields.getTextInputValue('reason') ?? '');
    const named: Record<string, any> = { user, reason: args.reason };
    if (args.minutes !== undefined) named.minutes = args.minutes;
    if (args.roleId !== undefined) { const r = i.guild.roles.cache.get(args.roleId); if (!r) return void refuse(i, '⚠️ Give a role ID that exists in this server.'); named.role = r; }
    await i.deferReply({ flags: 64 }).catch(() => {});
    const r = await exec(d, { guild: i.guild, actor: i.member as GuildMember, channel: i.channel as any, interaction: i }, direct(base), named);
    return void (await respond(i, r));
  }
};
