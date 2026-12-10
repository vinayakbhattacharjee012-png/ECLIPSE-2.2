import { BADGE, inlineFields, sig, successEmbed, warnEmbed, brandFooter } from '../../ui/theme.ts';
import { EmbedBuilder, ActionRowBuilder, AuditLogEvent as A, ButtonBuilder, ButtonStyle, ChannelType, LabelBuilder, ModalBuilder, PermissionFlagsBits as P, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, type Guild, type GuildMember } from 'discord.js';
import { audit, resolveLogChannelId } from '../../core/audit.ts';
import { done, gate, refuse } from '../../core/guard.ts';
import { DANGEROUS_PERMS, isDangerous } from '../../core/hierarchy.ts';
import type { Deps, Handler, Lite, Module } from '../../core/types.ts';
import { edit, panel, rows } from '../../ui/componentsV2.ts';
import { diff, summarize } from '../backups/snapshot.ts';
import { listSnaps, restoreMissing, takeSnapshot, cfgOf as backupCfg } from '../backups/index.ts';
import { staffTier, type Tier } from '../staff/tiers.ts';
import { target } from '../util.ts';
import { isTab, render, type Tab } from './dashboard.ts';
import { applyToggle, isToggleKey } from './controlcenter.ts';
import { confirmUI } from '../../core/dispatch.ts';
import { GUARDS, PROFILES, applyProfile, cfgOf, freshSec, type ProfileId, isWhitelisted, saveSec, slide, tripped, type Punish } from './engine.ts';
import { lockdown, recover } from './lockdown.ts';
import { raidCfg, saveRaid, scoreJoin, surge, type RaidAction } from './raid.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { mapGuardToCategory, processAdminEvent5 } from '../security5/antinuke5.ts';

export { slide };
const PUNISH: Punish[] = ['ban', 'kick', 'strip', 'quarantine'], RAID_ACTIONS: RaidAction[] = ['flag', 'quarantine', 'kick'];
const logChannel = (d: Pick<Deps, 'store'>, g: Guild): any => { const id = resolveLogChannelId(d.store, g.id, 'security'); return id && g.channels.cache.get(id); };

/** Record an incident and post a V2 alert (with Panic / Recover buttons) to the log channel when one is configured. */
export async function incident(d: Lite, g: Guild, guard: string, by: string, note: string, opts: { title?: string; label?: string } = {}) {
  const c = cfgOf(d.store, g.id); c.incidents.push({ ts: Date.now(), guard, by, note }); if (c.incidents.length > 100) c.incidents.shift(); saveSec(d.store, g.id, c);
  audit(d.store, d.client, { guildId: g.id, userId: by, feature: `incident.${guard}`, phase: 'ok', detail: note.slice(0, 300) });
  const ch = logChannel(d, g); if (!ch?.isSendable()) return;
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId('security:panic:alert').setLabel('Panic Lockdown').setStyle(ButtonStyle.Danger), new ButtonBuilder().setCustomId('security:recover:alert').setLabel('Recover / Unlock').setStyle(ButtonStyle.Success));
  await ch.send(panel({ title: opts.title ?? `${EM.security.warning} Security incident`, badge: opts.label ?? GUARDS[guard]?.label ?? guard, accent: 0xef4444, icon: 'shield', body: [rows([['Actor', `<@${by}>`], ['Detail', note.slice(0, 500)], ['When', `<t:${Math.floor(Date.now() / 1000)}:R>`]])], controls: [row] })).catch(() => {});
}

/** Quarantine = remember + strip every removable role, then add the quarantine role. Reversible via release(). */
export async function quarantine(d: Lite, g: Guild, m: GuildMember, why: string): Promise<string | null> {
  const c = cfgOf(d.store, g.id), me = g.members.me!; if (!c.quarantine || !g.roles.cache.has(c.quarantine)) return 'No quarantine role configured (`/antinuke role`).';
  if (m.id === g.ownerId || me.roles.highest.position <= m.roles.highest.position) return 'Target is above my role hierarchy.';
  const take = m.roles.cache.filter((r) => !r.managed && r.id !== g.id && r.position < me.roles.highest.position);
  d.store.set('quar', `${g.id}:${m.id}`, { roles: [...take.keys()], ts: Date.now(), why: why.slice(0, 200) });
  await m.roles.remove(take, why).catch(() => {}); await m.roles.add(c.quarantine, why).catch(() => {}); return null;
}
export async function release(d: Lite, g: Guild, m: GuildMember): Promise<string> {
  const c = cfgOf(d.store, g.id), rec = d.store.get<{ roles: string[] }>('quar', `${g.id}:${m.id}`), me = g.members.me!;
  const back = (rec?.roles ?? []).map((id) => g.roles.cache.get(id)).filter((r) => r && !isDangerous(r) && r.position < me.roles.highest.position);
  if (c.quarantine) await m.roles.remove(c.quarantine, 'quarantine release').catch(() => {}); await m.roles.add(back as any, 'quarantine release').catch(() => {}); d.store.del('quar', `${g.id}:${m.id}`);
  const skipped = (rec?.roles.length ?? 0) - back.length; return `Restored ${back.length} role(s)${skipped ? `; ${skipped} dangerous/unavailable role(s) were NOT restored — grant manually if intended` : ''}.`;
}

