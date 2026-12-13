// Achievements and daily/weekly/monthly quests with Nebula Coins rewards.
import { MessageFlags } from 'discord.js';
import { checkRole, isDangerous } from '../../core/hierarchy.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { panel } from '../../ui/componentsV2.ts';
import { eph } from '../util.ts';
import { CURRENCY_SYMBOL, grantNebulaCoins } from '../progression2/index.ts';

export type Signal = 'msg' | 'event' | 'suggest' | 'onboard';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export interface AchDef {
  key: string;
  name: string;
  desc: string;
  rarity: Rarity;
  points: number;
  coins?: number;
  need?: number;
  counter?: 'onboard' | 'event' | 'suggest' | 'days' | 'age';
  manual?: boolean;
}
export const ACH: AchDef[] = [
  { key: 'first_steps', name: 'First Steps', desc: 'Complete onboarding', rarity: 'common', points: 10, coins: 50, need: 1, counter: 'onboard' },
  { key: 'regular', name: 'Regular', desc: 'Be active on 7 different days', rarity: 'uncommon', points: 25, coins: 150, need: 7, counter: 'days' },
  { key: 'dedicated', name: 'Dedicated', desc: 'Be active on 30 different days', rarity: 'rare', points: 75, coins: 500, need: 30, counter: 'days' },
  { key: 'event_explorer', name: 'Event Explorer', desc: 'Check in to an event', rarity: 'common', points: 20, coins: 75, need: 1, counter: 'event' },
  { key: 'event_regular', name: 'Event Regular', desc: 'Check in to 5 events', rarity: 'rare', points: 60, coins: 350, need: 5, counter: 'event' },
  { key: 'contributor', name: 'Community Contributor', desc: 'Post a suggestion', rarity: 'uncommon', points: 20, coins: 100, need: 1, counter: 'suggest' },
  { key: 'veteran', name: 'Veteran', desc: 'Be a member for 180 days (checked when you are active)', rarity: 'epic', points: 100, coins: 1000, need: 180, counter: 'age' },
  { key: 'helper', name: 'Community Helper', desc: 'Recognised by staff', rarity: 'epic', points: 100, coins: 750, manual: true },
  { key: 'champion', name: 'Champion', desc: 'Win a community competition (awarded by staff)', rarity: 'legendary', points: 150, coins: 1500, manual: true },
];
export interface Quest {
  id: string;
  name: string;
  desc: string;
  signal: Exclude<Signal, 'onboard'>;
  target: number;
  period: 'daily' | 'weekly' | 'monthly';
  points: number;
  coins?: number;
}
export const DEFAULT_QUESTS: Quest[] = [
  { id: 'chat', name: 'Join the conversation', desc: 'Send 5 real messages (8+ characters, one counts every 30 s)', signal: 'msg', target: 5, period: 'daily', points: 10, coins: 50 },
  { id: 'event', name: 'Show up', desc: 'Check in to an event', signal: 'event', target: 1, period: 'weekly', points: 25, coins: 150 },
  { id: 'idea', name: 'Share an idea', desc: 'Post a suggestion', signal: 'suggest', target: 1, period: 'weekly', points: 15, coins: 100 },
];
export interface AchCfg {
  on: boolean;
  points: Record<string, number>;
  coins?: Record<string, number>;
  roles: Record<string, string>;
  off: string[];
  custom: Quest[];
  offQuests: string[];
  next: number;
}
export interface Rec {
  points: number;
  unlocked: Record<string, number>;
  c: { onboard: number; event: number; suggest: number };
  days: string[];
  quests: Record<string, { k: string; n: number; done: boolean }>;
  qdone: number;
}

const DAY = 86_400_000, MAX_CUSTOM = 20;
export const cfgOf = (s: Deps['store'], gid: string): AchCfg => ({
  on: false,
  points: {},
  coins: {},
  roles: {},
  off: [],
  custom: [],
  offQuests: [],
  next: 0,
  ...(s.get<AchCfg>('cfg:ach', gid) ?? {}),
});
const recOf = (s: Deps['store'], gid: string, uid: string): Rec => ({
  points: 0,
  unlocked: {},
  c: { onboard: 0, event: 0, suggest: 0 },
  days: [],
  quests: {},
  qdone: 0,
  ...(s.get<Rec>('ach', `${gid}:${uid}`) ?? {}),
});
export const quests = (cfg: AchCfg) => [...DEFAULT_QUESTS, ...cfg.custom].filter((q) => !cfg.offQuests.includes(q.id));
const day = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Period key (UTC): date for daily, Monday's date for weekly, YYYY-MM for monthly. */
export const periodKey = (p: Quest['period'], now: number) => {
  if (p === 'daily') return day(now);
  if (p === 'monthly') return new Date(now).toISOString().slice(0, 7);
  return day(now - ((new Date(now).getUTCDay() + 6) % 7) * DAY);
};

