import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, ModalBuilder, PermissionFlagsBits as P, TextInputBuilder, TextInputStyle } from 'discord.js';
import { refuse } from '../../core/guard.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, footerText } from '../../ui/theme.ts';
import { addCase } from '../util.ts';

export const TYPES = ['ban', 'timeout', 'warn', 'jail'] as const;
export type AppealType = (typeof TYPES)[number];
export interface Appeal { n: number; userId: string; type: AppealType; reason: string; extra: string; status: 'open' | 'approved' | 'denied'; ts: number; by?: string; note?: string; msg?: string }
interface Cfg { channel?: string }
export const COOLDOWN_MS = 24 * 3600_000;
const cfgOf = (s: Deps['store'], gid: string): Cfg => s.get<Cfg>('cfg:appeals', gid) ?? {};
const mine = (s: Deps['store'], gid: string, uid: string) => s.entries<Appeal>('appeals', `${gid}:`).map(([, v]) => v).filter((a) => a.userId === uid);
const tone = { open: COLOR.warn, approved: COLOR.success, denied: COLOR.danger } as const;

/** Why this user can't file right now, or null. Pure, so it is unit-tested. */
export function blocked(list: Appeal[], now = Date.now()): string | null {
  if (list.some((a) => a.status === 'open')) return 'You already have an open appeal. Wait for a decision.';
  const last = Math.max(0, ...list.map((a) => a.ts)); return now - last < COOLDOWN_MS ? `You can appeal again <t:${Math.floor((last + COOLDOWN_MS) / 1000)}:R>.` : null;
}
const card = (a: Appeal) => new EmbedBuilder().setColor(tone[a.status]).setTitle(`Appeal #${a.n} · ${a.type.toUpperCase()}`)
  .setDescription(`<@${a.userId}>\n\n**Why it should be lifted**\n${a.reason.slice(0, 1000)}${a.extra ? `\n\n**What changes**\n${a.extra.slice(0, 600)}` : ''}`)
  .addFields({ name: 'Status', value: a.status === 'open' ? '🟡 Pending review' : `${a.status === 'approved' ? '🟢 Approved' : '🔴 Denied'} by <@${a.by}>${a.note ? ` — ${a.note.slice(0, 200)}` : ''}`, inline: true }, { name: 'Filed', value: `<t:${Math.floor(a.ts / 1000)}:R>`, inline: true })
  .setFooter({ text: footerText() }).setTimestamp(a.ts);
const buttons = (n: number, off = false) => new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId(`appeals:ok:${n}`).setLabel('Approve').setStyle(ButtonStyle.Success).setDisabled(off),
  new ButtonBuilder().setCustomId(`appeals:no:${n}`).setLabel('Deny').setStyle(ButtonStyle.Danger).setDisabled(off));
const input = (id: string, label: string, req: boolean) => new LabelBuilder().setLabel(label).setTextInputComponent(new TextInputBuilder().setCustomId(id).setStyle(TextInputStyle.Paragraph).setMaxLength(id === 'reason' ? 1000 : 500).setRequired(req));

async function lift(i: any, a: Appeal, d: Deps): Promise<string> {
  const g = i.guild, m = await g.members.fetch(a.userId).catch(() => null);
  if (a.type === 'ban') return (await g.bans.remove(a.userId, `appeal #${a.n}`).then(() => true).catch(() => false)) ? 'unbanned' : 'could not unban (already unbanned or missing permission)';
  if (a.type === 'timeout') return m && (await m.timeout(null, `appeal #${a.n}`).then(() => true).catch(() => false)) ? 'timeout removed' : 'could not remove timeout';
  if (a.type === 'warn') { const e = d.store.entries<any>('cases', `${g.id}:`).filter(([, v]) => v.userId === a.userId && v.type === 'warn').sort((x, y) => y[1].n - x[1].n)[0]; if (!e) return 'no warning found to clear'; d.store.set('cases', e[0], { ...e[1], type: 'warn-appealed' }); return `warning #${e[1].n} cleared`; }
  return 'jail must be released with the jail commands';
}

