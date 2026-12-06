// DOOMSDAY MODE: the Discord side. It reads Discord events, scores threats (engine.ts), and applies changes through the existing
// Anti-Nuke, Anti-Raid, AutoMod and lockdown modules. Nothing here deletes channels, roles, messages or members.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, type Guild, type GuildMember } from 'discord.js';
import { randomUUID } from 'node:crypto';
import { audit, resolveLogChannelId } from '../../core/audit.ts';
import { isDangerous } from '../../core/hierarchy.ts';
import type { Deps, Handler, Module, Reply } from '../../core/types.ts';
import { panel, rows } from '../../ui/componentsV2.ts';
import { bar, COLOR } from '../../ui/theme.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { cfgOf as amCfg } from '../automod.ts';
import { setGcfg, eph } from '../util.ts';
import { GUARDS, cfgOf as secCfg, saveSec, type SecCfg } from '../security/engine.ts';
import { raidCfg, saveRaid, type RaidCfg } from '../security/raid.ts';
import { lockdown, recover } from '../security/lockdown.ts';
import { AUTOMOD_RULES, badThresholds, DUP_MS, LEVELS, THRESHOLD, decide, desiredFor, levelName, levelOf, planApply, planRestore, recordSignal, score, type Applied, type Flat, type Level, type Signal, type SignalEvent } from './engine.ts';

interface LogRec { ts: number; kind: string; detail: string; by?: string }
interface Pending { nonce: string; kind: 'activate' | 'deactivate'; level: Level; reason: string; by: string; exp: number }
export interface DState {
  level: Level; source: 'auto' | 'manual'; since: number; reason: string; by: string;
  base: Flat | null; applied: Record<string, Applied>; locked: boolean;
  events: SignalEvent[]; quietSince: number | null; log: LogRec[]; pending?: Pending;
}
export const fresh = (): DState => ({ level: 0, source: 'auto', since: 0, reason: '', by: '', base: null, applied: {}, locked: false, events: [], quietSince: null, log: [] });
export const stateOf = (s: Deps['store'], gid: string): DState => ({ ...fresh(), ...(s.get<DState>('doomsday', gid) ?? {}) });
const save = (s: Deps['store'], gid: string, st: DState) => s.set('doomsday', gid, st);
/** Per-server thresholds; falls back to the defaults when unset or invalid. */
export const thresholdsOf = (s: Deps['store'], gid: string): { alert: number; defcon: number; doomsday: number } => { const t = { ...THRESHOLD, ...(s.get<any>('cfg:doomsday', gid) ?? {}) }; return badThresholds(t) ? { ...THRESHOLD } : t; };
const LOG_MAX = 200, CONFIRM_MS = 60_000;

// ── settings as flat paths ───────────────────────────────────────────────────
export function currentFlat(store: Deps['store'], gid: string): Flat {
  const sec = secCfg(store, gid), raid = raidCfg(store, gid), am = amCfg(store, gid), out: Flat = {};
  out['security.on'] = !!sec.on; out['security.autoLock'] = !!sec.autoLock; out['security.recovery'] = !!sec.recovery;
  for (const [g, v] of Object.entries(sec.limits ?? {})) out[`security.limits.${g}.limit`] = v.limit;
  out['antiraid.on'] = !!raid.on; out['antiraid.joins'] = raid.joins; out['antiraid.autoLock'] = !!raid.autoLock;
  for (const r of AUTOMOD_RULES) if (am.rules[r]) out[`automod.rules.${r}.on`] = !!am.rules[r].on;
  return out;
}
/** Writes changed flat values back into the existing config objects, then saves each one. */
function writeFlat(store: Deps['store'], gid: string, set: Flat) {
  if (!Object.keys(set).length) return;
  const sec: SecCfg = secCfg(store, gid), raid: RaidCfg = raidCfg(store, gid), am = amCfg(store, gid);
  let secChanged = false, raidChanged = false, amChanged = false;
  for (const [k, v] of Object.entries(set)) {
    if (k === 'security.on') { sec.on = !!v; secChanged = true; }
    else if (k === 'security.autoLock') { sec.autoLock = !!v; secChanged = true; }
    else if (k === 'security.recovery') { sec.recovery = !!v; secChanged = true; }
    else if (k.startsWith('security.limits.')) { const g = k.split('.')[2]; if (sec.limits[g]) { sec.limits[g].limit = Number(v); secChanged = true; } }
    else if (k === 'antiraid.on') { raid.on = !!v; raidChanged = true; }
    else if (k === 'antiraid.joins') { raid.joins = Number(v); raidChanged = true; }
    else if (k === 'antiraid.autoLock') { raid.autoLock = !!v; raidChanged = true; }
    else if (k.startsWith('automod.rules.')) { const r = k.split('.')[2]; if (am.rules[r]) { am.rules[r].on = !!v; amChanged = true; } }
  }
  if (secChanged) saveSec(store, gid, sec);
  if (raidChanged) saveRaid(store, gid, raid);
  if (amChanged) setGcfg(store, gid, 'automod', am);
}

