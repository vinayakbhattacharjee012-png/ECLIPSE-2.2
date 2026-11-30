// Web dashboard modules: giveaways, leveling, jail and quarantine (verification gate). Each mirrors its slash command's permission rules.
import { ChannelType, PermissionFlagsBits as P, type Guild, type GuildMember } from 'discord.js';
import { audit } from '../core/audit.ts';
import { checkRole, checkTarget, isDangerous } from '../core/hierarchy.ts';
import type { Deps } from '../core/types.ts';
import { LEVEL_DEFAULTS, levelCfg } from '../modules/economy.ts';
import { MAX_GIVEAWAY_MS, MIN_GIVEAWAY_MS, createAndLaunchGiveaway, finish, guildGiveaways, validateImageUrl, type Gw } from '../modules/giveaways/index.ts';
import { activeJails, jailCfg, jailMember, unjailMember } from '../modules/jail/index.ts';
import { outranked, staffTier } from '../modules/staff/tiers.ts';
import { levelOf, wallet } from '../modules/util.ts';
import { cfgOf as verifyCfg, gateCard, type VerifyCfg } from '../modules/verification/index.ts';
import { DEFAULT_PAGES, MAX_PAGES, isFlow } from '../modules/verification/scroll.ts';

type D = Pick<Deps, 'store' | 'client'>;
type R<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };
const fail = (error: string): R<never> => ({ ok: false, error });
const int = (v: unknown, lo: number, hi: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : null);
const name = (g: Guild, id: string) => g.members.cache.get(id)?.displayName ?? g.client.users.cache.get(id)?.username ?? id;
const log = (d: D, g: Guild, m: GuildMember, feature: string, detail: string) => audit(d.store, d.client as any, { guildId: g.id, userId: m.id, feature, phase: 'ok', detail: detail.slice(0, 300) });

/** Roles and text channels for the dropdowns, so nobody has to paste IDs. */
export const guildMeta = (g: Guild) => ({
  roles: [...g.roles.cache.values()].filter((r) => r.id !== g.id && !r.managed).sort((a, b) => b.position - a.position).map((r) => ({ id: r.id, name: r.name, color: r.hexColor, dangerous: isDangerous(r) })),
  channels: [...g.channels.cache.values()].filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement).map((c) => ({ id: c.id, name: c.name })),
});

// ── Giveaways ─────────────────────────────────────────────────────────────────
export interface GiveawayInput { reward: string; days: number; hours: number; channelId: string; winners?: number; imageUrl?: string }
/** Pure check of the creation form (exported for tests). Returns the duration in ms or an error. */
export function checkGiveaway(b: Partial<GiveawayInput>): { ms: number } | { error: string } {
  const reward = String(b.reward ?? '').trim(), days = int(b.days, 0, 99), hours = int(b.hours, 0, 23);
  if (!reward || reward.length > 200) return { error: 'Reward is required (max 200 characters).' };
  if (days === null || hours === null) return { error: 'Days must be 0-99 and hours 0-23.' };
  const ms = (days * 24 + hours) * 3_600_000;
  if (ms < Math.max(MIN_GIVEAWAY_MS, 3_600_000)) return { error: 'Set at least 1 hour.' };
  if (ms > MAX_GIVEAWAY_MS) return { error: 'Giveaways can last at most 30 days.' };
  if (b.winners !== undefined && int(b.winners, 1, 20) === null) return { error: 'Winners must be 1-20.' };
  if (b.imageUrl && !validateImageUrl(b.imageUrl)) return { error: 'Image URL must be a direct https:// image link.' };
  return { ms };
}
export const listGiveaways = (d: D, g: Guild) => guildGiveaways(d.store, g.id).filter((x) => !x.gw.ended && !x.gw.cancelled)
  .map(({ id, gw }) => ({ id, reward: gw.prize, host: name(g, gw.host), hostId: gw.host, startedAt: gw.startedAt ?? null, end: gw.end, entries: Object.keys(gw.entries).length, winners: gw.winners, channelId: gw.ch, paused: !!gw.paused }));
