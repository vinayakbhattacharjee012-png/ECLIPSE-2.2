import { PermissionFlagsBits as P } from 'discord.js';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { V2, panel, rows, STATUS } from '../../ui/componentsV2.ts';
import { COLOR } from '../../ui/theme.ts';

export const STICKY_FOOTER = '📌 Sticky message';
export const MAX_STICKY = 5, REPOST_DELAY_MS = 6000;
interface Sticky { text: string; title?: string }
export interface AutoSlow { on: boolean; threshold: number }
const stickyKey = (gid: string, ch: string) => `${gid}:${ch}`;
const slowCfg = (s: any, gid: string): AutoSlow => ({ on: false, threshold: 15, ...(s.get('cfg:autoslow', gid) ?? {}) });

// Memory only (bounded by channels that are active right now): no database writes for chat activity.
const timers = new Map<string, NodeJS.Timeout>(), lastId = new Map<string, string>();
export interface Win { t: number[]; applied: number; lastHigh: number }
const wins = new Map<string, Win>();
/** Slowmode seconds for `count` messages in the last 10 s (0 = chat is calm). */
export const slowLevel = (count: number, threshold: number) => (count <= threshold ? 0 : count > threshold * 3 ? 30 : count > threshold * 2 ? 15 : 5);
/** Reset only after a full minute without a spike, and only if we set the slowmode ourselves. */
export const shouldReset = (w: Win, now: number) => w.applied > 0 && now - w.lastHigh >= 60_000;

/** The sticky post: no thumbnail, so each repost is one light message. */
export const stickyCard = (s: Sticky) => panel({ title: s.title ?? '📌 Pinned', accent: COLOR.brand, thumbnail: false, body: [s.text], footer: STICKY_FOOTER });
/** Finds our sticky after a restart: old embed posts by footer, card posts by their footer line. */
export const isSticky = (m: any) => m.embeds?.[0]?.footer?.text === STICKY_FOOTER || (!!m.flags?.has?.(V2) && JSON.stringify(m.components ?? []).includes(STICKY_FOOTER));
async function repost(d: Pick<Deps, 'client' | 'store'>, ch: any) {
  const s = d.store.get<Sticky>('sticky', stickyKey(ch.guildId, ch.id)); if (!s || !ch.isSendable?.()) return;
  const prev = lastId.get(ch.id);
  if (prev) await ch.messages.delete(prev).catch(() => {});
  else for (const m of (await ch.messages.fetch({ limit: 15 }).catch(() => null))?.values() ?? []) if (m.author.id === d.client.user?.id && isSticky(m)) await m.delete().catch(() => {});
  const sent = await ch.send(stickyCard(s)).catch(() => null);
  if (sent) lastId.set(ch.id, sent.id);
}

