// DOOMSDAY MODE: the Discord side. It reads Discord events, scores threats (engine.ts), and applies changes through the existing
// Anti-Nuke, Anti-Raid, AutoMod and lockdown modules. Nothing here deletes channels, roles, messages or members.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, type Guild, type GuildMember } from 'discord.js';
import { randomUUID } from 'node:crypto';
import { audit, resolveLogChannelId } from '../../core/audit.ts';
import { isDangerous } from '../../core/hierarchy.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { panel } from '../../ui/componentsV2.ts';
import { COLOR } from '../../ui/theme.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { cfgOf as amCfg } from '../automod.ts';
import { gcfg, setGcfg, eph } from '../util.ts';
import { cfgOf as secCfg, saveSec, type SecCfg } from '../security/engine.ts';
import { raidCfg, saveRaid, type RaidCfg } from '../security/raid.ts';
import { lockdown, recover } from '../security/lockdown.ts';
import { AUTOMOD_RULES, DUP_MS, THRESHOLD, decide, desiredFor, levelFor, levelName, levelOf, planApply, planRestore, policyPaths, recordSignal, score, type Applied, type Flat, type Level, type Signal, type SignalEvent } from './engine.ts';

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
const LOG_MAX = 200, CONFIRM_MS = 60_000;

