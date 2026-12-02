// Role Board Builder: a staff-only interactive card to build, publish, update and delete self-role boards without long commands.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, LabelBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits as P, RoleSelectMenuBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, type Guild } from 'discord.js';
import { audit } from '../core/audit.ts';
import { checkRole, isDangerous } from '../core/hierarchy.ts';
import type { Deps, Handler } from '../core/types.ts';
import { edit, panel } from '../ui/componentsV2.ts';
import { COLOR, sig } from '../ui/theme.ts';
import { eph } from './util.ts';
import { REACTION_EMOJIS, sendRoleBoard } from './community.ts';

export interface Board { id: string; gid: string; title: string; description: string; style: 'buttons' | 'select' | 'react'; rule: 'any' | 'one'; roles: string[]; channel?: string; msg?: string; ch?: string; dirty?: boolean }
const MAX = 25;
const key = (gid: string, id: string) => `${gid}:${id}`;
export const boardId = (v: unknown) => String(v ?? 'main').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'main';
const fresh = (gid: string, id: string): Board => ({ id, gid, title: 'Self Roles', description: '', style: 'buttons', rule: 'any', roles: [] });
const cid = (action: string, b: Board) => `community:rb:${action}:${b.id}`;

/** Why a role can't go on a board, or null. Pure enough to test with fake roles. */
export function roleProblem(g: Guild, actor: any, r: any): string | null {
  if (!r) return 'no longer exists';
  if (r.id === g.id || r.managed) return 'is managed or @everyone';
  if (isDangerous(r)) return 'has dangerous permissions';
  return checkRole(g as any, actor, r);
}

export function builderCard(b: Board, g: Guild) {
  const roles = b.roles.map((id) => g.roles.cache.get(id)).filter((r) => !!r);
  const live = b.msg && b.ch ? `https://discord.com/channels/${b.gid}/${b.ch}/${b.msg}` : null;
  const badge = live ? (b.dirty ? '🟡 Live · unpublished changes' : '🟢 Live') : '⚪ Draft · not published yet';
  const info = [`**Board** \`${b.id}\` · **Style** ${b.style === 'react' ? 'Reactions' : b.style === 'select' ? 'Dropdown' : 'Buttons'} · **Rule** ${b.rule === 'one' ? 'Pick one' : 'Any number'}`,
    `**Post in** ${b.channel ? `<#${b.channel}>` : '*not chosen*'}${live ? ` · [open live board](${live})` : ''}`,
    `**Title** ${b.title}${b.description ? `\n**Text** ${b.description.slice(0, 300)}` : ''}`].join('\n');
  const list = roles.length ? roles.map((r) => `> <@&${r!.id}>`).join('\n') : '> No roles yet. Add some with the first menu.';
  const controls: ActionRowBuilder<any>[] = [
    new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(new RoleSelectMenuBuilder().setCustomId(cid('add', b)).setPlaceholder('➕ Add roles to this board').setMinValues(1).setMaxValues(Math.max(1, Math.min(10, MAX - roles.length))).setDisabled(roles.length >= MAX)),
    ...(roles.length ? [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(cid('rm', b)).setPlaceholder('➖ Remove roles from this board').setMinValues(1).setMaxValues(roles.length)
      .addOptions(roles.map((r) => ({ label: r!.name.slice(0, 100), value: r!.id }))))] : []),
    new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(new ChannelSelectMenuBuilder().setCustomId(cid('ch', b)).setPlaceholder('📍 Choose the channel to post in').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(cid('text', b)).setEmoji('✏️').setLabel('Title & text').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(cid('style', b)).setLabel(b.style === 'react' ? 'Style: Reactions' : b.style === 'select' ? 'Style: Dropdown' : 'Style: Buttons').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(cid('rule', b)).setEmoji(b.rule === 'one' ? '🔁' : '✨').setLabel(b.rule === 'one' ? 'Rule: Pick one' : 'Rule: Any number').setStyle(ButtonStyle.Secondary)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(cid('pub', b)).setEmoji('🚀').setLabel(live ? 'Update live board' : 'Publish board').setStyle(ButtonStyle.Success).setDisabled(!roles.length || !b.channel),
      new ButtonBuilder().setCustomId(cid('del', b)).setEmoji('🗑️').setLabel('Delete board').setStyle(ButtonStyle.Danger).setDisabled(!live && !roles.length)),
  ];
  return panel({ title: '🎭 Role Board Builder', badge: `-# ${badge}`, thumbnail: false, dividers: true, accent: live && !b.dirty ? COLOR.success : COLOR.brand, ephemeral: true,
    body: [info, `**Roles (${roles.length}/${MAX})**\n${list}`], controls, footer: `${sig('Role Boards')} · nothing changes for members until you publish` });
}

