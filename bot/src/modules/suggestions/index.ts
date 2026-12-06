// Suggestions: members post ideas, everyone votes once (up or down, changeable), staff approve / deny / mark as considering.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits as P, TextInputBuilder, TextInputStyle, type Guild } from 'discord.js';
import { audit } from '../../core/audit.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, sig, brandFooter } from '../../ui/theme.ts';
import { track } from '../engage/index.ts';
import { eph } from '../util.ts';

export interface SuggestCfg { channel: string; anon: boolean; role?: string; next: number }
export type Status = 'open' | 'considering' | 'approved' | 'denied';
export interface Suggestion { n: number; gid: string; uid: string; text: string; anon: boolean; up: string[]; down: string[]; status: Status; reason?: string; by?: string; ch: string; msg?: string; ts: number }

const STATUS: Record<Status, { label: string; color: number }> = {
  open: { label: '🗳️ Open for votes', color: COLOR.brand }, considering: { label: '🤔 Under consideration', color: COLOR.warn },
  approved: { label: '✅ Approved', color: COLOR.success }, denied: { label: '❌ Denied', color: COLOR.danger },
};
const cfgOf = (s: Deps['store'], gid: string) => s.get<SuggestCfg>('cfg:suggest', gid);
const key = (gid: string, n: number) => `${gid}:${n}`;

/** One vote per person; voting the same way again removes it, voting the other way switches it. Pure, exported for tests. */
export function vote(s: Pick<Suggestion, 'up' | 'down'>, uid: string, dir: 'up' | 'down') {
  const same = s[dir], other = dir === 'up' ? s.down : s.up, had = same.includes(uid);
  const o = other.filter((x) => x !== uid), n = had ? same.filter((x) => x !== uid) : [...same, uid];
  return dir === 'up' ? { up: n, down: o, now: had ? null : dir } : { up: o, down: n, now: had ? null : dir };
}

export function card(s: Suggestion, g: Pick<Guild, 'name'>) {
  const st = STATUS[s.status], total = s.up.length + s.down.length, pct = total ? Math.round((s.up.length / total) * 100) : 0;
  const e = new EmbedBuilder().setColor(st.color).setTitle(`💡 Suggestion #${s.n}`).setDescription(s.text.slice(0, 2000))
    .addFields({ name: 'Status', value: st.label, inline: true }, { name: 'Votes', value: `👍 ${s.up.length} · 👎 ${s.down.length}${total ? ` · ${pct}% for` : ''}`, inline: true },
      { name: 'From', value: s.anon ? 'Anonymous' : `<@${s.uid}>`, inline: true })
    .setFooter(brandFooter(`Suggestions · ${g.name}`.slice(0, 80))).setTimestamp(s.ts);
  if (s.reason || s.by) e.addFields({ name: s.status === 'denied' ? 'Why' : 'Staff note', value: `${s.reason?.slice(0, 900) || '—'}${s.by ? `\n— <@${s.by}>` : ''}` });
  const open = s.status === 'open' || s.status === 'considering';
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`suggestions:v:${s.n}:up`).setEmoji('👍').setLabel(String(s.up.length)).setStyle(ButtonStyle.Success).setDisabled(!open),
    new ButtonBuilder().setCustomId(`suggestions:v:${s.n}:down`).setEmoji('👎').setLabel(String(s.down.length)).setStyle(ButtonStyle.Danger).setDisabled(!open));
  return { embeds: [e], components: [row], allowedMentions: { parse: [] as never[] } };
}

async function post(d: Pick<Deps, 'store' | 'client'>, g: Guild, uid: string, text: string, anon: boolean): Promise<string> {
  const cfg = cfgOf(d.store, g.id); if (!cfg) return 'Suggestions are not set up. Ask staff to run `/suggest setup`.';
  const ch: any = g.channels.cache.get(cfg.channel); if (!ch?.isSendable?.()) return 'The suggestions channel is missing or I cannot post there.';
  const t = text.trim(); if (t.length < 10) return 'Write at least 10 characters.';
  cfg.next = (cfg.next ?? 0) + 1; d.store.set('cfg:suggest', g.id, cfg);
  const s: Suggestion = { n: cfg.next, gid: g.id, uid, text: t.slice(0, 2000), anon: anon && cfg.anon, up: [], down: [], status: 'open', ch: ch.id, ts: Date.now() };
  const m = await ch.send(card(s, g)).catch(() => null); if (!m) return 'I could not post in the suggestions channel.';
  s.msg = m.id; d.store.set('suggestion', key(g.id, s.n), s); void track(d, g.id, uid, 'suggest');
  await m.startThread?.({ name: `Suggestion #${s.n}`, autoArchiveDuration: 4320 }).catch(() => {});
  audit(d.store, d.client as any, { guildId: g.id, userId: uid, feature: 'suggest.submit', phase: 'ok', detail: `#${s.n}${s.anon ? ' (anonymous)' : ''}` });
  return `✅ Posted as suggestion **#${s.n}** in <#${ch.id}>.`;
}