export async function createGiveaway(d: D, g: Guild, m: GuildMember, b: Partial<GiveawayInput>): Promise<R<{ id: string }>> {
  const c = checkGiveaway(b); if ('error' in c) return fail(c.error);
  const ch: any = g.channels.cache.get(String(b.channelId ?? '')); if (!ch?.isSendable?.()) return fail('Pick a text channel I can post in.');
  const gw: Gw = { gid: g.id, ch: ch.id, prize: String(b.reward).trim().slice(0, 200), host: m.id, startedAt: Date.now(), end: Date.now() + c.ms, winners: b.winners ?? 1,
    minLevel: 0, bonusN: 1, claimH: 0, imageUrl: b.imageUrl ? validateImageUrl(b.imageUrl) : undefined, dmWinner: true, entries: {}, ended: false, won: [] } as Gw;
  const { id } = await createAndLaunchGiveaway(d, g, ch, gw); log(d, g, m, 'web.giveaway.start', `${gw.prize} in #${ch.id}`);
  return { ok: true, data: { id } };
}
export async function endGiveaway(d: D, g: Guild, m: GuildMember, id: string): Promise<R> {
  const gw = d.store.get<Gw>('giveaway', id); if (!gw || gw.gid !== g.id || gw.ended) return fail('That giveaway is not active.');
  await finish(d, id, g.id); log(d, g, m, 'web.giveaway.end', gw.prize); return { ok: true };
}
export function participants(d: D, g: Guild, id: string): R<{ id: string; name: string; entries: number }[]> {
  const gw = d.store.get<Gw>('giveaway', id); if (!gw || gw.gid !== g.id) return fail('Giveaway not found.');
  return { ok: true, data: Object.entries(gw.entries).slice(0, 500).map(([uid, n]) => ({ id: uid, name: name(g, uid), entries: Number(n) || 1 })) };
}

// ── Leveling ──────────────────────────────────────────────────────────────────
export async function levelBoard(d: D, g: Guild) {
  const top = d.store.entries<any>('wallet', `${g.id}:`).map(([k, w]) => ({ id: k.split(':')[1], xp: w.xp ?? 0 })).filter((x) => x.xp > 0).sort((a, b) => b.xp - a.xp).slice(0, 100);
  const missing = top.map((x) => x.id).filter((id) => !g.members.cache.has(id));
  if (missing.length) await g.members.fetch({ user: missing }).catch(() => null);
  const rewards = d.store.get<Record<string, string>>('rewards', g.id) ?? {};
  return { settings: levelCfg(d.store, g.id), defaults: LEVEL_DEFAULTS, rows: top.map((x, i) => ({ rank: i + 1, id: x.id, name: name(g, x.id), xp: x.xp, level: levelOf(x.xp) })),
    roles: Object.entries(rewards).map(([lv, rid]) => ({ level: Number(lv), roleId: rid, role: g.roles.cache.get(rid)?.name ?? 'deleted role' })).sort((a, b) => a.level - b.level) };
}
export function saveLevelSettings(d: D, g: Guild, m: GuildMember, b: any): R {
  const min = int(b?.min, 0, 1000), max = int(b?.max, 0, 1000), voice = int(b?.voice, 0, 100), cd = int(b?.cooldownSec, 0, 3600), msg = String(b?.msg ?? '').trim();
  if (min === null || max === null || max < min) return fail('XP per message: min and max must be 0-1000, and max at least min.');
  if (voice === null || cd === null) return fail('Voice XP must be 0-100 per minute and the cooldown 0-3600 seconds.');
  if (!msg || msg.length > 300) return fail('The level-up message is required (max 300 characters).');
  d.store.set('cfg:levels', g.id, { min, max, voice, cooldownSec: cd, msg }); log(d, g, m, 'web.levels.settings', `${min}-${max}xp, voice ${voice}, cd ${cd}s`); return { ok: true };
}
export function setLevelRole(d: D, g: Guild, m: GuildMember, b: any): R {
  const lv = int(b?.level, 1, 1000); if (lv === null) return fail('Level must be 1-1000.');
  const rewards = d.store.get<Record<string, string>>('rewards', g.id) ?? {};
  if (b.roleId === null) { delete rewards[lv]; d.store.set('rewards', g.id, rewards); log(d, g, m, 'web.levels.role', `level ${lv} removed`); return { ok: true }; }
  if (!m.permissions.has(P.ManageRoles) && m.id !== g.ownerId) return fail('You need Manage Roles to set level roles.');
  const role = g.roles.cache.get(String(b.roleId ?? '')); if (!role) return fail('Pick a role.');
  const e = checkRole(g as any, m as any, role as any) ?? (isDangerous(role) ? 'That role has dangerous permissions.' : null); if (e) return fail(e);
  rewards[lv] = role.id; d.store.set('rewards', g.id, rewards); log(d, g, m, 'web.levels.role', `level ${lv} → ${role.name}`); return { ok: true };
}

