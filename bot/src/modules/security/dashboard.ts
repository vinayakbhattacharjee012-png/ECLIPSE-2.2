import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type Guild, StringSelectMenuBuilder } from 'discord.js';
import type { Deps } from '../../core/types.ts';
import { bullets, panel, rows, STATUS, type V2Payload } from '../../ui/componentsV2.ts';
import { cfgOf as backupCfg, listSnaps } from '../backups/index.ts';
import { staffCfg, TIER_NAMES, type Tier } from '../staff/tiers.ts';
import { cfgOf as verifyCfg } from '../verification/index.ts';
import { listG as gwList } from '../giveaways/repo.ts';
import { GUARDS, cfgOf } from './engine.ts';
import { raidCfg } from './raid.ts';
import { cfgOf as amCfg } from '../automod.ts';
import type { Appeal } from '../appeals/index.ts';
import { armedBar, armedCount, toggleRows, toggleStates, TOGGLES } from './controlcenter.ts';
import { ECLIPSE_EMOJIS as EM } from '../../ui/emojis.ts';
import { COLOR } from '../../ui/theme.ts';
import { doomsdayView, stateOf as doomState } from '../doomsday/index.ts';
import { levelName } from '../doomsday/engine.ts';
import { categoryForAudit, resolveLogChannelId, type AuditRec } from '../../core/audit.ts';
import { cfgOf as ticketCfg, ratingStats, type Rating, type Ticket } from '../tickets/config.ts';
import { LOG_CATEGORIES, logsCfg } from '../logs/index.ts';

