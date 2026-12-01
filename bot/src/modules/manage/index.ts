import { ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, type GuildMember } from 'discord.js';
import { catalog } from '../../registry/defs.ts';
import { direct, exec, respond } from '../../core/dispatch.ts';
import { refuse } from '../../core/guard.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { panel, rows } from '../../ui/componentsV2.ts';
import { accessCfg } from '../access/grants.ts';

/** Quick actions: button key → the existing moderation command it runs, and what the form asks for. */
export const ACTIONS = {
  timeout: { label: 'Timeout', emoji: '🔇', root: 'mod', name: 'timeout', style: ButtonStyle.Primary, ask: 'Minutes (default 10)' },
  untimeout: { label: 'Remove Timeout', emoji: '🔊', root: 'mod', name: 'unmute', style: ButtonStyle.Secondary, ask: '' },
  warn: { label: 'Warn', emoji: '⚠️', root: 'mod', name: 'warn', style: ButtonStyle.Primary, ask: '' },
  kick: { label: 'Kick', emoji: '👢', root: 'mod', name: 'kick', style: ButtonStyle.Danger, ask: '' },
  ban: { label: 'Ban', emoji: '🔨', root: 'mod', name: 'ban', style: ButtonStyle.Danger, ask: '' },
  addrole: { label: 'Add Role', emoji: '➕', root: 'role', name: 'add', style: ButtonStyle.Secondary, ask: 'Role ID' },
  removerole: { label: 'Remove Role', emoji: '➖', root: 'role', name: 'remove', style: ButtonStyle.Secondary, ask: 'Role ID' },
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

const button = (k: Key) => new ButtonBuilder().setCustomId(`manage:act:${k}`).setLabel(ACTIONS[k].label).setEmoji(ACTIONS[k].emoji).setStyle(ACTIONS[k].style);
/** The panel: quick action buttons, plus a short read-out of who the Keyring lets use these. */
export function managePanel(d: Pick<Deps, 'store'>, gid: string) {
  const keys = Object.keys(ACTIONS) as Key[], rowsOf = [keys.slice(0, 3), keys.slice(3, 6), keys.slice(6)];
  const keyring = accessCfg(d.store, gid), people = Object.values(keyring).reduce((n, a) => n + a.users.length, 0), roles = Object.values(keyring).reduce((n, a) => n + a.roles.length, 0);
  return panel({
    title: '🛠️ Manage', badge: 'Pick an action, then enter the member’s ID', icon: 'shield', dividers: true, ephemeral: true,
    body: [rows([['Quick actions', `${keys.length} buttons`], ['Keyring', `${roles} roles · ${people} people may also use these`]]), '-# Every action runs the same command as its slash version and checks the same permissions.'],
    controls: rowsOf.map((r) => new ActionRowBuilder<ButtonBuilder>().addComponents(r.map(button))),
    footer: '🌒 Eclipse · Manage',
  });
}

export const H: Record<string, Handler> = {
  async 'manage.panel'(c) { return managePanel(c, c.guild.id); },
};

export const component: Module['component'] = async (i, d) => {
  const [, kind, key] = i.customId.split(':');
  if (kind === 'act' && i.isButton() && isKey(key)) {
    const a = ACTIONS[key];
    return void (await i.showModal(new ModalBuilder().setCustomId(`manage:go:${key}`).setTitle(`${a.emoji} ${a.label}`)
      .addLabelComponents(new LabelBuilder().setLabel('Member ID').setTextInputComponent(new TextInputBuilder().setCustomId('user').setStyle(TextInputStyle.Short).setPlaceholder('123456789012345678').setRequired(true).setMaxLength(20)))
      .addLabelComponents(new LabelBuilder().setLabel(a.ask || 'Extra (optional)').setTextInputComponent(new TextInputBuilder().setCustomId('value').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(40)))
      .addLabelComponents(new LabelBuilder().setLabel('Reason (optional)').setTextInputComponent(new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(300)))));
  }
  if (kind === 'go' && i.isModalSubmit() && isKey(key)) {
    const userId = String(i.fields.getTextInputValue('user')).trim();
    if (!/^\d{15,22}$/.test(userId)) return void refuse(i, '⚠️ Give a member ID (15-22 digits).');
    const base = catalog.base(ACTIONS[key].root, ACTIONS[key].name); if (!base) return void refuse(i, '⚠️ That action is not available.');
    const user = await i.client.users.fetch(userId).catch(() => null); if (!user) return void refuse(i, '⚠️ No user has that ID.');
    const args = argsFor(key, i.fields.getTextInputValue('value') ?? '', i.fields.getTextInputValue('reason') ?? '');
    const named: Record<string, any> = { user, reason: args.reason };
    if (args.minutes !== undefined) named.minutes = args.minutes;
    if (args.roleId !== undefined) { const r = i.guild.roles.cache.get(args.roleId); if (!r) return void refuse(i, '⚠️ Give a role ID that exists in this server.'); named.role = r; }
    await i.deferReply({ flags: 64 }).catch(() => {});
    const r = await exec(d, { guild: i.guild, actor: i.member as GuildMember, channel: i.channel as any, interaction: i }, direct(base), named);
    return void (await respond(i, r));
  }
};