export const periodEnd = (p: Quest['period'], now: number) => {
  if (p === 'monthly') {
    const d = new Date(now);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  return Date.parse(periodKey(p, now)) + (p === 'daily' ? 1 : 7) * DAY;
};

/** Pure core: applies one signal to a record and returns what unlocked / completed. Exported for tests. */
export function apply(rec: Rec, cfg: AchCfg, sig: Signal, now: number, ageDays?: number) {
  const unlocked: AchDef[] = [], done: Quest[] = [];
  if (sig === 'msg') {
    const d = day(now);
    if (!rec.days.includes(d)) rec.days = [...rec.days, d].slice(-400);
  } else {
    rec.c[sig] = sig === 'onboard' ? 1 : rec.c[sig] + 1;
  }
  const val = (a: AchDef) =>
    a.counter === 'days' ? rec.days.length : a.counter === 'age' ? ageDays ?? 0 : a.counter ? rec.c[a.counter] : 0;
  for (const a of ACH) {
    if (!a.manual && !cfg.off.includes(a.key) && !rec.unlocked[a.key] && val(a) >= (a.need ?? 1)) {
      rec.unlocked[a.key] = now;
      unlocked.push(a);
    }
  }
  for (const q of quests(cfg)) {
    if (q.signal !== sig) continue;
    const k = periodKey(q.period, now);
    const e = rec.quests[q.id]?.k === k ? rec.quests[q.id] : { k, n: 0, done: false };
    if (!e.done && ++e.n >= q.target) {
      e.done = true;
      rec.qdone++;
      done.push(q);
    }
    rec.quests[q.id] = e;
  }
  rec.points +=
    unlocked.reduce((n, a) => n + (cfg.points[a.key] ?? a.points), 0) +
    done.reduce((n, q) => n + q.points, 0);
  return { unlocked, done };
}

const dm = async (d: Pick<Deps, 'client'>, uid: string, text: string) => {
  await (await d.client.users.fetch(uid).catch(() => null))?.send({ content: text, allowedMentions: { parse: [] } }).catch(() => {});
};
async function reward(d: Pick<Deps, 'client'>, gid: string, uid: string, cfg: AchCfg, list: AchDef[]) {
  const g = d.client.guilds.cache.get(gid);
  if (!g) return;
  for (const a of list) {
    const rid = cfg.roles[a.key], role = rid ? g.roles.cache.get(rid) : undefined, me = g.members.me;
    if (role && me && !isDangerous(role) && me.roles.highest.position > role.position) {
      await (await g.members.fetch(uid).catch(() => null))?.roles.add(role, `achievement: ${a.name}`).catch(() => {});
    }
  }
}

/** Entry point for other modules. Never throws; does nothing until a server turns achievements on. */
export async function track(d: Pick<Deps, 'client' | 'store'>, gid: string, uid: string, sig: Signal, ageDays?: number, now = Date.now()) {
  try {
    const cfg = cfgOf(d.store, gid);
    if (!cfg.on) return;
    const rec = recOf(d.store, gid, uid), r = apply(rec, cfg, sig, now, ageDays);
    d.store.set('ach', `${gid}:${uid}`, rec);
    await reward(d, gid, uid, cfg, r.unlocked);
    for (const a of r.unlocked) {
      const nc = cfg.coins?.[a.key] ?? a.coins ?? 0;
      if (nc > 0) grantNebulaCoins(d.store, gid, uid, nc, 'achievement_reward', `Achievement: ${a.name}`, undefined, now);
      await dm(d, uid, `🏆 Achievement unlocked: **${a.name}** (+${cfg.points[a.key] ?? a.points} points${nc > 0 ? ` · +${nc} ${CURRENCY_SYMBOL}` : ''})`);
    }
    for (const q of r.done) {
      const nc = q.coins ?? 0;
      if (nc > 0) grantNebulaCoins(d.store, gid, uid, nc, 'quest_reward', `Quest: ${q.name}`, undefined, now);
      await dm(d, uid, `✅ Quest complete: **${q.name}** (+${q.points} points${nc > 0 ? ` · +${nc} ${CURRENCY_SYMBOL}` : ''})`);
    }
  } catch { /* progress is best-effort */ }
}

const ICON: Record<Rarity, string> = { common: '⚪', uncommon: '🟢', rare: '🔵', epic: '🟣', legendary: '🟠' };
const manual = new Set(ACH.filter((a) => a.manual).map((a) => a.key));
export const H: Record<string, Handler> = {
  async 'achievements.setup'(c) {
    const cfg = cfgOf(c.store, c.guild.id); cfg.on = c.a.on ?? true; c.store.set('cfg:ach', c.guild.id, cfg);
    return cfg.on ? '✅ Achievements and quests are on with the default set. Progress starts now: onboarding, event check-ins, suggestions and real chat activity.' : '✅ Achievements and quests are off. Existing progress is kept.';
  },
  async 'achievements.view'(c) {
    const cfg = cfgOf(c.store, c.guild.id), u = c.a.user ?? c.actor.user, rec = recOf(c.store, c.guild.id, u.id);
    const prog = (a: AchDef) => a.manual ? 'staff award' : `${Math.min(a.counter === 'days' ? rec.days.length : a.counter === 'age' ? 0 : a.counter ? rec.c[a.counter] : 0, a.need ?? 1)}/${a.need ?? 1}`;
    const on = ACH.filter((a) => !cfg.off.includes(a.key)), got = on.filter((a) => rec.unlocked[a.key]), lock = on.filter((a) => !rec.unlocked[a.key]);
    return panel({
      title: `🏆 ${u.username}'s achievements`, accent: COLOR.brand, thumbUrl: u.displayAvatarURL?.({ size: 128 }), thumbnail: !!u.displayAvatarURL, dividers: true, ephemeral: true,
      badge: cfg.on ? `-# **${rec.points}** points · **${got.length}/${on.length}** unlocked · ${rec.qdone} quests done · ${rec.c.event} events attended` : undefined,
      body: cfg.on ? [
        `**Unlocked**\n${got.map((a) => `${ICON[a.rarity]} **${a.name}** — <t:${Math.floor(rec.unlocked[a.key] / 1000)}:d>`).join('\n').slice(0, 1500) || '—'}`,
        `**Locked**\n${lock.map((a) => `🔒 ${ICON[a.rarity]} **${a.name}** · ${a.desc} · ${prog(a)}`).join('\n').slice(0, 1800) || '—'}`,
      ] : ['Achievements are not turned on in this server yet.'],
      footer: sig(c.guild.name.slice(0, 60)),
    });
  },
  async 'achievements.award'(c) {
    const key = String(c.a.key); if (!manual.has(key)) return `⛔ \`${key}\` is earned automatically. Staff can award: ${[...manual].map((k) => `\`${k}\``).join(', ')}.`;
    if (c.a.user.id === c.actor.id) return '⛔ You cannot award yourself.'; if (c.a.user.bot) return '⛔ Bots cannot earn achievements.';
    const cfg = cfgOf(c.store, c.guild.id), rec = recOf(c.store, c.guild.id, c.a.user.id), a = ACH.find((x) => x.key === key)!;
    if (rec.unlocked[key]) return `<@${c.a.user.id}> already has **${a.name}**.`;
    rec.unlocked[key] = Date.now(); rec.points += cfg.points[key] ?? a.points; c.store.set('ach', `${c.guild.id}:${c.a.user.id}`, rec);
    const nc = cfg.coins?.[key] ?? a.coins ?? 0;
    if (nc > 0) grantNebulaCoins(c.store, c.guild.id, c.a.user.id, nc, 'achievement_reward', `Staff awarded: ${a.name}`, c.actor.id);
    await reward(c, c.guild.id, c.a.user.id, cfg, [a]); await dm(c, c.a.user.id, `🏆 Staff recognised you in **${c.guild.name}**: **${a.name}**${nc > 0 ? ` (+${nc} ${CURRENCY_SYMBOL})` : ''}.`);
    return `✅ Awarded **${a.name}** to <@${c.a.user.id}>.`;
  },
  async 'achievements.config'(c) {
    const key = String(c.a.key), a = ACH.find((x) => x.key === key); if (!a) return `⛔ Unknown achievement. Keys: ${ACH.map((x) => `\`${x.key}\``).join(', ')}.`;
    const cfg = cfgOf(c.store, c.guild.id);
    if (c.a.points !== undefined) cfg.points[key] = Math.min(1000, Math.max(0, Number(c.a.points)));
    if (c.a.role) { const e = checkRole(c.guild, c.actor, c.a.role); if (e) return `⛔ ${e}`; if (isDangerous(c.a.role)) return '⛔ That role has dangerous permissions.'; cfg.roles[key] = c.a.role.id; }
    if (c.a.off !== undefined) cfg.off = c.a.off ? [...new Set([...cfg.off, key])] : cfg.off.filter((x) => x !== key);
    c.store.set('cfg:ach', c.guild.id, cfg);
    return `✅ **${a.name}**: ${cfg.points[key] ?? a.points} points · role ${cfg.roles[key] ? `<@&${cfg.roles[key]}>` : 'none'} · ${cfg.off.includes(key) ? 'disabled' : 'enabled'}`;
  },
  async 'quest.list'(c) {
    const cfg = cfgOf(c.store, c.guild.id), rec = recOf(c.store, c.guild.id, c.actor.id), now = Date.now();
    if (!cfg.on) return eph('Quests are not turned on in this server yet.');
    const lines = quests(cfg).map((q) => {
      const e = rec.quests[q.id], n = e?.k === periodKey(q.period, now) ? e : undefined;
      return `${n?.done ? '✅' : '🎯'} **${q.name}** (${q.period}) — ${q.desc}\n> ${Math.min(n?.n ?? 0, q.target)}/${q.target} · +${q.points} points${q.coins ? ` · +${q.coins} ${CURRENCY_SYMBOL}` : ''} · resets <t:${Math.floor(periodEnd(q.period, now) / 1000)}:R>${c.actor.permissions.has('ManageGuild') ? ` · id \`${q.id}\`` : ''}`;
    });
    return panel({
      title: '🎯 Your quests', badge: `-# **${rec.points}** points · ${rec.qdone} quests completed`, accent: COLOR.brand, thumbnail: false, dividers: true, ephemeral: true,
      body: lines.length ? lines : ['No quests are active.'], footer: sig(c.guild.name.slice(0, 60)),
    });
  },
  async 'quest.create'(c) {
    const cfg = cfgOf(c.store, c.guild.id); if (cfg.custom.length >= MAX_CUSTOM) return `⛔ Limit of ${MAX_CUSTOM} custom quests. Remove one first.`;
    const name = String(c.a.name).trim().slice(0, 40); if (name.length < 3) return '⛔ The name needs at least 3 characters.';
    const target = Math.min(100, Math.max(1, Number(c.a.target ?? 1))), points = Math.min(500, Math.max(0, Number(c.a.points ?? 10)));
    const period: Quest['period'] = c.a.period === 'monthly' ? 'monthly' : c.a.period === 'weekly' ? 'weekly' : 'daily';
    cfg.next += 1;
    const q: Quest = { id: `c${cfg.next}`, name, desc: String(c.a.description ?? `Reach ${target} ${c.a.signal}`).slice(0, 120), signal: c.a.signal, target, period, points, coins: 50 };
    cfg.custom.push(q); c.store.set('cfg:ach', c.guild.id, cfg);
    return `✅ Quest **${q.name}** (\`${q.id}\`) created: ${q.target}× ${q.signal}, ${q.period}, +${q.points} points.`;
  },
  async 'quest.remove'(c) {
    const cfg = cfgOf(c.store, c.guild.id), id = String(c.a.id);
    if (cfg.custom.some((q) => q.id === id)) cfg.custom = cfg.custom.filter((q) => q.id !== id); else if (DEFAULT_QUESTS.some((q) => q.id === id)) cfg.offQuests = [...new Set([...cfg.offQuests, id])]; else return `⛔ No quest with id \`${id}\`.`;
    c.store.set('cfg:ach', c.guild.id, cfg); return `✅ Quest \`${id}\` is off.`;
  },
};

const last = new Map<string, { t: number; text: string }>();
export const countable = (content: string, prev: { t: number; text: string } | undefined, now: number) => {
  const t = content.trim();
  return t.length >= 8 && !/^[!?.$%\-\/]/.test(t) && (!prev || (now - prev.t >= 30_000 && prev.text !== t));
};
export const hook: Module['hook'] = (d) => {
  d.client.on('messageCreate', (m) => {
    if (m.author.bot || !m.guildId || !m.member || !cfgOf(d.store, m.guildId).on) return;
    const k = `${m.guildId}:${m.author.id}`, now = Date.now();
    if (!countable(m.content, last.get(k), now)) return;
    if (last.size > 5000) last.clear();
    last.set(k, { t: now, text: m.content.trim() });
    void track(d, m.guildId, m.author.id, 'msg', m.member.joinedTimestamp ? Math.floor((now - m.member.joinedTimestamp) / DAY) : 0);
  });
};