// ── operators ────────────────────────────────────────────────────────────────
/** Owner always; trusted users and roles from the Anti-Nuke list; members with Administrator only if the server lists them as trusted. */
export function canOperate(store: Deps['store'], g: Guild, m: GuildMember): boolean {
  if (m.id === g.ownerId) return true;
  const sec = secCfg(store, g.id), roles = [...m.roles.cache.keys()];
  return sec.trusted.includes(m.id) || roles.some((r) => sec.trusted.includes(r));
}

// ── transitions ─────────────────────────────────────────────────────────────
export interface Transition { ok: boolean; changed: string[]; kept: string[]; error?: string }
/**
 * Moves the server to `to`. Idempotent: asking for the level it is already at changes nothing.
 * Every change is recorded so recovery can reverse it. Failures are recorded, never swallowed.
 */
export async function transition(d: Pick<Deps, 'client' | 'store'>, g: Guild, to: Level, source: 'auto' | 'manual', reason: string, by: string): Promise<Transition> {
  const st = stateOf(d.store, g.id), now = Date.now(), from = st.level;
  if (to === from && source === st.source) return { ok: true, changed: [], kept: [] };
  let base = st.base;
  if (base === null) base = to === 0 ? null : currentFlat(d.store, g.id); // the baseline is the settings before the first escalation
  const current = currentFlat(d.store, g.id);
  const desired = base ? desiredFor(to, base) : current;
  const p = planApply(current, desired, st.applied);
  writeFlat(d.store, g.id, p.set);
  st.applied = p.applied;
  let error: string | undefined;
  if (to === 3 && !st.locked) {
    const r = await lockdown(d as any, g, by, `DOOMSDAY: ${reason}`).catch((e: Error) => ({ ok: false as const, why: e.message }));
    if (r.ok) st.locked = true; else error = `Channel lock failed: ${'why' in r ? r.why : 'unknown'}`;
  } else if (to < 3 && st.locked) {
    const r = await recover(d as any, g, by).catch((e: Error) => ({ ok: false as const, why: e.message }));
    if (r.ok) st.locked = false; else error = `Unlock failed: ${'why' in r ? r.why : 'unknown'}`;
  }
  const rec = (kind: string, detail: string) => { st.log.push({ ts: now, kind, detail: detail.slice(0, 300), by }); if (st.log.length > LOG_MAX) st.log.splice(0, st.log.length - LOG_MAX); };
  rec('transition', `${levelName(from as Level)} → ${levelName(to)} (${source}): ${reason}`);
  const named = (ks: string[]) => `${ks.slice(0, 5).map(labelOf).join(', ')}${ks.length > 5 ? ` +${ks.length - 5} more` : ''}`;
  if (Object.keys(p.set).length) rec('applied', `${Object.keys(p.set).length} setting(s): ${named(Object.keys(p.set))}`);
  if (p.kept.length) rec('kept', `administrator changes kept: ${named(p.kept)}`);
  if (error) rec('failed', error);
  st.level = to; st.source = source; st.since = to === from ? st.since : now; st.reason = reason; st.by = by;
  if (to === 0 && !Object.keys(st.applied).length) st.base = null; else st.base = base;
  save(d.store, g.id, st);
  audit(d.store, d.client as any, { guildId: g.id, userId: by, feature: 'doomsday.transition', phase: error ? 'fail' : 'ok', detail: `${levelName(from as Level)} → ${levelName(to)} (${source}) ${reason}`.slice(0, 200) });
  await notify(d, g, `${EM.security.warning} DOOMSDAY · ${levelName(to)}`, `${levelName(from as Level)} → **${levelName(to)}** (${source === 'auto' ? 'automatic' : 'manual'})\n${reason}${error ? `\n⚠️ ${error}` : ''}`, to === 3 ? COLOR.danger : to === 2 ? COLOR.warn : COLOR.brand);
  return { ok: !error, changed: Object.keys(p.set), kept: p.kept, error };
}

async function notify(d: Pick<Deps, 'client' | 'store'>, g: Guild, title: string, body: string, color: number) {
  const id = resolveLogChannelId(d.store, g.id, 'security') ?? undefined, ch: any = id ? g.channels.cache.get(id) : undefined;
  if (!ch?.isSendable?.()) return;
  await ch.send(panel({ title, accent: color, body: [body], ephemeral: false, footer: `${EM.system.eclipse} Powered by ECLIPSE · DOOMSDAY` }) as any).catch((e: Error) =>
    audit(d.store, d.client as any, { guildId: g.id, userId: 'bot', feature: 'doomsday.notify', phase: 'fail', detail: e.message.slice(0, 180) }));
}