// ── settings as flat paths ───────────────────────────────────────────────────
function currentFlat(store: Deps['store'], gid: string): Flat {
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
  if (Object.keys(p.set).length) rec('applied', Object.keys(p.set).join(', '));
  if (p.kept.length) rec('kept', `administrator changes kept: ${p.kept.join(', ')}`);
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
  if (s.total >= THRESHOLD.alert) st.quietSince = null; else if (st.quietSince === null) st.quietSince = now;
  const dec = decide(st.level as Level, st.source, s.total, st.quietSince, now);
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

// ── commands and confirmations ──────────────────────────────────────────────
const levelOptions = ['NORMAL', 'ALERT', 'DEFCON', 'DOOMSDAY'];
function statusCard(st: DState, g: Guild, prefix = '') {
  const s = score(st.events, Date.now()), signals = s.parts.length ? s.parts.map((p) => `> ${SIG_LABEL(p.signal)} · ${p.count}`).join('\n') : '> No threat signals in the last 2 minutes.';
  const recent = st.log.slice(-5).reverse().map((r) => `> <t:${Math.floor(r.ts / 1000)}:R> ${r.kind}: ${r.detail}`).join('\n') || '> No activity yet.';
  const restrictions = Object.keys(st.applied).length ? Object.keys(st.applied).map((k) => `> ${k}`).join('\n') : '> None. Server settings are normal.';
  return panel({ title: `${EM.security.shield} DOOMSDAY MODE`, badge: `**${levelName(st.level as Level)}** · threat ${s.total}/100 · ${st.locked ? 'channels locked' : 'channels open'}`, accent: st.level === 3 ? COLOR.danger : st.level === 2 ? COLOR.warn : COLOR.brand,
    body: [`**Current level**\n${levelName(st.level as Level)} since <t:${Math.floor(st.since / 1000) || Math.floor(Date.now() / 1000)}:f>${st.reason ? `\n> ${st.reason}` : ''}`, `**Threat signals**\n${signals}`, `**Active restrictions**\n${restrictions}`, `**Recent events**\n${recent}`,
      `${prefix}`.trim() ? prefix : `-# Automatic escalation stops at DEFCON. DOOMSDAY needs an operator to confirm.`], ephemeral: true, dividers: true,
    footer: `${EM.system.eclipse} Powered by ECLIPSE · Security engine: ${st.level === 0 ? 'watching' : 'active'}` });
}
const SIG_LABEL = (s: Signal) => ({ role_perm: 'Dangerous role permission changes', channel_change: 'Channel change burst', join_burst: 'Join burst', webhook: 'Webhook created or changed', mod_burst: 'Moderation burst', config_burst: 'Rapid setting changes', failed_admin: 'Repeated denied admin actions', important_setting: 'Important setting weakened' } as Record<Signal, string>)[s];

/** Asks for confirmation. DOOMSDAY needs the word typed in a modal, so an accidental click can't activate it. */
function confirmCard(p: Pending, title: string, lines: string[]) {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`doomsday:${p.level === 3 ? 'typed' : 'go'}:${p.nonce}`).setLabel(p.level === 3 ? 'Type to confirm' : 'Confirm').setEmoji(EM.system.check).setStyle(p.level === 3 ? ButtonStyle.Danger : ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`doomsday:no:${p.nonce}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary));
  return panel({ title, accent: p.level === 3 ? COLOR.danger : COLOR.warn, body: lines, controls: [row], ephemeral: true, dividers: true, footer: `${EM.system.eclipse} Expires in 60 seconds · Powered by ECLIPSE` });
}

export const H: Record<string, Handler> = {
  async 'doomsday.status'(c) {
    const st = stateOf(c.store, c.guild.id); return statusCard(st, c.guild);
  },
  async 'doomsday.activate'(c) {
    if (!canOperate(c.store, c.guild, c.actor)) { audit(c.store, c.client as any, { guildId: c.guild.id, userId: c.actor.id, feature: 'doomsday.denied', phase: 'deny', detail: 'activate' }); return '⛔ Only the owner or a trusted operator can activate DOOMSDAY MODE.'; }
    const lvl = levelOf(String(c.a.level ?? '')); if (lvl === undefined || lvl < 2) return '⚠️ Choose DEFCON or DOOMSDAY. ALERT is set automatically.';
    const st = stateOf(c.store, c.guild.id); if (st.level === lvl && st.source === 'manual') return `✅ Already at **${levelName(lvl)}**.`;
    const reason = String(c.a.reason ?? '').trim().slice(0, 200) || 'No reason given';
    const p: Pending = { nonce: randomUUID().slice(0, 8), kind: 'activate', level: lvl, reason, by: c.actor.id, exp: Date.now() + CONFIRM_MS };
    st.pending = p; save(c.store, c.guild.id, st);
    return { ...confirmCard(p, `${EM.security.warning} Activate ${levelName(lvl)}?`, [`**Level** · ${levelName(lvl)}`, `**Reason** · ${reason}`, lvl === 3 ? `Restricts channels, invites and new joins. Type **DOOMSDAY** to confirm.` : 'Tightens Anti-Nuke, Anti-Raid and AutoMod. Nothing is deleted.']), flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 } as any;
  },
  async 'doomsday.deactivate'(c) {
    if (!canOperate(c.store, c.guild, c.actor)) return '⛔ Only the owner or a trusted operator can end DOOMSDAY MODE.';
    const st = stateOf(c.store, c.guild.id); if (st.level === 0 && !Object.keys(st.applied).length) return '✅ Already normal.';
    const plan = planRestore(currentFlat(c.store, c.guild.id), st.applied);
    const p: Pending = { nonce: randomUUID().slice(0, 8), kind: 'deactivate', level: 0, reason: 'Recovery', by: c.actor.id, exp: Date.now() + CONFIRM_MS };
    st.pending = p; save(c.store, c.guild.id, st);
    return { ...confirmCard(p, `${EM.system.check} End ${levelName(st.level as Level)}?`, [`**Will restore** · ${plan.restore.length ? plan.restore.map((k) => `\`${k}\``).join(', ') : 'nothing'}`, plan.kept.length ? `**Kept (changed by an admin since)** · ${plan.kept.map((k) => `\`${k}\``).join(', ')}` : '', 'Only settings DOOMSDAY changed are restored.'].filter(Boolean)), flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 } as any;
  },
  async 'doomsday.level'(c) {
    const lvl = levelOf(String(c.a.level ?? '')); if (lvl === undefined) return '⚠️ Level must be NORMAL, ALERT, DEFCON or DOOMSDAY.';
    if (!canOperate(c.store, c.guild, c.actor)) return '⛔ Only the owner or a trusted operator can change the level.';
    if (lvl === 0) return H['doomsday.deactivate'](c);
    if (lvl === 1) { await transition(c, c.guild, 1, 'manual', 'Set to ALERT by an operator', c.actor.id); return `✅ ALERT set. Monitoring is increased.`; }
    return H['doomsday.activate']({ ...c, a: { level: levelNameOf(lvl), reason: c.a.reason ?? 'Level changed by an operator' } } as any);
  },
  async 'doomsday.history'(c) {
    const st = stateOf(c.store, c.guild.id), rows = st.log.slice(-15).reverse().map((r) => `> <t:${Math.floor(r.ts / 1000)}:f> **${r.kind}** · ${r.detail}${r.by && r.by !== 'auto' ? ` · <@${r.by}>` : ''}`);
    return panel({ title: `${EM.information.logs} DOOMSDAY history`, badge: `${st.log.length} event(s) recorded`, accent: COLOR.brand, body: [rows.join('\n') || '> No events yet.'], ephemeral: true, footer: `${EM.system.eclipse} Powered by ECLIPSE` });
  },
  async 'doomsday.settings'(c) {
    return panel({ title: `${EM.information.settings} DOOMSDAY settings`, accent: COLOR.brand, ephemeral: true, dividers: true,
      body: [`**Thresholds** · ALERT ${THRESHOLD.alert} · DEFCON ${THRESHOLD.defcon} · DOOMSDAY ${THRESHOLD.doomsday}`, '**Automatic limit** · DEFCON. DOOMSDAY always needs an operator.', '**Signals** · a single event never escalates; bursts do. Duplicates within 10 seconds count once.', '**Quiet period** · 5 minutes before an automatic level steps down.', '**Operators** · the owner, plus users and roles in the Anti-Nuke trusted list.', '-# Thresholds are fixed in code for now. Editing them from the dashboard is not built yet.'],
      footer: `${EM.system.eclipse} Powered by ECLIPSE` });
  },
};
function levelNameOf(l: Level) { return levelName(l); }

export const component: Module['component'] = async (i, d) => {
  const [, action, nonce] = String(i.customId).split(':');
  if (!i.guild) return;
  const st = stateOf(d.store, i.guildId), p = st.pending, mem = i.member as GuildMember;
  if (!mem || !canOperate(d.store, i.guild, mem)) { audit(d.store, d.client, { guildId: i.guildId, userId: i.user.id, feature: 'doomsday.denied', phase: 'deny', detail: `component ${action}` }); return void i.reply(eph('⛔ Only the owner or a trusted operator can use DOOMSDAY controls.')); }
  if (action === 'typed' && p && p.nonce === nonce) {
    if (p.by !== i.user.id) return void i.reply(eph('Only the operator who asked can confirm this.'));
    return void i.showModal(new ModalBuilder().setCustomId(`doomsday:typedm:${nonce}`).setTitle('Confirm DOOMSDAY').addLabelComponents(
      new LabelBuilder().setLabel('Type DOOMSDAY to confirm').setTextInputComponent(new TextInputBuilder().setCustomId('word').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(12))));
  }
  if (!p || p.nonce !== nonce) return void i.reply(eph('This confirmation is no longer valid. Run the command again.'));
  if (Date.now() > p.exp) { st.pending = undefined; save(d.store, i.guildId, st); return void i.reply(eph('This confirmation expired. Run the command again.')); }
  if (p.by !== i.user.id) return void i.reply(eph('Only the operator who asked can confirm this.'));
  if (action === 'no') { st.pending = undefined; save(d.store, i.guildId, st); return void i.update(panel({ title: 'Cancelled', accent: COLOR.neutral, body: ['Nothing was changed.'], ephemeral: true, footer: `${EM.system.eclipse} Powered by ECLIPSE` }) as any); }
  if (action === 'go' && p.level === 3) return void i.reply(eph('Type DOOMSDAY in the confirmation box first.'));
  if (action === 'go' || (action === 'typedm' && p.level === 3)) {
    if (action === 'typedm' && String(i.fields.getTextInputValue('word')).trim().toUpperCase() !== 'DOOMSDAY') return void i.reply(eph('That did not match. Nothing was changed.'));
    await i.deferUpdate().catch(() => {});
    st.pending = undefined; save(d.store, i.guildId, st);
    const r = p.kind === 'deactivate' ? await transition(d, i.guild, 0, 'manual', 'Recovered by an operator', i.user.id) : await transition(d, i.guild, p.level, 'manual', p.reason, i.user.id);
    const lines = [r.ok ? `${EM.system.check} Done. Now **${levelName(stateOf(d.store, i.guildId).level as Level)}**.` : `${EM.system.warning} Finished with a problem. Check the history.`, r.changed.length ? `Changed: ${r.changed.length} setting(s).` : '', r.kept.length ? `Kept (changed by an admin since): ${r.kept.length}.` : '', r.error ? r.error : ''].filter(Boolean);
    await i.editReply(panel({ title: 'DOOMSDAY', accent: r.ok ? COLOR.success : COLOR.warn, body: lines, ephemeral: true, footer: `${EM.system.eclipse} Powered by ECLIPSE` }) as any).catch(() => {});
    return;
  }
};

export const jobs: Module['jobs'] = {};
