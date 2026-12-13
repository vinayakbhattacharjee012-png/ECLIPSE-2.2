import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags } from 'discord.js';
import { gate, refuse } from '../../core/guard.ts';
import { checkRole, isDangerous } from '../../core/hierarchy.ts';
import type { Handler, Module } from '../../core/types.ts';
import { parseAccentColor, validateImageUrl } from '../giveaways/index.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { panel, V2 } from '../../ui/componentsV2.ts';

export const MAX_BUTTONS = 5;
const STYLES: Record<string, ButtonStyle> = { primary: ButtonStyle.Primary, secondary: ButtonStyle.Secondary, success: ButtonStyle.Success, danger: ButtonStyle.Danger };
const rrKey = (gid: string, mid: string) => `${gid}:${mid}`;
export const roleIdsIn = (s: string) => [...new Set([...s.matchAll(/<@&(\d+)>/g)].map((m) => m[1]))];
/** Pure: can another role button be added to a message that already has `existing`? */
export function canAdd(existing: string[], roleId: string): string | null {
  if (existing.includes(roleId)) return 'That role already has a button on this message.';
  return existing.length >= MAX_BUTTONS ? `A message holds at most ${MAX_BUTTONS} role buttons.` : null;
}
const mk = (roleId: string, label: string, style: ButtonStyle, emoji?: string) => { const b = new ButtonBuilder().setCustomId(`reactionrole:t:${roleId}`).setLabel(label.slice(0, 80)).setStyle(style); if (emoji) b.setEmoji(emoji); return b; };
const safeRole = (c: any, role: any) => checkRole(c.guild, c.actor, role) ?? (isDangerous(role) ? `${role.name} has dangerous permissions; it cannot be given by a button.` : null);

async function botMessage(c: any, id: unknown, ch: any) {
  const m = await ch?.messages?.fetch(String(id)).catch(() => null);
  if (!m) return { err: 'Message not found in that channel. Use `channel:` if it is elsewhere.' } as const;
  if (m.author.id !== c.client.user?.id) return { err: 'I can only add buttons to messages I sent (make one with `/embed create`).' } as const;
  const card = m.flags.has(MessageFlags.IsComponentsV2);
  if (card && (m.components.length !== 1 || m.components[0].type !== ComponentType.Container)) return { err: 'That card has a layout I cannot add buttons to.' } as const;
  const comps: any[] = card ? m.components[0].components.filter((x: any) => x.type === ComponentType.ActionRow) : m.components, buttons: any[] = comps.flatMap((r) => r.components ?? []);
  if (comps.length > 1 || buttons.some((b) => !String(b.customId ?? '').startsWith('reactionrole:t:'))) return { err: 'That message already has other buttons.' } as const;
  return { m, buttons, card } as const;
}

/** New role-button row for a message. Classic embeds swap their only row; cards keep their text and get the row just above the footer line. */
export function withButtons(m: { components: any[] }, card: boolean, row: ActionRowBuilder<ButtonBuilder> | null) {
  if (!card) return { components: row ? [row] : [] };
  const c = m.components[0].toJSON(), inner = c.components.filter((x: any) => x.type !== ComponentType.ActionRow);
  if (row) inner.splice(Math.max(0, inner.length - 1), 0, row.toJSON());
  return { components: [{ ...c, components: inner }], flags: V2 };
}