// ── threats ─────────────────────────────────────────────────────────────────
/** Feeds one signal into the engine: scores it, then escalates, recommends or de-escalates as the rules say. */
export async function signal(d: Pick<Deps, 'client' | 'store'>, g: Guild, sig: Signal, key: string, now = Date.now()) {
  const st = stateOf(d.store, g.id), rec = recordSignal(st.events, sig, key, now);
  st.events = rec.events;
  if (!rec.added) { save(d.store, g.id, st); return { added: false as const, total: 0 }; }
  const s = score(st.events, now);
  const th = thresholdsOf(d.store, g.id);
  if (s.total >= th.alert) st.quietSince = null; else if (st.quietSince === null) st.quietSince = now;
  const dec = decide(st.level as Level, st.source, s.total, st.quietSince, now, th);
  save(d.store, g.id, st);
  if (dec.action === 'raise' || dec.action === 'lower') await transition(d, g, dec.target, 'auto', dec.reason, 'auto');
  else if (dec.action === 'recommend') {
    const s2 = stateOf(d.store, g.id);
    s2.log.push({ ts: now, kind: 'recommend', detail: dec.reason.slice(0, 300) }); save(d.store, g.id, s2);
    await notify(d, g, `${EM.security.warning} DOOMSDAY · operator review`, `Threat score **${s.total}**. ${dec.reason}.\nUse \`/doomsday activate\` to confirm the higher level.`, COLOR.danger);
  }
  return { added: true as const, total: s.total };
}

// ── hooks: Discord events → signals ─────────────────────────────────────────
const bucket = (t = Date.now()) => Math.floor(t / DUP_MS);
export const hook: Module['hook'] = (d) => {
  d.client.on('guildRoleUpdate', (o, n) => {
    const gained = [...n.permissions.toArray()].filter((p) => !o.permissions.has(p)), danger = isDangerous(n as any) && gained.length > 0;
    if (danger) void signal(d, n.guild, 'role_perm', `role:${n.id}:${bucket()}`).catch(() => {});
  });
  d.client.on('channelCreate', (ch) => { if ('guild' in ch && ch.guild) void signal(d, ch.guild, 'channel_change', `chan:c:${ch.id}:${bucket()}`).catch(() => {}); });
  d.client.on('channelDelete', (ch) => { if ('guild' in ch && ch.guild) void signal(d, ch.guild, 'channel_change', `chan:d:${ch.id}:${bucket()}`).catch(() => {}); });
  d.client.on('channelUpdate', (o, n) => { const g = 'guild' in n ? n.guild : null; if (g && 'name' in o && o.name !== (n as any).name) void signal(d, g, 'channel_change', `chan:u:${n.id}:${bucket()}`).catch(() => {}); });
  d.client.on('guildMemberAdd', (m) => { void signal(d, m.guild, 'join_burst', `join:${m.id}`).catch(() => {}); });
  d.client.on('webhooksUpdate', (ch) => { if ('guild' in ch && ch.guild) void signal(d, ch.guild, 'webhook', `hook:${ch.id}:${bucket()}`).catch(() => {}); });
  d.client.on('guildUpdate', (o, n) => { if (n.verificationLevel < o.verificationLevel) void signal(d, n, 'important_setting', `verify:${bucket()}`).catch(() => {}); });
};

// ── labels ──────────────────────────────────────────────────────────────────
/** Plain-English name for a setting path, for cards and recovery previews. */
export function labelOf(path: string): string {
  const part = path.split('.')[2];
  if (path === 'security.on') return 'Anti-Nuke';
  if (path === 'security.autoLock') return 'Anti-Nuke auto-lock';
  if (path === 'security.recovery') return 'Instant recovery';
  if (path.startsWith('security.limits.')) return `Anti-Nuke limit · ${GUARDS[part]?.label ?? part}`;
  if (path === 'antiraid.on') return 'Anti-Raid';
  if (path === 'antiraid.joins') return 'Anti-Raid join limit';
  if (path === 'antiraid.autoLock') return 'Anti-Raid auto-lock';
  if (path.startsWith('automod.rules.')) return `AutoMod · ${part}`;
  return path;
}
const fmt = (v: unknown) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v));
const SIG_LABEL = (s: Signal) => ({ role_perm: 'Dangerous role permission changes', channel_change: 'Channel change burst', join_burst: 'Join burst', webhook: 'Webhook created or changed', mod_burst: 'Moderation burst', config_burst: 'Rapid setting changes', failed_admin: 'Repeated denied admin actions', important_setting: 'Important setting weakened' } as Record<Signal, string>)[s];
const restrictionLines = (applied: Record<string, Applied>, max = 10) => {
  const keys = Object.keys(applied);
  if (!keys.length) return '> None. Your normal settings are in place.';
  return keys.slice(0, max).map((k) => `> ${labelOf(k)} · ${fmt(applied[k].before)} → **${fmt(applied[k].after)}**`).join('\n') + (keys.length > max ? `\n> +${keys.length - max} more` : '');
};

