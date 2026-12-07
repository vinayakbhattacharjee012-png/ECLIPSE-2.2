import { AuditLogEvent as A } from 'discord.js';
import type { Store } from '../../storage/store.ts';
import { exemptMultiplier, type Tier } from '../staff/tiers.ts';

export type Punish = 'ban' | 'kick' | 'strip' | 'quarantine';
export interface Guard { label: string; audit: number; limit: number; windowSec: number; severity: 'low' | 'high'; immediate?: boolean }
/** Every anti-nuke guard: audit-log type, default threshold (actions per window) and severity (trusted mods get 2x on 'low'). */
export const GUARDS: Record<string, Guard> = {
  channelCreate: { label: 'Channel create', audit: A.ChannelCreate, limit: 5, windowSec: 10, severity: 'low' },
  channelDelete: { label: 'Channel delete', audit: A.ChannelDelete, limit: 3, windowSec: 10, severity: 'high' },
  channelUpdate: { label: 'Channel edit', audit: A.ChannelUpdate, limit: 6, windowSec: 10, severity: 'low' },
  categoryCreate: { label: 'Category create', audit: A.ChannelCreate, limit: 3, windowSec: 10, severity: 'low' },
  categoryDelete: { label: 'Category delete', audit: A.ChannelDelete, limit: 2, windowSec: 10, severity: 'high' },
  categoryUpdate: { label: 'Category edit', audit: A.ChannelUpdate, limit: 4, windowSec: 10, severity: 'low' },
  roleCreate: { label: 'Role create', audit: A.RoleCreate, limit: 5, windowSec: 10, severity: 'low' },
  roleDelete: { label: 'Role delete', audit: A.RoleDelete, limit: 3, windowSec: 10, severity: 'high' },
  roleUpdate: { label: 'Role edit', audit: A.RoleUpdate, limit: 6, windowSec: 10, severity: 'low' },
  dangerousPerm: { label: 'Dangerous permission grant', audit: A.RoleUpdate, limit: 1, windowSec: 60, severity: 'high', immediate: true },
  webhook: { label: 'Webhook create/spam', audit: A.WebhookCreate, limit: 3, windowSec: 10, severity: 'high' },
  ban: { label: 'Mass ban', audit: A.MemberBanAdd, limit: 3, windowSec: 10, severity: 'high' },
  kick: { label: 'Mass kick', audit: A.MemberKick, limit: 3, windowSec: 10, severity: 'high' },
  unban: { label: 'Mass unban', audit: A.MemberBanRemove, limit: 3, windowSec: 10, severity: 'high' },
  emojiDelete: { label: 'Emoji delete', audit: A.EmojiDelete, limit: 4, windowSec: 10, severity: 'high' },
  stickerDelete: { label: 'Sticker delete', audit: A.StickerDelete, limit: 3, windowSec: 10, severity: 'high' },
  overwrite: { label: 'Permission overwrite edits', audit: A.ChannelOverwriteUpdate, limit: 6, windowSec: 10, severity: 'high' },
  guildEdit: { label: 'Server name/icon change', audit: A.GuildUpdate, limit: 2, windowSec: 60, severity: 'high' },
  everyone: { label: '@everyone / @here ping', audit: 0, limit: 1, windowSec: 300, severity: 'low' }, // audit unused: the pinger is the message author
  prune: { label: 'Member prune', audit: A.MemberPrune, limit: 0, windowSec: 60, severity: 'high', immediate: true },
  botAdd: { label: 'Unapproved bot add', audit: A.BotAdd, limit: 0, windowSec: 60, severity: 'high', immediate: true },
  vanity: { label: 'Vanity URL change', audit: A.GuildUpdate, limit: 0, windowSec: 300, severity: 'high', immediate: true },
};
/** One-click protection profiles. They only tune thresholds and containment; none of them bans, and the owner still sets the punishment. */
export const PROFILES = {
  relaxed: { label: 'Relaxed', blurb: 'Fewer false alarms for busy staff teams: thresholds are about double the default.', scale: 2, beast: false, recovery: false, autoLock: false },
  balanced: { label: 'Balanced', blurb: 'The default thresholds. Recovery is on so deleted channels and roles come back.', scale: 1, beast: false, recovery: true, autoLock: false },
  strict: { label: 'Strict', blurb: 'About half the default thresholds, recovery on, and the server locks itself after a confirmed attack.', scale: 0.5, beast: false, recovery: true, autoLock: true },
} as const;
export type ProfileId = keyof typeof PROFILES;
export function applyProfile(c: SecCfg, id: string): string | null {
  const p = (PROFILES as Record<string, (typeof PROFILES)[ProfileId]>)[id]; if (!p) return `Profile must be one of: ${Object.keys(PROFILES).join(', ')}.`;
  for (const [k, g] of Object.entries(GUARDS)) c.limits[k] = { windowSec: g.windowSec, limit: g.immediate ? g.limit : Math.min(25, Math.max(1, Math.round(g.limit * p.scale))) };
  c.recovery = p.recovery; c.autoLock = p.autoLock; c.beast = p.beast; c.on = true; return null;
}
export interface SecCfg {
  on: boolean; punish: Punish; autoRestore: boolean; limits: Record<string, { limit: number; windowSec: number }>;
  trusted: string[]; quarantine?: string; approvedBots: string[]; lock?: Record<string, boolean | null>;
  incidents: { ts: number; guard: string; by: string; note: string }[];
  /** Wick-style extras: beast = one strike and you're out; recovery = undo deletes/bans; autoLock = lock the server once an attack is caught. */
  beast?: boolean; recovery?: boolean; autoLock?: boolean;
}
export const freshSec = (): SecCfg => ({ on: false, punish: 'quarantine', autoRestore: false, trusted: [], approvedBots: [], incidents: [], limits: Object.fromEntries(Object.entries(GUARDS).map(([k, g]) => [k, { limit: g.limit, windowSec: g.windowSec }])) });
/** Config key stays `security` so automod's trust bypass and existing data keep working. */
export const cfgOf = (s: Store, gid: string): SecCfg => { const c = s.get<SecCfg>('cfg:security', gid); return { ...freshSec(), ...(c ?? {}), limits: { ...freshSec().limits, ...(c?.limits ?? {}) } }; };
export const saveSec = (s: Store, gid: string, c: SecCfg) => s.set('cfg:security', gid, c);

/** Sliding window: push `now`, drop expired, return count in window. */
export function slide(arr: number[], now: number, windowMs: number): number { while (arr.length && arr[0] <= now - windowMs) arr.shift(); arr.push(now); return arr.length; }

/** Safe cap so even an exempted/multiplied rank can't do unbounded damage. */
export const HARD_CAP = 25;
/** Decide whether this action trips the guard (count > limit × rank multiplier, capped). Guards with limit 0 trip on the first occurrence. */
export function tripped(key: string, count: number, tier: Tier, cfg: SecCfg): boolean {
  const g = GUARDS[key], L = cfg.limits[key] ?? g, m = exemptMultiplier(tier, g.severity);
  if (m === Infinity) return false;
  if (cfg.beast) return count > 0;
  return count > Math.min(L.limit * m, HARD_CAP);
}
export const isWhitelisted = (cfg: SecCfg, userId: string, roleIds: string[]) => cfg.trusted.includes(userId) || roleIds.some((r) => cfg.trusted.includes(r));
