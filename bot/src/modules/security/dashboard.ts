import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type Guild, StringSelectMenuBuilder } from 'discord.js';
import type { Deps } from '../../core/types.ts';
import { bullets, panel, rows, STATUS, type V2Payload } from '../../ui/componentsV2.ts';
import { cfgOf as backupCfg, listSnaps } from '../backups/index.ts';
import { staffCfg, TIER_NAMES, type Tier } from '../staff/tiers.ts';
import { cfgOf as verifyCfg } from '../verification/index.ts';
import type { Gw } from '../giveaways/index.ts';
import { GUARDS, cfgOf } from './engine.ts';
import { raidCfg } from './raid.ts';
import { cfgOf as amCfg } from '../automod.ts';
import type { Appeal } from '../appeals/index.ts';
import { armedBar, armedCount, toggleRows, toggleStates, TOGGLES } from './controlcenter.ts';

export const TABS = { overview: 'Control Center', antinuke: 'Anti-Nuke', antiraid: 'Anti-Raid', staff: 'Trust & Staff', verification: 'Verification', automod: 'Auto-Mod', appeals: 'Appeals', backups: 'Backups', giveaways: 'Giveaways' } as const;
export type Tab = keyof typeof TABS;
export const isTab = (t: string): t is Tab => t in TABS;
const btn = (id: string, l: string, s = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(l).setStyle(s);
const mention = (a: string[], p = '@') => (a.length ? a.slice(0, 6).map((x) => `<${p}${x}>`).join(' ') + (a.length > 6 ? ` +${a.length - 6}` : '') : '—');

/** Build one dashboard tab. Pure of Discord I/O: reads config from the store only, so the payload limits are unit-testable. */
export function render(tab: Tab, d: Pick<Deps, 'store'>, g: Guild, tier: Tier, now = Date.now()): V2Payload {
  const s = cfgOf(d.store, g.id), r = raidCfg(d.store, g.id), st = staffCfg(d.store, g.id), v = verifyCfg(d.store, g.id), b = backupCfg(d.store, g.id), snaps = listSnaps(d.store, g.id);
  const gws = d.store.entries<Gw>('giveaway').map(([, x]) => x).filter((x) => x.gid === g.id && !x.ended);
  const states = toggleStates(d.store, g.id), locked = !!s.lock || r.active, hits = s.incidents.filter((x) => now - x.ts < 86_400_000).length;
  const badge = locked ? STATUS.lock : (tab === 'antiraid' ? r.on : s.on) ? STATUS.on : STATUS.off;
  const am = amCfg(d.store, g.id), amOn = Object.entries(am.rules).filter(([, x]) => x.on), vs = d.store.get<Record<string, number>>('vstat', g.id) ?? { pass: 0, fail: 0, kicked: 0 }, waiting = d.store.entries('vjoin', `${g.id}:`).length;
  const aps = d.store.entries<Appeal>('appeals', `${g.id}:`).map(([, x]) => x), openAps = aps.filter((x) => x.status === 'open'), last = s.incidents[s.incidents.length - 1];
  const body: Record<Tab, string[]> = {
    automod: [rows([['Rules on', `${amOn.length}/${Object.keys(am.rules).length}`], ['Timeout', `${am.timeoutMin} min`], ['Notices', am.notify ? 'on' : 'off'], ['Escalation', `timeout ${am.esc.timeout} · kick ${am.esc.kick} · ban ${am.esc.ban}`], ['Exempt', `${am.exemptChannels.length} channels · ${am.exemptRoles.length} roles`], ['Allowed domains', am.allow.slice(0, 5).join(', ') || '—'], ['Blocked words', String(am.words.length)]]),
      Object.entries(am.rules).map(([k, x]) => `> ${x.on ? '🟢' : '⚫'} **${k}** — limit ${x.limit} → ${x.action}`).join('\n'), 'Edit with `/automod rule`, `/automod config` and `/automod exempt`.'],
    appeals: [rows([['Open', String(openAps.length)], ['Approved', String(aps.filter((x) => x.status === 'approved').length)], ['Denied', String(aps.filter((x) => x.status === 'denied').length)], ['Review channel', d.store.get<any>('cfg:appeals', g.id)?.channel ? `<#${d.store.get<any>('cfg:appeals', g.id).channel}>` : '—']]),
      openAps.slice(0, 6).map((x) => `> 🟡 **#${x.n}** ${x.type} — <@${x.userId}> <t:${Math.floor(x.ts / 1000)}:R>`).join('\n') || '> No open appeals.'],
    overview: [`**${armedBar(states)}** · ${armedCount(states)} of ${TOGGLES.length} protections on`, rows([['Anti-Nuke', s.on ? STATUS.on : STATUS.off], ['Anti-Raid', r.active ? STATUS.lock : r.on ? STATUS.on : STATUS.off], ['Verification', v ? `${STATUS.on} (${v.mode})` : STATUS.off], ['Auto-backup', b.hours ? `every ${b.hours}h · ${snaps.length} snapshots` : `${STATUS.off} · ${snaps.length} snapshots`], ['Staff', `${st['1'].u.length + st['1'].r.length} Extra Owners · ${st['2'].u.length + st['2'].r.length} Trusted Mods · ${st['3'].u.length + st['3'].r.length} Extra Mods`], ['Giveaways', `${gws.length} active`], ['Incidents (24h)', hits]])],
    antinuke: [`${s.on ? '✅ **Protected!**' : '⚠️ **Not armed.**'} Eclipse is ${s.on ? 'watching over' : 'ready to watch'} **${(g.name ?? "this server").slice(0, 60)}** for nukes and mass raids.`, rows([['Status', s.on ? STATUS.on : STATUS.off], ['Incidents (24h)', String(hits)], ['Last incident', last ? `${GUARDS[last.guard]?.label ?? last.guard} <t:${Math.floor(last.ts / 1000)}:R>` : 'none'], ['Approved bots', String(s.approvedBots.length)], ['Punishment', s.punish], ['Auto-restore', s.autoRestore ? 'on (latest backup)' : 'off'], ['Quarantine role', s.quarantine ? `<@&${s.quarantine}>` : '—'], ['Whitelist', mention(s.trusted.filter((x) => !st['1'].r.includes(x)), '@')]]),
      Object.keys(GUARDS).map((k) => `> ${GUARDS[k].severity === 'high' ? '🔴' : '🟡'} ${GUARDS[k].label} — ${GUARDS[k].immediate ? '**instant**' : `**${s.limits[k].limit}**/${s.limits[k].windowSec}s`}`).join('\n') + '\n🔴 high risk (no mod leniency) · 🟡 trusted mods get 2× room',
      bullets('🔔', 'What We Watch For', ['Mass channel, category and role creates, edits or deletes', 'Webhook spam, mass kicks, bans and unbans', 'Emoji, sticker and permission-overwrite tampering', 'Server name, icon and vanity URL changes', 'Unapproved bots and dangerous permission grants']),
      bullets('🔨', 'Instant Protection', ['Strips roles, bans or quarantines attackers immediately', 'Rolls back dangerous permission grants on the spot', 'Restores deleted roles and channels from the latest backup (if auto-restore is on)', 'Alerts the security log with Panic Lockdown / Recover buttons'])],
    antiraid: [rows([['Status', r.active ? STATUS.lock : r.on ? STATUS.on : STATUS.off], ['Join surge', `${r.joins} joins / ${r.windowSec}s`], ['Account age gate', `${r.minAgeDays} days`], ['Score threshold', r.scoreAt], ['Action', r.action], ['Auto-lock on surge', r.autoLock ? 'yes' : 'no']]), `> Name patterns: ${r.patterns.map((p) => `\`${p}\``).join(' ') || '—'}`],
    staff: [rows([['Server Owner', `<@${g.ownerId}>`], ['Extra Owners', mention([...st['1'].u], '@') + (st['1'].r.length ? ' ' + mention(st['1'].r, '@&') : '')], ['Trusted Mods', mention(st['2'].u) + (st['2'].r.length ? ' ' + mention(st['2'].r, '@&') : '')], ['Extra Mods', mention(st['3'].u) + (st['3'].r.length ? ' ' + mention(st['3'].r, '@&') : '')]]), 'Manage tiers with `/staff panel` or `/trust`.'],
    verification: [v ? rows([['Method', v.mode], ['Role', `<@&${v.role}>`], ['Difficulty', v.difficulty], ['On failure', v.failure], ['Gate channel', v.channel ? `<#${v.channel}>` : '—'], ['Unverified role', v.unverified ? `<@&${v.unverified}>` : '—'], ['Log channel', v.logChannel ? `<#${v.logChannel}>` : '—'], ['Auto-kick', v.kickAfterHours ? `after ${v.kickAfterHours}h` : 'off'], ['Max tries', String(v.maxTries ?? 3)], ['Welcome DM', v.welcomeDm ? 'on' : 'off'], ['Verified', String(vs.pass)], ['Failed attempts', String(vs.fail)], ['Auto-kicked', String(vs.kicked)], ['Waiting now', String(waiting)]]) : '> Not configured. Run `/verify setup`.'],
    backups: [rows([['Auto-backup', b.hours ? `every ${b.hours}h` : 'off'], ['Snapshots', `${snaps.length}/${b.keep}`]]), snaps.slice(0, 5).map((x) => `> **#${x.id}** <t:${Math.floor(x.snap.ts / 1000)}:R> — ${x.snap.roles.length} roles · ${x.snap.channels.length} channels`).join('\n') || '> No snapshots yet.'],
    giveaways: [`**${gws.length}** active · **${d.store.entries<Gw>('giveaway').filter(([, x]) => x.gid === g.id && x.ended).length}** finished`, gws.slice(0, 6).map((x) => `> 🎉 **${x.prize.slice(0, 60)}** — ${Object.keys(x.entries).length} entries · ends <t:${Math.floor(x.end / 1000)}:R>`).join('\n') || '> No active giveaways. Use `/giveaway start`.'],
  };
  const quick: ButtonBuilder[] = tab === 'antinuke' ? [btn(`security:tg:nuke:${tab}`, s.on ? 'Disable Anti-Nuke' : 'Enable Anti-Nuke', s.on ? ButtonStyle.Danger : ButtonStyle.Success), btn(`security:cfg:nuke:${tab}`, 'Thresholds & Punishment'), btn(`security:tg:restore:${tab}`, s.autoRestore ? 'Auto-restore: ON' : 'Auto-restore: OFF')]
    : tab === 'antiraid' ? [btn(`security:tg:raid:${tab}`, r.on ? 'Disable Anti-Raid' : 'Enable Anti-Raid', r.on ? ButtonStyle.Danger : ButtonStyle.Success), btn(`security:cfg:raid:${tab}`, 'Configure Shield')]
    : tab === 'backups' ? [btn(`security:bk:now:${tab}`, 'Back up now'), btn(`security:bk:auto:${tab}`, b.hours ? 'Auto-backup: OFF' : 'Auto-backup: every 24h')] : [];
  const select = new StringSelectMenuBuilder().setCustomId('security:tab').setPlaceholder('Category').addOptions(Object.entries(TABS).map(([value, label]) => ({ label, value, default: value === tab })));
  const controls = [new ActionRowBuilder<any>().addComponents(select), ...(tab === 'overview' ? toggleRows(states, tab) : []), ...(quick.length ? [new ActionRowBuilder<any>().addComponents(quick)] : []),
    new ActionRowBuilder<any>().addComponents(btn(`security:panic:${tab}`, 'Panic Lockdown', ButtonStyle.Danger), btn(`security:recover:${tab}`, 'Recover / Unlock', ButtonStyle.Success), btn(`security:refresh:${tab}`, 'Refresh'))];
  return panel({ title: `Eclipse · ${TABS[tab]}`, badge, accent: locked ? 0xef4444 : 0x6366f1, icon: tab === 'antiraid' ? 'radar' : 'shield', body: body[tab], controls, footer: `Your rank: ${TIER_NAMES[tier]}`, ephemeral: true });
}
