import { ActionRowBuilder, ButtonBuilder, ButtonStyle, RoleSelectMenuBuilder, StringSelectMenuBuilder, UserSelectMenuBuilder } from 'discord.js';
import { refuse } from '../../core/guard.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { edit, panel, rows } from '../../ui/componentsV2.ts';
import { staffTier } from '../staff/tiers.ts';
import { GROUPS, accessCfg, type Access } from './grants.ts';

const list = (a: string[], p: string) => (a.length ? a.slice(0, 10).map((x) => `<${p}${x}>`).join(' ') : '—');
export function render(d: Pick<Deps, 'store'>, gid: string, sel: string) {
  const g = GROUPS.find((x) => x.key === sel) ?? GROUPS[0], a: Access = accessCfg(d.store, gid)[g.key] ?? { roles: [], users: [] };
  const menu = new StringSelectMenuBuilder().setCustomId('access:grp').setPlaceholder('🔑 Choose a command family…').addOptions(GROUPS.map((x) => ({ label: x.label, value: x.key, emoji: x.emoji, description: x.ownerOnly ? 'Locked to the server owner' : 'Choose who may run these', default: x.key === g.key })));
  const controls: ActionRowBuilder<any>[] = [new ActionRowBuilder<any>().addComponents(menu)];
  if (!g.ownerOnly) controls.push(
    new ActionRowBuilder<any>().addComponents(new RoleSelectMenuBuilder().setCustomId(`access:r:${g.key}`).setPlaceholder('Roles allowed to use this…').setMinValues(0).setMaxValues(10).setDefaultRoles(a.roles.slice(0, 10))),
    new ActionRowBuilder<any>().addComponents(new UserSelectMenuBuilder().setCustomId(`access:u:${g.key}`).setPlaceholder('People allowed to use this…').setMinValues(0).setMaxValues(10).setDefaultUsers(a.users.slice(0, 10))),
    new ActionRowBuilder<any>().addComponents(new ButtonBuilder().setCustomId(`access:reset:${g.key}`).setLabel('Reset group').setStyle(ButtonStyle.Danger)));
  const body = g.ownerOnly ? [`${g.emoji} **${g.label}** stays locked to the server owner. Promote Extra Owners or Trusted Mods with \`/staff panel\`.`]
    : [`${g.emoji} **${g.label}** · people below can use these commands **without** the Discord permission.`, rows([['Roles allowed', list(a.roles, '@&')], ['People allowed', list(a.users, '@')]]), `-# Commands unlocked: ${g.keys.map((k) => `\`${k.replace('.*', ' *')}\``).join(' ') || '—'}`];
  return panel({ title: '🔑 Eclipse Keyring', badge: 'Hand out command keys without giving Discord permissions', icon: 'shield', body, controls, ephemeral: true });
}
export const H: Record<string, Handler> = { async 'access.panel'(c) { return render(c, c.guild.id, 'timeout'); } };

export const component: Module['component'] = async (i, d) => {
  if (staffTier(d.store, i.guild, i.member) !== 0) return void refuse(i, '⛔ Only the server owner can manage command access.');
  const [, act, key] = i.customId.split(':');
  if (act === 'grp') return void i.update(edit(render(d, i.guildId, i.values[0])));
  const g = GROUPS.find((x) => x.key === key); if (!g || g.ownerOnly) return;
  const cfg = accessCfg(d.store, i.guildId), a = cfg[key] ?? { roles: [], users: [] };
  if (act === 'r') a.roles = [...i.values].filter((r: string) => r !== i.guildId); else if (act === 'u') a.users = [...i.values]; else if (act === 'reset') { a.roles = []; a.users = []; } else return;
  cfg[key] = a; d.store.set('cfg:access', i.guildId, cfg); await i.update(edit(render(d, i.guildId, key)));
};