export const H: Record<string, Handler> = {
  async 'appeal.setup'(c) {
    const ch = c.a.channel; if (!ch?.isSendable?.()) return 'Pick a text channel for appeal reviews.';
    c.store.set('cfg:appeals', c.guild.id, { channel: ch.id }); return `✅ Appeals will be reviewed in ${ch}.`;
  },
  async 'appeal.submit'(c) {
    if (!cfgOf(c.store, c.guild.id).channel) return 'Appeals are not set up yet. Ask staff to run `/appeal setup`.';
    const t = String(c.a.type); if (!TYPES.includes(t as AppealType)) return `Type must be one of: ${TYPES.join(', ')}.`;
    const why = blocked(mine(c.store, c.guild.id, c.actor.id)); if (why) return why;
    return { modal: new ModalBuilder().setCustomId(`appeals:sub:${t}`).setTitle(`Appeal your ${t}`).addLabelComponents(input('reason', 'Why should this be lifted?', true), input('extra', 'What will you do differently?', false)) };
  },
  async 'appeal.file'(c) { // staff files on behalf of someone who cannot reach the server (e.g. banned)
    const u = c.a.user, t = String(c.a.type); if (!TYPES.includes(t as AppealType)) return `Type must be one of: ${TYPES.join(', ')}.`;
    const ch: any = c.guild.channels.cache.get(cfgOf(c.store, c.guild.id).channel ?? ''); if (!ch?.isSendable?.()) return 'Appeals are not set up yet. Run `/appeal setup`.';
    const why = blocked(mine(c.store, c.guild.id, u.id)); if (why) return `That user: ${why}`;
    const n = c.store.upd<{ n: number }>('apCtr', c.guild.id, () => ({ n: 0 }), (v) => { v.n++; }).n;
    const a: Appeal = { n, userId: u.id, type: t as AppealType, reason: String(c.a.reason).slice(0, 1000), extra: `Filed by staff ${c.actor.user.tag}`, status: 'open', ts: Date.now() };
    a.msg = (await ch.send({ embeds: [card(a)], components: [buttons(n)] })).id; c.store.set('appeals', `${c.guild.id}:${n}`, a); return `✅ Appeal #${n} filed for review.`;
  },
  async 'appeal.list'(c) {
    const all = c.store.entries<Appeal>('appeals', `${c.guild.id}:`).map(([, v]) => v).sort((a, b) => b.n - a.n).slice(0, 10);
    return { embeds: [new EmbedBuilder().setColor(COLOR.brand).setTitle('Recent appeals').setDescription(all.map((a) => `${a.status === 'open' ? '🟡' : a.status === 'approved' ? '🟢' : '🔴'} **#${a.n}** ${a.type} — <@${a.userId}> <t:${Math.floor(a.ts / 1000)}:R>`).join('\n') || 'No appeals yet.').setFooter({ text: footerText() })], flags: 64 };
  },
  async 'appeal.status'(c) {
    const l = mine(c.store, c.guild.id, c.actor.id).sort((a, b) => b.n - a.n)[0]; return l ? { embeds: [card(l)], flags: 64 } : 'You have no appeals.';
  },
};

export const component: Module['component'] = async (i, d) => {
  const [, act, arg] = i.customId.split(':');
  if (i.isModalSubmit() && act === 'sub') {
    const cfg = cfgOf(d.store, i.guildId), ch: any = i.guild.channels.cache.get(cfg.channel ?? ''); if (!ch?.isSendable?.()) return void refuse(i, 'Appeals are not set up.');
    const why = blocked(mine(d.store, i.guildId, i.user.id)); if (why) return void refuse(i, why);
    const n = d.store.upd<{ n: number }>('apCtr', i.guildId, () => ({ n: 0 }), (v) => { v.n++; }).n;
    const a: Appeal = { n, userId: i.user.id, type: arg as AppealType, reason: i.fields.getTextInputValue('reason'), extra: i.fields.getTextInputValue('extra'), status: 'open', ts: Date.now() };
    a.msg = (await ch.send({ embeds: [card(a)], components: [buttons(n)] })).id; d.store.set('appeals', `${i.guildId}:${n}`, a);
    return void refuse(i, `✅ Appeal #${n} sent to staff. You will get a DM with the decision.`);
  }
  if (!i.isButton() || !['ok', 'no'].includes(act)) return;
  if (!i.memberPermissions?.has(P.ModerateMembers)) return void refuse(i, '⛔ Only moderators can review appeals.');
  const a = d.store.get<Appeal>('appeals', `${i.guildId}:${arg}`); if (!a || a.status !== 'open') return void refuse(i, 'That appeal is already decided.');
  a.status = act === 'ok' ? 'approved' : 'denied'; a.by = i.user.id; d.store.set('appeals', `${i.guildId}:${a.n}`, a);
  const out = act === 'ok' ? await lift(i, a, d) : 'denied';
  addCase(d.store, i.guildId, `appeal-${a.status}`, a.userId, i.user.id, `#${a.n} ${a.type}: ${out}`);
  await i.update({ embeds: [card(a).addFields({ name: 'Result', value: out, inline: true })], components: [buttons(a.n, true)] });
  const u = await i.client.users.fetch(a.userId).catch(() => null);
  await u?.send(`Your ${a.type} appeal in **${i.guild.name}** was **${a.status}**.`).catch(() => {});
};
