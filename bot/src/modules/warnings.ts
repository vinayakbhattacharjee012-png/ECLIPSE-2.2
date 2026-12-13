import { bar } from '../ui/theme.ts';
import { factCard } from '../ui/cards.ts';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits as P,
  type Guild,
  type User,
} from 'discord.js';
import { audit } from '../core/audit.ts';
import { done, gate, refuse } from '../core/guard.ts';
import type { Handler, HCtx, Module } from '../core/types.ts';
import type { Store } from '../storage/store.ts';
import { edit, panel, rows } from '../ui/componentsV2.ts';
import { jailMember } from './jail/index.ts';
import { emitLog } from './logs/index.ts';
import { addCase, auditReason, botNeeds, fmtDur, target } from './util.ts';
import { COLOR } from '../ui/theme.ts';

export type WarnAction = 'timeout' | 'jail' | 'kick' | 'ban';

export interface WarnThreshold {
  at: number;
  action: WarnAction;
  minutes?: number;
}

export interface WarnRecord {
  id: number;
  userId: string;
  modId: string;
  reason: string;
  points: number;
  ts: number;
  active: boolean;
  removedBy?: string;
  removedAt?: number;
}

export interface WarnConfig {
  expireDays: number;
  dmUser: boolean;
  thresholds: WarnThreshold[];
}

export const WARN_ACTIONS: readonly WarnAction[] = ['timeout', 'jail', 'kick', 'ban'];

export function defaultWarnCfg(): WarnConfig {
  return {
    expireDays: 0,
    dmUser: true,
    thresholds: [
      { at: 3, action: 'timeout', minutes: 30 },
      { at: 5, action: 'jail', minutes: 120 },
      { at: 7, action: 'ban' },
    ],
  };
}

export function warnCfg(store: Store, gid: string): WarnConfig {
  const cur =
    store.get<WarnConfig>('cfg:warn', gid) ??
    (gid !== 'default' ? store.get<WarnConfig>('cfg:warn', 'default') : undefined);
  if (!cur) return defaultWarnCfg();
  return {
    expireDays: cur.expireDays ?? 0,
    dmUser: cur.dmUser ?? true,
    thresholds: Array.isArray(cur.thresholds) ? cur.thresholds : defaultWarnCfg().thresholds,
  };
}

export function saveWarnCfg(store: Store, gid: string, cfg: WarnConfig) {
  store.set('cfg:warn', gid, cfg);
}

export function normalizeWarnConfig(raw: unknown): { ok: true; config: WarnConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Configuration payload must be an object.' };
  const input = raw as Record<string, unknown>;

  const expireRaw = Number(input.expireDays ?? 0);
  if (!Number.isFinite(expireRaw) || expireRaw < 0 || expireRaw > 365) {
    return { ok: false, error: 'Auto-expire days must be between 0 and 365.' };
  }
  const expireDays = Math.round(expireRaw);
  const dmUser = input.dmUser === undefined ? true : Boolean(input.dmUser);

  if (!Array.isArray(input.thresholds)) {
    return { ok: false, error: 'Thresholds must be an array.' };
  }
  if (input.thresholds.length > 15) {
    return { ok: false, error: 'You can configure at most 15 warning thresholds.' };
  }

  const seenAt = new Set<number>();
  const thresholds: WarnThreshold[] = [];

  for (const item of input.thresholds) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'Each threshold must be an object.' };
    const t = item as Record<string, unknown>;
    const atRaw = Number(t.at);
    if (!Number.isInteger(atRaw) || atRaw < 1 || atRaw > 50) {
      return { ok: false, error: 'Each warning threshold must be a whole number between 1 and 50.' };
    }
    if (seenAt.has(atRaw)) {
      return { ok: false, error: `Duplicate threshold at ${atRaw} warnings.` };
    }
    seenAt.add(atRaw);

    const action = String(t.action ?? '').toLowerCase() as WarnAction;
    if (!WARN_ACTIONS.includes(action)) {
      return { ok: false, error: 'Action must be timeout, jail, kick, or ban.' };
    }

    if (action === 'timeout' || action === 'jail') {
      const defMins = action === 'timeout' ? 30 : 120;
      const minsRaw = t.minutes === undefined || t.minutes === null || t.minutes === '' ? defMins : Number(t.minutes);
      if (!Number.isFinite(minsRaw) || minsRaw < 1 || minsRaw > 40320) {
        return { ok: false, error: `Duration for ${action} at ${atRaw} warnings must be between 1 and 40320 minutes.` };
      }
      thresholds.push({ at: atRaw, action, minutes: Math.round(minsRaw) });
    } else {
      thresholds.push({ at: atRaw, action });
    }
  }

  thresholds.sort((a, b) => a.at - b.at);
  return { ok: true, config: { expireDays, dmUser, thresholds } };
}

