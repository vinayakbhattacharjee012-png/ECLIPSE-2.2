import { ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, ModalBuilder, RoleSelectMenuBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder, type GuildMember } from 'discord.js';
import { catalog } from '../../registry/defs.ts';
import { direct, exec, respond } from '../../core/dispatch.ts';
import { refuse } from '../../core/guard.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { edit, panel, rows } from '../../ui/componentsV2.ts';
import { accessCfg } from '../access/grants.ts';
import { assign } from '../staff/index.ts';
import { staffCfg, staffTier, TIER_NAMES, type Slot } from '../staff/tiers.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';

/** Quick actions: button key → the existing moderation command it runs, and what the form asks for. */
export const ACTIONS = {
  timeout: { label: 'Timeout', emoji: '🔇', root: 'mod', name: 'timeout', style: ButtonStyle.Primary, ask: 'Duration' },
  untimeout: { label: 'Untimeout', emoji: '🔊', root: 'mod', name: 'unmute', style: ButtonStyle.Secondary, ask: '' },
  warn: { label: 'Warn', emoji: '⚠️', root: 'mod', name: 'warn', style: ButtonStyle.Primary, ask: '' },
  kick: { label: 'Kick', emoji: '👢', root: 'mod', name: 'kick', style: ButtonStyle.Danger, ask: '' },
  ban: { label: 'Ban', emoji: '🔨', root: 'mod', name: 'ban', style: ButtonStyle.Danger, ask: '' },
  addrole: { label: '+ Role', emoji: '', root: 'role', name: 'add', style: ButtonStyle.Secondary, ask: 'Role' },
  removerole: { label: '− Role', emoji: '', root: 'role', name: 'remove', style: ButtonStyle.Secondary, ask: 'Role' },
} as const;
type Key = keyof typeof ACTIONS;
const isKey = (k: string): k is Key => k in ACTIONS;

/** Timeout lengths offered in the form, in minutes. */
export const DURATIONS: [number, string][] = [[1, '1 minute'], [5, '5 minutes'], [10, '10 minutes'], [60, '1 hour'], [360, '6 hours'], [1440, '1 day'], [10080, '1 week']];
/** The form's values → the arguments the chosen command expects. Pure, so it is unit-tested. */
export function argsFor(key: Key, value: string, reason: string): { reason?: string; minutes?: number; roleId?: string } {
  const out: { reason?: string; minutes?: number; roleId?: string } = { reason: reason.trim() || undefined };
  if (key === 'timeout') out.minutes = value.trim() ? Math.trunc(Number(value)) : 10;
  if (key === 'addrole' || key === 'removerole') out.roleId = value.trim();
  return out;
}

const button = (k: Key, userId: string) => { const b = new ButtonBuilder().setCustomId(`manage:act:${k}:${userId}`).setLabel(ACTIONS[k].label).setStyle(ACTIONS[k].style); return ACTIONS[k].emoji ? b.setEmoji(ACTIONS[k].emoji) : b; };
/** Staff tiers the panel can grant. Discord has no black button colour, so these use the darkest one (grey) and no emoji. */
export const STAFF = { ext: { label: 'Extra Owner', slot: '1' }, trusted: { label: 'Trusted Mod', slot: '2' } } as const;
/** The panel. Pick a member from the dropdown (scrolls, no IDs to type); the action buttons then apply to that member. */
export function managePanel(d: Pick<Deps, 'store'>, gid: string, userId?: string) {
  const keys = Object.keys(ACTIONS) as Key[], rowsOf = [['timeout', 'untimeout', 'warn'], ['kick', 'ban'], ['addrole', 'removerole']] as Key[][];
  const keyring = accessCfg(d.store, gid), people = Object.values(keyring).reduce((n, a) => n + a.users.length, 0), roles = Object.values(keyring).reduce((n, a) => n + a.roles.length, 0);
  const pick = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(new UserSelectMenuBuilder().setCustomId('manage:pick').setPlaceholder('👤 Choose a member…').setMinValues(1).setMaxValues(1));
  const buttons = userId ? [...rowsOf.map((r) => new ActionRowBuilder<ButtonBuilder>().addComponents(r.map((k) => button(k, userId)))),
    new ActionRowBuilder<ButtonBuilder>().addComponents(Object.values(STAFF).map((s) => new ButtonBuilder().setCustomId(`manage:staff:${s.slot}:${userId}`).setLabel(s.label).setStyle(ButtonStyle.Secondary)))] : [];
  return panel({
    title: '🛠️ Manage', badge: userId ? `Target: <@${userId}>` : 'Pick a member to manage', icon: 'shield', ephemeral: true,
    body: [userId ? `🔑 **Keyring:** ${roles} roles · ${people} people can also use these` : `🔑 **Keyring:** ${roles} roles · ${people} people can also use these\n-# Pick a member from the list above.`],
    controls: [pick, ...buttons],
    footer: `${EM.system.eclipse} Eclipse · Manage · Prefix: ${d.store.get<string>('cfg:prefix', gid) ?? 'e.'}manage panel`,
  });
}