async function contain(d: Lite, g: Guild, m: GuildMember, guard: string, detail = 'threshold exceeded') {
  const c = cfgOf(d.store, g.id), me = g.members.me!, why = `anti-nuke: ${guard}`;
  if (m.id === g.ownerId || me.roles.highest.position <= m.roles.highest.position) return incident(d, g, guard, m.id, `${detail}; CANNOT contain (owner or above bot role)`);
  let note = '';
  if (c.punish === 'ban' && me.permissions.has(P.BanMembers)) { await m.ban({ reason: why }).catch(() => {}); note = 'banned'; }
  else if (c.punish === 'kick' && me.permissions.has(P.KickMembers)) { await m.kick(why).catch(() => {}); note = 'kicked'; }
  else {
    const strip = m.roles.cache.filter((r) => !r.managed && r.id !== g.id && (r.permissions.bitfield & DANGEROUS_PERMS) !== 0n && r.position < me.roles.highest.position);
    if (c.punish === 'quarantine') { const e = await quarantine(d, g, m, why); note = e ? `quarantine failed (${e}); stripped ${strip.size} dangerous role(s)` : 'quarantined'; if (e) await m.roles.remove(strip, why).catch(() => {}); }
    else { await m.roles.remove(strip, why).catch(() => {}); note = `stripped ${strip.size} dangerous role(s)`; }
  }
  if (c.autoRestore) { const latest = listSnaps(d.store, g.id)[0]; if (latest) { const r = await restoreMissing(g, latest.snap).catch(() => null); note += r ? `; auto-restored ${r.roles} roles/${r.channels} channels from #${latest.id}` : '; auto-restore failed'; } else note += '; auto-restore skipped (no snapshot)'; }
  await incident(d, g, guard, m.id, `${detail}; ${note}`);
}

const joins = new Map<string, number[]>();
export function resetSecurityMemory(): number { const n = joins.size; joins.clear(); return n; }
/** Anti-nuke hit windows live in the store, so a restart mid-attack keeps its count. Only timestamps are stored: undo functions cannot be persisted. */
export function countHit(s: Deps['store'], k: string, now: number, windowMs: number): number { const arr = s.get<number[]>('secwin', k) ?? []; const n = slide(arr, now, windowMs); s.set('secwin', k, arr); return n; }
export function clearHits(s: Deps['store'], k: string) { s.set('secwin', k, []); }
/** rollback: always undone at once (permission grants). recover: undone at once when Recovery is on (deletes).
 * undo: undone when the guard trips and Recovery is on (bans). onTrip: runs when the guard trips. once: count one audit entry only once. */
interface Extra { rollback?: () => Promise<unknown>; recover?: () => Promise<unknown>; undo?: () => Promise<unknown>; onTrip?: () => Promise<unknown>; channel?: any; once?: boolean }
const undos = new Map<string, { t: number; f: () => Promise<unknown> }[]>(), seen = new Map<string, string>();

/** Everything needed to recreate a deleted channel the way it was. Pure, so it is unit-tested. */
export const channelClone = (x: any) => ({
  name: x.name, type: x.type, parent: x.parentId ?? undefined, topic: x.topic || undefined, nsfw: !!x.nsfw, rateLimitPerUser: x.rateLimitPerUser || undefined,
  bitrate: x.bitrate || undefined, userLimit: x.userLimit || undefined, position: x.rawPosition, reason: 'anti-nuke recovery',
  permissionOverwrites: [...(x.permissionOverwrites?.cache.values() ?? [])].map((o: any) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield })),
});
// shortcut: members who had a deleted role are not given it back (the member cache is too sparse to know who), restore by hand or from /backup.
export const roleClone = (r: any) => ({ name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions.bitfield, position: r.rawPosition ?? r.position, reason: 'anti-nuke recovery' });

