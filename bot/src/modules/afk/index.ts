import { ContainerBuilder, TextDisplayBuilder, type Message } from 'discord.js';
import type { Handler, Module } from '../../core/types.ts';
import { v2 } from '../../ui/componentsV2.ts';
import { fmtDur } from '../util.ts';

export interface Afk { reason: string; ts: number; hits: { by: string; text: string; url: string; ts: number }[] }
const card = (text: string, accent = 0x6366f1) => v2(new ContainerBuilder().setAccentColor(accent).addTextDisplayComponents(new TextDisplayBuilder().setContent(text.slice(0, 1800))));
const clean = (s: string) => s.replace(/[@`]/g, '').slice(0, 200);

/** Compact status card shown when someone goes AFK / pings an AFK user / returns. Pure text builders → unit-tested. */
export const setText = (uid: string, reason: string, ts: number) => `💤 <@${uid}> is now AFK\n> **Reason:** ${clean(reason)}\n> **Since:** <t:${Math.floor(ts / 1000)}:t>`;
export const pingText = (name: string, a: Afk, now = Date.now()) => `💤 **${clean(name)}** is AFK · ${fmtDur(now - a.ts)} · ${clean(a.reason)}`;
export const backText = (uid: string, a: Afk, now = Date.now()) =>
  `👋 Welcome back <@${uid}> — AFK for **${fmtDur(now - a.ts)}**\n> **Missed mentions:** ${a.hits.length}` + (a.hits.length ? '\n' + a.hits.slice(-8).map((h) => `> <@${h.by}> <t:${Math.floor(h.ts / 1000)}:R> — ${clean(h.text)} ([jump](${h.url}))`).join('\n') : '');

export const H: Record<string, Handler> = {
  async 'afk.set'(c) { const a: Afk = { reason: String(c.a.reason ?? 'AFK'), ts: Date.now(), hits: [] }; c.store.set('afk', `${c.guild.id}:${c.actor.id}`, a); return card(setText(c.actor.id, a.reason, a.ts)); },
  async 'afk.clear'(c) { const k = `${c.guild.id}:${c.a.user.id}`; if (!c.store.get('afk', k)) return 'That user is not AFK.'; c.store.del('afk', k); return `✅ Cleared AFK for ${c.a.user}.`; },
};

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m: Message) => {
    if (!m.inGuild() || m.author.bot) return;
    const mine = d.store.get<Afk>('afk', `${m.guildId}:${m.author.id}`);
    if (mine) { d.store.del('afk', `${m.guildId}:${m.author.id}`); void m.reply({ ...card(backText(m.author.id, mine), 0x10b981), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {}); }
    for (const u of m.mentions.users.values()) {
      const k = `${m.guildId}:${u.id}`, a = d.store.get<Afk>('afk', k); if (!a || u.id === m.author.id) continue;
      a.hits.push({ by: m.author.id, text: m.content.slice(0, 80), url: m.url, ts: Date.now() }); if (a.hits.length > 50) a.hits.shift(); d.store.set('afk', k, a);
      void m.reply({ ...card(pingText(u.username, a), 0xf59e0b), allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
    }
  });
};
