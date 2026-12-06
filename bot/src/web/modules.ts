// Web dashboard modules: giveaways, leveling, jail and quarantine (verification gate). Each mirrors its slash command's permission rules.
import { ChannelType, PermissionFlagsBits as P, type Guild, type GuildMember } from 'discord.js';
import { audit } from '../core/audit.ts';
import { checkRole, checkTarget, isDangerous } from '../core/hierarchy.ts';
import type { Deps } from '../core/types.ts';
import { LEVEL_DEFAULTS, levelCfg } from '../modules/economy.ts';
import { cancel as gwCancel, create as gwCreate, end as gwEnd, reroll as gwReroll, setPaused as gwPause } from '../modules/giveaways/engine.ts';
import { entriesOf, getG as gwGet, listG as gwList } from '../modules/giveaways/repo.ts';
import { analytics as gwAnalytics, exportCsv as gwCsv, leaderboard as gwLeaders, overview as gwOverview } from '../modules/giveaways/stats.ts';
import { validateImageUrl } from '../modules/giveaways/validate.ts';

const MIN_GIVEAWAY_MS = 10_000, MAX_GIVEAWAY_MS = 30 * 86_400_000; // the dashboard form keeps its original 30-day ceiling
import { activeJails, jailCfg, jailMember, unjailMember } from '../modules/jail/index.ts';
import { outranked, staffTier } from '../modules/staff/tiers.ts';
import { levelOf, wallet } from '../modules/util.ts';
import { cfgOf as verifyCfg, gateCard, type VerifyCfg } from '../modules/verification/index.ts';
import { DEFAULT_PAGES, MAX_PAGES, isFlow } from '../modules/verification/scroll.ts';

import { GUARDS, cfgOf as secCfg, saveSec } from '../modules/security/engine.ts';
import { raidCfg, saveRaid } from '../modules/security/raid.ts';
import { cfgOf as amCfg, syncNative, type Native } from '../modules/automod.ts';
import { setGcfg } from '../modules/util.ts';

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
export interface GiveawayInput { reward: string; days: number; hours: number; channelId: string; winners?: number; imageUrl?: string
  // optional extras the creation wizard sends; the engine validates every one of them
  kind?: string; description?: string; sponsor?: string; pingRole?: string; role?: string; minLevel?: number; minInvites?: number; minMsgs?: number; minAgeDays?: number; minServerDays?: number
  bonusRole?: string; bonusN?: number; maxEntries?: number; claimHours?: number; startAt?: number; repeatEveryMs?: number; milestoneMembers?: number }
const EXTRA = ['kind', 'description', 'sponsor', 'pingRole', 'role', 'minLevel', 'minInvites', 'minMsgs', 'minAgeDays', 'minServerDays', 'bonusRole', 'bonusN', 'maxEntries', 'claimHours', 'startAt', 'repeatEveryMs', 'milestoneMembers'] as const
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
export const listGiveaways = (d: D, g: Guild) => gwList(d.store, g.id).filter((x) => x.status === 'active' || x.status === 'paused' || x.status === 'scheduled')
  .map((gw) => ({ id: gw.id, reward: gw.prize, host: name(g, gw.host), hostId: gw.host, startedAt: gw.startAt, end: gw.endAt, entries: gw.count, winners: gw.winners, channelId: gw.ch, paused: gw.status === 'paused', status: gw.status }));