// ── Jail ──────────────────────────────────────────────────────────────────────
const canModerate = (d: D, g: Guild, m: GuildMember) => m.id === g.ownerId || m.permissions.has(P.ModerateMembers) || staffTier(d.store, g, m) <= 3;
export const jailList = (d: D, g: Guild) => ({ configured: !!jailCfg(d.store, g.id).roleId, rows: activeJails(d.store, g.id).map((r) => ({ userId: r.userId, user: name(g, r.userId), reason: r.reason, modId: r.modId, mod: name(g, r.modId), jailedAt: r.jailedAt, releaseAt: r.releaseAt ?? null, roles: r.roles.map((id) => g.roles.cache.get(id)?.name ?? id) })) });
async function targetFor(d: D, g: Guild, m: GuildMember, uid: string) {
  if (!canModerate(d, g, m)) return { error: 'You need Moderate Members to use the jail.' };
  const t = await g.members.fetch(String(uid)).catch(() => null); if (!t) return { error: 'That member is not in the server.' };
  const e = checkTarget(g as any, m as any, t as any) ?? (outranked(staffTier(d.store, g, m), staffTier(d.store, g, t)) ? 'They hold an equal or higher staff rank.' : null);
  return e ? { error: e } : { t };
}
export async function jailUser(d: D, g: Guild, m: GuildMember, b: any): Promise<R> {
  const days = int(b?.days ?? 0, 0, 365), hours = int(b?.hours ?? 0, 0, 23); if (days === null || hours === null) return fail('Days must be 0-365 and hours 0-23.');
  const x = await targetFor(d, g, m, b?.userId); if ('error' in x) return fail(x.error!);
  const minutes = (days * 24 + hours) * 60, r = await jailMember(d as any, g, m.id, x.t!, String(b?.reason ?? '').slice(0, 400) || 'No reason given', minutes || undefined, m.user.tag);
  return r.ok ? { ok: true } : fail(r.error);
}
export async function unjailUser(d: D, g: Guild, m: GuildMember, uid: string): Promise<R> {
  const x = await targetFor(d, g, m, uid); if ('error' in x) return fail(x.error!);
  const r = await unjailMember(d as any, g, m.id, x.t!, 'Released from the web dashboard', m.user.tag); return r.ok ? { ok: true } : fail(r.error);
}
export const searchMembers = async (g: Guild, q: string) => (q.trim().length < 2 ? [] : [...(await g.members.search({ query: q.trim().slice(0, 32), limit: 10 }).catch(() => new Map() as any)).values()].map((x: any) => ({ id: x.id, name: x.displayName, tag: x.user.username })));

// ── Quarantine (verification gate) ────────────────────────────────────────────
export const quarantineView = (d: D, g: Guild) => { const v = verifyCfg(d.store, g.id); return { enabled: !!v && !v.off, quarantineRole: v?.unverified ?? null, memberRole: v?.role ?? null, channelId: v?.channel ?? null, message: v?.message ?? '', flow: v?.flow ?? 'scroll', pages: v?.pages?.length ? v.pages : DEFAULT_PAGES, question: v?.question ?? '', answer: v?.answer ?? '' }; };
export async function saveQuarantine(d: D, g: Guild, m: GuildMember, b: any, post: boolean): Promise<R> {
  if (staffTier(d.store, g, m) > 1) return fail('Only the Owner and Extra Owners can change verification.');
  const qr = b?.quarantineRole ? g.roles.cache.get(String(b.quarantineRole)) : undefined, mr = g.roles.cache.get(String(b?.memberRole ?? '')), ch: any = g.channels.cache.get(String(b?.channelId ?? ''));
  if (!mr) return fail('Pick the role members get after verifying.'); if (!ch?.isSendable?.()) return fail('Pick a channel I can post in.');
  for (const r of [mr, qr].filter(Boolean)) { const e = checkRole(g as any, m as any, r as any) ?? (isDangerous(r!) ? `${r!.name} has dangerous permissions.` : null); if (e) return fail(e); }
  const msg = String(b?.message ?? '').trim(); if (msg.length > 1000) return fail('Message is too long (max 1000 characters).');
  if (!isFlow(b?.flow)) return fail('Pick a verification mode.');
  const pages = (Array.isArray(b?.pages) ? b.pages : []).map((x: unknown) => String(x ?? '').trim()).filter(Boolean);
  if (!pages.length || pages.length > MAX_PAGES || pages.some((x: string) => x.length > 1500)) return fail(`Add 1-${MAX_PAGES} rules pages of up to 1500 characters each.`);
  const question = String(b?.question ?? '').trim(), answer = String(b?.answer ?? '').trim();
  if (b.flow === 'quiz' && (!question || question.length > 200 || !answer || answer.length > 100)) return fail('The quiz needs a question (max 200 characters) and an answer (max 100; split several with |).');
  const prev = verifyCfg(d.store, g.id), cfg: VerifyCfg = { mode: 'button', difficulty: 'easy', failure: 'silent', minAgeDays: 0, ...(prev ?? {}), role: mr.id, unverified: qr?.id, channel: ch.id, message: msg || undefined, off: !b?.enabled,
    flow: b.flow, pages, question: question || undefined, answer: answer || undefined };
  d.store.set('cfg:verify', g.id, cfg); log(d, g, m, 'web.quarantine', `${cfg.off ? 'off' : 'on'}; role ${mr.name}`);
  if (post) { if (cfg.off) return fail('Turn the system on before posting the verification message.'); await ch.send(gateCard(cfg, g.name)); }
  return { ok: true };
}
