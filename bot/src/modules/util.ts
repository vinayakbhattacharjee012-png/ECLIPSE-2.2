import { statusify } from '../ui/emojis.ts';
import { MessageFlags, type GuildMember, type PermissionResolvable, type User } from 'discord.js';
import { checkTarget } from '../core/hierarchy.ts';
import { outranked, staffTier, TIER_NAMES } from './staff/tiers.ts';
import type { HCtx } from '../core/types.ts';
import type { Store } from '../storage/store.ts';
import { COLOR } from '../ui/theme.ts';
import { panel, type V2Payload } from '../ui/componentsV2.ts';

export const eph = (content: string) => ({ content: statusify(content), flags: MessageFlags.Ephemeral } as const);
export interface CardOpts { ephemeral?: boolean; controls?: any[]; image?: string; thumbUrl?: string }
/** General-purpose card: accent bar, title, one text block, optional buttons and image. No bundled icon, so it edits cleanly. */
export const card = (title: string, desc = '', color: number = COLOR.brand, o: CardOpts = {}): V2Payload =>
  panel({ title: title.slice(0, 256), accent: color, body: desc ? [desc.slice(0, 3800)] : [], controls: o.controls, image: o.image, ephemeral: o.ephemeral, ...(o.thumbUrl ? { thumbUrl: o.thumbUrl } : { thumbnail: false }) });
export const fmtDur = (ms: number) => { const m = Math.round(ms / 60000); return m >= 1440 ? `${(m / 1440).toFixed(m % 1440 ? 1 : 0)}d` : m >= 60 ? `${(m / 60).toFixed(m % 60 ? 1 : 0)}h` : `${m}m`; };
export function parseDurationMs(raw: unknown, defaultUnit: 's' | 'm' | 'h' = 'm'): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const mult = defaultUnit === 's' ? 1000 : defaultUnit === 'h' ? 3_600_000 : 60_000;
    return Math.round(raw * mult);
  }
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return null;
    const mult = defaultUnit === 's' ? 1000 : defaultUnit === 'h' ? 3_600_000 : 60_000;
    return Math.round(n * mult);
  }
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks)$/);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const u = m[2][0];
  const mult = u === 's' ? 1000 : u === 'h' ? 3_600_000 : u === 'd' ? 86_400_000 : u === 'w' ? 604_800_000 : 60_000;
  return Math.round(val * mult);
}
const DUR_UNIT = 'seconds|second|secs|sec|s|minutes|minute|mins|min|m|hours|hour|hrs|hr|h|days|day|d|weeks|week|wks|wk|w';
/** "1d 12h 30m", "1h30m", "90m", "2 hours" → ms. A unit is required (a bare number is rejected). Null if invalid or zero. */
export function parseDurationStrict(raw: unknown): number | null {
  const s = String(raw ?? '').trim().toLowerCase().replace(/[,\s]+/g, '').replace(/and/g, '');
  if (!s || !new RegExp(`^(?:\\d+(?:\\.\\d+)?(?:${DUR_UNIT}))+$`).test(s)) return null;
  let total = 0;
  for (const m of s.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)(${DUR_UNIT})`, 'g'))) {
    const u = m[2][0];
    total += Number(m[1]) * (u === 's' ? 1000 : u === 'h' ? 3_600_000 : u === 'd' ? 86_400_000 : u === 'w' ? 604_800_000 : 60_000);
  }
  const ms = Math.round(total);
  return ms > 0 ? ms : null;
}
export function parseDurationMinutes(raw: unknown): number | undefined {
  const ms = parseDurationMs(raw, 'm');
  if (ms === null) return undefined;
  return Math.max(1, Math.round(ms / 60_000));
}
export const reasonOf = (c: HCtx) => String(c.a.reason ?? 'No reason given').slice(0, 400);
export const auditReason = (c: HCtx) => `${reasonOf(c)} | by ${c.actor.user.tag}`.slice(0, 512);
export const rnd = (n: number) => Math.floor(Math.random() * n);
export const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];

export const gcfg = <T = any>(s: Store, gid: string, key: string, def: T): T => (s.get<any>(`cfg:${key}`, gid) ?? def);
export const setGcfg = (s: Store, gid: string, key: string, v: unknown) => s.set(`cfg:${key}`, gid, v);

/** Bot permission pre-check so failures read as guidance, not API errors. */
export const botNeeds = (c: HCtx, p: PermissionResolvable) => (c.me.permissions.has(p) ? null : `I am missing the **${String(p)}** permission.`);

/** Resolve a target user to a member and run the hierarchy check. member=null means "not in server". */
export async function target(c: HCtx, u: User): Promise<{ member: GuildMember | null; err?: string }> {
  const member = await c.member(u.id);
  if (!member) return { member: null };
  const err = checkTarget(c.guild, c.actor, member), tt = staffTier(c.store, c.guild, member);
  if (!err && outranked(staffTier(c.store, c.guild, c.actor), tt)) return { member, err: `Target holds an equal or higher staff rank (${TIER_NAMES[tt]}).` };
  return err ? { member, err } : { member };
}

export interface Case { n: number; type: string; userId: string; modId: string; reason: string; ts: number }
export function addCase(s: Store, gid: string, type: string, userId: string, modId: string, reason: string): Case {
  const n = s.upd<{ n: number }>('caseCtr', gid, () => ({ n: 0 }), (v) => { v.n++; }).n;
  return s.set<Case>('cases', `${gid}:${n}`, { n, type, userId, modId, reason, ts: Date.now() });
}
export const userCases = (s: Store, gid: string, uid: string) => s.entries<Case>('cases', `${gid}:`).map(([, v]) => v).filter((x) => x.userId === uid);

/** Money/XP helpers shared by economy + games. Integer math only. */
export interface Wallet { coins: number; lastDaily: number; lastWork: number; xp: number; msgTs: number; items: Record<string, number>; equipped?: string; bio?: string; color?: string }
export const wallet = (s: Store, gid: string, uid: string): Wallet => s.get<Wallet>('wallet', `${gid}:${uid}`) ?? { coins: 0, lastDaily: 0, lastWork: 0, xp: 0, msgTs: 0, items: {} };
export const saveWallet = (s: Store, gid: string, uid: string, w: Wallet) => s.set('wallet', `${gid}:${uid}`, w);
export const levelOf = (xp: number) => Math.floor(Math.sqrt(xp / 50));
export const bumpScore = (s: Store, gid: string, game: string, uid: string, by = 1) => s.upd<Record<string, number>>('scores', `${gid}:${game}`, () => ({}), (v) => { v[uid] = (v[uid] ?? 0) + by; });

/** User-supplied regex guard: length cap, no nested quantifiers (ReDoS), must compile. Returns the RegExp or an error string. */
export function compileSafe(p: string, flags = 'i'): RegExp | string {
  if (p.length > 80) return 'Pattern too long (max 80).';
  if (/(\+|\*|\{\d*,?\d*\})\)?(\+|\*|\{)/.test(p)) return 'Pattern rejected: nested quantifiers can freeze the bot (ReDoS).';
  try { return new RegExp(p, flags); } catch { return 'Invalid regex.'; }
}