/** Highest escalation point value (or 5): the right-hand side of the `■■■□□ 3/5` bar. */
export const warnMax = (store: Store, gid: string) => Math.max(5, ...warnCfg(store, gid).thresholds.map((t) => t.at));

export function getWarnings(store: Store, gid: string, uid: string): WarnRecord[] {
  return store.get<WarnRecord[]>('warns', `${gid}:${uid}`) ?? [];
}

export function activeWarnings(store: Store, gid: string, uid: string, now = Date.now()): WarnRecord[] {
  const cfg = warnCfg(store, gid);
  const cutoff = cfg.expireDays > 0 ? now - cfg.expireDays * 86_400_000 : 0;
  return getWarnings(store, gid, uid).filter((w) => w.active && (!cutoff || w.ts >= cutoff));
}

export function activePoints(store: Store, gid: string, uid: string, now = Date.now()): number {
  return activeWarnings(store, gid, uid, now).reduce((sum, w) => sum + w.points, 0);
}

export function pickThreshold(cfg: WarnConfig, prevPoints: number, nextPoints: number): WarnThreshold | undefined {
  const crossed = cfg.thresholds
    .filter((t) => prevPoints < t.at && nextPoints >= t.at)
    .sort((a, b) => b.at - a.at);
  return crossed[0];
}

export function renderWarningsPanel(store: Store, guild: Guild, user: User, ephemeral = true) {
  const cfg = warnCfg(store, guild.id);
  const all = getWarnings(store, guild.id, user.id);
  const active = activeWarnings(store, guild.id, user.id);
  const pts = active.reduce((s, w) => s + w.points, 0);

  const listLines = active
    .slice(-8)
    .reverse()
    .map((w) => `> **#${w.id}** (${w.points}pt) by <@${w.modId}> · <t:${Math.floor(w.ts / 1000)}:R>\n> └ ${w.reason.slice(0, 120)}`)
    .join('\n');

  const threshLines = cfg.thresholds
    .slice()
    .sort((a, b) => a.at - b.at)
    .map((t) => `${t.at} pts → **${t.action}**${t.minutes ? ` (${fmtDur(t.minutes * 60_000)})` : ''}`)
    .join(' · ');

  const controls = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`warnings:clear:${user.id}`).setLabel('Clear Active Warnings').setStyle(ButtonStyle.Danger).setDisabled(active.length === 0),
    new ButtonBuilder().setCustomId(`warnings:refresh:${user.id}`).setLabel('Refresh').setStyle(ButtonStyle.Secondary),
  );

  return panel({
    title: `Warnings · ${user.tag}`,
    badge: `${active.length} active (${pts} pts) · ${all.length} total`,
    accent: pts >= 5 ? 0xef4444 : pts >= 3 ? 0xf59e0b : COLOR.brand,
    icon: 'shield',
    ephemeral,
    body: [
      rows([
        ['Level', bar(pts, warnMax(store, guild.id))],
        ['Active Points', pts],
        ['Active Warnings', active.length],
        ['Auto-Expire', cfg.expireDays > 0 ? `${cfg.expireDays} day(s)` : 'Never'],
        ['Thresholds', threshLines || 'None configured'],
      ]),
      `**Active Warnings**\n${listLines || '> Clean record — no active warnings.'}`,
    ],
    controls: [controls],
    footer: 'Use /warn to add, /warnings remove id:<n> to pardon one, or /warnings threshold to edit escalations.',
  });
}