export const TABS = { overview: 'Control Center', antinuke: 'Anti-Nuke', antiraid: 'Anti-Raid', staff: 'Trust & Staff', verification: 'Verification', automod: 'Auto-Mod', appeals: 'Appeals', backups: 'Backups', giveaways: 'Giveaways', doomsday: 'Doomsday', tickets: 'Tickets', logging: 'Logging', stats: 'Statistics' } as const;
export type Tab = keyof typeof TABS;
const TAB_EMOJI: Record<Tab, string> = { overview: '🎛️', antinuke: '☢️', antiraid: '🌊', staff: '👑', verification: '✅', automod: '🤖', appeals: '⚖️', backups: '💾', giveaways: '🎉', doomsday: '🚨', tickets: '🎫', logging: '📜', stats: '📊' };
export const isTab = (t: string): t is Tab => t in TABS;
const btn = (id: string, l: string, s = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(l).setStyle(s);
const mention = (a: string[], p = '@') => (a.length ? a.slice(0, 6).map((x) => `<${p}${x}>`).join(' ') + (a.length > 6 ? ` +${a.length - 6}` : '') : '—');

/** Build one dashboard tab. Pure of Discord I/O: reads config from the store only, so the payload limits are unit-testable. */
export function render(tab: Tab, d: Pick<Deps, 'store'>, g: Guild, tier: Tier, now = Date.now()): V2Payload {
  const s = cfgOf(d.store, g.id), r = raidCfg(d.store, g.id), st = staffCfg(d.store, g.id), v = verifyCfg(d.store, g.id), b = backupCfg(d.store, g.id), snaps = listSnaps(d.store, g.id);
  const allGw = gwList(d.store, g.id), gws = allGw.filter((x) => x.status === 'active' || x.status === 'paused');
  const states = toggleStates(d.store, g.id), locked = !!s.lock || r.active, hits = s.incidents.filter((x) => now - x.ts < 86_400_000).length;
  const badge = locked ? STATUS.lock : (tab === 'antiraid' ? r.on : s.on) ? STATUS.on : STATUS.off;
  const am = amCfg(d.store, g.id), amOn = Object.entries(am.rules).filter(([, x]) => x.on), vs = d.store.get<Record<string, number>>('vstat', g.id) ?? { pass: 0, fail: 0, kicked: 0 }, waiting = d.store.entries('vjoin', `${g.id}:`).length;
  const aps = d.store.entries<Appeal>('appeals', `${g.id}:`).map(([, x]) => x), openAps = aps.filter((x) => x.status === 'open'), last = s.incidents[s.incidents.length - 1];
  const dv = tab === 'doomsday' ? doomsdayView(d.store, g, now) : null, alertCh = resolveLogChannelId(d.store, g.id, 'security');
  const tk = ticketCfg(d.store, g.id), openTk = d.store.entries<Ticket>('ticket').filter(([, x]) => x.gid === g.id && !x.closed), rated = ratingStats(d.store.entries<Rating>('ticketRate', `${g.id}:`).map(([, x]) => x).filter((x) => x.score > 0));
  const lc = logsCfg(d.store, g.id), day = (d.store.get<AuditRec[]>('audit', g.id) ?? []).filter((x) => now - x.ts < 86_400_000);
  const body: Record<Tab, string[]> = {
    doomsday: dv?.body ?? [],
    tickets: [rows([['Ticket types', String(Object.keys(tk.types).length)], ['Open now', String(openTk.length)], ['Open per member', String(tk.maxOpen)], ['Log channel', tk.log ? `<#${tk.log}>` : '—'], ['Transcripts', tk.transcripts ? `<#${tk.transcripts}>` : tk.log ? 'log channel' : '—'], ['Inactivity reminder', tk.remindHours ? `after ${tk.remindHours}h` : 'off'], ['Ratings', rated.n ? `${rated.avg}/5 from ${rated.n}` : 'none yet']]),
      Object.values(tk.types).slice(0, 8).map((t) => `> ${t.emoji ?? '🎫'} **${t.label}** · ${t.roles.length ? t.roles.map((r) => `<@&${r}>`).join(' ') : 'no handler role'}`).join('\n') || '> No ticket types yet. Use `/ticket builder` or `/ticket quicksetup`.',
      'Set up with `/ticket builder`, post the panel with `/ticket panel`, ratings with `/ticket stats`.'],
    logging: [rows([['Mode', lc.mode === 'segregated' ? '🟢 one channel per category' : lc.mode === 'single' ? '🟡 one channel for everything' : '⚪ off'], ['Ignore bots', lc.ignoreBots ? 'yes' : 'no'], ['Ignored channels', String(lc.ignoredChannels?.length ?? 0)]]),
      LOG_CATEGORIES.map((c) => { const id = lc.mode === 'single' ? lc.singleChannel : lc.channels[c.key]; return `> ${lc.enabled[c.key] === false ? '⚪' : '🟢'} **${c.label}** → ${id ? `<#${id}>` : 'not set'}`; }).join('\n'),
      'Change with `/logs panel` or `/logs set`.'],
    stats: [rows([['Members', (g as any).memberCount?.toLocaleString?.() ?? '—'], ['Channels', String((g as any).channels?.cache?.size ?? '—')], ['Roles', String((g as any).roles?.cache?.size ?? '—')], ['Boosts', `${(g as any).premiumSubscriptionCount ?? 0} · tier ${(g as any).premiumTier ?? 0}`], ['Created', (g as any).createdTimestamp ? `<t:${Math.floor((g as any).createdTimestamp / 1000)}:D>` : '—']]),
      `**Last 24 hours** · ${day.length} logged action(s)\n${rows([['Moderation', String(day.filter((x) => categoryForAudit(x.feature, x.phase) === 'moderation').length)], ['Security', String(day.filter((x) => categoryForAudit(x.feature, x.phase) === 'security').length)], ['Refused (no permission)', String(day.filter((x) => x.phase === 'deny').length)]])}`,
      '-# From the bot\'s own records: the last 100 audited actions per server.'],
    automod: [rows([['Rules on', `${amOn.length}/${Object.keys(am.rules).length}`], ['Timeout', `${am.timeoutMin} min`], ['Notices', am.notify ? 'on' : 'off'], ['Escalation', `timeout ${am.esc.timeout} · kick ${am.esc.kick} · ban ${am.esc.ban}`], ['Exempt', `${am.exemptChannels.length} channels · ${am.exemptRoles.length} roles`], ['Allowed domains', am.allow.slice(0, 5).join(', ') || '—'], ['Blocked words', String(am.words.length)]]),
      Object.entries(am.rules).map(([k, x]) => `> ${x.on ? '🟢' : '⚫'} **${k}** — limit ${x.limit} → ${x.action}`).join('\n'), 'Edit with `/automod rule`, `/automod config` and `/automod exempt`.'],
    appeals: [rows([['Open', String(openAps.length)], ['Approved', String(aps.filter((x) => x.status === 'approved').length)], ['Denied', String(aps.filter((x) => x.status === 'denied').length)], ['Review channel', d.store.get<any>('cfg:appeals', g.id)?.channel ? `<#${d.store.get<any>('cfg:appeals', g.id).channel}>` : '—']]),
      openAps.slice(0, 6).map((x) => `> 🟡 **#${x.n}** ${x.type} — <@${x.userId}> <t:${Math.floor(x.ts / 1000)}:R>`).join('\n') || '> No open appeals.'],
    overview: [`**${armedBar(states)}** · ${armedCount(states)} of ${TOGGLES.length} protections on`, rows([['Anti-Nuke', s.on ? STATUS.on : STATUS.off], ['Anti-Raid', r.active ? STATUS.lock : r.on ? STATUS.on : STATUS.off], ['Verification', v ? `${STATUS.on} (${v.mode})` : STATUS.off], ['Auto-backup', b.hours ? `every ${b.hours}h · ${snaps.length} snapshots` : `${STATUS.off} · ${snaps.length} snapshots`], ['Staff', `${st['1'].u.length + st['1'].r.length} Extra Owners · ${st['2'].u.length + st['2'].r.length} Trusted Mods · ${st['3'].u.length + st['3'].r.length} Extra Mods`], ['Giveaways', `${gws.length} active`], ['Incidents (24h)', hits], ['DOOMSDAY', levelName(doomState(d.store, g.id).level as any)]]),
      `**Alerts** · ${alertCh ? `<#${alertCh}>` : 'not set · use `/logs set category:security`'}\n**Trusted operators** · ${s.trusted.length} user(s)/role(s) · manage with \`/antinuke whitelist\``,
      `**Recent security events**\n${s.incidents.slice(-3).reverse().map((x) => `> <t:${Math.floor(x.ts / 1000)}:R> **${GUARDS[x.guard]?.label ?? x.guard}** · <@${x.by}>${x.note ? ` · ${x.note.slice(0, 80)}` : ''}`).join('\n') || '> None recorded.'}`],
    antinuke: [rows([['Status', s.on ? '🟢 ARMED' : '⚪ PAUSED'], ['Punishment', s.punish], ['Limits', `${Object.keys(GUARDS).length} guards`], ['Recovery', s.recovery ? 'on' : 'off'], ['Beast Mode', s.beast ? 'on' : 'off']]),
      s.on ? `🟢 **Aegis is guarding ${(g.name ?? 'this server').slice(0, 60)}.** Every destructive action is checked against your limits.` : `⚪ **Aegis is idle on ${(g.name ?? 'this server').slice(0, 60)}.** Switch it on below to start guarding.`,
      `**🧭 Watching for**\n◆ Channel, category & role wipes or mass edits\n◆ Mass bans, kicks, unbans & member prunes\n◆ Webhook floods, @everyone abuse & rogue bots\n◆ Emoji, sticker, permission & vanity tampering`,
      `**⚔️ Response**\n◆ Attacker is **${s.punish === 'ban' ? 'banned' : s.punish === 'kick' ? 'kicked' : s.punish === 'quarantine' ? 'quarantined' : 'stripped of roles'}** the moment a limit trips\n◆ 🦁 Beast Mode: **${s.beast ? 'on, zero tolerance' : 'off'}** · 🔒 Auto-lock: **${s.autoLock ? 'on' : 'off'}**`,
      `**💾 Safety net**\n◆ ♻️ Recovery: **${s.recovery ? 'on, deletes are undone instantly' : 'off'}** · Auto-restore: **${s.autoRestore ? 'on' : 'off'}**\n◆ Vault backups: **${b.hours ? `every ${b.hours % 24 === 0 ? `${b.hours / 24}d` : `${b.hours}h`}` : 'off'}**${snaps[0] ? ` · last <t:${Math.floor(snaps[0].snap.ts / 1000)}:R>` : ''}`,
      `-# ${Object.keys(GUARDS).length} guards · ${hits} incident${hits === 1 ? '' : 's'} in 24h${last ? ` · last <t:${Math.floor(last.ts / 1000)}:R>` : ''}`],
    antiraid: [rows([['Status', r.active ? STATUS.lock : r.on ? STATUS.on : STATUS.off], ['Join surge', `${r.joins} joins / ${r.windowSec}s`], ['Account age gate', `${r.minAgeDays} days`], ['Score threshold', r.scoreAt], ['Action', r.action], ['Auto-lock on surge', r.autoLock ? 'yes' : 'no']]), `> Name patterns: ${r.patterns.map((p) => `\`${p}\``).join(' ') || '—'}`],
    staff: [rows([['Server Owner', `<@${g.ownerId}>`], ['Extra Owners', mention([...st['1'].u], '@') + (st['1'].r.length ? ' ' + mention(st['1'].r, '@&') : '')], ['Trusted Mods', mention(st['2'].u) + (st['2'].r.length ? ' ' + mention(st['2'].r, '@&') : '')], ['Extra Mods', mention(st['3'].u) + (st['3'].r.length ? ' ' + mention(st['3'].r, '@&') : '')]]), 'Manage tiers with `/staff panel` or `/trust`.'],
    verification: [v ? rows([['Method', v.mode], ['Role', `<@&${v.role}>`], ['Difficulty', v.difficulty], ['On failure', v.failure], ['Gate channel', v.channel ? `<#${v.channel}>` : '—'], ['Unverified role', v.unverified ? `<@&${v.unverified}>` : '—'], ['Log channel', v.logChannel ? `<#${v.logChannel}>` : '—'], ['Auto-kick', v.kickAfterHours ? `after ${v.kickAfterHours}h` : 'off'], ['Max tries', String(v.maxTries ?? 3)], ['Welcome DM', v.welcomeDm ? 'on' : 'off'], ['Verified', String(vs.pass)], ['Failed attempts', String(vs.fail)], ['Auto-kicked', String(vs.kicked)], ['Waiting now', String(waiting)]]) : '> Not configured. Run `/verify setup`.'],
    backups: [rows([['Auto-backup', b.hours ? `every ${b.hours}h` : 'off'], ['Snapshots', `${snaps.length}/${b.keep}`], ['Latest', snaps[0] ? `<t:${Math.floor(snaps[0].snap.ts / 1000)}:R>` : 'none yet'], ['Sent to DMs', b.dm?.length ? b.dm.map((x) => `<@${x}>`).join(' ') : 'nobody']]), snaps.slice(0, 5).map((x) => `> **#${x.id}** <t:${Math.floor(x.snap.ts / 1000)}:R> — ${x.snap.roles.length} roles · ${x.snap.channels.length} channels`).join('\n') || '> No snapshots yet.'],
    giveaways: [`**${gws.length}** active · **${allGw.filter((x) => x.status === 'completed' || x.status === 'pending_verification').length}** finished`, gws.slice(0, 6).map((x) => `> 🎉 **${x.prize.slice(0, 60)}** — ${x.count} entries · ends <t:${Math.floor(x.endAt / 1000)}:R>`).join('\n') || '> No active giveaways. Use `/giveaway create`.'],
  };
  const quick: ButtonBuilder[] = dv ? dv.quick : tab === 'antinuke' ? [btn(`security:tg:nuke:${tab}`, s.on ? '🛡️ Aegis: ON' : '🛡️ Aegis: OFF', s.on ? ButtonStyle.Success : ButtonStyle.Secondary), btn(`security:cfg:nuke:${tab}`, 'Thresholds & Punishment'), btn(`security:tg:restore:${tab}`, s.autoRestore ? 'Auto-restore: ON' : 'Auto-restore: OFF'), btn(`security:tg:beast:${tab}`, s.beast ? '🦁 Beast Mode: ON' : '🦁 Beast Mode: OFF', s.beast ? ButtonStyle.Danger : ButtonStyle.Secondary), btn(`security:tg:recovery:${tab}`, s.recovery ? '♻️ Recovery: ON' : '♻️ Recovery: OFF', s.recovery ? ButtonStyle.Success : ButtonStyle.Secondary)]
    : tab === 'antiraid' ? [btn(`security:tg:raid:${tab}`, r.on ? 'Disable Anti-Raid' : 'Enable Anti-Raid', r.on ? ButtonStyle.Danger : ButtonStyle.Success), btn(`security:cfg:raid:${tab}`, 'Configure Shield')]
    : tab === 'backups' ? [btn(`security:bk:now:${tab}`, '💾 Back up now', ButtonStyle.Success), btn(`security:bk:export:${tab}`, '📥 Export file', ButtonStyle.Primary), btn(`security:bk:auto:${tab}`, b.hours ? '⏱️ Auto-backup: OFF' : '⏱️ Auto-backup: every 24h'), btn(`security:bk:dm:${tab}`, '📬 DM me backups')] : [];
  const select = new StringSelectMenuBuilder().setCustomId('security:tab').setPlaceholder('Category').addOptions(Object.entries(TABS).map(([value, label]) => ({ label, value, emoji: TAB_EMOJI[value as Tab], default: value === tab })));
  const controls = [new ActionRowBuilder<any>().addComponents(select), ...(tab === 'overview' ? toggleRows(states, tab) : []), ...(quick.length ? [new ActionRowBuilder<any>().addComponents(quick)] : []),
    new ActionRowBuilder<any>().addComponents(...(dv ? [] : [btn(`security:panic:${tab}`, 'Panic Lockdown', ButtonStyle.Danger), btn(`security:recover:${tab}`, 'Recover / Unlock', ButtonStyle.Success)]), btn(`security:refresh:${tab}`, 'Refresh'))];
  if (dv) return panel({ title: dv.title, badge: dv.badge, dividers: true, accent: dv.accent, icon: 'shield', body: dv.body, controls, footer: `${EM.system.eclipse} Powered by ECLIPSE · Your rank: ${TIER_NAMES[tier]}`, ephemeral: true });
  return panel({ title: tab === 'antinuke' ? `${EM.security.shield} Aegis · Anti-Nuke` : `Eclipse · ${TABS[tab]}`, ...(tab === 'antinuke' ? { dividers: true, badge: s.on ? STATUS.on : STATUS.off } : { badge }), accent: locked ? 0xef4444 : COLOR.brand, icon: tab === 'antiraid' || tab === 'antinuke' ? 'radar' : 'shield', body: body[tab], controls, footer: tab === 'antinuke' ? `🌒 Eclipse · Aegis · rank ${TIER_NAMES[tier]}` : `Your rank: ${TIER_NAMES[tier]}`, ephemeral: true });
}