export async function watch(d: Deps, g: Guild, key: string, x: Extra = {}) {
  const c = cfgOf(d.store, g.id); if (!c.on || !g.members.me?.permissions.has(P.ViewAuditLog)) return;
  let e = (await g.fetchAuditLogs({ type: GUARDS[key].audit as any, limit: 1 }).catch(() => null))?.entries.first();
  if (!e || Date.now() - e.createdTimestamp > 5000) {
    // Brief retry to handle Discord audit-log propagation delay without blocking the event loop
    await new Promise((r) => setTimeout(r, 450));
    e = (await g.fetchAuditLogs({ type: GUARDS[key].audit as any, limit: 1 }).catch(() => null))?.entries.first();
  }
  if (!e || Date.now() - e.createdTimestamp > 8000) {
    // Record honest unattributed administrative activity (never fabricates an actor)
    processAdminEvent5(d.store, {
      guildId: g.id,
      category: mapGuardToCategory(key),
      eventType: key,
      actorId: null,
      attribution: 'unavailable',
      detail: `${GUARDS[key]?.label ?? key} observed without matching recent audit-log entry.`,
    });
    return;
  }
  if (e.executorId === d.client.user!.id) return;
  if (x.once) { const sk = `${g.id}:${key}`; if (seen.get(sk) === e.id) return; seen.set(sk, e.id); }
  const m = e.executorId ? await g.members.fetch(e.executorId).catch(() => null) : null;
  processAdminEvent5(d.store, {
    guildId: g.id,
    category: mapGuardToCategory(key),
    eventType: key,
    actorId: e.executorId ?? null,
    actorName: m?.user.username ?? e.executor?.username ?? null,
    actorRoleIds: m ? [...m.roles.cache.keys()] : [],
    isGuildOwner: Boolean(e.executorId && e.executorId === g.ownerId),
    isBotActor: Boolean(m?.user.bot || e.executor?.bot),
    targetId: (e.target as any)?.id ?? null,
    targetName: (e.target as any)?.name ?? (e.target as any)?.username ?? null,
    auditLogId: e.id,
    attribution: e.executorId ? 'verified' : 'uncertain',
    detail: `${GUARDS[key]?.label ?? key}${e.reason ? `: ${e.reason}` : ''}`,
  });
  if (!m) return;
  await strike(d, g, m, key, x);
}

/** A non-whitelisted member did something risky: undo what can be undone, count it, and contain them when the guard trips. */
export async function strike(d: Deps, g: Guild, m: GuildMember, key: string, x: Extra = {}) {
  const c = cfgOf(d.store, g.id), tier = staffTier(d.store, g, m); if (!c.on || isWhitelisted(c, m.id, [...m.roles.cache.keys()]) || tier <= 1) return;
  if (x.rollback) await x.rollback().catch(() => {}); // automatic permission rollback happens even before the threshold
  if (x.recover && c.recovery) await x.recover().catch(() => {}); // Wick-style instant recovery of deleted channels/roles
  const k = `${g.id}:${m.id}:${key}`;
  const L = c.limits[key] ?? GUARDS[key], now = Date.now(), n = countHit(d.store, k, now, L.windowSec * 1000);
  if (x.undo) { const u = (undos.get(k) ?? []).filter((y) => y.t > now - L.windowSec * 1000); u.push({ t: now, f: x.undo }); undos.set(k, u.slice(-25)); }
  if (!tripped(key, n, tier, c)) return;
  clearHits(d.store, k);
  if (x.onTrip) await x.onTrip().catch(() => {});
  if (key === 'webhook' && x.channel?.fetchWebhooks) for (const w of (await x.channel.fetchWebhooks().catch(() => [])).values()) if (w.owner?.id === m.id) await w.delete('anti-nuke').catch(() => {});
  let extra = '';
  if (c.recovery) { const u = undos.get(k) ?? []; undos.delete(k); for (const y of u) await y.f().catch(() => {}); if (u.length) extra = `; recovery undid ${u.length} action(s)`; }
  await contain(d, g, m, key, `${n} action${n === 1 ? '' : 's'} in ${L.windowSec}s (limit ${c.beast ? '0, Beast Mode' : L.limit})${extra}`);
  if (c.autoLock && !cfgOf(d.store, g.id).lock) await lockdown(d, g, d.client.user!.id, `auto-lock after ${GUARDS[key]?.label ?? key}`).catch(() => {});
}