export async function issueWarning(c: HCtx, u: User, rawReason: string, rawPoints = 1) {
  const t = await target(c, u);
  if (t.err) return `⛔ ${t.err}`;

  const pts = Math.min(5, Math.max(1, Math.round(Number(rawPoints || 1))));
  const reason = rawReason.slice(0, 350) || 'No reason given';
  const cfg = warnCfg(c.store, c.guild.id);
  const prevPts = activePoints(c.store, c.guild.id, u.id);

  const id = c.store.upd<{ n: number }>('warnCtr', c.guild.id, () => ({ n: 0 }), (v) => { v.n++; }).n;
  const rec: WarnRecord = { id, userId: u.id, modId: c.actor.id, reason, points: pts, ts: Date.now(), active: true };
  c.store.upd<WarnRecord[]>('warns', `${c.guild.id}:${u.id}`, () => [], (list) => {
    list.push(rec);
    if (list.length > 100) list.splice(0, list.length - 100);
  });

  const nextPts = prevPts + pts;
  const activeCount = activeWarnings(c.store, c.guild.id, u.id).length;
  const k = addCase(c.store, c.guild.id, `warn(${pts}pt)`, u.id, c.actor.id, reason);

  if (cfg.dmUser && t.member) {
    await t.member
      .send(`⚠️ You were warned in **${c.guild.name}** (+${pts} pt, total **${nextPts}**).\n**Reason:** ${reason}`)
      .catch(() => {});
  }

  let escalation = '';
  const hit = pickThreshold(cfg, prevPts, nextPts);
  if (hit && t.member) {
    const why = `Warning threshold (${nextPts} pts): ${reason}`;
    if (hit.action === 'timeout' && !botNeeds(c, P.ModerateMembers)) {
      const mins = Math.min(40320, Math.max(1, hit.minutes ?? 30));
      await t.member.timeout(mins * 60_000, why).catch(() => {});
      escalation = `Auto-escalated: **timed out for ${fmtDur(mins * 60_000)}** (reached ${hit.at} pts)`;
    } else if (hit.action === 'jail') {
      const jr = await jailMember(c, c.guild, c.actor.id, t.member, why, hit.minutes ?? 120);
      escalation = jr.ok
        ? `Auto-escalated: **jailed${hit.minutes ? ` for ${fmtDur(hit.minutes * 60_000)}` : ''}** (reached ${hit.at} pts)`
        : `Threshold reached (${hit.at} pts → jail), but ${jr.error}`;
    } else if (hit.action === 'kick' && !botNeeds(c, P.KickMembers)) {
      await t.member.kick(why).catch(() => {});
      escalation = `Auto-escalated: **kicked** (reached ${hit.at} pts)`;
    } else if (hit.action === 'ban' && !botNeeds(c, P.BanMembers)) {
      await c.guild.members.ban(u, { reason: why }).catch(() => {});
      escalation = `Auto-escalated: **banned** (reached ${hit.at} pts)`;
    }
  }

  void emitLog(c, c.guild, 'moderation', '⚠️ Member Warned', [
    ['User', `${u.tag} (<@${u.id}>)`],
    ['Moderator', `<@${c.actor.id}>`],
    ['Warning', `#${id} (Case #${k.n}, +${pts} pt → ${nextPts} pts / ${activeCount} active)`],
    ['Reason', reason],
    ...(escalation ? [['Escalation', escalation] as [string, string]] : []),
  ], 0xf59e0b);

  return panel({
    title: `Warning #${id} · Case #${k.n}`,
    badge: `${u.tag} · ${nextPts} active point(s)`,
    accent: escalation ? 0xef4444 : 0xf59e0b,
    icon: 'shield',
    body: [
      rows([
        ['User', `<@${u.id}>`],
        ['Level', bar(nextPts, warnMax(c.store, c.guild.id))],
        ['Points', `+${pts} (total ${nextPts} across ${activeCount} active warning(s))`],
        ['Reason', reason],
        ...(escalation ? [['Threshold', escalation] as [string, string]] : []),
      ]),
    ],
  });
}