export const H: Record<string, Handler> = {
  async 'manage.panel'(c) { return managePanel(c, c.guild.id); },
};

export const component: Module['component'] = async (i, d) => {
  const [, kind, key, uid] = i.customId.split(':');
  if (kind === 'staff' && i.isButton() && /^\d{15,22}$/.test(uid ?? '') && (key === '1' || key === '2')) {
    const slot = key as Slot, cfg = staffCfg(d.store, i.guildId!), on = cfg[slot].u.includes(uid);
    const users = on ? cfg[slot].u.filter((x) => x !== uid) : [...cfg[slot].u, uid];
    const next = assign(cfg, staffTier(d.store, i.guild as any, i.member as any), slot, users, cfg[slot].r, { ownerId: i.guild!.ownerId, everyoneId: i.guildId!, botIds: [i.client.user!.id] });
    if (typeof next === 'string') return void refuse(i, `⚠️ ${next}`);
    d.store.set('cfg:staff', i.guildId!, next);
    await i.update(edit(managePanel(d, i.guildId!, uid)));
    return void (await i.followUp({ content: `${on ? 'Removed' : 'Added'} <@${uid}> ${on ? 'from' : 'as'} **${TIER_NAMES[Number(slot)]}**.`, flags: 64, allowedMentions: { users: [uid] } }).catch(() => {}));
  }
  if (kind === 'pick' && i.isUserSelectMenu()) return void (await i.update(edit(managePanel(d, i.guildId!, i.values[0]))));
  if (kind === 'act' && i.isButton() && isKey(key) && /^\d{15,22}$/.test(uid ?? '')) {
    // pickers instead of typing: a duration list for timeouts, Discord's role picker for role changes
    const a = ACTIONS[key], fields = [key === 'timeout' ? new LabelBuilder().setLabel('Duration').setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId('value').addOptions(DURATIONS.map(([m, l]) => ({ label: l, value: String(m), default: m === 10 }))))
      : key === 'addrole' || key === 'removerole' ? new LabelBuilder().setLabel('Role').setRoleSelectMenuComponent(new RoleSelectMenuBuilder().setCustomId('role').setMinValues(1).setMaxValues(1)) : null,
      new LabelBuilder().setLabel('Reason (optional)').setTextInputComponent(new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(300))].filter(Boolean) as LabelBuilder[];
    const m = new ModalBuilder().setCustomId(`manage:go:${key}:${uid}`).setTitle(`${a.emoji} ${a.label}`);
    for (const f of fields) m.addLabelComponents(f);
    return void (await i.showModal(m));
  }
  if (kind === 'go' && i.isModalSubmit() && isKey(key) && /^\d{15,22}$/.test(uid ?? '')) {
    const userId = uid;
    const base = catalog.base(ACTIONS[key].root, ACTIONS[key].name); if (!base) return void refuse(i, '⚠️ That action is not available.');
    const user = await i.client.users.fetch(userId).catch(() => null); if (!user) return void refuse(i, '⚠️ No user has that ID.');
    const value = (() => { try {
      if (key === 'timeout') return i.fields.getStringSelectValues('value')[0] ?? '';
      if (key === 'addrole' || key === 'removerole') return i.fields.getSelectedRoles('role')?.first()?.id ?? '';
      return '';
    } catch { return ''; } })(); // a form sent before an update has the old fields: fall back to the defaults
    const args = argsFor(key, value, i.fields.getTextInputValue('reason') ?? '');
    const named: Record<string, any> = { user, reason: args.reason };
    if (args.minutes !== undefined) named.minutes = args.minutes;
    if (args.roleId !== undefined) { const r = i.guild.roles.cache.get(args.roleId); if (!r) return void refuse(i, '⚠️ Give a role ID that exists in this server.'); named.role = r; }
    await i.deferReply({ flags: 64 }).catch(() => {});
    const r = await exec(d, { guild: i.guild, actor: i.member as GuildMember, channel: i.channel as any, interaction: i }, direct(base), named);
    return void (await respond(i, r));
  }
};