export const H: Record<string, Handler> = {
  async 'sticky.set'(c) {
    const ch: any = c.a.channel ?? c.channel; if (!ch?.isSendable?.() || !ch.guild) return '⛔ Pick a text channel I can send in.';
    const count = c.store.entries('sticky', `${c.guild.id}:`).length, key = stickyKey(c.guild.id, ch.id);
    if (!c.store.get('sticky', key) && count >= MAX_STICKY) return `⛔ Limit of ${MAX_STICKY} sticky messages per server.`;
    const text = String(c.a.message).trim().slice(0, 1500); if (!text) return '⛔ The message is empty.';
    c.store.set('sticky', key, { text, title: c.a.title ? String(c.a.title).slice(0, 100) : undefined } as Sticky);
    lastId.delete(ch.id); await repost(c, ch); return `📌 Sticky message set in ${ch}. It moves to the bottom after new messages.`;
  },
  async 'sticky.remove'(c) {
    const ch: any = c.a.channel ?? c.channel, key = stickyKey(c.guild.id, ch.id); if (!c.store.get('sticky', key)) return 'No sticky message in that channel.';
    c.store.del('sticky', key); clearTimeout(timers.get(ch.id)); timers.delete(ch.id);
    const prev = lastId.get(ch.id); lastId.delete(ch.id); if (prev) await ch.messages.delete(prev).catch(() => {});
    else for (const m of (await ch.messages.fetch({ limit: 15 }).catch(() => null))?.values() ?? []) if (m.author.id === c.client.user?.id && m.embeds[0]?.footer?.text === STICKY_FOOTER) await m.delete().catch(() => {});
    return '🗑️ Sticky message removed.';
  },
  async 'sticky.list'(c) { return panel({ title: 'Sticky messages', accent: COLOR.brand, ephemeral: true, body: [c.store.entries<Sticky>('sticky', `${c.guild.id}:`).map(([k, s]) => `> <#${k.split(':')[1]}> — ${s.text.slice(0, 80)}`).join('\n') || '> None. Use `/sticky set`.'] }); },

  async 'autoslowmode.enable'(c) {
    const n = Math.floor(Number(c.a.msgs_per_10s)); if (!(n >= 3 && n <= 200)) return '⛔ msgs_per_10s must be 3-200.';
    if (!c.me.permissions.has(P.ManageChannels)) return '⛔ I need **Manage Channels** to change slowmode.';
    c.store.set('cfg:autoslow', c.guild.id, { on: true, threshold: n } as AutoSlow);
    return panel({ title: 'Auto-slowmode', badge: STATUS.on, accent: 0x10b981, ephemeral: true, body: [rows([['Trigger', `more than ${n} messages in 10 s in one channel`], ['Slowmode', `5 s → 15 s → 30 s as the spike grows`], ['Reset', 'after 60 s of calm (only slowmodes I set)']])] });
  },
  async 'autoslowmode.disable'(c) {
    c.store.set('cfg:autoslow', c.guild.id, { on: false, threshold: slowCfg(c.store, c.guild.id).threshold } as AutoSlow);
    for (const [id, w] of wins) { const ch: any = c.client.channels.cache.get(id); if (ch?.guildId === c.guild.id && w.applied && ch.rateLimitPerUser === w.applied) await ch.setRateLimitPerUser(0, 'auto-slowmode disabled').catch(() => {}); if (ch?.guildId === c.guild.id) wins.delete(id); }
    return '⚫ Auto-slowmode disabled and any slowmode I set was cleared.';
  },
};

function track(d: Deps, m: any) {
  const cfg = slowCfg(d.store, m.guildId); if (!cfg.on) return;
  const now = Date.now(), w = wins.get(m.channelId) ?? { t: [], applied: 0, lastHigh: 0 };
  w.t.push(now); while (w.t.length && w.t[0] < now - 10_000) w.t.shift(); if (w.t.length > 500) w.t.splice(0, w.t.length - 500);
  wins.set(m.channelId, w);
  const level = slowLevel(w.t.length, cfg.threshold); if (!level) return;
  w.lastHigh = now;
  const ch = m.channel; if (level <= w.applied || !ch.setRateLimitPerUser || (w.applied === 0 && ch.rateLimitPerUser > 0)) return; // never override a slowmode a human set
  if (!m.guild.members.me?.permissions.has(P.ManageChannels)) return;
  w.applied = level; void ch.setRateLimitPerUser(level, 'auto-slowmode: chat spike').catch(() => {});
}

export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', (m) => {
    if (!m.inGuild()) return;
    if (!m.author.bot) track(d, m);
    if (m.author.id === d.client.user?.id || !d.store.get('sticky', stickyKey(m.guildId, m.channelId)) || timers.has(m.channelId)) return;
    const t = setTimeout(() => { timers.delete(m.channelId); void repost(d, m.channel); }, REPOST_DELAY_MS); t.unref(); timers.set(m.channelId, t);
  });
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [id, w] of wins) {
      if (shouldReset(w, now)) { const ch: any = d.client.channels.cache.get(id); if (ch && ch.rateLimitPerUser === w.applied) void ch.setRateLimitPerUser(0, 'auto-slowmode: chat calmed').catch(() => {}); wins.delete(id); }
      else if (!w.applied && (!w.t.length || w.t[w.t.length - 1] < now - 30_000)) wins.delete(id);
    }
  }, 15_000); sweep.unref();
};