async function refresh(d: Pick<Deps, 'store' | 'client'>, g: Guild, s: Suggestion) {
  const ch: any = g.channels.cache.get(s.ch), m = await ch?.messages?.fetch(s.msg).catch(() => null); if (m) await m.edit(card(s, g)).catch(() => {});
}
const isStaff = (c: { actor: any; store: Deps['store']; guild: Guild }) => { const r = cfgOf(c.store, c.guild.id)?.role; return c.actor.permissions.has(P.ManageGuild) || (!!r && c.actor.roles.cache.has(r)); };

function decide(status: Status): Handler {
  return async (c) => {
    if (!isStaff(c)) return '⛔ Only staff (Manage Server or the suggestions reviewer role) can do that.';
    const s = c.store.get<Suggestion>('suggestion', key(c.guild.id, Number(c.a.id))); if (!s) return `No suggestion #${c.a.id} here.`;
    s.status = status; s.reason = c.a.reason ? String(c.a.reason).slice(0, 900) : undefined; s.by = c.actor.id; c.store.set('suggestion', key(c.guild.id, s.n), s);
    await refresh(c, c.guild, s);
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: `suggest.${status}`, phase: 'ok', detail: `#${s.n}` });
    if (!s.anon && status !== 'considering') await (await c.client.users.fetch(s.uid).catch(() => null))?.send(`Your suggestion **#${s.n}** in **${c.guild.name}** was ${status}.${s.reason ? ` Note: ${s.reason}` : ''}`).catch(() => {});
    return `✅ Suggestion #${s.n} marked **${STATUS[status].label}**.`;
  };
}

export const H: Record<string, Handler> = {
  async 'suggest.setup'(c) {
    const ch: any = c.a.channel; if (!ch?.isSendable?.()) return 'Pick a text channel I can post in.';
    const old = cfgOf(c.store, c.guild.id);
    c.store.set('cfg:suggest', c.guild.id, { channel: ch.id, anon: c.a.anonymous ?? old?.anon ?? true, role: c.a.reviewer?.id ?? old?.role, next: old?.next ?? 0 } satisfies SuggestCfg);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId('suggestions:new').setEmoji('💡').setLabel('Make a suggestion').setStyle(ButtonStyle.Primary));
    if (c.a.post !== false) await ch.send({ embeds: [new EmbedBuilder().setColor(COLOR.brand).setTitle('💡 Suggestions').setDescription('Have an idea for the server? Press the button, describe it, and everyone can vote.').setFooter(brandFooter('Suggestions'))], components: [row] }).catch(() => {});
    return `✅ Suggestions go to <#${ch.id}>. Anonymous posts ${c.a.anonymous === false ? 'off' : 'allowed'}.`;
  },
  async 'suggest.submit'(c) { return eph(await post(c, c.guild, c.actor.id, String(c.a.idea ?? ''), !!c.a.anonymous)); },
  'suggest.approve': decide('approved'), 'suggest.deny': decide('denied'), 'suggest.consider': decide('considering'),
};

export const component: Module['component'] = async (i, d) => {
  const [, kind, n, dir] = i.customId.split(':');
  if (kind === 'new') {
    const cfg = cfgOf(d.store, i.guildId); if (!cfg) return void i.reply(eph('Suggestions are not set up.'));
    const m = new ModalBuilder().setCustomId('suggestions:send').setTitle('New suggestion').addLabelComponents(
      new LabelBuilder().setLabel('Your idea').setTextInputComponent(new TextInputBuilder().setCustomId('idea').setStyle(TextInputStyle.Paragraph).setMinLength(10).setMaxLength(2000).setRequired(true)),
      ...(cfg.anon ? [new LabelBuilder().setLabel('Post anonymously? Type "yes" to hide your name').setTextInputComponent(new TextInputBuilder().setCustomId('anon').setStyle(TextInputStyle.Short).setMaxLength(3).setRequired(false))] : []));
    return void i.showModal(m);
  }
  if (kind === 'send') {
    const anon = /^y(es)?$/i.test((() => { try { return i.fields.getTextInputValue('anon'); } catch { return ''; } })().trim());
    await i.deferReply({ flags: MessageFlags.Ephemeral }); return void i.editReply(await post(d, i.guild, i.user.id, i.fields.getTextInputValue('idea'), anon));
  }
  if (kind === 'v') {
    const s = d.store.get<Suggestion>('suggestion', key(i.guildId, Number(n))); if (!s) return void i.reply(eph('This suggestion no longer exists.'));
    if (s.status !== 'open' && s.status !== 'considering') return void i.reply(eph('Voting on this suggestion has closed.'));
    const r = vote(s, i.user.id, dir === 'down' ? 'down' : 'up'); s.up = r.up; s.down = r.down; d.store.set('suggestion', key(i.guildId, s.n), s);
    return void i.update(card(s, i.guild));
  }
};