export const H: Record<string, Handler> = {
  async 'warn.warn'(c) {
    return issueWarning(c, c.a.user, String(c.a.reason ?? 'No reason given'), Number(c.a.points ?? 1));
  },
  async 'warnings.list'(c) {
    const u = c.a.user ?? c.actor.user;
    return renderWarningsPanel(c.store, c.guild, u, true);
  },
  async 'warnings.panel'(c) {
    const u = c.a.user ?? c.actor.user;
    return renderWarningsPanel(c.store, c.guild, u, true);
  },
  async 'warnings.remove'(c) {
    const u = c.a.user;
    const id = Number(c.a.id);
    const list = getWarnings(c.store, c.guild.id, u.id);
    const hit = list.find((w) => w.id === id && w.active);
    if (!hit) return factCard({ tone: 'warn', title: '⚠️ No active warning', desc: `No active warning **#${id}** for ${u.tag}. Check the number with \`/warnings list\`.` });
    hit.active = false;
    hit.removedBy = c.actor.id;
    hit.removedAt = Date.now();
    c.store.set('warns', `${c.guild.id}:${u.id}`, list);
    audit(c.store, c.client, { guildId: c.guild.id, userId: c.actor.id, feature: 'warnings.remove', phase: 'ok', detail: `Pardoned #${id} for <@${u.id}>` });
    return factCard({ tone: 'success', title: '✅ Warning pardoned', fields: [['Member', `<@${u.id}>`], ['Warning', `#${id}`], ['Active points now', activePoints(c.store, c.guild.id, u.id)], ['Moderator', c.actor.user.tag]] });
  },
  async 'warnings.clear'(c) {
    const u = c.a.user;
    const list = getWarnings(c.store, c.guild.id, u.id);
    const activeCount = list.filter((w) => w.active).length;
    if (!activeCount) return factCard({ tone: 'neutral', title: 'No active warnings', desc: `${u.tag} has no active warnings. Nothing was changed.` });
    if (!(await c.confirm(`Clear all **${activeCount}** active warning(s) for ${u.tag}?`))) return;
    for (const w of list) {
      if (w.active) {
        w.active = false;
        w.removedBy = c.actor.id;
        w.removedAt = Date.now();
      }
    }
    c.store.set('warns', `${c.guild.id}:${u.id}`, list);
    return factCard({ tone: 'success', title: '🧹 Warnings cleared', fields: [['Member', `<@${u.id}>`], ['Cleared', activeCount], ['Moderator', c.actor.user.tag]] });
  },
  async 'warnings.threshold'(c) {
    const at = Math.min(50, Math.max(1, Math.round(Number(c.a.points))));
    const action = String(c.a.action).toLowerCase();
    if (!['timeout', 'jail', 'kick', 'ban', 'none'].includes(action)) {
      return 'Action must be `timeout`, `jail`, `kick`, `ban`, or `none`.';
    }
    const cfg = warnCfg(c.store, c.guild.id);
    cfg.thresholds = cfg.thresholds.filter((t) => t.at !== at);
    if (action !== 'none') {
      const minutes = c.a.minutes !== undefined ? Math.min(40320, Math.max(1, Math.round(Number(c.a.minutes)))) : undefined;
      cfg.thresholds.push({ at, action: action as WarnAction, ...(action === 'timeout' || action === 'jail' ? { minutes: minutes ?? (action === 'timeout' ? 30 : 120) } : {}) });
      cfg.thresholds.sort((a, b) => a.at - b.at);
    }
    saveWarnCfg(c.store, c.guild.id, cfg);
    return action === 'none'
      ? `✅ Removed auto-punishment threshold at **${at}** warning points.`
      : `✅ Set threshold: **${at}** warning points → **${action}**.`;
  },
  async 'warnings.config'(c) {
    const cfg = warnCfg(c.store, c.guild.id);
    if (c.a.expire_days !== undefined) cfg.expireDays = Math.min(365, Math.max(0, Math.round(Number(c.a.expire_days))));
    if (c.a.dm_user !== undefined) cfg.dmUser = !!c.a.dm_user;
    saveWarnCfg(c.store, c.guild.id, cfg);
    return `✅ Warning config updated: expire **${cfg.expireDays > 0 ? `${cfg.expireDays}d` : 'never'}**, DM user **${cfg.dmUser ? 'on' : 'off'}**.`;
  },
};

export const component: Module['component'] = async (i, d) => {
  const [, kind, uid] = i.customId.split(':');
  const why = gate(d, i, {
    feature: `warnings.${kind}`,
    module: 'warnings',
    perms: P.ModerateMembers,
    grant: 3,
    risk: kind === 'clear',
    ms: 700,
  });
  if (why) return void refuse(i, why);
  const g = i.guild as Guild;
  const user = await d.client.users.fetch(uid).catch(() => null);
  if (!user) return void refuse(i, 'User no longer resolves.');

  if (kind === 'clear') {
    const list = getWarnings(d.store, g.id, uid);
    for (const w of list) {
      if (w.active) {
        w.active = false;
        w.removedBy = i.user.id;
        w.removedAt = Date.now();
      }
    }
    d.store.set('warns', `${g.id}:${uid}`, list);
    done(d, i, 'warnings.clear', true, `Cleared active warnings for <@${uid}>`);
  }
  return void i.update(edit(renderWarningsPanel(d.store, g, user, true)));
};

void auditReason;