// ── the Doomsday tab of /dashboard ───────────────────────────────────────────
const DOT = ['🟢', '🟡', '🟠', '🔴'];
/** Everything the /dashboard Doomsday tab shows. Pure: reads the store only. Its buttons start the same confirmations as /doomsday. */
export function doomsdayView(store: Deps['store'], g: Guild, now = Date.now()) {
  const st = stateOf(store, g.id), lvl = st.level as Level, s = score(st.events, now);
  const sec = secCfg(store, g.id), raid = raidCfg(store, g.id), am = amCfg(store, g.id), keys = Object.keys(st.applied);
  const ladder = LEVELS.map((n, i) => (i === lvl ? `${DOT[i]} **${n}**` : `⚫ ${n}`)).join('  ·  ');
  const lastEsc = [...st.log].reverse().find((r) => r.kind === 'transition');
  const plan = keys.length ? planRestore(currentFlat(store, g.id), st.applied) : null;
  const recent = st.log.slice(-5).reverse().map((r) => `> <t:${Math.floor(r.ts / 1000)}:R> **${r.kind}** · ${r.detail.slice(0, 110)}`).join('\n') || '> No events yet.';
  const signals = s.parts.length ? s.parts.map((p) => `${SIG_LABEL(p.signal)} ×${p.count}`).join(' · ') : 'No threat signals in the last 2 minutes';
  const rulesOn = Object.values(am.rules).filter((r) => r.on).length;
  const body = [
    `**Level**\n${ladder}`,
    `**Threat** · \`${bar(s.total, 100, 10, `${s.total}/100`)}\`\n-# ${signals}\n-# ALERT ${thresholdsOf(store, g.id).alert} · DEFCON ${thresholdsOf(store, g.id).defcon} · DOOMSDAY ${thresholdsOf(store, g.id).doomsday}`,
    rows([['Engine', lvl === 0 ? 'watching' : 'active'], ['Set by', st.since ? (st.source === 'auto' ? 'automatic rules' : `<@${st.by}>`) : '—'], ['Since', st.since ? `<t:${Math.floor(st.since / 1000)}:R>` : '—'],
      ['Last escalation', lastEsc ? `${lastEsc.detail.slice(0, 110)} · <t:${Math.floor(lastEsc.ts / 1000)}:R>` : '—']]),
    `**Protection modules**\n${rows([['Anti-Nuke', sec.on ? 'on' : 'off'], ['Anti-Raid', raid.on ? `on · ${raid.joins} joins / ${raid.windowSec}s` : 'off'], ['AutoMod rules', `${rulesOn}/${Object.keys(am.rules).length} on`],
      ['Channels', st.locked ? 'locked by DOOMSDAY' : sec.lock ? 'locked by a manual lockdown' : 'open']])}`,
    `**Active restrictions**\n${restrictionLines(st.applied)}`,
    ...(plan || st.locked ? [`**Recovery**\n> Restores ${plan?.restore.length ?? 0} setting(s)${plan?.kept.length ? ` · keeps ${plan.kept.length} an admin changed since` : ''}${st.locked ? ' · unlocks channels' : ''}`] : []),
    `**Recent events**\n${recent}`,
    '-# Automatic escalation stops at DEFCON. DOOMSDAY must be typed to confirm. Only the owner and trusted operators can change the level.',
  ];
  const b = (lv: Level, label: string, style: ButtonStyle, off: boolean) => new ButtonBuilder().setCustomId(`doomsday:ask:${lv}`).setLabel(label).setStyle(style).setDisabled(off);
  const quick = [b(1, 'ALERT', ButtonStyle.Secondary, lvl === 1), b(2, 'DEFCON', ButtonStyle.Primary, lvl === 2), b(3, 'DOOMSDAY', ButtonStyle.Danger, lvl === 3), b(0, 'Recover', ButtonStyle.Success, lvl === 0 && !keys.length && !st.locked)];
  return { title: `${EM.security.skullSword} DOOMSDAY MODE`, badge: `-# ${levelName(lvl)} · threat ${s.total}/100 · engine ${lvl === 0 ? 'watching' : 'active'}`, accent: lvl === 3 ? COLOR.danger : lvl >= 1 ? COLOR.warn : COLOR.brand, body, quick };
}

// ── commands and confirmations ──────────────────────────────────────────────
function statusCard(st: DState) {
  const s = score(st.events, Date.now()), signals = s.parts.length ? s.parts.map((p) => `> ${SIG_LABEL(p.signal)} · ${p.count}`).join('\n') : '> No threat signals in the last 2 minutes.';
  const recent = st.log.slice(-5).reverse().map((r) => `> <t:${Math.floor(r.ts / 1000)}:R> ${r.kind}: ${r.detail}`).join('\n') || '> No activity yet.';
  return panel({ title: `${EM.security.skullSword} DOOMSDAY MODE`, badge: `**${levelName(st.level as Level)}** · threat ${s.total}/100 · ${st.locked ? 'channels locked' : 'channels open'}`, accent: st.level === 3 ? COLOR.danger : st.level >= 1 ? COLOR.warn : COLOR.brand,
    body: [`**Current level**\n${levelName(st.level as Level)}${st.since ? ` since <t:${Math.floor(st.since / 1000)}:f>` : ''}${st.reason ? `\n> ${st.reason}` : ''}`, `**Threat signals**\n${signals}`, `**Active restrictions**\n${restrictionLines(st.applied)}`, `**Recent events**\n${recent}`,
      '-# Automatic escalation stops at DEFCON. DOOMSDAY needs an operator to confirm. Full controls: /dashboard → Doomsday.'], ephemeral: true, dividers: true,
    footer: `${EM.system.eclipse} Powered by ECLIPSE · Security engine: ${st.level === 0 ? 'watching' : 'active'}` });
}