export const H: Record<string, Handler> = {
  async 'dashboard.dashboard'(c) { return render('overview', c, c.guild, staffTier(c.store, c.guild, c.actor)); },
  async 'antinuke.beastmode'(c) { const s = cfgOf(c.store, c.guild.id); s.beast = !!c.a.enabled; saveSec(c.store, c.guild.id, s); return s.beast ? '🦁 **Beast Mode ON.** Any single destructive action by someone who is not the owner, an Extra Owner or whitelisted is punished instantly.' : '🐾 Beast Mode off. Normal thresholds apply again.'; },
  async 'antinuke.recovery'(c) { const s = cfgOf(c.store, c.guild.id); s.recovery = !!c.a.enabled; saveSec(c.store, c.guild.id, s); return s.recovery ? '♻️ **Recovery ON.** Channels and roles deleted by non-whitelisted members are recreated instantly, and bans from a caught attacker are undone.' : '♻️ Recovery off.'; },
  async 'antinuke.autolock'(c) { const s = cfgOf(c.store, c.guild.id); s.autoLock = !!c.a.enabled; saveSec(c.store, c.guild.id, s); return s.autoLock ? '🔒 **Auto-lock ON.** When an attack is caught every text channel is locked until you run `/antinuke recover`.' : '🔓 Auto-lock off.'; },
  async 'antinuke.panel'(c) { return render('antinuke', c, c.guild, staffTier(c.store, c.guild, c.actor)); },
  async 'antiraid.panel'(c) { return render('antiraid', c, c.guild, staffTier(c.store, c.guild, c.actor)); },
  async 'antinuke.toggle'(c) { const s = cfgOf(c.store, c.guild.id); s.on = !!c.a.enabled; saveSec(c.store, c.guild.id, s); return `🛡️ Anti-Nuke ${s.on ? 'ENABLED' : 'DISABLED'}.`; },
  async 'antinuke.threshold'(c) {
    const s = cfgOf(c.store, c.guild.id), k = String(c.a.guard); if (!GUARDS[k]) return `Guards: ${Object.keys(GUARDS).join(', ')}`;
    s.limits[k] = { limit: Math.min(25, Math.max(0, Number(c.a.limit))), windowSec: Math.min(300, Math.max(1, Number(c.a.window_sec))) }; saveSec(c.store, c.guild.id, s); return `✅ ${GUARDS[k].label}: ${s.limits[k].limit} per ${s.limits[k].windowSec}s.`;
  },
  async 'antinuke.profile'(c) { const s = cfgOf(c.store, c.guild.id), e = applyProfile(s, String(c.a.name)); if (e) return `⛔ ${e}`; saveSec(c.store, c.guild.id, s); const p = PROFILES[String(c.a.name) as ProfileId]; return `✅ **${p.label}** profile applied and anti-nuke is on. ${p.blurb} Punishment stays **${s.punish}**; change it with /antinuke punish.`; },
  async 'antinuke.punish'(c) { const s = cfgOf(c.store, c.guild.id), p = String(c.a.action) as Punish; if (!PUNISH.includes(p)) return `action: ${PUNISH.join(' | ')}`; s.punish = p; saveSec(c.store, c.guild.id, s); return `✅ Punishment: **${p}**.`; },
  async 'antinuke.autorestore'(c) { const s = cfgOf(c.store, c.guild.id); s.autoRestore = !!c.a.enabled; saveSec(c.store, c.guild.id, s); return `♻️ Auto-restore from latest backup: **${s.autoRestore ? 'on' : 'off'}**.`; },
  async 'antinuke.whitelist'(c) {
    const id = c.a.user?.id ?? c.a.role?.id; if (!id) return 'Provide a user or a role.'; const s = cfgOf(c.store, c.guild.id);
    s.trusted = c.a.remove ? s.trusted.filter((x) => x !== id) : [...new Set([...s.trusted, id])].slice(0, 100); saveSec(c.store, c.guild.id, s); return `✅ ${c.a.remove ? 'Removed from' : 'Added to'} the anti-nuke whitelist.`;
  },
  async 'antinuke.incidents'(c) { const s = cfgOf(c.store, c.guild.id); return panel({ title: 'Security incidents', ephemeral: true, accent: 0xef4444, body: [s.incidents.slice(-10).reverse().map((x) => `> <t:${Math.floor(x.ts / 1000)}:R> **${GUARDS[x.guard]?.label ?? x.guard}** — <@${x.by}>: ${x.note.slice(0, 120)}`).join('\n') || '> None.'] }); },
  async 'antinuke.approvebot'(c) { const s = cfgOf(c.store, c.guild.id); s.approvedBots = [...new Set([...s.approvedBots, String(c.a.botid)])]; saveSec(c.store, c.guild.id, s); return '✅ Bot approved to be added.'; },
  async 'antinuke.role'(c) { const r = c.a.role; if (isDangerous(r) || r.managed) return '⛔ Quarantine role must be unmanaged and have no dangerous permissions.'; const s = cfgOf(c.store, c.guild.id); s.quarantine = r.id; saveSec(c.store, c.guild.id, s); return `✅ Quarantine role: ${r}. Make sure it cannot see your channels.`; },
  async 'antinuke.quarantine'(c) {
    const t = await target(c, c.a.user); if (t.err) return `⛔ ${t.err}`; if (!t.member) return 'That user is not in the server.';
    const why = String(c.a.reason ?? 'no reason'), e = await quarantine(c, c.guild, t.member, `quarantine by ${c.actor.user.tag}: ${why}`);
    if (e) return { embeds: [warnEmbed('⚠️ Could not quarantine', e)] };
    return { embeds: [inlineFields(warnEmbed(BADGE.quarantined, `<@${t.member.id}> lost their roles and can only see the quarantine area.\nUndo with \`/unquarantine\`.`), [['Member', `<@${t.member.id}>`], ['By', `<@${c.actor.id}>`], ['Reason', why.slice(0, 200)]])], allowedMentions: { parse: [] } };
  },
  async 'antinuke.release'(c) { const m = await c.member(c.a.user.id); if (!m) return 'That user is not in the server.'; return { embeds: [successEmbed('🔓 Released', `<@${m.id}>: ${await release(c, c.guild, m)}`)], allowedMentions: { parse: [] } }; },
  async 'antinuke.lockdown'(c) { if (!(await c.confirm('Lock every text channel and pause invites?'))) return; const r = await lockdown(c, c.guild, c.actor.id, String(c.a.reason ?? 'manual')); return r.ok ? `🚨 Lockdown active on ${r.n} channels.` : `⚠️ ${r.why}`; },
  async 'antinuke.jet'(c) { // Jet Mode: no confirm prompt on purpose, so it works in seconds
    const reason = String(c.a.reason ?? 'Emergency Jet Mode').slice(0, 200), r = await lockdown(c, c.guild, c.actor.id, `JET MODE: ${reason}`);
    if (!r.ok) return `⚠️ ${r.why}`;
    const ch = logChannel(c, c.guild); if (ch?.isSendable?.()) await ch.send({ embeds: [new EmbedBuilder().setColor(0xef4444).setTitle(`${EM.security.warning} JET MODE ENGAGED`).setDescription(reason).addFields({ name: `${EM.community.member} Triggered by`, value: `<@${c.actor.id}>`, inline: true }, { name: `${EM.security.lock} Channels locked`, value: `\`${r.n}\``, inline: true }, { name: '🔗 Invites revoked', value: `\`${r.revoked}\``, inline: true }).setFooter(brandFooter('Jet Mode · /antinuke recover to end'))], allowedMentions: { parse: [] } }).catch(() => {});
    return `🚀 **JET MODE ON.** ${r.n} channels locked, ${r.revoked} invites revoked. End it with \`/antinuke recover\`.`;
  },
  async 'antinuke.recover'(c) { if (!(await c.confirm('End lockdown and restore channel permissions?'))) return; const r = await recover(c, c.guild, c.actor.id); return r.ok ? '✅ Lockdown ended.' : `⚠️ ${r.why}`; },
  async 'antinuke.restore-snapshot'(c) {
    const latest = listSnaps(c.store, c.guild.id)[0];
    if (!latest) return '⚠️ No snapshot yet. Create one with `/backup create` (or turn on `/backup auto`).';
    const d = diff(latest.snap, c.guild as any);
    if (!d.missingRoles.length && !d.missingChannels.length) return '✅ Nothing is missing compared with the latest snapshot.';
    if (!(await c.confirm(`Recreate missing items from snapshot #${latest.id}? This only CREATES things (never deletes or edits).\n${summarize(d)}`))) return;
    const r = await restoreMissing(c.guild, latest.snap, c.progress);
    return `✅ Restored from snapshot #${latest.id}: **${r.roles}** roles, **${r.channels}** channels${r.failed ? `, ${r.failed} failed (check my permissions and role order)` : ''}.`;
  },
  async 'antiraid.toggle'(c) { const r = raidCfg(c.store, c.guild.id); r.on = !!c.a.enabled; saveRaid(c.store, c.guild.id, r); return `📡 Anti-Raid ${r.on ? 'ENABLED' : 'DISABLED'}.`; },
  async 'antiraid.config'(c) {
    const r = raidCfg(c.store, c.guild.id); if (c.a.joins) r.joins = Math.min(100, Math.max(2, Number(c.a.joins))); if (c.a.window_sec) r.windowSec = Math.min(300, Math.max(1, Number(c.a.window_sec)));
    if (c.a.min_age !== undefined) r.minAgeDays = Math.min(365, Math.max(0, Number(c.a.min_age))); if (c.a.score_at) r.scoreAt = Math.min(200, Math.max(10, Number(c.a.score_at)));
    if (c.a.action) { if (!RAID_ACTIONS.includes(c.a.action)) return `action: ${RAID_ACTIONS.join(' | ')}`; r.action = c.a.action; } saveRaid(c.store, c.guild.id, r); return `✅ Shield: ${r.joins} joins/${r.windowSec}s · age gate ${r.minAgeDays}d · score ≥ ${r.scoreAt} → ${r.action}.`;
  },
  async 'antiraid.panic'(c) { return panic(c, c.guild, c.actor.id, 'slash'); },
  async 'antiraid.recover'(c) { if (!(await c.confirm('End raid mode? Channels are restored and invites resume.'))) return; return unpanic(c, c.guild, c.actor.id); },
};
async function panic(d: Lite, g: Guild, by: string, src: string) { const r = raidCfg(d.store, g.id); r.active = true; r.since = Date.now(); saveRaid(d.store, g.id, r); const l = await lockdown(d, g, by, `panic (${src})`); await incident(d, g, 'raid', by, `Panic lockdown (${src})${l.ok ? `: ${l.n} channels locked, invites paused` : ` — ${l.why}`}`); return l.ok ? `🚨 Panic lockdown: ${l.n} channels locked, invites paused.` : `🚨 Raid mode on. ${l.why}`; }
async function unpanic(d: Lite, g: Guild, by: string) { const r = raidCfg(d.store, g.id); r.active = false; saveRaid(d.store, g.id, r); const l = await recover(d, g, by); return l.ok ? '✅ Unlocked; invites resumed; raid mode off.' : `✅ Raid mode off. ${l.why}`; }