export async function createGiveaway(d: D, g: Guild, m: GuildMember, b: Partial<GiveawayInput>): Promise<R<{ id: string }>> {
  const c = checkGiveaway(b); if ('error' in c) return fail(c.error);
  const r = await gwCreate(d, g, m.id, { prize: String(b.reward).trim(), durationMs: c.ms, winners: b.winners ?? 1, channelId: String(b.channelId ?? ''), imageUrl: b.imageUrl, host: m.id,
    ...Object.fromEntries(EXTRA.filter((k) => b[k] !== undefined && b[k] !== '' && b[k] !== null).map((k) => [k, b[k]])) }, 'publish');
  if (!r.ok) return fail(r.error);
  log(d, g, m, 'web.giveaway.start', `${r.g.prize} in #${r.g.ch}`); return { ok: true, data: { id: r.g.id } };
}
export async function endGiveaway(d: D, g: Guild, m: GuildMember, id: string): Promise<R> {
  const gw = gwGet(d.store, id); if (!gw || gw.gid !== g.id || !['active', 'paused'].includes(gw.status)) return fail('That giveaway is not active.');
  const r = await gwEnd(d, id, m.id); if (!r.ok) return fail(r.error);
  log(d, g, m, 'web.giveaway.end', gw.prize); return { ok: true };
}
/** Pause, resume, cancel, reroll from the dashboard. Same engine and same guards as the buttons in Discord. */
export async function giveawayAction(d: D, g: Guild, m: GuildMember, id: string, action: string): Promise<R> {
  const gw = gwGet(d.store, id); if (!gw || gw.gid !== g.id) return fail('Giveaway not found.');
  const r = action === 'pause' ? await gwPause(d, id, true, m.id) : action === 'resume' ? await gwPause(d, id, false, m.id) : action === 'cancel' ? await gwCancel(d, id, m.id)
    : action === 'reroll' ? await gwReroll(d, id, m.id) : null;
  if (!r) return fail('Unknown action.'); if (!r.ok) return fail(r.error);
  log(d, g, m, `web.giveaway.${action}`, gw.prize); return { ok: true };
}
/** Real numbers only: overview, trend, leaderboard. Empty server in, zeros out. */
export const giveawayStats = (d: D, g: Guild, days: number) => ({ overview: gwOverview(d.store, g.id), analytics: gwAnalytics(d.store, g.id, days), leaderboard: gwLeaders(d.store, g.id) });
export const giveawayCsv = (d: D, g: Guild) => gwCsv(d.store, g.id);
export function participants(d: D, g: Guild, id: string): R<{ id: string; name: string; entries: number }[]> {
  const gw = gwGet(d.store, id); if (!gw || gw.gid !== g.id) return fail('Giveaway not found.');
  return { ok: true, data: entriesOf(d.store, id).slice(0, 500).map((e) => ({ id: e.uid, name: name(g, e.uid), entries: e.w })) };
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

// ── 🛡️ Eclipse Shield: anti-nuke, auto-mod and anti-raid on one page ─────────

export const SHIELD_GUARDS = ['channelDelete', 'roleDelete', 'ban', 'kick', 'webhook'] as const, TIMEOUTS = [5, 15, 60, 1440];
const LANGUAGE = new Set(['profanity']), FLOOD = new Set(['spam', 'duplicates', 'emoji', 'mentions', 'lines', 'stretch', 'caps', 'zalgo']);
export function shieldView(d: D, g: Guild, m: GuildMember) {
  const sec = secCfg(d.store, g.id), am = amCfg(d.store, g.id), raid = raidCfg(d.store, g.id), tier = staffTier(d.store, g, m);
  const incidents = sec.incidents.map((x) => ({ ts: x.ts, target: x.by, module: x.guard === 'raid' ? 'Anti-Raid' : 'Anti-Nuke', reason: x.guard === 'raid' ? 'Join surge / risky account' : GUARDS[x.guard]?.label ?? x.guard, action: x.note.slice(0, 160) }));
  const strikes = d.store.entries<any>('cases', `${g.id}:`).map(([, v]) => v).filter((v) => v.type === 'automod').slice(-40).map((v) => {
    const rule = String(v.reason).replace(/^rule:/, ''); return { ts: v.ts, target: v.userId, module: LANGUAGE.has(rule) ? 'Abusive Language' : FLOOD.has(rule) ? 'Spam Flood' : 'Links & Invites', reason: `AutoMod rule: ${rule}`, action: 'Message deleted · strike added' };
  });
  return {
    rank: { owner: tier === 0, security: tier <= 1 },
    master: { antinuke: sec.on, automod: !am.off, antiraid: raid.on },
    thresholds: SHIELD_GUARDS.map((k) => ({ key: k, label: GUARDS[k].label, limit: sec.limits[k].limit, windowSec: sec.limits[k].windowSec })), punish: sec.punish,
    whitelist: sec.trusted.map((id) => ({ id, name: g.members.cache.get(id)?.displayName ?? g.roles.cache.get(id)?.name ?? g.client.users.cache.get(id)?.username ?? null, role: g.roles.cache.has(id) })),
    automod: { native: am.native ?? { profanity: false, slurs: false, sexual: false, invites: false }, words: am.words.join(', '), floodOn: am.rules.spam.on, flood: am.rules.spam.limit, mentionsOn: am.rules.mentions.on, mentions: am.rules.mentions.limit, timeoutMin: am.timeoutMin },
    raid: { joins: raid.joins, windowSec: raid.windowSec },
    feed: [...incidents, ...strikes].sort((a, b) => b.ts - a.ts).slice(0, 40).map((x) => ({ ...x, targetName: name(g, x.target) })),
  };
}
/** Save one Shield form. Same rank rules as the slash commands: thresholds & punishment owner-only, security switches Owner/Extra Owner, AutoMod Manage Server. */
export function saveShield(d: D, g: Guild, m: GuildMember, b: any): R {
  if (!b || typeof b !== 'object') return fail('Bad request.');
  const tier = staffTier(d.store, g, m), bool = (v: unknown) => typeof v === 'boolean', changed: string[] = [];
  if (b.master) {
    const x = b.master;
    if (('antinuke' in x || 'antiraid' in x) && tier > 1) return fail('Only the Owner and Extra Owners can switch Anti-Nuke or Anti-Raid.');
    if ('antinuke' in x) { if (!bool(x.antinuke)) return fail('antinuke must be true or false.'); const s = secCfg(d.store, g.id); s.on = x.antinuke; saveSec(d.store, g.id, s); changed.push(`antinuke=${x.antinuke}`); }
    if ('antiraid' in x) { if (!bool(x.antiraid)) return fail('antiraid must be true or false.'); const r = raidCfg(d.store, g.id); r.on = x.antiraid; saveRaid(d.store, g.id, r); changed.push(`antiraid=${x.antiraid}`); }
    if ('automod' in x) { if (!bool(x.automod)) return fail('automod must be true or false.'); const a = amCfg(d.store, g.id); a.off = !x.automod; setGcfg(d.store, g.id, 'automod', a); changed.push(`automod=${x.automod}`); }
  }
  if (b.thresholds || b.punish) {
    if (tier !== 0) return fail('Only the server owner can change anti-nuke limits or the punishment.');
    const s = secCfg(d.store, g.id);
    for (const [k, v] of Object.entries<any>(b.thresholds ?? {})) {
      if (!(SHIELD_GUARDS as readonly string[]).includes(k)) return fail(`Unknown guard ${k}.`);
      const limit = int(v?.limit, 0, 25), win = int(v?.windowSec, 1, 300); if (limit === null || win === null) return fail('Limits must be 0-25 actions within 1-300 seconds.');
      s.limits[k] = { limit, windowSec: win }; changed.push(`${k}=${limit}/${win}s`);
    }
    if (b.punish !== undefined) { if (!['ban', 'kick', 'strip', 'quarantine'].includes(b.punish)) return fail('Punishment must be strip, quarantine, kick or ban.'); s.punish = b.punish; changed.push(`punish=${b.punish}`); }
    saveSec(d.store, g.id, s);
  }
  if (b.automod) {
    const x = b.automod, a = amCfg(d.store, g.id), n: Native = { ...(a.native ?? { profanity: false, slurs: false, sexual: false, invites: false }) };
    for (const k of ['profanity', 'slurs', 'sexual', 'invites'] as const) if (x.native && k in x.native) { if (!bool(x.native[k])) return fail(`${k} must be true or false.`); n[k] = x.native[k]; }
    a.native = n;
    if ('words' in x) { const w = [...new Set(String(x.words ?? '').split(/[,\n]/).map((s) => s.trim().toLowerCase()).filter(Boolean))]; if (w.length > 1000 || w.some((s) => s.length > 60)) return fail('Up to 1,000 banned words, each at most 60 characters.'); a.words = w; }
    if ('floodOn' in x) { if (!bool(x.floodOn)) return fail('floodOn must be true or false.'); a.rules.spam.on = x.floodOn; }
    if ('flood' in x) { const v = int(x.flood, 2, 20); if (v === null) return fail('Messages per window must be 2-20.'); a.rules.spam.limit = v; }
    if ('mentionsOn' in x) { if (!bool(x.mentionsOn)) return fail('mentionsOn must be true or false.'); a.rules.mentions.on = x.mentionsOn; }
    if ('mentions' in x) { const v = int(x.mentions, 1, 50); if (v === null) return fail('Mentions per message must be 1-50.'); a.rules.mentions.limit = v; }
    if ('timeoutMin' in x) { if (!TIMEOUTS.includes(x.timeoutMin)) return fail('Timeout must be 5m, 15m, 1h or 24h.'); a.timeoutMin = x.timeoutMin; }
    setGcfg(d.store, g.id, 'automod', a); changed.push('automod settings');
  }
  if (b.raid) {
    if (tier > 1) return fail('Only the Owner and Extra Owners can change Anti-Raid.');
    const j = int(b.raid.joins, 2, 50), w = int(b.raid.windowSec, 5, 120); if (j === null || w === null) return fail('Join surge must be 2-50 joins within 5-120 seconds.');
    const r = raidCfg(d.store, g.id); r.joins = j; r.windowSec = w; saveRaid(d.store, g.id, r); changed.push(`raid=${j}/${w}s`);
  }
  if (!changed.length) return fail('Nothing to change.');
  log(d, g, m, 'web.shield', changed.join(', ')); return { ok: true };
}
export function whitelistEdit(d: D, g: Guild, m: GuildMember, b: any): R {
  if (staffTier(d.store, g, m) > 1) return fail('Only the Owner and Extra Owners can edit the whitelist.');
  const id = String(b?.id ?? '').trim(); if (!/^\d{15,22}$/.test(id)) return fail('Paste a user, bot or role ID (15-22 digits).');
  const s = secCfg(d.store, g.id);
  if (b?.remove) s.trusted = s.trusted.filter((x) => x !== id); else { if (s.trusted.length >= 100) return fail('The whitelist is full (100 entries).'); s.trusted = [...new Set([...s.trusted, id])]; }
  saveSec(d.store, g.id, s); log(d, g, m, 'web.shield.whitelist', `${b?.remove ? 'removed' : 'added'} ${id}`); return { ok: true };
}
export async function syncShield(d: D, g: Guild, m: GuildMember): Promise<R<{ created: number; updated: number; removed: number }>> {
  if (!m.permissions.has(P.ManageGuild) && m.id !== g.ownerId) return fail('You need Manage Server to change Discord AutoMod.');
  const r = await syncNative(g, d.store); if (r.error) return fail(r.error);
  log(d, g, m, 'web.shield.sync', `${r.created} created, ${r.updated} updated, ${r.removed} removed`); return { ok: true, data: r };
}