/** Confirmation card. DOOMSDAY needs the word typed in a modal, so an accidental click can't activate it. */
function confirmCard(p: Pending, title: string, lines: string[]) {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`doomsday:${p.level === 3 ? 'typed' : 'go'}:${p.nonce}`).setLabel(p.level === 3 ? 'Type to confirm' : 'Confirm').setStyle(p.level === 3 ? ButtonStyle.Danger : ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`doomsday:no:${p.nonce}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary));
  return panel({ title, accent: p.level === 3 ? COLOR.danger : COLOR.warn, body: lines, controls: [row], ephemeral: true, dividers: true, footer: `${EM.system.eclipse} Expires in 60 seconds · Powered by ECLIPSE` });
}

const denied = (d: Pick<Deps, 'client' | 'store'>, g: Guild, uid: string, what: string) => {
  audit(d.store, d.client as any, { guildId: g.id, userId: uid, feature: 'doomsday.denied', phase: 'deny', detail: what });
  return '⛔ Only the owner or a trusted operator can change DOOMSDAY MODE.';
};

/**
 * Starts any level change for slash commands and /dashboard buttons alike.
 * Raising, lowering and recovery all need a confirmation. NORMAL → ALERT does not, because ALERT changes no settings.
 */
export async function askLevel(d: Pick<Deps, 'client' | 'store'>, g: Guild, m: GuildMember, lvl: Level, reason: string): Promise<Reply> {
  if (!canOperate(d.store, g, m)) return denied(d, g, m.id, `change to ${levelName(lvl)}`);
  const st = stateOf(d.store, g.id), now = Date.now(), cur = st.level as Level;
  const pend = (kind: Pending['kind']): Pending => ({ nonce: randomUUID().slice(0, 8), kind, level: lvl, reason: reason.slice(0, 200) || 'No reason given', by: m.id, exp: now + CONFIRM_MS });
  if (lvl === 0) {
    if (cur === 0 && !Object.keys(st.applied).length && !st.locked) return '✅ Already normal. Nothing to recover.';
    const plan = planRestore(currentFlat(d.store, g.id), st.applied), p = pend('deactivate');
    st.pending = p; save(d.store, g.id, st);
    return confirmCard(p, `End ${levelName(cur)}?`, [
      `**Will restore**\n${plan.restore.length ? plan.restore.map((k) => `> ${labelOf(k)} → ${fmt(st.applied[k].before)}`).join('\n') : '> Nothing'}${st.locked ? '\n> Channels unlocked' : ''}`,
      ...(plan.kept.length ? [`**Kept (an admin changed these since)**\n${plan.kept.map((k) => `> ${labelOf(k)}`).join('\n')}`] : []),
      '-# Only settings DOOMSDAY changed are restored.']);
  }
  if (lvl === cur && st.source === 'manual') return `✅ Already at **${levelName(lvl)}**.`;
  if (lvl === 1 && cur === 0) {
    const r = await transition(d, g, 1, 'manual', reason || 'Set to ALERT by an operator', m.id);
    return r.ok ? '✅ ALERT set. Monitoring is raised; no settings were changed.' : `⚠️ ${r.error}`;
  }
  const p = pend('activate'); st.pending = p; save(d.store, g.id, st);
  const what = lvl === 3 ? 'Locks text channels, pauses invites, and turns on the strongest Anti-Nuke, Anti-Raid and AutoMod settings. Type **DOOMSDAY** to confirm.'
    : lvl === 2 ? 'Tightens Anti-Nuke limits, turns on Anti-Raid and the main AutoMod rules. Nothing is deleted.'
    : 'Lowers to ALERT: restores the settings DEFCON or DOOMSDAY changed. Monitoring stays raised.';
  return confirmCard(p, `${lvl > cur ? 'Activate' : 'Lower to'} ${levelName(lvl)}?`, [`**Level** · ${levelName(cur)} → ${levelName(lvl)}`, `**Reason** · ${p.reason}`, what]);
}

// ── web control center ──────────────────────────────────────────────────────
// The dashboard uses the same state, permission check, confirmation window and transition() as /doomsday. Nothing here is a second implementation of the rules.
const word = (v: unknown) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v));
export function webView(store: Deps['store'], g: Guild, m: GuildMember, now = Date.now()) {
  const st = stateOf(store, g.id), sc = score(st.events, now), keys = Object.keys(st.applied), cur = currentFlat(store, g.id);
  const plan = keys.length ? planRestore(cur, st.applied) : null;
  return {
    level: st.level, levelName: levelName(st.level as Level), levels: [...LEVELS], source: st.source, since: st.since || null, reason: st.reason, by: st.by, locked: st.locked,
    canOperate: canOperate(store, g, m), thresholds: thresholdsOf(store, g.id), defaults: THRESHOLD, autoMax: levelName(2),
    score: { total: sc.total, parts: sc.parts.map((p) => ({ label: SIG_LABEL(p.signal), count: p.count, points: p.points })) },
    protections: { antinuke: !!secCfg(store, g.id).on, antiraid: !!raidCfg(store, g.id).on, automodRules: Object.values(amCfg(store, g.id).rules).filter((r: any) => r.on).length },
    restrictions: keys.map((k) => ({ label: labelOf(k), before: word(st.applied[k].before), after: word(st.applied[k].after) })),
    recovery: plan ? { restore: plan.restore.map((k) => ({ label: labelOf(k), to: word(st.applied[k].before) })), kept: plan.kept.map(labelOf), unlock: st.locked } : st.locked ? { restore: [], kept: [], unlock: true } : null,
    timeline: st.log.slice(-60).reverse().map((r) => ({ ts: r.ts, kind: r.kind, detail: r.detail, by: r.by && r.by !== 'auto' ? r.by : null })),
    pendingUntil: st.pending && st.pending.by === m.id && st.pending.exp > now ? st.pending.exp : null,
  };
}

/** Step 1: returns exactly what will change plus a one-time nonce. ALERT from NORMAL changes no settings, so it applies at once like the slash command. */
export async function webStart(d: Pick<Deps, 'client' | 'store'>, g: Guild, m: GuildMember, lvl: number, reason: string) {
  if (![0, 1, 2, 3].includes(lvl)) return { ok: false as const, error: 'Unknown level.' };
  if (!canOperate(d.store, g, m)) { denied(d, g, m.id, `web change to ${levelName(lvl as Level)}`); return { ok: false as const, error: 'Only the owner or a trusted operator can change DOOMSDAY MODE.' }; }
  const st = stateOf(d.store, g.id), cur = st.level as Level, to = lvl as Level, why = reason.trim().slice(0, 200) || 'Set from the dashboard';
  if (to === 0 && cur === 0 && !Object.keys(st.applied).length && !st.locked) return { ok: false as const, error: 'Already normal. Nothing to recover.' };
  if (to === cur && st.source === 'manual') return { ok: false as const, error: `Already at ${levelName(to)}.` };
  if (to === 1 && cur === 0) { const r = await transition(d, g, 1, 'manual', why, m.id); return r.ok ? { ok: true as const, done: true as const } : { ok: false as const, error: r.error ?? 'Failed.' }; }
  const current = currentFlat(d.store, g.id);
  let changes: { label: string; from: string; to: string }[], kept: string[] = [];
  if (to === 0) { const pl = planRestore(current, st.applied); changes = pl.restore.map((k) => ({ label: labelOf(k), from: word(current[k]), to: word(st.applied[k].before) })); kept = pl.kept.map(labelOf); }
  else { const pl = planApply(current, desiredFor(to, st.base ?? current), st.applied); changes = Object.keys(pl.set).map((k) => ({ label: labelOf(k), from: word(current[k]), to: word(pl.set[k]) })); kept = pl.kept.map(labelOf); }
  const p: Pending = { nonce: randomUUID().slice(0, 8), kind: to === 0 ? 'deactivate' : 'activate', level: to, reason: why, by: m.id, exp: Date.now() + CONFIRM_MS };
  st.pending = p; save(d.store, g.id, st);
  return { ok: true as const, done: false as const, nonce: p.nonce, expires: p.exp, from: levelName(cur), to: levelName(to), typed: to === 3, locksChannels: to === 3 && !st.locked, unlocksChannels: to < 3 && st.locked, changes, kept };
}

/** Step 2: applies the pending change. Re-checks permission, operator identity, expiry and (for DOOMSDAY) the typed word. */
export async function webConfirm(d: Pick<Deps, 'client' | 'store'>, g: Guild, m: GuildMember, nonce: string, typed: string) {
  if (!canOperate(d.store, g, m)) { denied(d, g, m.id, 'web confirm'); return { ok: false as const, error: 'Only the owner or a trusted operator can change DOOMSDAY MODE.' }; }
  const st = stateOf(d.store, g.id), p = st.pending;
  if (!p || p.nonce !== nonce) return { ok: false as const, error: 'This confirmation is no longer valid. Start again.' };
  if (Date.now() > p.exp) { st.pending = undefined; save(d.store, g.id, st); return { ok: false as const, error: 'This confirmation expired. Start again.' }; }
  if (p.by !== m.id) return { ok: false as const, error: 'Only the operator who asked can confirm this.' };
  if (p.level === 3 && typed.trim().toUpperCase() !== 'DOOMSDAY') return { ok: false as const, error: 'Type DOOMSDAY exactly to confirm.' };
  st.pending = undefined; save(d.store, g.id, st);
  const r = p.kind === 'deactivate' ? await transition(d, g, 0, 'manual', 'Recovered by an operator (dashboard)', m.id) : await transition(d, g, p.level, 'manual', p.reason, m.id);
  return { ok: r.ok, error: r.error, changed: r.changed.length, kept: r.kept.length };
}

/** Saves this server's thresholds. Owner or trusted operator only, validated, recorded in the Doomsday timeline and audit log. */
export function webSaveThresholds(d: Pick<Deps, 'client' | 'store'>, g: Guild, m: GuildMember, body: any) {
  if (!canOperate(d.store, g, m)) { denied(d, g, m.id, 'web thresholds'); return { ok: false as const, error: 'Only the owner or a trusted operator can change thresholds.' }; }
  const t = { alert: Number(body?.alert), defcon: Number(body?.defcon), doomsday: Number(body?.doomsday) }, bad = badThresholds(t);
  if (bad) return { ok: false as const, error: bad };
  d.store.set('cfg:doomsday', g.id, t);
  const st = stateOf(d.store, g.id); st.log.push({ ts: Date.now(), kind: 'config', detail: `thresholds ALERT ${t.alert} · DEFCON ${t.defcon} · DOOMSDAY ${t.doomsday}`, by: m.id }); if (st.log.length > LOG_MAX) st.log.splice(0, st.log.length - LOG_MAX); save(d.store, g.id, st);
  audit(d.store, d.client as any, { guildId: g.id, userId: m.id, feature: 'doomsday.thresholds', phase: 'ok', detail: `${t.alert}/${t.defcon}/${t.doomsday} (dashboard)` });
  return { ok: true as const };
}

/** Plain-text report of the current state and the whole recorded timeline. Contains no tokens or credentials. */
export function webReport(store: Deps['store'], g: Guild, m: GuildMember, now = Date.now()) {
  if (!canOperate(store, g, m)) return { ok: false as const, error: 'Only the owner or a trusted operator can export the report.' };
  const v = webView(store, g, m, now), th = thresholdsOf(store, g.id), st = stateOf(store, g.id);
  const L = [`DOOMSDAY RECOVERY REPORT`, `Server: ${g.name} (${g.id})`, `Generated: ${new Date(now).toISOString()}`, '',
    `Level: ${v.levelName}${v.since ? ` since ${new Date(v.since).toISOString()}` : ''} (${v.source}${v.by && v.source === 'manual' ? `, by ${v.by}` : ''})`, `Channels locked by Doomsday: ${v.locked ? 'yes' : 'no'}`,
    `Thresholds: ALERT ${th.alert} · DEFCON ${th.defcon} · DOOMSDAY ${th.doomsday}`, '', `ACTIVE RESTRICTIONS (${v.restrictions.length})`, ...v.restrictions.map((r) => `- ${r.label}: ${r.before} -> ${r.after}`), '',
    'RECOVERY PLAN', ...(v.recovery ? [`Would restore ${v.recovery.restore.length} setting(s)${v.recovery.unlock ? ' and unlock channels' : ''}`, ...v.recovery.restore.map((r) => `- ${r.label} -> ${r.to}`), ...(v.recovery.kept.length ? [`Kept (changed by an admin since): ${v.recovery.kept.join(', ')}`] : [])] : ['Nothing to recover.']), '',
    `TIMELINE (${st.log.length} recorded)`, ...st.log.map((r) => `${new Date(r.ts).toISOString()}  ${r.kind}  ${r.detail}${r.by && r.by !== 'auto' ? `  [${r.by}]` : ''}`)];
  return { ok: true as const, filename: `doomsday-report-${g.id}.txt`, text: L.join('\n') };
}

export const H: Record<string, Handler> = {
  async 'doomsday.status'(c) { return statusCard(stateOf(c.store, c.guild.id)); },
  async 'doomsday.activate'(c) {
    const lvl = levelOf(String(c.a.level ?? '')); if (lvl === undefined || lvl < 2) return '⚠️ Choose DEFCON or DOOMSDAY. ALERT is set automatically or with /doomsday level.';
    return askLevel(c, c.guild, c.actor, lvl, String(c.a.reason ?? '').trim());
  },
  async 'doomsday.deactivate'(c) { return askLevel(c, c.guild, c.actor, 0, 'Recovery'); },
  async 'doomsday.level'(c) {
    const lvl = levelOf(String(c.a.level ?? '')); if (lvl === undefined) return '⚠️ Level must be NORMAL, ALERT, DEFCON or DOOMSDAY.';
    return askLevel(c, c.guild, c.actor, lvl, String(c.a.reason ?? '').trim() || 'Level changed by an operator');
  },
  async 'doomsday.history'(c) {
    const st = stateOf(c.store, c.guild.id), lines = st.log.slice(-15).reverse().map((r) => `> <t:${Math.floor(r.ts / 1000)}:f> **${r.kind}** · ${r.detail}${r.by && r.by !== 'auto' ? ` · <@${r.by}>` : ''}`);
    return panel({ title: `${EM.information.logs} DOOMSDAY history`, badge: `${st.log.length} event(s) recorded`, accent: COLOR.brand, body: [lines.join('\n') || '> No events yet.'], ephemeral: true, footer: `${EM.system.eclipse} Powered by ECLIPSE` });
  },
  async 'doomsday.settings'(c) {
    const THRESHOLD = thresholdsOf(c.store, c.guild.id);
    return panel({ title: `${EM.information.settings} DOOMSDAY settings`, accent: COLOR.brand, ephemeral: true, dividers: true,
      body: [`**Thresholds** · ALERT ${THRESHOLD.alert} · DEFCON ${THRESHOLD.defcon} · DOOMSDAY ${THRESHOLD.doomsday}`, '**Automatic limit** · DEFCON. DOOMSDAY always needs an operator.', '**Signals** · a single event never escalates; bursts do. Duplicates within 10 seconds count once.', '**Quiet period** · 5 minutes before an automatic level steps down.', '**Operators** · the owner, plus users and roles in the Anti-Nuke trusted list.', '-# Change thresholds in the dashboard: Protection → Doomsday Control Center.'],
      footer: `${EM.system.eclipse} Powered by ECLIPSE` });
  },
};

export const component: Module['component'] = async (i, d) => {
  const [, action, arg] = String(i.customId).split(':');
  if (!i.guild) return;
  const mem = i.member as GuildMember;
  if (!mem || !canOperate(d.store, i.guild, mem)) return void i.reply(eph(denied(d, i.guild, i.user.id, `button ${action}`)));
  if (action === 'ask') { // a /dashboard button: same checks and confirmations as /doomsday
    const lvl = Number(arg); if (![0, 1, 2, 3].includes(lvl)) return;
    const r = await askLevel(d, i.guild, mem, lvl as Level, `From /dashboard by ${i.user.username}`);
    return void i.reply(typeof r === 'string' ? eph(r) : (r as any));
  }
  const st = stateOf(d.store, i.guildId), p = st.pending;
  if (!p || p.nonce !== arg) return void i.reply(eph('This confirmation is no longer valid. Start again.'));
  if (Date.now() > p.exp) { st.pending = undefined; save(d.store, i.guildId, st); return void i.reply(eph('This confirmation expired. Start again.')); }
  if (p.by !== i.user.id) return void i.reply(eph('Only the operator who asked can confirm this.'));
  if (action === 'typed') {
    return void i.showModal(new ModalBuilder().setCustomId(`doomsday:typedm:${arg}`).setTitle('Confirm DOOMSDAY').addLabelComponents(
      new LabelBuilder().setLabel('Type DOOMSDAY to confirm').setTextInputComponent(new TextInputBuilder().setCustomId('word').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(12)),
      new LabelBuilder().setLabel('Reason (optional)').setTextInputComponent(new TextInputBuilder().setCustomId('why').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200))));
  }
  if (action === 'no') { st.pending = undefined; save(d.store, i.guildId, st); return void i.update(panel({ title: 'Cancelled', accent: COLOR.neutral, body: ['Nothing was changed.'], ephemeral: true, footer: `${EM.system.eclipse} Powered by ECLIPSE` }) as any); }
  if (action === 'go' && p.level === 3) return void i.reply(eph('Type DOOMSDAY in the confirmation box first.'));
  if (action !== 'go' && action !== 'typedm') return;
  let reason = p.reason;
  if (action === 'typedm') {
    if (String(i.fields.getTextInputValue('word')).trim().toUpperCase() !== 'DOOMSDAY') return void i.reply(eph('That did not match. Nothing was changed.'));
    const why = (() => { try { return String(i.fields.getTextInputValue('why') ?? '').trim(); } catch { return ''; } })(); if (why) reason = why.slice(0, 200);
  }
  await i.deferUpdate().catch(() => {});
  st.pending = undefined; save(d.store, i.guildId, st);
  const r = p.kind === 'deactivate' ? await transition(d, i.guild, 0, 'manual', 'Recovered by an operator', i.user.id) : await transition(d, i.guild, p.level, 'manual', reason, i.user.id);
  const now = stateOf(d.store, i.guildId);
  const lines = [r.ok ? `${EM.system.check} Done. Now **${levelName(now.level as Level)}**.` : `${EM.system.warning} Finished with a problem. Check /doomsday history.`, r.changed.length ? `Changed ${r.changed.length} setting(s).` : '', r.kept.length ? `Kept ${r.kept.length} setting(s) an admin changed since.` : '', r.error ?? '', '-# Press Refresh on /dashboard to see the new state.'].filter(Boolean);
  await i.editReply(panel({ title: 'DOOMSDAY', accent: r.ok ? COLOR.success : COLOR.warn, body: lines, ephemeral: true, footer: `${EM.system.eclipse} Powered by ECLIPSE` }) as any).catch(() => {});
};

export const jobs: Module['jobs'] = {};