const field = (id: string, label: string, v: string) => new LabelBuilder().setLabel(label).setTextInputComponent(new TextInputBuilder().setCustomId(id).setStyle(TextInputStyle.Short).setValue(v).setMaxLength(4).setRequired(true));
const choice = (id: string, label: string, opts: string[], cur: string) => new LabelBuilder().setLabel(label).setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId(id).addOptions(opts.map((o) => ({ label: GUARDS[o]?.label ?? o, value: o, default: o === cur }))));

export const component: Module['component'] = async (i, d) => {
  const [, kind, what, tabArg] = i.customId.split(':'), tab: Tab = isTab(what) ? what : isTab(tabArg) ? tabArg : 'overview';
  const modal = kind === 'mn' || kind === 'mr', owner = (kind === 'cfg' && what === 'nuke') || kind === 'mn';
  const why = gate(d, i, { feature: `dashboard.${kind}${what && !isTab(what) ? '.' + what : ''}`, module: 'security', tier: owner ? 0 : 1, risk: ['panic', 'recover', 'tg', 'bk', 'mn', 'mr'].includes(kind), ms: 700 });
  if (why) return void refuse(i, why);
  const g = i.guild as Guild, tier = staffTier(d.store, g, i.member) as Tier, show = (t: Tab) => (i.isFromMessage?.() || i.isMessageComponent?.() ? i.update(edit(render(t, d, g, tier))) : i.reply(render(t, d, g, tier)));
  const alert = tabArg === 'alert' || what === 'alert';
  if (kind === 'tab') return void show(i.values[0] as Tab);
  if (kind === 'refresh') return void show(tab);
  if (kind === 'tg' && isToggleKey(what) && what !== 'nuke' && what !== 'raid') {
    const err = applyToggle(d, g, what); if (err) return void refuse(i, `⚠️ ${err}`);
    done(d, i, `dashboard.toggle.${what}`); return void show(tab);
  }
  if (kind === 'tg') {
    if (what === 'nuke') { const s = cfgOf(d.store, g.id); s.on = !s.on; saveSec(d.store, g.id, s); } else if (what === 'restore') { const s = cfgOf(d.store, g.id); s.autoRestore = !s.autoRestore; saveSec(d.store, g.id, s); } else if (what === 'raid') { const r = raidCfg(d.store, g.id); r.on = !r.on; saveRaid(d.store, g.id, r); }
    else if (what === 'beast' || what === 'recovery') { if (what === 'beast' && tier !== 0) return void refuse(i, '⛔ Only the server owner can change Beast Mode.'); const s = cfgOf(d.store, g.id), f = what as 'beast' | 'recovery'; s[f] = !s[f]; saveSec(d.store, g.id, s); }
    done(d, i, `dashboard.toggle.${what}`); return void show(tab);
  }
  if (kind === 'bk' && what === 'export') { // the file goes only to the person who pressed the button
    const n = takeSnapshot(d, g), { exportPayload } = await import('../backups/index.ts'); done(d, i, 'dashboard.backup.export');
    return void i.reply({ ...(await exportPayload(g, d.store.get<any>('snap', `${g.id}:${n}`), n, d.store.get<string>('cfg:prefix', g.id) ?? 'e.')), flags: 64 });
  }
  if (kind === 'bk' && what === 'dm') {
    const b = backupCfg(d.store, g.id), on = !(b.dm ?? []).includes(i.user.id);
    b.dm = on ? [...new Set([...(b.dm ?? []), i.user.id])].slice(0, 5) : (b.dm ?? []).filter((x) => x !== i.user.id); d.store.set('cfg:backup', g.id, b);
    done(d, i, 'dashboard.backup.dm'); await i.update(edit(render(tab, d, g, tier)));
    return void i.followUp({ content: on ? `📬 You'll get every auto-backup in your DMs${b.hours ? ` (every ${b.hours}h)` : ' once auto-backup is on'}. Keep your DMs open.` : '📭 Backup DMs turned off for you.', flags: 64 });
  }
  if (kind === 'bk') {
    if (what === 'now') takeSnapshot(d, g); else { const b = backupCfg(d.store, g.id); b.hours = b.hours ? 0 : 24; d.store.set('cfg:backup', g.id, b); const { jobId } = b; if (jobId) d.store.del('jobs', jobId); if (b.hours) { const { schedule } = await import('../../core/scheduler.ts'); b.jobId = schedule(d, { at: Date.now() + 24 * 3600_000, kind: 'autobackup', module: 'backups', guildId: g.id, data: {} }); } else b.jobId = undefined; d.store.set('cfg:backup', g.id, b); }
    done(d, i, `dashboard.backup.${what}`); return void show(tab);
  }
  if (kind === 'recover') { // ending a lockdown reopens the server, so ask first
    if (!(await confirmUI(i, 'End the lockdown? Channels are restored to their previous permissions and invites resume.'))) return;
    const msg = await unpanic(d, g, i.user.id); done(d, i, 'dashboard.recover');
    if (!alert) await i.message.edit(edit(render(tab, d, g, tier))).catch(() => {}); return void i.editReply({ content: msg, components: [] });
  }
  if (kind === 'panic') {
    await i.deferReply({ flags: 64 }); const msg = await panic(d, g, i.user.id, 'button'); done(d, i, 'dashboard.panic');
    if (!alert) await i.message.edit(edit(render(tab, d, g, tier))).catch(() => {}); return void i.editReply({ content: msg });
  }
  if (kind === 'cfg' && what === 'nuke') { const s = cfgOf(d.store, g.id), first = Object.keys(GUARDS)[0]; return void i.showModal(new ModalBuilder().setCustomId(`security:mn:${tab}`).setTitle('Anti-Nuke thresholds').addLabelComponents(choice('guard', 'Guard', Object.keys(GUARDS), first), field('limit', 'Max actions per window (0-25)', String(s.limits[first].limit)), field('win', 'Window seconds (1-300)', String(s.limits[first].windowSec)), choice('punish', 'Punishment', PUNISH, s.punish))); }
  if (kind === 'cfg' && what === 'raid') { const r = raidCfg(d.store, g.id); return void i.showModal(new ModalBuilder().setCustomId(`security:mr:${tab}`).setTitle('Anti-Raid shield').addLabelComponents(field('joins', 'Joins that trigger raid mode', String(r.joins)), field('win', 'Within seconds', String(r.windowSec)), field('age', 'Min account age (days)', String(r.minAgeDays)), field('score', 'Risk score threshold', String(r.scoreAt)), choice('action', 'Action on risky joins', RAID_ACTIONS, r.action))); }
  if (modal && i.isModalSubmit()) {
    const n = (id: string) => Number(i.fields.getTextInputValue(id)); const ok = (v: number, a: number, b: number) => Number.isInteger(v) && v >= a && v <= b;
    if (kind === 'mn') { const k = i.fields.getStringSelectValues('guard')[0], p = i.fields.getStringSelectValues('punish')[0] as Punish; if (!GUARDS[k] || !PUNISH.includes(p) || !ok(n('limit'), 0, 25) || !ok(n('win'), 1, 300)) return void refuse(i, '⚠️ Invalid values (limit 0-25, window 1-300).'); const s = cfgOf(d.store, g.id); s.limits[k] = { limit: n('limit'), windowSec: n('win') }; s.punish = p; saveSec(d.store, g.id, s); }
    else { const a = i.fields.getStringSelectValues('action')[0] as RaidAction; if (!RAID_ACTIONS.includes(a) || !ok(n('joins'), 2, 100) || !ok(n('win'), 1, 300) || !ok(n('age'), 0, 365) || !ok(n('score'), 10, 200)) return void refuse(i, '⚠️ Invalid values.'); const r = raidCfg(d.store, g.id); Object.assign(r, { joins: n('joins'), windowSec: n('win'), minAgeDays: n('age'), scoreAt: n('score'), action: a }); saveRaid(d.store, g.id, r); }
    done(d, i, `dashboard.config.${kind}`); return void (i.isFromMessage() ? i.update(edit(render(tab, d, g, tier))) : refuse(i, '✅ Saved.'));
  }
};