/** Post or update the live board in place. */
async function publish(d: Pick<Deps, 'store'>, g: Guild, b: Board): Promise<string | null> {
  const roles = b.roles.map((id) => g.roles.cache.get(id)).filter((r) => !!r) as any[];
  if (!roles.length) return 'Add at least one role first.';
  if (b.style === 'react' && roles.length > REACTION_EMOJIS.length) return `A reaction board holds up to ${REACTION_EMOJIS.length} roles. Remove some, or use buttons.`;
  const ch: any = b.channel && g.channels.cache.get(b.channel); if (!ch?.isSendable?.()) return 'Choose a channel I can post in.';
  if (b.msg && b.ch && b.ch !== ch.id) { const old: any = g.channels.cache.get(b.ch); await old?.messages?.delete(b.msg).catch(() => {}); d.store.del('rpanel', b.msg); }
  const existing = b.msg && b.ch === ch.id ? await ch.messages.fetch(b.msg).catch(() => null) : null;
  const msg = await sendRoleBoard(d.store, g.id, ch, { title: b.title, description: b.description, roles, mode: b.style, exclusive: b.rule === 'one' }, existing).catch(() => null);
  if (!msg) return 'I could not post there. Check my permissions in that channel (Send Messages, Add Reactions, Embed Links).';
  Object.assign(b, { msg: msg.id, ch: ch.id, dirty: false }); return null;
}

export const builderHandler: Handler = async (c) => {
  const id = boardId(c.a.id), b = c.store.get<Board>('rboard', key(c.guild.id, id)) ?? fresh(c.guild.id, id);
  return builderCard(b, c.guild);
};

export async function builderComponent(i: any, d: Deps, action: string, id: string) {
  if (!i.memberPermissions?.has(P.ManageRoles)) return void i.reply(eph('⛔ You need Manage Roles to edit role boards.'));
  const k = key(i.guildId, boardId(id)), b = d.store.get<Board>('rboard', k) ?? fresh(i.guildId, boardId(id));
  const save = () => d.store.set('rboard', k, b), show = () => i.update(edit(builderCard(b, i.guild)));
  if (action === 'add') {
    const bad: string[] = [];
    for (const rid of i.values as string[]) {
      if (b.roles.includes(rid)) continue; if (b.roles.length >= MAX) { bad.push('the board is full (25 roles)'); break; }
      const r = i.guild.roles.cache.get(rid), why = roleProblem(i.guild, i.member, r); if (why) { bad.push(`${r?.name ?? rid} ${why}`); continue; }
      b.roles.push(rid);
    }
    b.dirty = true; save(); await show(); if (bad.length) await i.followUp(eph(`⚠️ Skipped: ${bad.join('; ')}.`)); return;
  }
  if (action === 'rm') { b.roles = b.roles.filter((r) => !i.values.includes(r)); b.dirty = true; save(); return void (await show()); }
  if (action === 'ch') { b.channel = i.values[0]; b.dirty = true; save(); return void (await show()); }
  if (action === 'style') { const order = ['buttons', 'select', 'react'] as const; b.style = order[(order.indexOf(b.style) + 1) % order.length]; b.dirty = true; save(); return void (await show()); }
  if (action === 'rule') { b.rule = b.rule === 'one' ? 'any' : 'one'; b.dirty = true; save(); return void (await show()); }
  if (action === 'text') {
    return void i.showModal(new ModalBuilder().setCustomId(cid('textm', b)).setTitle('Board title & text').addLabelComponents(
      new LabelBuilder().setLabel('Title').setTextInputComponent(new TextInputBuilder().setCustomId('title').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true).setValue(b.title)),
      new LabelBuilder().setLabel('Text shown on the board (optional)').setTextInputComponent(new TextInputBuilder().setCustomId('description').setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(false).setValue(b.description))));
  }
  if (action === 'textm') { b.title = i.fields.getTextInputValue('title').trim() || 'Self Roles'; b.description = i.fields.getTextInputValue('description').trim(); b.dirty = true; save(); return void (await show()); }
  if (action === 'pub') {
    const err = await publish(d, i.guild, b); if (err) return void i.reply(eph(`⚠️ ${err}`));
    save(); audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: 'rolepanel.publish', phase: 'ok', detail: `${b.id}: ${b.roles.length} roles in #${b.ch}` });
    await show(); return void (await i.followUp(eph(`🚀 Board is live in <#${b.ch}>.`)));
  }
  if (action === 'del') {
    if (b.msg && b.ch) { const ch: any = i.guild.channels.cache.get(b.ch); await ch?.messages?.delete(b.msg).catch(() => {}); d.store.del('rpanel', b.msg); }
    d.store.del('rboard', k); audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: 'rolepanel.delete', phase: 'ok', detail: b.id });
    return void i.update({ flags: MessageFlags.IsComponentsV2, components: panel({ title: '🗑️ Board deleted', thumbnail: false, accent: COLOR.danger, body: [`Board \`${b.id}\` and its live message were removed.`], footer: sig('Role Boards') }).components });
  }
}
