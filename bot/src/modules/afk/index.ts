import type { Message } from 'discord.js';
import type { Handler, Module } from '../../core/types.ts';
import { factCard } from '../../ui/cards.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';

export interface Afk { reason: string; ts: number; hits: { by: string; text: string; url: string; ts: number }[] }
const clean = (s: string) => s.replace(/[@`]/g, '').slice(0, 200);
/** "2h 14m", "3d 4h", "45m": easier to read than decimals. */
export const away = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60_000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60; return d ? `${d}d ${h}h` : h ? `${h}h ${r}m` : `${r}m`; };
const PING_CARD_TTL = 20_000; // the "is away" note removes itself so busy chats don't fill up
type Who = { id: string; name: string; avatar?: string | null };

/** 🌙 Going away. Pure builders (Components V2 cards), so they are unit-tested. */
export const afkSetCard = (u: Who, reason: string, ts: number) => factCard({ tone: 'brand', title: '🌙 Away from keyboard', thumb: u.avatar, context: 'AFK · send any message to come back',
  desc: `<@${u.id}> stepped away. I'll collect every mention and hand them over when they're back.`,
  fields: [['💬 Reason', clean(reason) || 'AFK'], ['🕰️ Since', `<t:${Math.floor(ts / 1000)}:R>`], ['📨 Mentions', '0 so far']] });
/** 🌙 Someone pinged an AFK member. */
export const afkPingCard = (u: Who, a: Afk, now = Date.now()) => factCard({ tone: 'warn', title: `🌙 ${clean(u.name)} is away`, thumb: u.avatar, context: 'AFK · they will see your message when they return',
  desc: `> ${clean(a.reason) || 'AFK'}`, fields: [[`${EM.community.afk} Away for`, away(now - a.ts)], ['📨 Mentions waiting', a.hits.length]] });
/** ☀️ Back: how long, and who pinged with jump links. */
export const afkBackCard = (u: Who, a: Afk, now = Date.now()) => factCard({ tone: 'success', title: `☀️ Welcome back, ${clean(u.name)}!`, thumb: u.avatar, context: 'AFK',
  desc: `You were away for **${away(now - a.ts)}**${a.hits.length ? '. Here is what you missed:' : ' and nobody pinged you.'}`,
  fields: [['📨 Missed mentions', a.hits.length], ['💬 You were', clean(a.reason) || 'AFK'],
    ...(a.hits.length ? [['🔔 Who pinged you', a.hits.slice(-8).reverse().map((h) => `<@${h.by}> <t:${Math.floor(h.ts / 1000)}:R> · ${clean(h.text) || '(no text)'} · [jump](${h.url})`).join('\n').slice(0, 1024)] as [string, string]] : [])] });
const who = (m: { id: string; displayName?: string; user?: any; username?: string; displayAvatarURL?: (o?: any) => string }) =>
  ({ id: m.id, name: m.displayName ?? m.user?.username ?? m.username ?? m.id, avatar: (m.displayAvatarURL ?? m.user?.displayAvatarURL)?.call(m.displayAvatarURL ? m : m.user, { size: 128 }) ?? null });

export const H: Record<string, Handler> = {
  async 'afk.set'(c) { const a: Afk = { reason: String(c.a.reason ?? 'AFK'), ts: Date.now(), hits: [] }; c.store.set('afk', `${c.guild.id}:${c.actor.id}`, a); return afkSetCard(who(c.actor), a.reason, a.ts); },
  async 'afk.clear'(c) { const k = `${c.guild.id}:${c.a.user.id}`; if (!c.store.get('afk', k)) return '⚠️ That member is not AFK.'; c.store.del('afk', k); return `✅ Cleared the AFK status of ${c.a.user}.`; },
};

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m: Message) => {
    if (!m.inGuild() || m.author.bot) return;
    const mine = d.store.get<Afk>('afk', `${m.guildId}:${m.author.id}`);
    if (mine) { d.store.del('afk', `${m.guildId}:${m.author.id}`); void m.reply({ ...afkBackCard(who(m.member ?? m.author), mine), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {}); }
    for (const u of m.mentions.users.values()) {
      const k = `${m.guildId}:${u.id}`, a = d.store.get<Afk>('afk', k); if (!a || u.id === m.author.id) continue;
      a.hits.push({ by: m.author.id, text: m.content.slice(0, 80), url: m.url, ts: Date.now() }); if (a.hits.length > 50) a.hits.shift(); d.store.set('afk', k, a);
      const note = await m.reply({ ...afkPingCard(who(m.guild.members.cache.get(u.id) ?? u), a), allowedMentions: { parse: [], repliedUser: false } }).catch(() => null);
      if (note) setTimeout(() => void note.delete().catch(() => {}), PING_CARD_TTL);
    }
  });
};
