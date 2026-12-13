import { MessageFlags, type Message } from 'discord.js';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { factCard } from '../../ui/cards.ts';
import { firstTime } from '../../core/dedupe.ts';

export type Match = 'contains' | 'exact' | 'starts' | 'word';
export interface Item { id: number; trigger: string; response: string; match: Match; on: boolean }
export interface ArCfg { next: number; items: Item[] }
export const MATCHES: Match[] = ['contains', 'exact', 'starts', 'word'], MAX_ITEMS = 50, COOLDOWN_MS = 5000;
const cfgOf = (s: Deps['store'], gid: string): ArCfg => s.get<ArCfg>('cfg:autoresponder', gid) ?? { next: 1, items: [] };
const save = (s: Deps['store'], gid: string, c: ArCfg) => s.set('cfg:autoresponder', gid, c);
const escRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Pure matcher (case-insensitive). `word` = the trigger appears as a whole word, so "hi" does not fire inside "this". */
export function matches(it: Pick<Item, 'trigger' | 'match'>, content: string): boolean {
  const c = content.toLowerCase().trim(), t = it.trigger;
  return it.match === 'exact' ? c === t : it.match === 'starts' ? c.startsWith(t) : it.match === 'word' ? new RegExp(`(^|[^\\p{L}\\p{N}_])${escRe(t)}($|[^\\p{L}\\p{N}_])`, 'u').test(c) : c.includes(t);
}
export const fill = (text: string, v: { user: string; username: string; server: string; channel: string; members: number }) =>
  text.replace(/\{user\}/gi, v.user).replace(/\{username\}/gi, v.username).replace(/\{server\}/gi, v.server).replace(/\{channel\}/gi, v.channel).replace(/\{members\}/gi, String(v.members));

const cd = new Map<string, number>();
export const H: Record<string, Handler> = {
  async 'autoresponder.add'(c) {
    const cfg = cfgOf(c.store, c.guild.id), trigger = String(c.a.trigger).toLowerCase().trim().slice(0, 100), response = String(c.a.response).slice(0, 1500), match = String(c.a.match ?? 'contains') as Match;
    if (trigger.length < 2) return 'The trigger needs at least 2 characters.'; if (!MATCHES.includes(match)) return `Match must be: ${MATCHES.join(' | ')}.`;
    if (cfg.items.length >= MAX_ITEMS) return `Limit reached (${MAX_ITEMS}). Remove one first.`; if (cfg.items.some((i) => i.trigger === trigger && i.match === match)) return 'That trigger already exists.';
    const it: Item = { id: cfg.next++, trigger, response, match, on: true }; cfg.items.push(it); save(c.store, c.guild.id, cfg);
    return factCard({ tone: 'success', title: '🤖 Auto Responder Added', desc: 'The bot will now reply when a message matches.', fields: [['ID', `#${it.id}`], ['Trigger', trigger], ['Match', match], ['Reply', response]], context: 'Auto responder' });
  },
  async 'autoresponder.remove'(c) {
    const cfg = cfgOf(c.store, c.guild.id), n = cfg.items.length; cfg.items = cfg.items.filter((i) => i.id !== Number(c.a.id)); if (cfg.items.length === n) return 'No auto responder with that ID.'; save(c.store, c.guild.id, cfg); return `🗑️ Removed #${c.a.id}.`;
  },
  async 'autoresponder.toggle'(c) {
    const cfg = cfgOf(c.store, c.guild.id), it = cfg.items.find((i) => i.id === Number(c.a.id)); if (!it) return 'No auto responder with that ID.'; it.on = !it.on; save(c.store, c.guild.id, cfg); return `${it.on ? '🟢 Enabled' : '⚫ Disabled'} #${it.id}.`;
  },
  async 'autoresponder.clear'(c) {
    if (!(await c.confirm('Delete ALL auto responders on this server?'))) return; save(c.store, c.guild.id, { next: 1, items: [] }); return '🗑️ All auto responders cleared.';
  },
  async 'autoresponder.list'(c) {
    const l = cfgOf(c.store, c.guild.id).items;
    return factCard({ tone: 'brand', title: '🤖 Auto Responders', desc: l.length ? `**${l.length}** of ${MAX_ITEMS} used. Placeholders: \`{user}\` \`{username}\` \`{server}\` \`{channel}\` \`{members}\`` : 'None yet. Add one with `/autoresponder add`.', fields: l.slice(0, 20).map((i): [string, string] => [`${i.on ? '🟢' : '⚫'} #${i.id} · ${i.match}`, `**${i.trigger}**\n› ${i.response.slice(0, 120)}`]), context: 'Auto responder' });
  },
};

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m: Message) => {
    if (!m.inGuild() || m.author.bot || !m.content || !firstTime(`msg:${m.id}`)) return;
    const cfg = d.store.get<ArCfg>('cfg:autoresponder', m.guildId); if (!cfg?.items.length) return;
    if (d.store.get<any>('cfg:cfg', m.guildId)?.disabled?.includes('autoresponder')) return;
    const it = cfg.items.find((i) => i.on && matches(i, m.content)); if (!it) return;
    const k = `${m.guildId}:${m.channelId}:${it.id}`, now = Date.now(); if ((cd.get(k) ?? 0) > now - COOLDOWN_MS) return; cd.set(k, now); if (cd.size > 2000) cd.delete(cd.keys().next().value!);
    const text = fill(it.response, { user: `<@${m.author.id}>`, username: m.author.username, server: m.guild.name, channel: `<#${m.channelId}>`, members: m.guild.memberCount });
    if ('send' in m.channel) await m.reply({ content: text.slice(0, 2000), allowedMentions: { users: [m.author.id], repliedUser: false } }).catch(() => {});
  });
};