export const hook: Module['hook'] = (d) => {
  const c = d.client, on = (g: Guild) => cfgOf(d.store, g.id).on, isCat = (x: any) => x.type === ChannelType.GuildCategory;
  c.on('guildCreate', (g) => { if (!d.store.get('cfg:security', g.id)) saveSec(d.store, g.id, { ...freshSec(), on: true }); }); // new servers start armed; an explicit off is never overridden
  c.on('channelCreate', (x) => void watch(d, x.guild, isCat(x) ? 'categoryCreate' : 'channelCreate'));
  c.on('channelDelete', (x) => 'guild' in x && void watch(d, x.guild, isCat(x) ? 'categoryDelete' : 'channelDelete', { recover: () => x.guild.channels.create(channelClone(x)) }));
  c.on('channelUpdate', (o, n) => 'guild' in n && void watch(d, n.guild, isCat(n) ? 'categoryUpdate' : 'channelUpdate'));
  c.on('roleCreate', (r) => void watch(d, r.guild, 'roleCreate'));
  c.on('roleDelete', (r) => void watch(d, r.guild, 'roleDelete', { recover: () => r.guild.roles.create(roleClone(r)).catch(() => r.guild.roles.create({ ...roleClone(r), position: undefined })) }));
  c.on('roleUpdate', (o, n) => {
    const gained = n.permissions.bitfield & DANGEROUS_PERMS & ~o.permissions.bitfield;
    if (gained) void watch(d, n.guild, 'dangerousPerm', { rollback: () => n.setPermissions(o.permissions, 'anti-nuke rollback') }); else if (o.permissions.bitfield !== n.permissions.bitfield || o.name !== n.name) void watch(d, n.guild, 'roleUpdate');
  });
  c.on('webhooksUpdate', (ch) => 'guild' in ch && void watch(d, ch.guild, 'webhook', { channel: ch }));
  c.on('guildIntegrationsUpdate', (g) => {
    processAdminEvent5(d.store, {
      guildId: g.id,
      category: 'integration',
      eventType: 'integrationUpdate',
      actorId: null,
      attribution: 'uncertain',
      detail: 'Server integrations updated (Discord guildIntegrationsUpdate gateway event).',
    });
  });
  c.on('guildBanAdd', (b) => void watch(d, b.guild, 'ban', { undo: () => b.guild.members.unban(b.user.id, 'anti-nuke recovery') }));
  c.on('guildBanRemove', (b) => void watch(d, b.guild, 'unban'));
  c.on('guildUpdate', (o, n) => { if (o.vanityURLCode !== n.vanityURLCode) void watch(d, n, 'vanity'); if (o.name !== n.name || o.icon !== n.icon || o.banner !== n.banner) void watch(d, n, 'guildEdit'); });
  c.on('emojiDelete', (e) => void watch(d, e.guild, 'emojiDelete'));
  c.on('stickerDelete', (s) => s.guild && void watch(d, s.guild, 'stickerDelete'));
  c.on('channelUpdate', (o, n) => { if ('guild' in n && 'permissionOverwrites' in o && o.permissionOverwrites.cache.size + n.permissionOverwrites.cache.size > 0 && !o.permissionOverwrites.cache.equals(n.permissionOverwrites.cache)) void watch(d, n.guild, 'overwrite'); });
  const pruneAt = new Map<string, number>();
  c.on('guildMemberRemove', (m) => {
    void watch(d, m.guild, 'kick');
    if (Date.now() - (pruneAt.get(m.guild.id) ?? 0) > 3000) { pruneAt.set(m.guild.id, Date.now()); void watch(d, m.guild, 'prune', { once: true }); } // a prune fires one remove per member: check its audit entry once
  });
  c.on('messageCreate', async (msg) => {
    if (!msg.inGuild() || msg.author.bot || !msg.mentions.everyone || !msg.member) return;
    if (!msg.member.permissions.has(P.MentionEveryone)) return; // without the permission Discord pinged nobody
    await strike(d, msg.guild, msg.member, 'everyone', { onTrip: () => msg.delete() });
  });
  c.on('guildMemberUpdate', (o, n) => { // dangerous role handed to someone: take it back
    const added = n.roles.cache.filter((r) => !o.roles.cache.has(r.id) && isDangerous(r)); if (!added.size || !on(n.guild)) return;
    void watch(d, n.guild, 'dangerousPerm', { rollback: () => n.roles.remove(added, 'anti-nuke rollback') });
  });
  c.on('guildMemberAdd', async (m) => {
    const g = m.guild, s = cfgOf(d.store, g.id);
    if (m.user.bot) { if (s.on && !s.approvedBots.includes(m.id) && !(d.store.get<any>('cfg:firewall', g.id)?.bot && d.store.get<any>('cfg:firewall', g.id).bot !== 'allow')) { await m.kick('anti-nuke: unapproved bot').catch(() => {}); await incident(d, g, 'botAdd', m.id, `unapproved bot ${m.user.tag} kicked`); void watch(d, g, 'botAdd'); } return; }
    const r = raidCfg(d.store, g.id); if (!r.on || isWhitelisted(s, m.id, [])) return;
    const arr = joins.get(g.id) ?? []; joins.set(g.id, arr);
    if (surge(arr, Date.now(), r) && !r.active) { r.active = true; r.since = Date.now(); saveRaid(d.store, g.id, r); await incident(d, g, 'raid', m.id, `join surge: ≥${r.joins} joins in ${r.windowSec}s`); if (r.autoLock) await lockdown(d, g, d.client.user!.id, 'raid surge'); }
    const ageDays = (Date.now() - m.user.createdTimestamp) / 86_400_000, young = !!r.ageGate && r.minAgeDays > 0 && ageDays < r.minAgeDays;
    const { score, reasons } = scoreJoin({ ageDays, defaultAvatar: m.user.avatar === null, badges: m.user.flags?.toArray().length ?? 0, username: m.user.username, duringRaid: r.active }, r);
    if (score < r.scoreAt && !young) return;
    let note = `risk ${score} (${[...reasons, ...(young ? [`under the ${r.minAgeDays}-day age gate`] : [])].join(', ')})`;
    if (r.action === 'kick' && g.members.me?.permissions.has(P.KickMembers)) { await m.kick('anti-raid').catch(() => {}); note += ' → kicked'; }
    else if (r.action === 'quarantine') { const e = await quarantine(d, g, m, 'anti-raid'); note += e ? ` → flagged only (${e})` : ' → quarantined'; } else note += ' → flagged';
    await incident(d, g, 'raid', m.id, note);
  });
};