export const H: Record<string, Handler> = {
  async 'embed.create'(c) {
    const ch: any = c.a.channel ?? c.channel; if (!ch?.isSendable?.() || !ch.guild) return '⛔ Pick a text channel I can send in.';
    const color = c.a.color ? parseAccentColor(c.a.color) : undefined; if (c.a.color && color === undefined) return '⛔ Invalid color. Use hex like `#5865f2` or a name like `gold`.';
    const img: Record<string, string> = {};
    for (const k of ['image', 'thumbnail'] as const) if (c.a[k]) { const u = validateImageUrl(c.a[k]); if (!u) return `⛔ \`${k}\` must be a direct https:// image URL.`; img[k] = u; }
    const m = await ch.send(panel({ title: String(c.a.title).slice(0, 256), accent: color ?? COLOR.brand, body: [String(c.a.description).slice(0, 3500)], image: img.image, thumbUrl: img.thumbnail, thumbnail: !!img.thumbnail,
      footer: c.a.footer ? String(c.a.footer).slice(0, 200) : sig(ch.guild.name.slice(0, 60)) }));
    return { content: `✅ Embed posted: ${m.url}\nAdd role buttons with \`/reactionrole add message_id:${m.id}\`.`, flags: MessageFlags.Ephemeral };
  },
  async 'reactionrole.add'(c) {
    const ch: any = c.a.channel ?? c.channel, role = c.a.role, bad = safeRole(c, role); if (bad) return `⛔ ${bad}`;
    const r = await botMessage(c, c.a.message_id, ch); if ('err' in r) return `⛔ ${r.err}`;
    const ids = r.buttons.map((b) => String(b.customId).slice('reactionrole:t:'.length)), why = canAdd(ids, role.id); if (why) return `⛔ ${why}`;
    const style = STYLES[String(c.a.style ?? 'secondary').toLowerCase()]; if (style === undefined) return '⛔ style: primary | secondary | success | danger';
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(...r.buttons.map((b) => ButtonBuilder.from(b)), mk(role.id, String(c.a.label ?? role.name), style, c.a.emoji ? String(c.a.emoji) : undefined));
    await r.m.edit(withButtons(r.m, r.card, row)).catch((e: Error) => { throw new Error(`Could not edit the message: ${e.message}`); });
    c.store.set('rr', rrKey(c.guild.id, r.m.id), [...ids, role.id]); return `✅ Added a **${role.name}** button (${ids.length + 1}/${MAX_BUTTONS}).`;
  },
  async 'reactionrole.remove'(c) {
    const ch: any = c.a.channel ?? c.channel, r = await botMessage(c, c.a.message_id, ch); if ('err' in r) return `⛔ ${r.err}`;
    const left = r.buttons.filter((b) => b.customId !== `reactionrole:t:${c.a.role.id}`); if (left.length === r.buttons.length) return 'That message has no button for that role.';
    await r.m.edit(withButtons(r.m, r.card, left.length ? new ActionRowBuilder<ButtonBuilder>().addComponents(...left.map((b) => ButtonBuilder.from(b))) : null));
    left.length ? c.store.set('rr', rrKey(c.guild.id, r.m.id), left.map((b) => String(b.customId).slice('reactionrole:t:'.length))) : c.store.del('rr', rrKey(c.guild.id, r.m.id)); return '🗑️ Button removed.';
  },
  async 'reactionrole.panel'(c) {
    const ch: any = c.a.channel ?? c.channel; if (!ch?.isSendable?.() || !ch.guild) return '⛔ Pick a text channel I can send in.';
    const ids = roleIdsIn(String(c.a.roles)).slice(0, MAX_BUTTONS); if (!ids.length) return '⛔ Mention up to 5 roles, e.g. `@Red @Blue`.';
    const roles = ids.map((id) => c.guild.roles.cache.get(id)); if (roles.some((r) => !r)) return '⛔ One of those roles was not found.';
    for (const r of roles) { const bad = safeRole(c, r); if (bad) return `⛔ ${r!.name}: ${bad}`; }
    const color = c.a.color ? parseAccentColor(c.a.color) : undefined; if (c.a.color && color === undefined) return '⛔ Invalid color.';
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(roles.map((r) => mk(r!.id, r!.name, ButtonStyle.Secondary)));
    const m = await ch.send(panel({ title: String(c.a.title).slice(0, 256), badge: `-# ${roles.map((r) => `<@&${r!.id}>`).join(' · ')}`, accent: color ?? COLOR.brand, thumbnail: false,
      body: [String(c.a.description ?? 'Press a button to get or remove a role. Press it again to remove it.').slice(0, 2000)], controls: [row], footer: `${sig('Role buttons')} · ${roles.length} role${roles.length === 1 ? '' : 's'}` }));
    c.store.set('rr', rrKey(c.guild.id, m.id), ids); return { content: `✅ Role panel posted: ${m.url}`, flags: MessageFlags.Ephemeral };
  },
};

export const component: Module['component'] = async (i, d) => {
  const why = gate(d, i, { feature: 'reactionrole.toggle', module: 'reactionrole', ms: 1000 }); if (why) return void refuse(i, why);
  const roleId = i.customId.split(':')[2], allowed: string[] = d.store.get('rr', rrKey(i.guildId, i.message.id)) ?? [];
  if (!allowed.includes(roleId)) return void refuse(i, 'This role button is no longer active.');
  const role = i.guild.roles.cache.get(roleId); if (!role) return void refuse(i, 'That role no longer exists.');
  if (isDangerous(role) || role.managed || i.guild.members.me.roles.highest.position <= role.position) return void refuse(i, 'I cannot give that role. Ask staff to check my role order.');
  const has = i.member.roles.cache.has(roleId);
  await (has ? i.member.roles.remove(roleId, 'role button') : i.member.roles.add(roleId, 'role button')).catch(() => null);
  return void i.reply({ content: has ? `➖ Removed **${role.name}**.` : `✅ You now have **${role.name}**.`, flags: MessageFlags.Ephemeral });
};
