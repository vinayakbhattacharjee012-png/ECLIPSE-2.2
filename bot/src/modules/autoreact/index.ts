// Auto-reactor: the bot adds emoji reactions to messages in a chosen channel, or to messages that match a trigger.
import type { Guild, Message } from 'discord.js';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { factCard } from '../../ui/cards.ts';
import { firstTime } from '../../core/dedupe.ts';
import { matches, type Match, MATCHES } from '../autoresponder/index.ts';

export interface ReactItem { id: number; emojis: string[]; ch?: string; trigger?: string; match: Match; on: boolean }
export interface ReactCfg { next: number; items: ReactItem[] }
export const MAX_ITEMS = 25, MAX_EMOJIS = 3, PER_GUILD = 20, WINDOW_MS = 10_000;
const KEY = 'cfg:autoreact';
export const cfgOf = (s: Deps['store'], gid: string): ReactCfg => s.get<ReactCfg>(KEY, gid) ?? { next: 1, items: [] };
const save = (s: Deps['store'], gid: string, c: ReactCfg) => s.set(KEY, gid, c);

/** Split and check emojis: standard emoji, or a custom emoji from this server. Pure apart from the emoji cache lookup. */
export function parseEmojis(raw: string, g: Pick<Guild, 'emojis'>): { ok: string[] } | { err: string } {
  const parts = String(raw).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { err: 'Give at least one emoji.' };
  if (parts.length > MAX_EMOJIS) return { err: `Use at most ${MAX_EMOJIS} emojis.` };
  const ok: string[] = [];
  for (const p of parts) {
    const custom = /^<a?:\w{2,32}:(\d{17,20})>$/.exec(p);
    if (custom) { if (!g.emojis?.cache?.has(custom[1])) return { err: `${p} is not an emoji from this server.` }; ok.push(custom[1]); continue; }
    if (/^(\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]️?⃣)/u.test(p) && p.length <= 16) { ok.push(p); continue; }
    return { err: `\`${p.slice(0, 32)}\` is not an emoji.` };
  }
  return { ok: [...new Set(ok)] };
}
const shown = (e: string) => (/^\d+$/.test(e) ? `<:e:${e}>` : e);
const where = (it: ReactItem) => [it.ch ? `in <#${it.ch}>` : 'in every channel', it.trigger ? `when a message ${it.match === 'word' ? 'has the word' : it.match} "${it.trigger}"` : 'on every message'].join(' ');

/** Which items fire for this message (most specific first is not needed: every match reacts, capped at MAX_EMOJIS emojis). */
export function reactionsFor(cfg: ReactCfg, channelId: string, content: string): string[] {
  const out: string[] = [];
  for (const it of cfg.items) if (it.on && (!it.ch || it.ch === channelId) && (!it.trigger || matches({ trigger: it.trigger, match: it.match }, content))) for (const e of it.emojis) if (!out.includes(e)) out.push(e);
  return out.slice(0, MAX_EMOJIS);
}

export const H: Record<string, Handler> = {
  async 'autoreact.add'(c) {
    const cfg = cfgOf(c.store, c.guild.id), match = String(c.a.match ?? 'word') as Match, trigger = c.a.trigger ? String(c.a.trigger).toLowerCase().trim().slice(0, 100) : undefined, ch: any = c.a.channel;
    if (!ch && !trigger) return '⛔ Pick a channel, a trigger, or both. Without either it would react to every message in the server.';
    if (trigger !== undefined && trigger.length < 2) return '⛔ The trigger needs at least 2 characters.';
    if (!MATCHES.includes(match)) return `⛔ Match must be: ${MATCHES.join(' | ')}.`;
    if (ch && !ch.isTextBased?.()) return '⛔ Pick a text channel.';
    if (cfg.items.length >= MAX_ITEMS) return `⛔ Limit reached (${MAX_ITEMS}). Remove one first.`;
    const em = parseEmojis(String(c.a.emojis), c.guild); if ('err' in em) return `⛔ ${em.err}`;
    const it: ReactItem = { id: cfg.next++, emojis: em.ok, ...(ch ? { ch: ch.id } : {}), ...(trigger ? { trigger } : {}), match, on: true };
    cfg.items.push(it); save(c.store, c.guild.id, cfg);
    return factCard({ tone: 'success', title: '✨ Auto-reaction added', desc: `I will react with ${it.emojis.map(shown).join(' ')} ${where(it)}.`, fields: [['ID', `#${it.id}`]], context: 'Auto-reactor' });
  },
  async 'autoreact.remove'(c) {
    const cfg = cfgOf(c.store, c.guild.id), n = cfg.items.length; cfg.items = cfg.items.filter((i) => i.id !== Number(c.a.id));
    if (cfg.items.length === n) return 'No auto-reaction with that ID.'; save(c.store, c.guild.id, cfg); return `🗑️ Removed auto-reaction #${c.a.id}.`;
  },
  async 'autoreact.toggle'(c) {
    const cfg = cfgOf(c.store, c.guild.id), it = cfg.items.find((i) => i.id === Number(c.a.id)); if (!it) return 'No auto-reaction with that ID.';
    it.on = !it.on; save(c.store, c.guild.id, cfg); return `${it.on ? '🟢 Turned on' : '⚪ Turned off'} auto-reaction #${it.id}.`;
  },
  async 'autoreact.list'(c) {
    const l = cfgOf(c.store, c.guild.id).items;
    return factCard({ tone: 'brand', title: '✨ Auto-reactions', desc: l.length ? `**${l.length}** of ${MAX_ITEMS} used.` : 'None yet. Add one with `/autoreact add`.', fields: l.slice(0, 20).map((it) => [`#${it.id} ${it.on ? '🟢' : '⚪'}`, `${it.emojis.map(shown).join(' ')} ${where(it)}`] as [string, string]), ephemeral: true, context: 'Auto-reactor' });
  },
};

const recent = new Map<string, number[]>();
/** At most PER_GUILD reactions per WINDOW_MS per server, so a busy channel cannot get the bot rate-limited. */
export function allow(gid: string, n: number, now = Date.now()): boolean {
  const ts = (recent.get(gid) ?? []).filter((t) => now - t < WINDOW_MS);
  if (ts.length + n > PER_GUILD) { recent.set(gid, ts); return false; }
  for (let k = 0; k < n; k++) ts.push(now); recent.set(gid, ts); return true;
}

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', async (m: Message) => {
    if (!m.inGuild() || m.author.bot || !firstTime(`react:${m.id}`)) return;
    const cfg = d.store.get<ReactCfg>(KEY, m.guildId); if (!cfg?.items.length) return;
    if (d.store.get<any>('cfg:cfg', m.guildId)?.disabled?.includes('autoreact')) return;
    const list = reactionsFor(cfg, m.channelId, m.content ?? ''); if (!list.length || !allow(m.guildId, list.length)) return;
    for (const e of list) await m.react(e).catch(() => {}); // a removed emoji or missing permission skips that one reaction
  });
};
